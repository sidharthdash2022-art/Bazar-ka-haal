import type {
  AllIntelResponse,
  CircuitStocksPayload,
  CorporateActionsPayload,
  DealsPayload,
  DisclosuresPayload,
  FiiDiiPayload,
  IntelSectionId,
  MarketBreadthPayload,
  MwplPayload,
  ResultsCalendarPayload,
  SourceMeta,
} from '../src/types/intel.ts';
import { downloadWithBackoff } from './nseCsvDownloader.ts';
import {
  parse52WeekHighLowCsv,
  parseAnnouncementsForDisclosures,
  parseBoardMeetingsTxt,
  parseCmBhavcopyForBreadthAndCircuits,
  parseCombineOiCsv,
  parseCorporateActionsCsv,
  parseDealsCsv,
  parseIndexCloseCsv,
  parseNsdlFpiHtml,
  parsePriceBandsCsv,
} from './nseCsvParser.ts';
import {
  build52WeekCandidates,
  buildCmBhavcopyCandidates,
  buildCombineOiArchiveCandidates,
  buildFiiStatsCandidates,
  buildIndexCloseCandidates,
  buildPrArchiveCandidates,
} from './nseReportDiscovery.ts';
import { fetchBanWithPreviousAuto, getParticipantReportStatus } from './nseParticipantService.ts';
import { readDiskCache, writeDiskCache } from './diskCache.ts';
import { recordArchiveBridgePush } from './bridgeService.ts';
import { parseFiiStatsXls } from './xlsReader.ts';
import { readZipEntries } from './zipReader.ts';

interface BundleCache {
  prDate: string | null;
  prUrl: string;
  prStatus: number;
  prFetchedAt: string | null;
  results: ResultsCalendarPayload | null;
  actions: CorporateActionsPayload | null;
  insider: DisclosuresPayload | null;
  pledges: DisclosuresPayload | null;
}

interface CmCache {
  breadth: MarketBreadthPayload | null;
  circuits: CircuitStocksPayload | null;
}

const cache: {
  fiiDii: FiiDiiPayload | null;
  bulkDeals: DealsPayload | null;
  blockDeals: DealsPayload | null;
  mwpl: MwplPayload | null;
  pr: BundleCache;
  cm: CmCache;
} = {
  fiiDii: readDiskCache<FiiDiiPayload>('intel_fii_dii')?.value ?? null,
  bulkDeals: readDiskCache<DealsPayload>('intel_bulk_deals')?.value ?? null,
  blockDeals: readDiskCache<DealsPayload>('intel_block_deals')?.value ?? null,
  mwpl: readDiskCache<MwplPayload>('intel_mwpl')?.value ?? null,
  pr: readDiskCache<BundleCache>('intel_pr')?.value ?? {
    prDate: null,
    prUrl: '',
    prStatus: 0,
    prFetchedAt: null,
    results: null,
    actions: null,
    insider: null,
    pledges: null,
  },
  cm: readDiskCache<CmCache>('intel_cm')?.value ?? { breadth: null, circuits: null },
};

function makeEmptyMeta(
  sectionId: IntelSectionId,
  title: string,
  provider: string,
  endpoint: string,
  status: SourceMeta['status'],
  note: string,
  httpStatus = 0,
  lastError: string | null = null,
): SourceMeta {
  return {
    sectionId,
    title,
    provider,
    endpoint,
    reportDate: null,
    fetchedAt: null,
    httpStatus,
    status,
    note,
    lastError,
    autoFetchSupported: true,
    recordCount: 0,
  };
}

export async function fetchFiiDii(): Promise<FiiDiiPayload> {
  const nsdlUrl = 'https://www.fpi.nsdl.co.in/web/Reports/Latest.aspx';
  const [nsdlRes, xlsCandidates] = await Promise.all([
    downloadWithBackoff(nsdlUrl, { timeoutMs: 10000, maxRetries: 1 }),
    Promise.resolve(buildFiiStatsCandidates()),
  ]);

  let cashRows: FiiDiiPayload['cashRows'] = [];
  let cashDate: string | null = null;
  let usdInrRate: string | null = null;
  let lastError: string | null = null;

  if (nsdlRes.ok) {
    const parsed = parseNsdlFpiHtml(nsdlRes.text);
    if (parsed) {
      cashRows = parsed.rows;
      cashDate = parsed.reportDate;
      usdInrRate = parsed.usdInrRate;
    } else {
      lastError = 'Could not parse NSDL FPI table';
    }
  } else {
    lastError = nsdlRes.error ?? `HTTP ${nsdlRes.status}`;
  }

  let derivativeRows: FiiDiiPayload['derivativeRows'] = [];
  let derivativeDate: string | null = null;
  let derivUrl = xlsCandidates[0] ?? '';

  for (const url of xlsCandidates) {
    const res = await downloadWithBackoff(url, {
      timeoutMs: 9000,
      maxRetries: 0,
      expectCsvOrBinary: true,
    });
    if (!res.ok) continue;
    const parsed = parseFiiStatsXls(res.buffer);
    if (parsed && parsed.rows.length > 0) {
      derivativeRows = parsed.rows;
      derivativeDate = parsed.reportDate;
      derivUrl = res.finalUrl;
      break;
    }
  }

  if (cashRows.length > 0 || derivativeRows.length > 0) {
    const payload: FiiDiiPayload = {
      meta: {
        sectionId: 'fii_dii',
        title: 'FII / DII Cash & Derivatives',
        provider: 'NSDL FPI Portal + NSE FII Archive',
        endpoint: cashRows.length > 0 ? nsdlUrl : derivUrl,
        reportDate: cashDate ?? derivativeDate,
        fetchedAt: new Date().toISOString(),
        httpStatus: cashRows.length > 0 ? nsdlRes.status : 200,
        status: 'CONNECTED',
        note:
          cashRows.length > 0 && derivativeRows.length > 0
            ? `FII/FPI Cash (₹ Cr) via NSDL + FII Derivatives via NSE XLS. DII Cash requires NSE fiidiiTradeReact API (blocked from cloud IPs).`
            : cashRows.length > 0
              ? 'FII/FPI Cash loaded via NSDL; FII Derivatives XLS unavailable'
              : 'FII Derivatives XLS loaded; NSDL Cash unavailable',
        lastError: null,
        autoFetchSupported: true,
        recordCount: cashRows.length + derivativeRows.length,
      },
      cashRows,
      usdInrRate,
      derivativeDate,
      derivativeRows,
      diiCashAvailable: false,
    };
    cache.fiiDii = payload;
    writeDiskCache('intel_fii_dii', payload);
    return payload;
  }

  if (cache.fiiDii) {
    return {
      ...cache.fiiDii,
      meta: { ...cache.fiiDii.meta, status: 'STALE', lastError },
    };
  }

  return {
    meta: makeEmptyMeta(
      'fii_dii',
      'FII / DII Cash & Derivatives',
      'NSDL FPI Portal + NSE FII Archive',
      nsdlUrl,
      'UNAVAILABLE',
      'Neither NSDL FPI Cash nor NSE FII Derivatives archive responded.',
      nsdlRes.status,
      lastError,
    ),
    cashRows: [],
    usdInrRate: null,
    derivativeDate: null,
    derivativeRows: [],
    diiCashAvailable: false,
  };
}

async function fetchDealsFile(kind: 'bulk' | 'block'): Promise<DealsPayload> {
  const sectionId: IntelSectionId = kind === 'bulk' ? 'bulk_deals' : 'block_deals';
  const title = kind === 'bulk' ? 'Bulk Deals' : 'Block Deals';
  const url = `https://nsearchives.nseindia.com/content/equities/${kind}.csv`;

  const res = await downloadWithBackoff(url, {
    timeoutMs: 9000,
    maxRetries: 1,
    expectCsvOrBinary: true,
  });

  if (res.ok) {
    const parsed = parseDealsCsv(res.text);
    if (parsed) {
      const payload: DealsPayload = {
        meta: {
          sectionId,
          title,
          provider: 'NSE Official Equities Archive',
          endpoint: res.finalUrl,
          reportDate: parsed.reportDate ?? new Date().toISOString().slice(0, 10),
          fetchedAt: new Date().toISOString(),
          httpStatus: res.status,
          status: 'CONNECTED',
          note:
            parsed.rows.length > 0
              ? `${parsed.rows.length} official ${kind} deals loaded`
              : parsed.emptyReason ?? 'No records reported by NSE for this session',
          lastError: null,
          autoFetchSupported: true,
          recordCount: parsed.rows.length,
        },
        rows: parsed.rows,
        emptyReason: parsed.emptyReason,
      };
      if (kind === 'bulk') {
        cache.bulkDeals = payload;
        writeDiskCache('intel_bulk_deals', payload);
      } else {
        cache.blockDeals = payload;
        writeDiskCache('intel_block_deals', payload);
      }
      return payload;
    }
  }

  const prev = kind === 'bulk' ? cache.bulkDeals : cache.blockDeals;
  if (prev) {
    return {
      ...prev,
      meta: {
        ...prev.meta,
        status: 'STALE',
        httpStatus: res.status,
        lastError: res.error ?? 'Refresh failed',
      },
    };
  }

  return {
    meta: makeEmptyMeta(
      sectionId,
      title,
      'NSE Official Equities Archive',
      url,
      'UNAVAILABLE',
      `Unable to download ${kind}.csv from NSE archive`,
      res.status,
      res.error ?? null,
    ),
    rows: [],
  };
}

export async function fetchMwpl(): Promise<MwplPayload> {
  const [banRes, candidates] = await Promise.all([
    fetchBanWithPreviousAuto(),
    Promise.resolve(buildCombineOiArchiveCandidates()),
  ]);
  const banSymbols = new Set((banRes.current?.symbols ?? []).map((s) => s.toUpperCase()));

  let lastStatus = 0;
  let lastError: string | null = null;

  for (const url of candidates) {
    const res = await downloadWithBackoff(url, {
      timeoutMs: 10000,
      maxRetries: 0,
      expectCsvOrBinary: true,
    });
    lastStatus = res.status || lastStatus;
    if (!res.ok) {
      lastError = res.error ?? `HTTP ${res.status}`;
      continue;
    }
    const entries = readZipEntries(res.buffer);
    const csvEntry = entries.find((e) => e.name.toLowerCase().endsWith('.csv'));
    if (!csvEntry) {
      lastError = 'ZIP archive did not contain a CSV entry';
      continue;
    }
    const parsed = parseCombineOiCsv(csvEntry.data.toString('latin1'), banSymbols);
    if (parsed) {
      const payload: MwplPayload = {
        meta: {
          sectionId: 'mwpl',
          title: 'MWPL Utilisation',
          provider: 'NSE Clearing Official Archive (combineoi)',
          endpoint: res.finalUrl,
          reportDate: parsed.reportDate,
          fetchedAt: new Date().toISOString(),
          httpStatus: res.status,
          status: 'CONNECTED',
          note: `${parsed.rows.length} F&O securities · ${parsed.rows.filter((r) => r.inBan).length} in ban`,
          lastError: null,
          autoFetchSupported: true,
          recordCount: parsed.rows.length,
        },
        rows: parsed.rows,
        inBanCount: parsed.rows.filter((r) => r.inBan).length,
        above80Count: parsed.rows.filter((r) => r.utilisationPct >= 80).length,
      };
      cache.mwpl = payload;
      writeDiskCache('intel_mwpl', payload);
      return payload;
    }
  }

  if (cache.mwpl) {
    return {
      ...cache.mwpl,
      meta: { ...cache.mwpl.meta, status: 'STALE', httpStatus: lastStatus, lastError },
    };
  }

  return {
    meta: makeEmptyMeta(
      'mwpl',
      'MWPL Utilisation',
      'NSE Clearing Official Archive (combineoi)',
      candidates[0] ?? '',
      'UNAVAILABLE',
      'Unable to download official combineoi ZIP archive',
      lastStatus,
      lastError,
    ),
    rows: [],
    inBanCount: 0,
    above80Count: 0,
  };
}

async function fetchPrBundle(): Promise<void> {
  const candidates = buildPrArchiveCandidates();
  let lastStatus = 0;
  let lastError: string | null = null;

  for (const url of candidates) {
    const res = await downloadWithBackoff(url, {
      timeoutMs: 14000,
      maxRetries: 0,
      expectCsvOrBinary: true,
    });
    lastStatus = res.status || lastStatus;
    if (!res.ok) {
      lastError = res.error ?? `HTTP ${res.status}`;
      continue;
    }

    const entries = readZipEntries(res.buffer);
    const bmEntry = entries.find((e) => /^bm\d{8}\.txt$/i.test(e.name));
    const bcEntry = entries.find((e) => /^bc\d{8}\.csv$/i.test(e.name));
    const anEntry = entries.find((e) => /^an\d{8}\.txt$/i.test(e.name));

    const dateMatch = url.match(/PR(\d{2})(\d{2})(\d{2})\.zip/i);
    const reportDate = dateMatch
      ? `${dateMatch[1]}-${dateMatch[2]}-20${dateMatch[3]}`
      : 'Latest';
    const now = new Date().toISOString();

    if (bmEntry) {
      const bmRows = parseBoardMeetingsTxt(bmEntry.data.toString('latin1'));
      cache.pr.results = {
        meta: {
          sectionId: 'results_calendar',
          title: 'Corporate Results Calendar',
          provider: 'NSE Official PR Archive (bm.txt)',
          endpoint: res.finalUrl,
          reportDate,
          fetchedAt: now,
          httpStatus: res.status,
          status: 'CONNECTED',
          note: `${bmRows.filter((r) => r.isFinancialResult).length} financial result meetings (${bmRows.length} total board meetings)`,
          lastError: null,
          autoFetchSupported: true,
          recordCount: bmRows.length,
        },
        rows: bmRows,
      };
    }

    if (bcEntry) {
      const bcRows = parseCorporateActionsCsv(bcEntry.data.toString('latin1'));
      cache.pr.actions = {
        meta: {
          sectionId: 'corporate_actions',
          title: 'Dividend, Split & Bonus Actions',
          provider: 'NSE Official PR Archive (bc.csv)',
          endpoint: res.finalUrl,
          reportDate,
          fetchedAt: now,
          httpStatus: res.status,
          status: 'CONNECTED',
          note: `${bcRows.length} upcoming corporate actions (dividends, bonus, splits, rights)`,
          lastError: null,
          autoFetchSupported: true,
          recordCount: bcRows.length,
        },
        rows: bcRows,
      };
    }

    if (anEntry) {
      const { insider, pledges } = parseAnnouncementsForDisclosures(
        anEntry.data.toString('latin1'),
        reportDate,
      );
      cache.pr.insider = {
        meta: {
          sectionId: 'insider_trading',
          title: 'Insider Trading Disclosures (PIT)',
          provider: 'NSE Official Announcements (an.txt)',
          endpoint: res.finalUrl,
          reportDate,
          fetchedAt: now,
          httpStatus: res.status,
          status: insider.length > 0 ? 'PARTIAL' : 'UNAVAILABLE',
          note:
            insider.length > 0
              ? `${insider.length} official Reg 7(2) / PIT / Trading Window filings extracted. Structured qty/price table requires NSE /api/corporates-pit (blocked from cloud IPs).`
              : 'No PIT disclosures found in the latest announcements bundle',
          lastError: 'Structured PIT quantity/price JSON API returns HTTP 403',
          autoFetchSupported: true,
          recordCount: insider.length,
        },
        rows: insider,
      };

      cache.pr.pledges = {
        meta: {
          sectionId: 'share_pledges',
          title: 'Share Pledge & Takeover Disclosures',
          provider: 'NSE Official Announcements (an.txt)',
          endpoint: res.finalUrl,
          reportDate,
          fetchedAt: now,
          httpStatus: res.status,
          status: pledges.length > 0 ? 'PARTIAL' : 'UNAVAILABLE',
          note:
            pledges.length > 0
              ? `${pledges.length} official SAST / Reg 29 / Pledge filings extracted. Numeric promoter pledge % history requires NSE /api/corporate-pledgedata (blocked from cloud IPs).`
              : 'No pledge/SAST disclosures found in the latest announcements bundle',
          lastError: 'Numeric pledge % JSON API returns HTTP 403',
          autoFetchSupported: true,
          recordCount: pledges.length,
        },
        rows: pledges,
      };
    }

    cache.pr.prDate = reportDate;
    cache.pr.prUrl = res.finalUrl;
    cache.pr.prStatus = res.status;
    cache.pr.prFetchedAt = now;
    writeDiskCache('intel_pr', cache.pr);
    return;
  }

  // Fallback if PR archive fails
  if (!cache.pr.results) {
    cache.pr.results = {
      meta: makeEmptyMeta(
        'results_calendar',
        'Corporate Results Calendar',
        'NSE Official PR Archive',
        candidates[0] ?? '',
        'UNAVAILABLE',
        'Unable to download PR ZIP archive',
        lastStatus,
        lastError,
      ),
      rows: [],
    };
  } else {
    cache.pr.results.meta.status = 'STALE';
    cache.pr.results.meta.lastError = lastError;
  }

  if (!cache.pr.actions) {
    cache.pr.actions = {
      meta: makeEmptyMeta(
        'corporate_actions',
        'Dividend, Split & Bonus Actions',
        'NSE Official PR Archive',
        candidates[0] ?? '',
        'UNAVAILABLE',
        'Unable to download PR ZIP archive',
        lastStatus,
        lastError,
      ),
      rows: [],
    };
  } else {
    cache.pr.actions.meta.status = 'STALE';
    cache.pr.actions.meta.lastError = lastError;
  }

  if (!cache.pr.insider) {
    cache.pr.insider = {
      meta: makeEmptyMeta(
        'insider_trading',
        'Insider Trading Disclosures (PIT)',
        'NSE Official Announcements',
        candidates[0] ?? '',
        'UNAVAILABLE',
        'Unable to download PR ZIP archive',
        lastStatus,
        lastError,
      ),
      rows: [],
    };
  }

  if (!cache.pr.pledges) {
    cache.pr.pledges = {
      meta: makeEmptyMeta(
        'share_pledges',
        'Share Pledge & Takeover Disclosures',
        'NSE Official Announcements',
        candidates[0] ?? '',
        'UNAVAILABLE',
        'Unable to download PR ZIP archive',
        lastStatus,
        lastError,
      ),
      rows: [],
    };
  }
}

async function fetchBreadthAndCircuits(): Promise<void> {
  const [secRes, bhavCandidates, wkCandidates, idxCandidates] = await Promise.all([
    downloadWithBackoff('https://nsearchives.nseindia.com/content/equities/sec_list.csv', {
      timeoutMs: 10000,
      maxRetries: 1,
      expectCsvOrBinary: true,
    }),
    Promise.resolve(buildCmBhavcopyCandidates()),
    Promise.resolve(build52WeekCandidates()),
    Promise.resolve(buildIndexCloseCandidates()),
  ]);

  const priceBands = secRes.ok ? parsePriceBandsCsv(secRes.text) : new Map();

  let bhavData: ReturnType<typeof parseCmBhavcopyForBreadthAndCircuits> = null;
  let bhavUrl = bhavCandidates[0] ?? '';
  let bhavStatus = 0;
  let bhavError: string | null = null;

  for (const url of bhavCandidates) {
    const res = await downloadWithBackoff(url, {
      timeoutMs: 12000,
      maxRetries: 0,
      expectCsvOrBinary: true,
    });
    bhavStatus = res.status || bhavStatus;
    if (!res.ok) {
      bhavError = res.error ?? `HTTP ${res.status}`;
      continue;
    }
    const entries = readZipEntries(res.buffer);
    const csvEntry = entries.find((e) => e.name.toLowerCase().endsWith('.csv'));
    if (!csvEntry) continue;
    bhavData = parseCmBhavcopyForBreadthAndCircuits(
      csvEntry.data.toString('latin1'),
      priceBands,
    );
    if (bhavData) {
      bhavUrl = res.finalUrl;
      break;
    }
  }

  let highLow: ReturnType<typeof parse52WeekHighLowCsv> = null;
  for (const url of wkCandidates) {
    const res = await downloadWithBackoff(url, {
      timeoutMs: 10000,
      maxRetries: 0,
      expectCsvOrBinary: true,
    });
    if (!res.ok) continue;
    highLow = parse52WeekHighLowCsv(res.text);
    if (highLow) break;
  }

  let indices: MarketBreadthPayload['indices'] = [];
  for (const url of idxCandidates) {
    const res = await downloadWithBackoff(url, {
      timeoutMs: 9000,
      maxRetries: 0,
      expectCsvOrBinary: true,
    });
    if (!res.ok) continue;
    indices = parseIndexCloseCsv(res.text);
    if (indices.length > 0) break;
  }

  const now = new Date().toISOString();

  if (bhavData) {
    cache.cm.breadth = {
      meta: {
        sectionId: 'market_breadth',
        title: 'NSE Total Market Breadth',
        provider: 'NSE Official CM Bhavcopy + 52W High/Low + Index Close',
        endpoint: bhavUrl,
        reportDate: bhavData.tradeDate,
        fetchedAt: now,
        httpStatus: 200,
        status: 'CONNECTED',
        note: `${bhavData.totalStocks} EQ securities analyzed · Exact 52W High/Low counts loaded. 50/200 DMA counts require 200-day historical Bhavcopy series.`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: bhavData.totalStocks,
      },
      totalStocks: bhavData.totalStocks,
      advances: bhavData.advances,
      declines: bhavData.declines,
      unchanged: bhavData.unchanged,
      adRatio:
        bhavData.declines > 0
          ? Number((bhavData.advances / bhavData.declines).toFixed(2))
          : null,
      totalVolume: bhavData.totalVolume,
      totalTurnoverCr: bhavData.totalTurnoverCr,
      high52wCount: highLow?.highCount ?? null,
      low52wCount: highLow?.lowCount ?? null,
      above50DmaCount: null,
      above200DmaCount: null,
      nifty50Advances: null,
      nifty50Declines: null,
      indices,
      recent52wSample: highLow?.samples ?? [],
    };

    const upperCount = bhavData.circuits.filter((c) => c.circuitType === 'UPPER').length;
    const lowerCount = bhavData.circuits.filter((c) => c.circuitType === 'LOWER').length;

    cache.cm.circuits = {
      meta: {
        sectionId: 'circuit_stocks',
        title: 'Upper & Lower Circuit Stocks',
        provider: 'NSE Official Price Bands (sec_list.csv) × CM Bhavcopy',
        endpoint: bhavUrl,
        reportDate: bhavData.tradeDate,
        fetchedAt: now,
        httpStatus: secRes.ok ? 200 : secRes.status,
        status: priceBands.size > 0 ? 'CONNECTED' : 'UNAVAILABLE',
        note: `${upperCount} upper circuit · ${lowerCount} lower circuit (matched against ${priceBands.size} official band limits)`,
        lastError: secRes.ok ? null : secRes.error ?? 'sec_list.csv failed',
        autoFetchSupported: true,
        recordCount: bhavData.circuits.length,
      },
      upperCount,
      lowerCount,
      rows: bhavData.circuits,
    };
    writeDiskCache('intel_cm', cache.cm);
  } else {
    if (!cache.cm.breadth) {
      cache.cm.breadth = {
        meta: makeEmptyMeta(
          'market_breadth',
          'NSE Total Market Breadth',
          'NSE Official CM Bhavcopy',
          bhavUrl,
          'UNAVAILABLE',
          'Unable to download official CM Bhavcopy ZIP',
          bhavStatus,
          bhavError,
        ),
        totalStocks: 0,
        advances: 0,
        declines: 0,
        unchanged: 0,
        adRatio: null,
        totalVolume: 0,
        totalTurnoverCr: 0,
        high52wCount: null,
        low52wCount: null,
        above50DmaCount: null,
        above200DmaCount: null,
        nifty50Advances: null,
        nifty50Declines: null,
        indices: [],
        recent52wSample: [],
      };
    } else {
      cache.cm.breadth.meta.status = 'STALE';
      cache.cm.breadth.meta.lastError = bhavError;
    }

    if (!cache.cm.circuits) {
      cache.cm.circuits = {
        meta: makeEmptyMeta(
          'circuit_stocks',
          'Upper & Lower Circuit Stocks',
          'NSE Official Price Bands × CM Bhavcopy',
          bhavUrl,
          'UNAVAILABLE',
          'Unable to compute circuits without CM Bhavcopy',
          bhavStatus,
          bhavError,
        ),
        upperCount: 0,
        lowerCount: 0,
        rows: [],
      };
    } else {
      cache.cm.circuits.meta.status = 'STALE';
      cache.cm.circuits.meta.lastError = bhavError;
    }
  }
}

let inflightIntel: Promise<AllIntelResponse> | null = null;

export async function refreshAllIntel(force = false): Promise<AllIntelResponse> {
  if (!force && inflightIntel) return inflightIntel;

  inflightIntel = (async () => {
    await Promise.all([
      fetchFiiDii(),
      fetchDealsFile('bulk'),
      fetchDealsFile('block'),
      fetchMwpl(),
      fetchPrBundle(),
      fetchBreadthAndCircuits(),
    ]);
    return buildAllIntelResponse();
  })();

  try {
    return await inflightIntel;
  } finally {
    inflightIntel = null;
  }
}

export async function refreshIntelSection(
  sectionId: IntelSectionId,
): Promise<unknown> {
  if (sectionId === 'fii_dii') return fetchFiiDii();
  if (sectionId === 'bulk_deals') return fetchDealsFile('bulk');
  if (sectionId === 'block_deals') return fetchDealsFile('block');
  if (sectionId === 'mwpl') return fetchMwpl();
  if (
    sectionId === 'results_calendar' ||
    sectionId === 'corporate_actions' ||
    sectionId === 'insider_trading' ||
    sectionId === 'share_pledges'
  ) {
    await fetchPrBundle();
    if (sectionId === 'results_calendar') return cache.pr.results;
    if (sectionId === 'corporate_actions') return cache.pr.actions;
    if (sectionId === 'insider_trading') return cache.pr.insider;
    return cache.pr.pledges;
  }
  if (sectionId === 'market_breadth' || sectionId === 'circuit_stocks') {
    await fetchBreadthAndCircuits();
    return sectionId === 'market_breadth' ? cache.cm.breadth : cache.cm.circuits;
  }
  return null;
}

export function buildAllIntelResponse(): AllIntelResponse {
  const fiiDii =
    cache.fiiDii ?? {
      meta: makeEmptyMeta('fii_dii', 'FII / DII Cash & Derivatives', 'NSDL + NSE', '', 'UNAVAILABLE', 'Not fetched yet'),
      cashRows: [],
      usdInrRate: null,
      derivativeDate: null,
      derivativeRows: [],
      diiCashAvailable: false,
    };
  const bulkDeals =
    cache.bulkDeals ?? {
      meta: makeEmptyMeta('bulk_deals', 'Bulk Deals', 'NSE Archive', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
    };
  const blockDeals =
    cache.blockDeals ?? {
      meta: makeEmptyMeta('block_deals', 'Block Deals', 'NSE Archive', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
    };
  const mwpl =
    cache.mwpl ?? {
      meta: makeEmptyMeta('mwpl', 'MWPL Utilisation', 'NSE Clearing', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
      inBanCount: 0,
      above80Count: 0,
    };
  const resultsCalendar =
    cache.pr.results ?? {
      meta: makeEmptyMeta('results_calendar', 'Corporate Results Calendar', 'NSE PR Archive', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
    };
  const corporateActions =
    cache.pr.actions ?? {
      meta: makeEmptyMeta('corporate_actions', 'Dividend, Split & Bonus Actions', 'NSE PR Archive', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
    };
  const insiderTrading =
    cache.pr.insider ?? {
      meta: makeEmptyMeta('insider_trading', 'Insider Trading Disclosures (PIT)', 'NSE Announcements', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
    };
  const sharePledges =
    cache.pr.pledges ?? {
      meta: makeEmptyMeta('share_pledges', 'Share Pledge & Takeover Disclosures', 'NSE Announcements', '', 'UNAVAILABLE', 'Not fetched yet'),
      rows: [],
    };
  const marketBreadth =
    cache.cm.breadth ?? {
      meta: makeEmptyMeta('market_breadth', 'NSE Total Market Breadth', 'NSE CM Bhavcopy', '', 'UNAVAILABLE', 'Not fetched yet'),
      totalStocks: 0,
      advances: 0,
      declines: 0,
      unchanged: 0,
      adRatio: null,
      totalVolume: 0,
      totalTurnoverCr: 0,
      high52wCount: null,
      low52wCount: null,
      above50DmaCount: null,
      above200DmaCount: null,
      nifty50Advances: null,
      nifty50Declines: null,
      indices: [],
      recent52wSample: [],
    };
  const circuitStocks =
    cache.cm.circuits ?? {
      meta: makeEmptyMeta('circuit_stocks', 'Upper & Lower Circuit Stocks', 'NSE Price Bands × Bhavcopy', '', 'UNAVAILABLE', 'Not fetched yet'),
      upperCount: 0,
      lowerCount: 0,
      rows: [],
    };

  const diagnostics: SourceMeta[] = [
    fiiDii.meta,
    bulkDeals.meta,
    blockDeals.meta,
    mwpl.meta,
    resultsCalendar.meta,
    corporateActions.meta,
    insiderTrading.meta,
    sharePledges.meta,
    marketBreadth.meta,
    circuitStocks.meta,
  ];

  return {
    generatedAt: new Date().toISOString(),
    fiiDii,
    bulkDeals,
    blockDeals,
    mwpl,
    resultsCalendar,
    corporateActions,
    insiderTrading,
    sharePledges,
    marketBreadth,
    circuitStocks,
    diagnostics,
  };
}

export async function getAllIntel(): Promise<AllIntelResponse> {
  if (cache.fiiDii && cache.bulkDeals && cache.mwpl && cache.cm.breadth) {
    return buildAllIntelResponse();
  }
  return refreshAllIntel();
}

// -------- Live Bridge Archive Ingest Helpers --------

export function ingestDealsCsvFromBridge(
  kind: 'bulk' | 'block',
  csvText: string,
  sourceUrl?: string,
): DealsPayload | null {
  const parsed = parseDealsCsv(csvText);
  if (!parsed) return null;
  const sectionId: IntelSectionId = kind === 'bulk' ? 'bulk_deals' : 'block_deals';
  const title = kind === 'bulk' ? 'Bulk Deals' : 'Block Deals';
  const endpoint =
    sourceUrl || `https://nsearchives.nseindia.com/content/equities/${kind}.csv`;
  const payload: DealsPayload = {
    meta: {
      sectionId,
      title,
      provider: 'Live Bridge (Local PC / Termux → NSE)',
      endpoint,
      reportDate: parsed.reportDate ?? new Date().toISOString().slice(0, 10),
      fetchedAt: new Date().toISOString(),
      httpStatus: 200,
      status: 'CONNECTED',
      note:
        parsed.rows.length > 0
          ? `Bridge push: ${parsed.rows.length} official ${kind} deals loaded`
          : parsed.emptyReason ?? 'No records reported by NSE for this session',
      lastError: null,
      autoFetchSupported: true,
      recordCount: parsed.rows.length,
    },
    rows: parsed.rows,
    emptyReason: parsed.emptyReason,
  };
  if (kind === 'bulk') {
    cache.bulkDeals = payload;
    writeDiskCache('intel_bulk_deals', payload);
  } else {
    cache.blockDeals = payload;
    writeDiskCache('intel_block_deals', payload);
  }
  recordArchiveBridgePush();
  return payload;
}

export function ingestCombineOiZipFromBridge(
  zipBuffer: Buffer,
  sourceUrl?: string,
): MwplPayload | null {
  if (!zipBuffer || zipBuffer.length < 200) return null;
  const entries = readZipEntries(zipBuffer);
  const csvEntry = entries.find((e) => e.name.toLowerCase().endsWith('.csv'));
  if (!csvEntry) return null;

  const banMeta = getParticipantReportStatus().foBan;
  const banCached = readDiskCache<{ current: { symbols?: string[] } | null }>('fo_ban')?.value;
  const banSymbols = new Set(
    (banCached?.current?.symbols ?? []).map((s) => s.toUpperCase()),
  );
  const parsed = parseCombineOiCsv(csvEntry.data.toString('latin1'), banSymbols);
  if (!parsed) return null;

  const endpoint =
    sourceUrl || 'https://nsearchives.nseindia.com/archives/nsccl/mwpl/combineoi.zip';
  const payload: MwplPayload = {
    meta: {
      sectionId: 'mwpl',
      title: 'MWPL Utilisation',
      provider: 'Live Bridge (Local PC / Termux → NSE)',
      endpoint,
      reportDate: parsed.reportDate,
      fetchedAt: new Date().toISOString(),
      httpStatus: 200,
      status: 'CONNECTED',
      note: `Bridge push: ${parsed.rows.length} F&O securities · ${parsed.rows.filter((r) => r.inBan).length} in ban${banMeta?.reportDate ? '' : ' (push fo_ban for ban tags)'}`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: parsed.rows.length,
    },
    rows: parsed.rows,
    inBanCount: parsed.rows.filter((r) => r.inBan).length,
    above80Count: parsed.rows.filter((r) => r.utilisationPct >= 80).length,
  };
  cache.mwpl = payload;
  writeDiskCache('intel_mwpl', payload);
  recordArchiveBridgePush();
  return payload;
}

export function ingestPrZipFromBridge(
  zipBuffer: Buffer,
  filename?: string,
  sourceUrl?: string,
): { sections: string[]; reportDate: string } | null {
  if (!zipBuffer || zipBuffer.length < 500) return null;
  const entries = readZipEntries(zipBuffer);
  const bmEntry = entries.find((e) => /^bm\d{8}\.txt$/i.test(e.name));
  const bcEntry = entries.find((e) => /^bc\d{8}\.csv$/i.test(e.name));
  const anEntry = entries.find((e) => /^an\d{8}\.txt$/i.test(e.name));
  if (!bmEntry && !bcEntry && !anEntry) return null;

  const matchTarget = filename || sourceUrl || bmEntry?.name || bcEntry?.name || '';
  const dateMatch = matchTarget.match(/PR(\d{2})(\d{2})(\d{2})\.zip/i);
  const reportDate = dateMatch
    ? `${dateMatch[1]}-${dateMatch[2]}-20${dateMatch[3]}`
    : new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const endpoint =
    sourceUrl || `https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/${filename || 'PR.zip'}`;
  const sections: string[] = [];

  if (bmEntry) {
    const bmRows = parseBoardMeetingsTxt(bmEntry.data.toString('latin1'));
    cache.pr.results = {
      meta: {
        sectionId: 'results_calendar',
        title: 'Corporate Results Calendar',
        provider: 'Live Bridge (PR Archive bm.txt)',
        endpoint,
        reportDate,
        fetchedAt: now,
        httpStatus: 200,
        status: 'CONNECTED',
        note: `Bridge push: ${bmRows.filter((r) => r.isFinancialResult).length} financial result meetings (${bmRows.length} total)`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: bmRows.length,
      },
      rows: bmRows,
    };
    sections.push('results_calendar');
  }

  if (bcEntry) {
    const bcRows = parseCorporateActionsCsv(bcEntry.data.toString('latin1'));
    cache.pr.actions = {
      meta: {
        sectionId: 'corporate_actions',
        title: 'Dividend, Split & Bonus Actions',
        provider: 'Live Bridge (PR Archive bc.csv)',
        endpoint,
        reportDate,
        fetchedAt: now,
        httpStatus: 200,
        status: 'CONNECTED',
        note: `Bridge push: ${bcRows.length} upcoming corporate actions`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: bcRows.length,
      },
      rows: bcRows,
    };
    sections.push('corporate_actions');
  }

  if (anEntry) {
    const { insider, pledges } = parseAnnouncementsForDisclosures(
      anEntry.data.toString('latin1'),
      reportDate,
    );
    cache.pr.insider = {
      meta: {
        sectionId: 'insider_trading',
        title: 'Insider Trading Disclosures (PIT)',
        provider: 'Live Bridge (PR Archive an.txt)',
        endpoint,
        reportDate,
        fetchedAt: now,
        httpStatus: 200,
        status: insider.length > 0 ? 'CONNECTED' : 'PARTIAL',
        note: `Bridge push: ${insider.length} official Reg 7(2) / PIT / Trading Window filings loaded`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: insider.length,
      },
      rows: insider,
    };
    cache.pr.pledges = {
      meta: {
        sectionId: 'share_pledges',
        title: 'Share Pledge & Takeover Disclosures',
        provider: 'Live Bridge (PR Archive an.txt)',
        endpoint,
        reportDate,
        fetchedAt: now,
        httpStatus: 200,
        status: pledges.length > 0 ? 'CONNECTED' : 'PARTIAL',
        note: `Bridge push: ${pledges.length} official SAST / Reg 29 / Pledge filings loaded`,
        lastError: null,
        autoFetchSupported: true,
        recordCount: pledges.length,
      },
      rows: pledges,
    };
    sections.push('insider_trading', 'share_pledges');
  }

  cache.pr.prDate = reportDate;
  cache.pr.prUrl = endpoint;
  cache.pr.prStatus = 200;
  cache.pr.prFetchedAt = now;
  writeDiskCache('intel_pr', cache.pr);
  recordArchiveBridgePush();
  return { sections, reportDate };
}

export function ingestCmBundleFromBridge(input: {
  cmBhavcopyZip: Buffer;
  secListCsv?: string;
  highLow52wCsv?: string;
  indexCloseCsv?: string;
  sourceUrl?: string;
}): { tradeDate: string | null; totalStocks: number; circuits: number } | null {
  if (!input.cmBhavcopyZip || input.cmBhavcopyZip.length < 1000) return null;
  const entries = readZipEntries(input.cmBhavcopyZip);
  const csvEntry = entries.find((e) => e.name.toLowerCase().endsWith('.csv'));
  if (!csvEntry) return null;

  const priceBands = input.secListCsv ? parsePriceBandsCsv(input.secListCsv) : new Map();
  const bhavData = parseCmBhavcopyForBreadthAndCircuits(
    csvEntry.data.toString('latin1'),
    priceBands,
  );
  if (!bhavData) return null;

  const highLow = input.highLow52wCsv ? parse52WeekHighLowCsv(input.highLow52wCsv) : null;
  const indices = input.indexCloseCsv ? parseIndexCloseCsv(input.indexCloseCsv) : [];
  const now = new Date().toISOString();
  const endpoint =
    input.sourceUrl || 'https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM.csv.zip';

  cache.cm.breadth = {
    meta: {
      sectionId: 'market_breadth',
      title: 'NSE Total Market Breadth',
      provider: 'Live Bridge (CM Bhavcopy + 52W + Indices)',
      endpoint,
      reportDate: bhavData.tradeDate,
      fetchedAt: now,
      httpStatus: 200,
      status: 'CONNECTED',
      note: `Bridge push: ${bhavData.totalStocks} EQ securities analyzed${highLow ? ' · 52W High/Low loaded' : ''}`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: bhavData.totalStocks,
    },
    totalStocks: bhavData.totalStocks,
    advances: bhavData.advances,
    declines: bhavData.declines,
    unchanged: bhavData.unchanged,
    adRatio:
      bhavData.declines > 0
        ? Number((bhavData.advances / bhavData.declines).toFixed(2))
        : null,
    totalVolume: bhavData.totalVolume,
    totalTurnoverCr: bhavData.totalTurnoverCr,
    high52wCount: highLow?.highCount ?? null,
    low52wCount: highLow?.lowCount ?? null,
    above50DmaCount: null,
    above200DmaCount: null,
    nifty50Advances: null,
    nifty50Declines: null,
    indices,
    recent52wSample: highLow?.samples ?? [],
  };

  const upperCount = bhavData.circuits.filter((c) => c.circuitType === 'UPPER').length;
  const lowerCount = bhavData.circuits.filter((c) => c.circuitType === 'LOWER').length;
  cache.cm.circuits = {
    meta: {
      sectionId: 'circuit_stocks',
      title: 'Upper & Lower Circuit Stocks',
      provider: 'Live Bridge (sec_list.csv × CM Bhavcopy)',
      endpoint,
      reportDate: bhavData.tradeDate,
      fetchedAt: now,
      httpStatus: 200,
      status: priceBands.size > 0 ? 'CONNECTED' : 'PARTIAL',
      note:
        priceBands.size > 0
          ? `Bridge push: ${upperCount} upper · ${lowerCount} lower circuit (${priceBands.size} bands)`
          : 'CM Bhavcopy loaded; sec_list.csv price bands missing',
      lastError: null,
      autoFetchSupported: true,
      recordCount: bhavData.circuits.length,
    },
    upperCount,
    lowerCount,
    rows: bhavData.circuits,
  };

  writeDiskCache('intel_cm', cache.cm);
  recordArchiveBridgePush();
  return {
    tradeDate: bhavData.tradeDate,
    totalStocks: bhavData.totalStocks,
    circuits: bhavData.circuits.length,
  };
}

export function ingestFiiStatsXlsFromBridge(
  xlsBuffer: Buffer,
  sourceUrl?: string,
): { reportDate: string | null; rows: number } | null {
  if (!xlsBuffer || xlsBuffer.length < 500) return null;
  const parsed = parseFiiStatsXls(xlsBuffer);
  if (!parsed || parsed.rows.length === 0) return null;

  const existing = cache.fiiDii;
  const now = new Date().toISOString();
  const payload: FiiDiiPayload = {
    meta: {
      sectionId: 'fii_dii',
      title: 'FII / DII Cash & Derivatives',
      provider: 'NSDL FPI Portal + Live Bridge FII XLS',
      endpoint:
        existing?.cashRows?.length
          ? existing.meta.endpoint
          : sourceUrl || 'https://nsearchives.nseindia.com/content/fo/fii_stats.xls',
      reportDate: existing?.meta.reportDate ?? parsed.reportDate,
      fetchedAt: now,
      httpStatus: 200,
      status: 'CONNECTED',
      note: existing?.cashRows?.length
        ? `FII Cash (NSDL) + ${parsed.rows.length} FII Derivatives rows (Bridge XLS ${parsed.reportDate})`
        : `Bridge push: ${parsed.rows.length} FII Derivatives rows (${parsed.reportDate})`,
      lastError: null,
      autoFetchSupported: true,
      recordCount: (existing?.cashRows?.length ?? 0) + parsed.rows.length,
    },
    cashRows: existing?.cashRows ?? [],
    usdInrRate: existing?.usdInrRate ?? null,
    derivativeDate: parsed.reportDate,
    derivativeRows: parsed.rows,
    diiCashAvailable: existing?.diiCashAvailable ?? false,
  };
  cache.fiiDii = payload;
  writeDiskCache('intel_fii_dii', payload);
  recordArchiveBridgePush();
  return { reportDate: parsed.reportDate, rows: parsed.rows.length };
}
