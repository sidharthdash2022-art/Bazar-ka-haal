import type {
  IndexOptionSymbol,
  LiveMonitorState,
  OptionChainResponse,
  PremiumMatrixResponse,
  SourceMeta,
} from '../src/types/intel.ts';
import { getRecentWeekdays } from '../src/utils/nseParsers.ts';
import { downloadWithBackoff } from './nseCsvDownloader.ts';
import { formatDateYYYYMMDD } from './nseReportDiscovery.ts';
import { readZipEntries } from './zipReader.ts';
import {
  buildAocOptionChain,
  EXCEL_CORE_INDICES,
  INDEX_OPTION_ORDER,
  parseFoBhavcopyIndexData,
  type RawFoFutureRow,
  type RawFoOptionRow,
} from './optionChainLogic.ts';
import { readDiskCache, writeDiskCache } from './diskCache.ts';
import {
  loadBridgeOptionChain,
  type StoredBridgeOptionChain,
} from './bridgeService.ts';
import {
  fetchLiveNseOptionChain,
  getLiveNseFetcherStatus,
  loadCachedLiveNseOptionChain,
  markActiveOptionSymbol,
} from './nseLiveOptionChainFetcher.ts';

interface CachedFoData {
  tradeDate: string | null;
  endpoint: string;
  fetchedAt: string;
  httpStatus: number;
  rows: RawFoOptionRow[];
  futures: RawFoFutureRow[];
  bySymbol: Map<IndexOptionSymbol, Map<string, RawFoOptionRow[]>>;
  futuresBySymbol: Map<IndexOptionSymbol, RawFoFutureRow[]>;
  meta: SourceMeta;
}

interface LiveSpotQuote {
  price: number;
  change: number | null;
  changePct: number | null;
  fetchedAt: number;
}

export interface ShiftMemory {
  supportLevel: number | null;
  resistanceLevel: number | null;
  spot: number | null;
  tickCount: number;
  lastTickAt: string;
  supportShiftedFrom: number | null;
  resistanceShiftedFrom: number | null;
}

export function buildIstTimeLabel(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function computeShiftState(
  prevMem: ShiftMemory | undefined,
  supportLevel: number | null,
  resistanceLevel: number | null,
  spot: number | null,
  tickTimestamp: string,
): {
  updated: ShiftMemory;
  sShifted: boolean;
  rShifted: boolean;
  spotChange: number | null;
  spotChangePct: number | null;
} {
  const isNewTick = !prevMem || prevMem.lastTickAt !== tickTimestamp;
  const sShifted =
    prevMem?.supportLevel != null &&
    supportLevel != null &&
    prevMem.supportLevel !== supportLevel;
  const rShifted =
    prevMem?.resistanceLevel != null &&
    resistanceLevel != null &&
    prevMem.resistanceLevel !== resistanceLevel;

  const baseSpot =
    isNewTick && prevMem?.spot != null && prevMem.spot > 0
      ? prevMem.spot
      : prevMem?.spot ?? null;
  const spotChange =
    baseSpot != null && spot != null && baseSpot > 0
      ? Number((spot - baseSpot).toFixed(2))
      : null;
  const spotChangePct =
    spotChange != null && baseSpot != null && baseSpot > 0
      ? Number(((spotChange / baseSpot) * 100).toFixed(2))
      : null;

  const updated: ShiftMemory = {
    supportLevel,
    resistanceLevel,
    spot: isNewTick ? spot : prevMem.spot,
    tickCount: isNewTick ? (prevMem?.tickCount ?? 0) + 1 : prevMem.tickCount,
    lastTickAt: tickTimestamp,
    supportShiftedFrom: sShifted
      ? prevMem!.supportLevel
      : prevMem?.supportShiftedFrom ?? null,
    resistanceShiftedFrom: rShifted
      ? prevMem!.resistanceLevel
      : prevMem?.resistanceShiftedFrom ?? null,
  };

  return { updated, sShifted, rShifted, spotChange, spotChangePct };
}

const YAHOO_SPOT_MAP: Partial<Record<IndexOptionSymbol, string>> = {
  NIFTY: '^NSEI',
  BANKNIFTY: '^NSEBANK',
};

const CACHE_TTL_MS = 30 * 60 * 1000;
const SPOT_TTL_MS = 55 * 1000; // Refresh live spot every ~1 minute

let cache: CachedFoData | null = null;
let cacheTimestamp = 0;
const spotCache = new Map<IndexOptionSymbol, LiveSpotQuote>();
const shiftMemory = new Map<string, ShiftMemory>();

function buildFoBhavcopyCandidates(baseDate = new Date(), daysBack = 8): string[] {
  return getRecentWeekdays(baseDate, daysBack).map(
    (d) =>
      `https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_${formatDateYYYYMMDD(d)}_F_0000.csv.zip`,
  );
}

async function fetchLiveSpot(symbol: IndexOptionSymbol, force = false): Promise<LiveSpotQuote | null> {
  const yahooSym = YAHOO_SPOT_MAP[symbol];
  if (!yahooSym) return null;

  const existing = spotCache.get(symbol);
  if (!force && existing && Date.now() - existing.fetchedAt < SPOT_TTL_MS) {
    return existing;
  }

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=2d&interval=1d`;
  const dl = await downloadWithBackoff(url, {
    timeoutMs: 6500,
    maxRetries: 0,
    headers: { Accept: 'application/json' },
  });
  if (!dl.ok) return existing ?? null;

  try {
    const json = JSON.parse(dl.text) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
          };
        }>;
      };
    };
    const meta = json.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return existing ?? null;
    }
    const prev = meta?.chartPreviousClose;
    const change =
      typeof prev === 'number' && prev > 0 ? Number((price - prev).toFixed(2)) : null;
    const changePct =
      change !== null && typeof prev === 'number' && prev > 0
        ? Number(((change / prev) * 100).toFixed(2))
        : null;
    const quote: LiveSpotQuote = { price, change, changePct, fetchedAt: Date.now() };
    spotCache.set(symbol, quote);
    return quote;
  } catch {
    return existing ?? null;
  }
}

export async function loadFoBhavcopyCache(force = false): Promise<CachedFoData | null> {
  if (!force && cache && Date.now() - cacheTimestamp < CACHE_TTL_MS) {
    return cache;
  }

  const candidates = buildFoBhavcopyCandidates();
  let lastStatus = 0;
  let lastError: string | null = null;

  for (const url of candidates) {
    const dl = await downloadWithBackoff(url, {
      timeoutMs: 18000,
      maxRetries: 1,
      expectCsvOrBinary: true,
    });
    lastStatus = dl.status || lastStatus;
    if (!dl.ok || dl.buffer.length < 5000) {
      lastError = dl.error ?? `HTTP ${dl.status}`;
      continue;
    }

    const entries = readZipEntries(dl.buffer);
    const csvEntry = entries.find((e) => e.name.toLowerCase().endsWith('.csv'));
    if (!csvEntry) {
      lastError = 'No CSV entry inside F&O Bhavcopy ZIP';
      continue;
    }

    const parsed = parseFoBhavcopyIndexData(csvEntry.data.toString('utf8'));
    if (parsed.rows.length === 0) {
      lastError = 'Zero index option (IDO) rows found in F&O Bhavcopy';
      continue;
    }

    const bySymbol = new Map<IndexOptionSymbol, Map<string, RawFoOptionRow[]>>();
    for (const r of parsed.rows) {
      let expMap = bySymbol.get(r.symbol);
      if (!expMap) {
        expMap = new Map();
        bySymbol.set(r.symbol, expMap);
      }
      const list = expMap.get(r.expiry) ?? [];
      list.push(r);
      expMap.set(r.expiry, list);
    }

    const futuresBySymbol = new Map<IndexOptionSymbol, RawFoFutureRow[]>();
    for (const f of parsed.futures) {
      const list = futuresBySymbol.get(f.symbol) ?? [];
      list.push(f);
      futuresBySymbol.set(f.symbol, list);
    }
    for (const list of futuresBySymbol.values()) {
      list.sort((a, b) => a.expiry.localeCompare(b.expiry));
    }

    const now = new Date().toISOString();
    cache = {
      tradeDate: parsed.tradeDate,
      endpoint: dl.finalUrl,
      fetchedAt: now,
      httpStatus: 200,
      rows: parsed.rows,
      futures: parsed.futures,
      bySymbol,
      futuresBySymbol,
      meta: {
        sectionId: 'participant_oi',
        title: 'Index Option Chain (AOC)',
        provider: 'NSE Official F&O Bhavcopy (IDO + IDF)',
        endpoint: dl.finalUrl,
        reportDate: parsed.tradeDate,
        fetchedAt: now,
        httpStatus: 200,
        status: 'CONNECTED',
        note: `${parsed.rows.length} index options + ${parsed.futures.length} futures across ${bySymbol.size} indices`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: parsed.rows.length,
      },
    };
    cacheTimestamp = Date.now();
    writeDiskCache('fo_bhavcopy', {
      tradeDate: parsed.tradeDate,
      endpoint: dl.finalUrl,
      fetchedAt: now,
      rows: parsed.rows,
      futures: parsed.futures,
      meta: cache.meta,
    });
    return cache;
  }

  // Fallback to in-memory or persistent disk cache when NSE returns 403
  if (!cache) {
    const saved = readDiskCache<{
      tradeDate: string | null;
      endpoint: string;
      fetchedAt: string;
      rows: RawFoOptionRow[];
      futures: RawFoFutureRow[];
      meta: SourceMeta;
    }>('fo_bhavcopy');
    if (saved?.value?.rows?.length) {
      const bySymbol = new Map<IndexOptionSymbol, Map<string, RawFoOptionRow[]>>();
      for (const r of saved.value.rows) {
        let expMap = bySymbol.get(r.symbol);
        if (!expMap) {
          expMap = new Map();
          bySymbol.set(r.symbol, expMap);
        }
        const list = expMap.get(r.expiry) ?? [];
        list.push(r);
        expMap.set(r.expiry, list);
      }
      const futuresBySymbol = new Map<IndexOptionSymbol, RawFoFutureRow[]>();
      for (const f of saved.value.futures ?? []) {
        const list = futuresBySymbol.get(f.symbol) ?? [];
        list.push(f);
        futuresBySymbol.set(f.symbol, list);
      }
      cache = {
        tradeDate: saved.value.tradeDate,
        endpoint: saved.value.endpoint,
        fetchedAt: saved.value.fetchedAt,
        httpStatus: 200,
        rows: saved.value.rows,
        futures: saved.value.futures ?? [],
        bySymbol,
        futuresBySymbol,
        meta: saved.value.meta,
      };
    }
  }

  if (cache) {
    return {
      ...cache,
      meta: {
        ...cache.meta,
        status: 'STALE',
        httpStatus: lastStatus,
        lastError,
        note: `Cached F&O Bhavcopy (${cache.tradeDate}) retained from disk`,
      },
    };
  }

  return null;
}

export function ingestFoBhavcopyZipFromBridge(
  buffer: Buffer,
  sourceUrl?: string,
): { tradeDate: string | null; options: number; futures: number } | null {
  if (!buffer || buffer.length < 1000) return null;
  const entries = readZipEntries(buffer);
  const csvEntry = entries.find((e) => e.name.toLowerCase().endsWith('.csv'));
  if (!csvEntry) return null;

  const parsed = parseFoBhavcopyIndexData(csvEntry.data.toString('utf8'));
  if (parsed.rows.length === 0) return null;

  const bySymbol = new Map<IndexOptionSymbol, Map<string, RawFoOptionRow[]>>();
  for (const r of parsed.rows) {
    let expMap = bySymbol.get(r.symbol);
    if (!expMap) {
      expMap = new Map();
      bySymbol.set(r.symbol, expMap);
    }
    const list = expMap.get(r.expiry) ?? [];
    list.push(r);
    expMap.set(r.expiry, list);
  }

  const futuresBySymbol = new Map<IndexOptionSymbol, RawFoFutureRow[]>();
  for (const f of parsed.futures) {
    const list = futuresBySymbol.get(f.symbol) ?? [];
    list.push(f);
    futuresBySymbol.set(f.symbol, list);
  }
  for (const list of futuresBySymbol.values()) {
    list.sort((a, b) => a.expiry.localeCompare(b.expiry));
  }

  const now = new Date().toISOString();
  const endpoint =
    sourceUrl || 'https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO.csv.zip';
  cache = {
    tradeDate: parsed.tradeDate,
    endpoint,
    fetchedAt: now,
    httpStatus: 200,
    rows: parsed.rows,
    futures: parsed.futures,
    bySymbol,
    futuresBySymbol,
    meta: {
      sectionId: 'participant_oi',
      title: 'Index Option Chain (AOC)',
      provider: 'Live Bridge (F&O Bhavcopy ZIP)',
      endpoint,
      reportDate: parsed.tradeDate,
      fetchedAt: now,
      httpStatus: 200,
      status: 'CONNECTED',
      note: `Bridge push: ${parsed.rows.length} index options + ${parsed.futures.length} futures`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: parsed.rows.length,
    },
  };
  cacheTimestamp = Date.now();
  writeDiskCache('fo_bhavcopy', {
    tradeDate: parsed.tradeDate,
    endpoint,
    fetchedAt: now,
    rows: parsed.rows,
    futures: parsed.futures,
    meta: cache.meta,
  });
  return {
    tradeDate: parsed.tradeDate,
    options: parsed.rows.length,
    futures: parsed.futures.length,
  };
}

export function normalizeOptionSymbol(raw: unknown): IndexOptionSymbol {
  const s = String(raw ?? 'NIFTY').trim().toUpperCase();
  if (INDEX_OPTION_ORDER.includes(s as IndexOptionSymbol)) {
    return s as IndexOptionSymbol;
  }
  return 'NIFTY';
}

function pickDefaultExpiry(
  availableExpiries: string[],
  expMap: Map<string, RawFoOptionRow[]>,
  tradeDate: string | null,
): string | null {
  const activeExpiries = tradeDate
    ? availableExpiries.filter((exp) => exp > tradeDate)
    : availableExpiries;
  const pool = activeExpiries.length > 0 ? activeExpiries : availableExpiries;
  let bestOi = -1;
  let selected: string | null = null;
  for (const exp of pool) {
    const oiSum = (expMap.get(exp) ?? []).reduce((acc, r) => acc + r.oi, 0);
    if (oiSum > bestOi) {
      bestOi = oiSum;
      selected = exp;
    }
  }
  return selected ?? pool[0] ?? availableExpiries[0] ?? null;
}

function pickNearFuture(
  futuresList: RawFoFutureRow[] | undefined,
  tradeDate: string | null,
): RawFoFutureRow | null {
  if (!futuresList || futuresList.length === 0) return null;
  if (tradeDate) {
    const active = futuresList.filter((f) => f.expiry >= tradeDate);
    if (active.length > 0) return active[0];
  }
  return futuresList[0];
}

function buildEmptyMonitor(): LiveMonitorState {
  return {
    feedMode: 'EOD_BHAVCOPY',
    pollIntervalSec: 60,
    lastTickAt: new Date().toISOString(),
    tickCount: 0,
    liveSpotApplied: false,
    spotChange: null,
    spotChangePct: null,
    shiftBanner: 'Awaiting initial option chain load',
    supportShiftedFrom: null,
    resistanceShiftedFrom: null,
  };
}

function buildLiveSnapshotResponse(
  selectedSymbol: IndexOptionSymbol,
  snapshot: StoredBridgeOptionChain,
  feedMode: 'LIVE_NSE_DIRECT' | 'LIVE_BRIDGE',
  rawExpiry: string | undefined,
  isStaleDiskCache = false,
): OptionChainResponse {
  const expMap = new Map<string, RawFoOptionRow[]>();
  for (const r of snapshot.rows) {
    const list = expMap.get(r.expiry) ?? [];
    list.push(r);
    expMap.set(r.expiry, list);
  }
  const availableExpiries = Array.from(expMap.keys()).sort();
  const selectedExpiry =
    rawExpiry && expMap.has(rawExpiry)
      ? rawExpiry
      : pickDefaultExpiry(availableExpiries, expMap, snapshot.tradeDate);
  const selectedRows = selectedExpiry ? expMap.get(selectedExpiry) ?? [] : [];

  const shiftKey = `${selectedSymbol}_${selectedExpiry ?? ''}`;
  const prevMem = shiftMemory.get(shiftKey);
  const aoc = buildAocOptionChain(selectedRows, snapshot.tradeDate, selectedExpiry ?? '', {
    symbol: selectedSymbol,
    liveSpotOverride: snapshot.spot,
    futuresRow: snapshot.futures,
    prevSupportLevel: prevMem?.supportLevel ?? null,
    prevResistanceLevel: prevMem?.resistanceLevel ?? null,
  });

  const shift = computeShiftState(
    prevMem,
    aoc.verdict.supportLevel,
    aoc.verdict.resistanceLevel,
    aoc.spot,
    snapshot.receivedAt,
  );
  shiftMemory.set(shiftKey, shift.updated);

  const istTime = buildIstTimeLabel(snapshot.receivedAt);
  const modeLabel =
    feedMode === 'LIVE_NSE_DIRECT'
      ? isStaleDiskCache
        ? 'CACHED LIVE NSE'
        : 'LIVE NSE'
      : 'LIVE BRIDGE';

  const shiftBanner = shift.sShifted
    ? `SFB ${prevMem!.supportLevel} → ${aoc.verdict.supportLevel} @${istTime} IST`
    : shift.rShifted
      ? `RFT ${prevMem!.resistanceLevel} → ${aoc.verdict.resistanceLevel} @${istTime} IST`
      : `${modeLabel} · S ${aoc.verdict.supportLevel ?? '—'} (${aoc.verdict.supportState}) · R ${aoc.verdict.resistanceLevel ?? '—'} (${aoc.verdict.resistanceState}) @${istTime} IST`;

  const availableSymbols = INDEX_OPTION_ORDER.map((sym) => {
    const s =
      feedMode === 'LIVE_NSE_DIRECT'
        ? loadCachedLiveNseOptionChain(sym) ?? loadBridgeOptionChain(sym)
        : loadBridgeOptionChain(sym) ?? loadCachedLiveNseOptionChain(sym);
    return s ? { symbol: sym, contractCount: s.rows.length, spot: s.spot } : null;
  }).filter(
    (x): x is { symbol: IndexOptionSymbol; contractCount: number; spot: number | null } =>
      x !== null,
  );

  // Always expose all core indices in the dock so users can switch cleanly
  for (const core of EXCEL_CORE_INDICES) {
    if (!availableSymbols.some((s) => s.symbol === core.symbol)) {
      availableSymbols.push({ symbol: core.symbol, contractCount: 0, spot: null });
    }
  }

  const provider =
    feedMode === 'LIVE_NSE_DIRECT'
      ? isStaleDiskCache
        ? 'NSE Official Option Chain (Last Saved Live Snapshot)'
        : 'NSE Official Option Chain (Direct 1m Live)'
      : 'Live Bridge (Local PC / Termux → NSE)';

  return {
    meta: {
      sectionId: 'participant_oi',
      title: 'Index Option Chain (AOC)',
      provider,
      endpoint: 'https://www.nseindia.com/option-chain',
      reportDate: snapshot.tradeDate,
      fetchedAt: snapshot.receivedAt,
      httpStatus: 200,
      status: isStaleDiskCache ? 'STALE' : 'CONNECTED',
      note: `${selectedSymbol} · ${modeLabel} · Expiry ${selectedExpiry ?? '—'} · ${aoc.strikes.length} strikes · 9 AOC concepts active`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: selectedRows.length,
    },
    availableSymbols:
      availableSymbols.length > 0
        ? availableSymbols
        : [{ symbol: selectedSymbol, contractCount: snapshot.rows.length, spot: snapshot.spot }],
    selectedSymbol,
    availableExpiries,
    selectedExpiry,
    tradeDate: snapshot.tradeDate,
    ...aoc,
    liveMonitor: {
      feedMode,
      pollIntervalSec: 60,
      lastTickAt: snapshot.receivedAt,
      tickCount: shift.updated.tickCount,
      liveSpotApplied: true,
      spotChange: shift.spotChange,
      spotChangePct: shift.spotChangePct,
      shiftBanner,
      supportShiftedFrom: shift.updated.supportShiftedFrom,
      resistanceShiftedFrom: shift.updated.resistanceShiftedFrom,
    },
  };
}

export async function getOptionChainResponse(
  rawSymbol?: string,
  rawExpiry?: string,
  forceRefresh = false,
): Promise<OptionChainResponse> {
  const selectedSymbol = normalizeOptionSymbol(rawSymbol);
  markActiveOptionSymbol(selectedSymbol);

  // 1. Direct Live NSE Option Chain (auto-updates every 60s inside Termux / local PC)
  const directLive = await fetchLiveNseOptionChain(selectedSymbol, forceRefresh);
  if (directLive && directLive.rows.length > 0) {
    return buildLiveSnapshotResponse(selectedSymbol, directLive, 'LIVE_NSE_DIRECT', rawExpiry, false);
  }

  // 2. Live Bridge push (cloud deployment fed by local Python bridge)
  const bridgeData = loadBridgeOptionChain(selectedSymbol);
  if (bridgeData && bridgeData.rows.length > 0) {
    return buildLiveSnapshotResponse(selectedSymbol, bridgeData, 'LIVE_BRIDGE', rawExpiry, false);
  }

  // 3. Last saved direct live snapshot from disk (survives restarts / after-hours)
  const cachedDirect = loadCachedLiveNseOptionChain(selectedSymbol);
  if (cachedDirect && cachedDirect.rows.length > 0) {
    return buildLiveSnapshotResponse(selectedSymbol, cachedDirect, 'LIVE_NSE_DIRECT', rawExpiry, true);
  }

  // 4. Fallback: NSE F&O Bhavcopy ZIP + Yahoo Spot

  const [fo, liveSpot] = await Promise.all([
    loadFoBhavcopyCache(forceRefresh),
    fetchLiveSpot(selectedSymbol, forceRefresh),
  ]);

  if (!fo || fo.bySymbol.size === 0) {
    const emptyExcel = {
      symbol: selectedSymbol,
      displayName: selectedSymbol,
      expiry: null,
      closePrice: null,
      futurePrice: null,
      downProbabilityPct: null,
      upProbabilityPct: null,
      targetPrice: null,
      movementPts: null,
      premiumLevel: null,
      shortCoveringLevel: null,
      supportLevel: null,
      neutralPoint: null,
      resistanceLevel: null,
      writerPivot: null,
      buyerPivot: null,
      lowerZonePct: null,
      lowerZoneLevel: null,
      upperZonePct: null,
      upperZoneLevel: null,
      fairTarget: null,
      overallDirection: 'NEUTRAL' as const,
      strengthRows: [],
    };
    return {
      meta: {
        sectionId: 'participant_oi',
        title: 'Index Option Chain (AOC)',
        provider: 'NSE Official F&O Bhavcopy (IDO + IDF)',
        endpoint: buildFoBhavcopyCandidates()[0] ?? '',
        reportDate: null,
        fetchedAt: null,
        httpStatus: 0,
        status: 'UNAVAILABLE',
        note: 'Official NSE F&O Bhavcopy ZIP could not be downloaded right now.',
        lastError: 'Unavailable',
        autoFetchSupported: true,
        recordCount: 0,
      },
      availableSymbols: [],
      selectedSymbol,
      availableExpiries: [],
      selectedExpiry: null,
      tradeDate: null,
      spot: null,
      futures: null,
      lotSize: 1,
      atmStrike: null,
      maxCallOi: 0,
      maxPutOi: 0,
      maxCallChgOi: 0,
      maxPutChgOi: 0,
      maxCallVol: 0,
      maxPutVol: 0,
      strikes: [],
      verdict: {
        bias: 'RANGEBOUND',
        headline: 'No option chain data loaded',
        confidence: 'LOW',
        shortReasons: ['Retry automatic F&O Bhavcopy fetch to load index option chain.'],
        supportLevel: null,
        supportState: 'STRONG',
        supportNote: '—',
        resistanceLevel: null,
        resistanceState: 'STRONG',
        resistanceNote: '—',
        maxPain: null,
        pcrOi: null,
        pcrChgOi: null,
        pcrVolume: null,
        totalCallOi: 0,
        totalPutOi: 0,
        totalCallChgOi: 0,
        totalPutChgOi: 0,
        totalCallVol: 0,
        totalPutVol: 0,
        tvItmCall: 0,
        tvItmPut: 0,
        ltpChgCall: 0,
        ltpChgPut: 0,
        tvCallPct: 50,
        tvPutPct: 50,
        ltpCallSharePct: 50,
        ltpPutSharePct: 50,
      },
      greeks: {
        ivCall: 0,
        ivPut: 0,
        deltaCall: 0,
        deltaPut: 0,
        vegaCall: 0,
        vegaPut: 0,
        gammaCall: 0,
        gammaPut: 0,
        thetaCall: 0,
        thetaPut: 0,
        netGexCr: 0,
        gexRegime: 'NEUTRAL',
      },
      liveConcepts: [],
      liveMonitor: buildEmptyMonitor(),
      excelScreener: emptyExcel,
      premiumAnalysis: {
        atmStrike: null,
        spot: null,
        dteDays: 0,
        atmStraddle: null,
        expectedMovePct: null,
        upperBreakeven: null,
        lowerBreakeven: null,
        syntheticSpot: null,
        impliedBasis: null,
        callIvAtmPct: null,
        putIvAtmPct: null,
        skew25DeltaProxyPct: null,
        dailyThetaBurnPerStraddle: null,
        extrinsicSharePct: null,
        regimeLabel: 'Unavailable',
        bestFitLogicSummary: [],
        rows: [],
      },
    };
  }

  const availableSymbols = INDEX_OPTION_ORDER.filter((sym) => fo.bySymbol.has(sym)).map((sym) => {
    const expMap = fo.bySymbol.get(sym)!;
    let count = 0;
    let spot: number | null = null;
    for (const rows of expMap.values()) {
      count += rows.length;
      if (spot === null) {
        const found = rows.find((r) => r.underlying > 0);
        if (found) spot = found.underlying;
      }
    }
    return { symbol: sym, contractCount: count, spot };
  });

  const activeSym = fo.bySymbol.has(selectedSymbol)
    ? selectedSymbol
    : availableSymbols[0]?.symbol ?? 'NIFTY';
  const expMap = fo.bySymbol.get(activeSym)!;
  const availableExpiries = Array.from(expMap.keys()).sort();

  const selectedExpiry =
    rawExpiry && expMap.has(rawExpiry)
      ? rawExpiry
      : pickDefaultExpiry(availableExpiries, expMap, fo.tradeDate);

  const selectedRows = selectedExpiry ? expMap.get(selectedExpiry) ?? [] : [];
  const futuresRow = pickNearFuture(fo.futuresBySymbol.get(activeSym), fo.tradeDate);

  const shiftKey = `${activeSym}_${selectedExpiry ?? ''}`;
  const prevMem = shiftMemory.get(shiftKey);

  const aoc = buildAocOptionChain(selectedRows, fo.tradeDate, selectedExpiry ?? '', {
    symbol: activeSym,
    liveSpotOverride: liveSpot?.price ?? null,
    futuresRow,
    prevSupportLevel: prevMem?.supportLevel ?? null,
    prevResistanceLevel: prevMem?.resistanceLevel ?? null,
  });

  const nowIso = new Date().toISOString();
  const shift = computeShiftState(
    prevMem,
    aoc.verdict.supportLevel,
    aoc.verdict.resistanceLevel,
    liveSpot?.price ?? aoc.spot,
    nowIso,
  );
  shiftMemory.set(shiftKey, shift.updated);

  const istTime = buildIstTimeLabel(nowIso);
  const liveStatus = getLiveNseFetcherStatus();
  const fallbackReason = liveStatus.lastError ? ` · Direct NSE: ${liveStatus.lastError}` : '';

  const shiftBanner = shift.sShifted
    ? `SFB ${prevMem!.supportLevel} → ${aoc.verdict.supportLevel} @${istTime} IST`
    : shift.rShifted
      ? `RFT ${prevMem!.resistanceLevel} → ${aoc.verdict.resistanceLevel} @${istTime} IST`
      : aoc.verdict.supportState !== 'STRONG'
        ? `S ${aoc.verdict.supportLevel ?? '—'} ${aoc.verdict.supportState} · R ${aoc.verdict.resistanceLevel ?? '—'} ${aoc.verdict.resistanceState} @${istTime}${fallbackReason}`
        : `S ${aoc.verdict.supportLevel ?? '—'} ↔ R ${aoc.verdict.resistanceLevel ?? '—'} Stable @${istTime}${fallbackReason}`;

  const liveMonitor: LiveMonitorState = {
    feedMode: liveSpot ? 'LIVE_SPOT_WITH_BHAVCOPY' : 'EOD_BHAVCOPY',
    pollIntervalSec: 60,
    lastTickAt: nowIso,
    tickCount: shift.updated.tickCount,
    liveSpotApplied: Boolean(liveSpot),
    spotChange: liveSpot?.change ?? shift.spotChange,
    spotChangePct: liveSpot?.changePct ?? shift.spotChangePct,
    shiftBanner,
    supportShiftedFrom: shift.updated.supportShiftedFrom,
    resistanceShiftedFrom: shift.updated.resistanceShiftedFrom,
  };

  return {
    meta: {
      ...fo.meta,
      recordCount: selectedRows.length,
      note: `${activeSym} · Expiry ${selectedExpiry ?? '—'} · ${aoc.strikes.length} strikes · ${liveSpot ? 'Live Spot + Bhavcopy' : 'Bhavcopy EOD'}${fallbackReason}`,
    },
    availableSymbols,
    selectedSymbol: activeSym,
    availableExpiries,
    selectedExpiry,
    tradeDate: fo.tradeDate,
    ...aoc,
    liveMonitor,
  };
}

/**
 * Computes the 4-index Excel-style PREMIUM ANALYSIS Screener table (Screenshot 1):
 * NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY simultaneously.
 */
export async function getPremiumMatrixResponse(forceRefresh = false): Promise<PremiumMatrixResponse> {
  const nowIso = new Date().toISOString();

  const liveMap = new Map<string, { data: StoredBridgeOptionChain; mode: 'LIVE_NSE_DIRECT' | 'LIVE_BRIDGE' }>();
  let directCount = 0;

  for (const item of EXCEL_CORE_INDICES) {
    const direct = forceRefresh
      ? await fetchLiveNseOptionChain(item.symbol, true)
      : loadCachedLiveNseOptionChain(item.symbol);
    if (direct && direct.rows.length > 0) {
      liveMap.set(item.symbol, { data: direct, mode: 'LIVE_NSE_DIRECT' });
      directCount += 1;
      continue;
    }
    const bridge = loadBridgeOptionChain(item.symbol);
    if (bridge && bridge.rows.length > 0) {
      liveMap.set(item.symbol, { data: bridge, mode: 'LIVE_BRIDGE' });
    }
  }

  const hasLive = liveMap.size > 0;
  const fo =
    liveMap.size < EXCEL_CORE_INDICES.length || !hasLive
      ? await loadFoBhavcopyCache(forceRefresh)
      : null;
  const hasFo = Boolean(fo && fo.bySymbol.size > 0);

  if (!hasLive && !hasFo) {
    return {
      meta: {
        sectionId: 'participant_oi',
        title: 'Premium Analysis Screener',
        provider: 'NSE Official F&O Bhavcopy (IDO + IDF)',
        endpoint: buildFoBhavcopyCandidates()[0] ?? '',
        reportDate: null,
        fetchedAt: null,
        httpStatus: 0,
        status: 'UNAVAILABLE',
        note: 'Official NSE Option Chain / F&O Bhavcopy unavailable. Run locally on Termux or use Live Bridge.',
        lastError: 'Unavailable',
        autoFetchSupported: true,
        recordCount: 0,
      },
      tradeDate: null,
      formulaNote:
        'Direction = Writer Put% > Writer Call% ? BULLISH : BEARISH (16/16 rule match with Excel Screener).',
      indices: [],
      liveMonitor: buildEmptyMonitor(),
    };
  }

  let latestTradeDate: string | null = fo?.tradeDate ?? null;
  let latestReceivedAt: string = fo?.fetchedAt ?? nowIso;

  const eligible = EXCEL_CORE_INDICES.filter(
    (x) => liveMap.has(x.symbol) || fo?.bySymbol.has(x.symbol),
  );

  const indices = await Promise.all(
    eligible.map(async (item) => {
      const liveEntry = liveMap.get(item.symbol);
      if (liveEntry && liveEntry.data.rows.length > 0) {
        const b = liveEntry.data;
        const expMap = new Map<string, RawFoOptionRow[]>();
        for (const r of b.rows) {
          const list = expMap.get(r.expiry) ?? [];
          list.push(r);
          expMap.set(r.expiry, list);
        }
        const expiries = Array.from(expMap.keys()).sort();
        const expiry = pickDefaultExpiry(expiries, expMap, b.tradeDate);
        const rows = expiry ? expMap.get(expiry) ?? [] : [];
        if (!latestTradeDate || b.tradeDate > latestTradeDate) {
          latestTradeDate = b.tradeDate;
        }
        if (b.receivedAt > latestReceivedAt) {
          latestReceivedAt = b.receivedAt;
        }
        const built = buildAocOptionChain(rows, b.tradeDate, expiry ?? '', {
          symbol: item.symbol,
          liveSpotOverride: b.spot,
          futuresRow: b.futures,
        });
        return built.excelScreener;
      }

      const expMap = fo!.bySymbol.get(item.symbol)!;
      const expiries = Array.from(expMap.keys()).sort();
      const expiry = pickDefaultExpiry(expiries, expMap, fo!.tradeDate);
      const rows = expiry ? expMap.get(expiry) ?? [] : [];
      const fut = pickNearFuture(fo!.futuresBySymbol.get(item.symbol), fo!.tradeDate);
      const liveSpot = await fetchLiveSpot(item.symbol, forceRefresh);

      const built = buildAocOptionChain(rows, fo!.tradeDate, expiry ?? '', {
        symbol: item.symbol,
        liveSpotOverride: liveSpot?.price ?? null,
        futuresRow: fut,
      });
      return built.excelScreener;
    }),
  );

  const feedMode: LiveMonitorState['feedMode'] =
    directCount > 0
      ? 'LIVE_NSE_DIRECT'
      : hasLive
        ? 'LIVE_BRIDGE'
        : spotCache.size > 0
          ? 'LIVE_SPOT_WITH_BHAVCOPY'
          : 'EOD_BHAVCOPY';

  return {
    meta: {
      ...(fo?.meta ?? {
        sectionId: 'participant_oi',
        title: 'Premium Analysis Screener (Excel Model)',
        provider:
          directCount > 0
            ? 'NSE Official Option Chain (Direct 1m Live)'
            : 'Live Bridge (Local PC / Termux → NSE)',
        endpoint: 'https://www.nseindia.com/option-chain',
        reportDate: latestTradeDate,
        fetchedAt: latestReceivedAt,
        httpStatus: 200,
        status: 'CONNECTED',
        note: '',
        lastError: null,
        autoFetchSupported: true,
        recordCount: indices.length,
      }),
      title: 'Premium Analysis Screener (Excel Model)',
      provider:
        directCount > 0
          ? directCount === eligible.length
            ? 'NSE Official Option Chain (Direct 1m Live)'
            : 'Direct Live NSE + F&O Bhavcopy'
          : hasLive
            ? liveMap.size === eligible.length
              ? 'Live Bridge (Local PC / Termux → NSE)'
              : 'Live Bridge + NSE F&O Bhavcopy'
            : fo!.meta.provider,
      reportDate: latestTradeDate,
      fetchedAt: hasLive ? latestReceivedAt : fo!.meta.fetchedAt,
      status: hasLive ? 'CONNECTED' : fo!.meta.status,
      httpStatus: hasLive ? 200 : fo!.meta.httpStatus,
      lastError: hasLive ? null : fo!.meta.lastError,
      recordCount: indices.length,
      note: hasLive
        ? `${indices.length} indices · ${directCount > 0 ? `${directCount} live direct NSE` : `${liveMap.size} live via Bridge`} (${latestTradeDate ?? '—'})`
        : `${indices.length} core indices computed from NSE F&O Bhavcopy (${fo!.tradeDate})`,
    },
    tradeDate: latestTradeDate,
    formulaNote:
      'Direction: Writer Put% > Writer Call% → BULLISH, else BEARISH (exact 16/16 rule match). Movement = TGT − Close. Down% + Up% = 100%.',
    indices,
    liveMonitor: {
      feedMode,
      pollIntervalSec: 60,
      lastTickAt: hasLive ? latestReceivedAt : nowIso,
      tickCount: 1,
      liveSpotApplied: hasLive || spotCache.size > 0,
      spotChange: spotCache.get('NIFTY')?.change ?? null,
      spotChangePct: spotCache.get('NIFTY')?.changePct ?? null,
      shiftBanner:
        directCount > 0
          ? `LIVE NSE · ${directCount}/${eligible.length} indices auto-updating every 1m`
          : hasLive
            ? `LIVE BRIDGE · ${liveMap.size}/${eligible.length} indices streaming`
            : `4-index Premium Screener refreshed`,
      supportShiftedFrom: null,
      resistanceShiftedFrom: null,
    },
  };
}
