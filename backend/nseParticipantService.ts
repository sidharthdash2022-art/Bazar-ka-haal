import type { AutoParticipantReportResponse, SourceMeta } from '../src/types/intel.ts';
import type { BanDataset, ParticipantDataset } from '../src/types/market.ts';
import { parseBanCsv } from '../src/utils/nseParsers.ts';
import { downloadWithBackoff } from './nseCsvDownloader.ts';
import {
  buildFiveDayParticipantStats,
  normalizeParticipantComparison,
  parseParticipantCsv,
} from './nseCsvParser.ts';
import {
  buildBanArchiveCandidates,
  buildParticipantArchiveCandidates,
  discoverNseReportLinks,
} from './nseReportDiscovery.ts';
import { readDiskCache, writeDiskCache } from './diskCache.ts';
import { recordParticipantBridgePush } from './bridgeService.ts';

interface CachedParticipantState {
  oi: AutoParticipantReportResponse | null;
  oiHash: string;
  volume: AutoParticipantReportResponse | null;
  volHash: string;
  ban: { current: BanDataset | null; previous: BanDataset | null; meta: SourceMeta } | null;
  lastRefreshAt: string | null;
  schedulerActive: boolean;
  schedulerIntervalMinutes: number;
}

const state: CachedParticipantState = {
  oi: readDiskCache<AutoParticipantReportResponse>('participant_oi')?.value ?? null,
  oiHash: '',
  volume: readDiskCache<AutoParticipantReportResponse>('participant_volume')?.value ?? null,
  volHash: '',
  ban:
    readDiskCache<{ current: BanDataset | null; previous: BanDataset | null; meta: SourceMeta }>(
      'fo_ban',
    )?.value ?? null,
  lastRefreshAt: null,
  schedulerActive: false,
  schedulerIntervalMinutes: 30,
};

let schedulerHandle: NodeJS.Timeout | null = null;
let inflightRefresh: Promise<void> | null = null;

function filenameFromUrl(url: string): string {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] ?? url;
  } catch {
    return url;
  }
}

async function fetchParticipantKind(
  kind: 'oi' | 'volume',
  discoveredUrl?: string,
): Promise<AutoParticipantReportResponse> {
  const label = kind === 'oi' ? 'Participant OI' : 'Participant Volume';
  const sectionId = kind === 'oi' ? 'participant_oi' : 'participant_vol';
  const candidates: string[] = [];

  if (discoveredUrl) {
    if (discoveredUrl.includes('nsearchives.nseindia.in')) {
      candidates.push(discoveredUrl.replace('nsearchives.nseindia.in', 'nsearchives.nseindia.com'));
    }
    candidates.push(discoveredUrl);
  }
  for (const u of buildParticipantArchiveCandidates(kind === 'oi' ? 'oi' : 'vol', new Date(), 14)) {
    if (!candidates.includes(u)) candidates.push(u);
  }

  const collected: ParticipantDataset[] = [];
  let currentHash = '';
  const seenDates = new Set<string>();
  const seenAsOf = new Set<string>();
  let lastStatus = 0;
  let lastError: string | null = null;

  for (const url of candidates) {
    if (collected.length >= 5) break;
    const tokenMatch = url.match(/(\d{8})\.csv/i);
    if (tokenMatch && seenDates.has(tokenMatch[1])) continue;

    const dl = await downloadWithBackoff(url, {
      timeoutMs: 9000,
      maxRetries: 1,
      expectCsvOrBinary: true,
    });
    lastStatus = dl.status || lastStatus;

    if (!dl.ok) {
      lastError = dl.error ?? `HTTP ${dl.status}`;
      continue;
    }

    const parsed = parseParticipantCsv(dl.text, {
      name: label,
      sourceUrl: dl.finalUrl,
      sourceKind: discoveredUrl === url ? 'live' : 'archive',
      downloadedAt: new Date().toISOString(),
    });
    if (!parsed) {
      lastError = 'CSV validation failed (incomplete or invalid rows)';
      continue;
    }

    const tokenKey = tokenMatch?.[1] ?? parsed.asOfDate;
    const asOfKey = parsed.asOfDate.trim().toUpperCase();
    if (seenDates.has(tokenKey) || seenAsOf.has(asOfKey)) continue;
    seenDates.add(tokenKey);
    seenAsOf.add(asOfKey);

    if (collected.length === 0) {
      currentHash = dl.hash;
    }
    collected.push(parsed);
  }

  const current = collected[0] ?? null;
  const previous = collected[1] ?? null;
  const cached = kind === 'oi' ? state.oi : state.volume;

  if (current) {
    const now = new Date().toISOString();
    const isUnchanged =
      kind === 'oi'
        ? currentHash !== '' && currentHash === state.oiHash
        : currentHash !== '' && currentHash === state.volHash;

    const fiveDay = buildFiveDayParticipantStats(collected);

    const meta: SourceMeta = {
      sectionId,
      title: label,
      provider: 'NSE Clearing Official Archive',
      endpoint: current.sourceUrl,
      reportDate: current.asOfDate,
      fetchedAt: now,
      httpStatus: 200,
      status: previous ? 'CONNECTED' : 'PARTIAL',
      note: isUnchanged
        ? `Unchanged (${current.asOfDate}); ${fiveDay.historyDates.length}-day history loaded`
        : previous
          ? `${current.asOfDate} vs ${previous.asOfDate} (${fiveDay.historyDates.length}D avg ready)`
          : `${current.asOfDate} loaded (previous day unavailable)`,
      lastError: previous ? null : lastError,
      autoFetchSupported: true,
      recordCount: current.rows.length,
    };

    const response: AutoParticipantReportResponse = {
      kind,
      meta,
      reportUrl: current.sourceUrl,
      filename: filenameFromUrl(current.sourceUrl),
      previousReportUrl: previous?.sourceUrl ?? null,
      previousFilename: previous ? filenameFromUrl(previous.sourceUrl) : null,
      reportDate: current.asOfDate,
      previousReportDate: previous?.asOfDate ?? null,
      rowCount: current.rows.length,
      historyDates: fiveDay.historyDates,
      fiveDaySummary: fiveDay.fiveDaySummary,
      participants: normalizeParticipantComparison(current, previous),
      rawCurrent: current,
      rawPrevious: previous,
    };

    if (kind === 'oi') {
      state.oi = response;
      state.oiHash = currentHash;
      writeDiskCache('participant_oi', response);
    } else {
      state.volume = response;
      state.volHash = currentHash;
      writeDiskCache('participant_volume', response);
    }

    return response;
  }

  // Retain last valid cached report and mark STALE
  if (cached && cached.rawCurrent) {
    const staleResp: AutoParticipantReportResponse = {
      ...cached,
      meta: {
        ...cached.meta,
        status: 'STALE',
        httpStatus: lastStatus,
        lastError: lastError ?? 'Latest fetch failed',
        note: `Showing cached report (${cached.reportDate}) — latest download failed`,
      },
    };
    return staleResp;
  }

  return {
    kind,
    meta: {
      sectionId,
      title: label,
      provider: 'NSE Clearing Official Archive',
      endpoint: candidates[0] ?? '',
      reportDate: null,
      fetchedAt: null,
      httpStatus: lastStatus,
      status: 'UNAVAILABLE',
      note: 'Unable to download official CSV from NSE archives',
      lastError: lastError ?? 'Unavailable',
      autoFetchSupported: true,
      recordCount: 0,
    },
    reportUrl: '',
    filename: '',
    previousReportUrl: null,
    previousFilename: null,
    reportDate: null,
    previousReportDate: null,
    rowCount: 0,
    historyDates: [],
    fiveDaySummary: [],
    participants: [],
    rawCurrent: null,
    rawPrevious: null,
  };
}

export async function fetchBanWithPreviousAuto(): Promise<{
  current: BanDataset | null;
  previous: BanDataset | null;
  meta: SourceMeta;
}> {
  const candidates = buildBanArchiveCandidates();
  let current: BanDataset | null = null;
  let previous: BanDataset | null = null;
  const seenDates = new Set<string>();
  let lastStatus = 0;
  let lastError: string | null = null;

  for (const url of candidates) {
    if (current && previous) break;
    const dl = await downloadWithBackoff(url, {
      timeoutMs: 8000,
      maxRetries: 1,
      expectCsvOrBinary: true,
    });
    lastStatus = dl.status || lastStatus;
    if (!dl.ok) {
      lastError = dl.error ?? `HTTP ${dl.status}`;
      continue;
    }
    const parsed = parseBanCsv(dl.text, {
      sourceUrl: dl.finalUrl,
      sourceKind: 'archive',
      downloadedAt: new Date().toISOString(),
    });
    if (!parsed) continue;
    const normDate = parsed.tradeDate.toUpperCase();
    if (seenDates.has(normDate)) continue;
    seenDates.add(normDate);

    if (!current) current = parsed;
    else previous = parsed;
  }

  if (current) {
    const result = {
      current,
      previous,
      meta: {
        sectionId: 'fo_ban' as const,
        title: 'F&O Ban List',
        provider: 'NSE Clearing Official Archive',
        endpoint: current.sourceUrl,
        reportDate: current.tradeDate,
        fetchedAt: new Date().toISOString(),
        httpStatus: 200,
        status: previous ? ('CONNECTED' as const) : ('PARTIAL' as const),
        note: previous
          ? `${current.tradeDate} (${current.symbols.length}) vs ${previous.tradeDate} (${previous.symbols.length})`
          : `${current.tradeDate} (${current.symbols.length} symbols)`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: current.symbols.length,
      },
    };
    state.ban = result;
    writeDiskCache('fo_ban', result);
    return result;
  }

  if (state.ban?.current) {
    return {
      ...state.ban,
      meta: {
        ...state.ban.meta,
        status: 'STALE',
        httpStatus: lastStatus,
        lastError,
        note: `Cached F&O ban (${state.ban.current.tradeDate}) retained`,
      },
    };
  }

  return {
    current: null,
    previous: null,
    meta: {
      sectionId: 'fo_ban',
      title: 'F&O Ban List',
      provider: 'NSE Clearing Official Archive',
      endpoint: candidates[0] ?? '',
      reportDate: null,
      fetchedAt: null,
      httpStatus: lastStatus,
      status: 'UNAVAILABLE',
      note: 'Unable to fetch F&O ban CSV',
      lastError,
      autoFetchSupported: true,
      recordCount: 0,
    },
  };
}

export async function refreshParticipantReports(): Promise<{
  oi: AutoParticipantReportResponse;
  volume: AutoParticipantReportResponse;
  ban: { current: BanDataset | null; previous: BanDataset | null; meta: SourceMeta };
}> {
  if (inflightRefresh) {
    await inflightRefresh;
    if (state.oi && state.volume && state.ban) {
      return { oi: state.oi, volume: state.volume, ban: state.ban };
    }
  }

  let oiRes!: AutoParticipantReportResponse;
  let volRes!: AutoParticipantReportResponse;
  let banRes!: { current: BanDataset | null; previous: BanDataset | null; meta: SourceMeta };

  inflightRefresh = (async () => {
    const discovery = await discoverNseReportLinks();
    const oiLink = discovery.links.find((l) => l.matchType === 'Participant OI')?.url;
    const volLink = discovery.links.find((l) => l.matchType === 'Participant Volume')?.url;

    const [o, v, b] = await Promise.all([
      fetchParticipantKind('oi', oiLink),
      fetchParticipantKind('volume', volLink),
      fetchBanWithPreviousAuto(),
    ]);
    oiRes = o;
    volRes = v;
    banRes = b;
    state.lastRefreshAt = new Date().toISOString();
  })();

  try {
    await inflightRefresh;
  } finally {
    inflightRefresh = null;
  }

  return { oi: oiRes, volume: volRes, ban: banRes };
}

export async function getParticipantOI(): Promise<AutoParticipantReportResponse> {
  if (state.oi) return state.oi;
  const res = await refreshParticipantReports();
  return res.oi;
}

export async function getParticipantVolume(): Promise<AutoParticipantReportResponse> {
  if (state.volume) return state.volume;
  const res = await refreshParticipantReports();
  return res.volume;
}

export function getParticipantReportStatus() {
  return {
    lastRefreshAt: state.lastRefreshAt,
    schedulerActive: state.schedulerActive,
    schedulerIntervalMinutes: state.schedulerIntervalMinutes,
    participantOI: state.oi?.meta ?? null,
    participantVolume: state.volume?.meta ?? null,
    foBan: state.ban?.meta ?? null,
  };
}

export function ingestParticipantCsvsFromBridge(
  kind: 'oi' | 'volume',
  csvEntries: { csv: string; filename?: string; sourceUrl?: string }[],
): AutoParticipantReportResponse | null {
  const label = kind === 'oi' ? 'Participant OI' : 'Participant Volume';
  const sectionId = kind === 'oi' ? 'participant_oi' : 'participant_vol';
  const now = new Date().toISOString();

  const parsedList: ParticipantDataset[] = [];
  const seenAsOf = new Set<string>();

  for (const item of csvEntries.slice(0, 7)) {
    if (!item?.csv || typeof item.csv !== 'string') continue;
    const parsed = parseParticipantCsv(item.csv, {
      name: label,
      sourceUrl:
        item.sourceUrl ||
        `https://nsearchives.nseindia.com/content/nsccl/${item.filename || 'bridge.csv'}`,
      sourceKind: 'live',
      downloadedAt: now,
    });
    if (!parsed) continue;
    const key = parsed.asOfDate.trim().toUpperCase();
    if (seenAsOf.has(key)) continue;
    seenAsOf.add(key);
    parsedList.push(parsed);
  }

  if (parsedList.length === 0) return null;
  // Sort newest-first by parseable date string
  parsedList.sort((a, b) => Date.parse(b.asOfDate) - Date.parse(a.asOfDate));

  const current = parsedList[0];
  const previous = parsedList[1] ?? null;
  const fiveDay = buildFiveDayParticipantStats(parsedList.slice(0, 5));

  const response: AutoParticipantReportResponse = {
    kind,
    meta: {
      sectionId,
      title: label,
      provider: 'Live Bridge (Local PC / Termux → NSE)',
      endpoint: current.sourceUrl,
      reportDate: current.asOfDate,
      fetchedAt: now,
      httpStatus: 200,
      status: previous ? 'CONNECTED' : 'PARTIAL',
      note: `Bridge push (${fiveDay.historyDates.length}D history: ${current.asOfDate}${previous ? ` vs ${previous.asOfDate}` : ''})`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: current.rows.length,
    },
    reportUrl: current.sourceUrl,
    filename: filenameFromUrl(current.sourceUrl),
    previousReportUrl: previous?.sourceUrl ?? null,
    previousFilename: previous ? filenameFromUrl(previous.sourceUrl) : null,
    reportDate: current.asOfDate,
    previousReportDate: previous?.asOfDate ?? null,
    rowCount: current.rows.length,
    historyDates: fiveDay.historyDates,
    fiveDaySummary: fiveDay.fiveDaySummary,
    participants: normalizeParticipantComparison(current, previous),
    rawCurrent: current,
    rawPrevious: previous,
  };

  if (kind === 'oi') {
    state.oi = response;
    writeDiskCache('participant_oi', response);
  } else {
    state.volume = response;
    writeDiskCache('participant_volume', response);
  }
  state.lastRefreshAt = now;
  recordParticipantBridgePush();
  return response;
}

export function ingestBanCsvsFromBridge(
  csvEntries: { csv: string; filename?: string; sourceUrl?: string }[],
): { current: BanDataset; previous: BanDataset | null; meta: SourceMeta } | null {
  const now = new Date().toISOString();
  const parsedList: BanDataset[] = [];
  const seenDates = new Set<string>();

  for (const item of csvEntries.slice(0, 5)) {
    if (!item?.csv || typeof item.csv !== 'string') continue;
    const parsed = parseBanCsv(item.csv, {
      sourceUrl:
        item.sourceUrl ||
        `https://nsearchives.nseindia.com/content/fo/${item.filename || 'fo_secban.csv'}`,
      sourceKind: 'archive',
      downloadedAt: now,
    });
    if (!parsed) continue;
    const key = parsed.tradeDate.trim().toUpperCase();
    if (seenDates.has(key)) continue;
    seenDates.add(key);
    parsedList.push(parsed);
  }

  if (parsedList.length === 0) return null;
  parsedList.sort((a, b) => Date.parse(b.tradeDate) - Date.parse(a.tradeDate));

  const current = parsedList[0];
  const previous = parsedList[1] ?? null;

  const result = {
    current,
    previous,
    meta: {
      sectionId: 'fo_ban' as const,
      title: 'F&O Ban List',
      provider: 'Live Bridge (Local PC / Termux → NSE)',
      endpoint: current.sourceUrl,
      reportDate: current.tradeDate,
      fetchedAt: now,
      httpStatus: 200,
      status: 'CONNECTED' as const,
      note: previous
        ? `Bridge push: ${current.tradeDate} (${current.symbols.length}) vs ${previous.tradeDate} (${previous.symbols.length})`
        : `Bridge push: ${current.tradeDate} (${current.symbols.length} symbols)`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: current.symbols.length,
    },
  };
  state.ban = result;
  writeDiskCache('fo_ban', result);
  state.lastRefreshAt = now;
  recordParticipantBridgePush();
  return result;
}

export function startParticipantScheduler(intervalMinutes = 30): void {
  if (schedulerHandle) return;
  state.schedulerIntervalMinutes = intervalMinutes;
  state.schedulerActive = true;
  schedulerHandle = setInterval(() => {
    void refreshParticipantReports().catch(() => {
      // Keep last valid cached data cleanly
    });
  }, intervalMinutes * 60 * 1000);
  // Allow Node process to exit cleanly if terminated
  schedulerHandle.unref?.();
}
