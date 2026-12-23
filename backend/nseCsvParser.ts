import type {
  CircuitStockRow,
  CorporateActionRow,
  DealRow,
  FiiCashFlowRow,
  FilingDisclosureRow,
  HighLowStockRow,
  IndexBreadthRow,
  MwplRow,
  NormalizedParticipantRow,
  ParticipantLegMetric,
  ResultCalendarRow,
} from '../src/types/intel.ts';
import type { ParticipantCell, ParticipantDataset } from '../src/types/market.ts';
import {
  isHtmlPayload,
  parseCsvLine,
  parseParticipantCsv,
} from '../src/utils/nseParsers.ts';

function toNum(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[,₹\s]/g, '').replace(/^\((.*)\)$/, '-$1');
    if (cleaned === '' || cleaned === '-' || cleaned.toUpperCase() === 'NA') {
      return null;
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function buildLeg(
  curRow: Record<string, ParticipantCell> | undefined,
  prevRow: Record<string, ParticipantCell> | undefined,
  longCol: string,
  shortCol: string,
): ParticipantLegMetric {
  const long = curRow ? toNum(curRow[longCol]) : null;
  const short = curRow ? toNum(curRow[shortCol]) : null;
  const net = long !== null && short !== null ? long - short : null;
  const lsRatio =
    long !== null && short !== null && short > 0
      ? Number((long / short).toFixed(2))
      : null;

  const prevLong = prevRow ? toNum(prevRow[longCol]) : null;
  const prevShort = prevRow ? toNum(prevRow[shortCol]) : null;
  const prevNet = prevLong !== null && prevShort !== null ? prevLong - prevShort : null;

  return {
    long,
    short,
    net,
    lsRatio,
    prevLong,
    prevShort,
    prevNet,
    deltaLong: long !== null && prevLong !== null ? long - prevLong : null,
    deltaShort: short !== null && prevShort !== null ? short - prevShort : null,
    deltaNet: net !== null && prevNet !== null ? net - prevNet : null,
  };
}

export function normalizeParticipantComparison(
  current: ParticipantDataset | null,
  previous: ParticipantDataset | null,
): NormalizedParticipantRow[] {
  if (!current && !previous) return [];

  const curMap = new Map<string, Record<string, ParticipantCell>>();
  const prevMap = new Map<string, Record<string, ParticipantCell>>();

  if (current) {
    const key = current.columns[0];
    for (const r of current.rows) {
      curMap.set(String(r[key] ?? '').trim().toUpperCase(), r);
    }
  }
  if (previous) {
    const key = previous.columns[0];
    for (const r of previous.rows) {
      prevMap.set(String(r[key] ?? '').trim().toUpperCase(), r);
    }
  }

  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (label: string) => {
    const norm = label.toUpperCase();
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      ordered.push(label);
    }
  };
  if (current) {
    const key = current.columns[0];
    current.rows.forEach((r) => add(String(r[key] ?? '').trim()));
  }
  if (previous) {
    const key = previous.columns[0];
    previous.rows.forEach((r) => add(String(r[key] ?? '').trim()));
  }

  return ordered.map((clientType) => {
    const norm = clientType.toUpperCase();
    const curRow = curMap.get(norm);
    const prevRow = prevMap.get(norm);
    return {
      clientType,
      isTotal: norm === 'TOTAL',
      indexFutures: buildLeg(curRow, prevRow, 'Future Index Long', 'Future Index Short'),
      stockFutures: buildLeg(curRow, prevRow, 'Future Stock Long', 'Future Stock Short'),
      indexCall: buildLeg(curRow, prevRow, 'Option Index Call Long', 'Option Index Call Short'),
      indexPut: buildLeg(curRow, prevRow, 'Option Index Put Long', 'Option Index Put Short'),
      stockCall: buildLeg(curRow, prevRow, 'Option Stock Call Long', 'Option Stock Call Short'),
      stockPut: buildLeg(curRow, prevRow, 'Option Stock Put Long', 'Option Stock Put Short'),
      total: buildLeg(curRow, prevRow, 'Total Long Contracts', 'Total Short Contracts'),
    };
  });
}

function meanOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((acc, v) => acc + v, 0);
  return Math.round(total / values.length);
}

function buildFiveDayLeg(
  orderedDatasets: ParticipantDataset[],
  normClient: string,
  longCol: string,
  shortCol: string,
): import('../src/types/intel.ts').LegFiveDayStats {
  const dailySeries: import('../src/types/intel.ts').DailyParticipantNetPoint[] = [];
  const longs: number[] = [];
  const shorts: number[] = [];
  const nets: number[] = [];
  const qtys: number[] = [];

  for (const ds of orderedDatasets) {
    const key = ds.columns[0];
    const row = ds.rows.find(
      (r) => String(r[key] ?? '').trim().toUpperCase() === normClient,
    );
    const long = row ? toNum(row[longCol]) : null;
    const short = row ? toNum(row[shortCol]) : null;
    const net = long !== null && short !== null ? long - short : null;
    const qty = long !== null && short !== null ? long + short : null;

    if (long !== null) longs.push(long);
    if (short !== null) shorts.push(short);
    if (net !== null) nets.push(net);
    if (qty !== null) qtys.push(qty);

    dailySeries.push({
      date: ds.asOfDate,
      long,
      short,
      net,
      qty,
    });
  }

  const avgNet = meanOrNull(nets);
  const latestNet =
    dailySeries.length > 0 ? dailySeries[dailySeries.length - 1].net : null;

  return {
    avgLong: meanOrNull(longs),
    avgShort: meanOrNull(shorts),
    avgNet,
    avgQty: meanOrNull(qtys),
    currentVsAvgNet:
      latestNet !== null && avgNet !== null ? latestNet - avgNet : null,
    daysCount: Math.max(longs.length, shorts.length),
    dailySeries,
  };
}

/**
 * Computes 5-day rolling averages (Avg Long, Avg Short, Avg Qty, Avg Net)
 * and chronological daily Net Position series (oldest -> newest).
 */
export function buildFiveDayParticipantStats(
  datasetsNewestFirst: ParticipantDataset[],
): {
  historyDates: string[];
  fiveDaySummary: import('../src/types/intel.ts').ParticipantFiveDaySummary[];
} {
  if (datasetsNewestFirst.length === 0) {
    return { historyDates: [], fiveDaySummary: [] };
  }

  // Deduplicate by asOfDate keeping newest-first slice capped at 5 sessions, then reverse to oldest->newest
  const deduped: ParticipantDataset[] = [];
  const seen = new Set<string>();
  for (const ds of datasetsNewestFirst) {
    const key = ds.asOfDate.trim().toUpperCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(ds);
    if (deduped.length >= 5) break;
  }

  const chronological = [...deduped].reverse();
  const historyDates = chronological.map((d) => d.asOfDate);

  const clientOrder: string[] = [];
  const clientSeen = new Set<string>();
  for (const ds of deduped) {
    const key = ds.columns[0];
    for (const r of ds.rows) {
      const label = String(r[key] ?? '').trim();
      const norm = label.toUpperCase();
      if (norm && !clientSeen.has(norm)) {
        clientSeen.add(norm);
        clientOrder.push(label);
      }
    }
  }

  const fiveDaySummary = clientOrder.map((clientType) => {
    const norm = clientType.toUpperCase();
    return {
      clientType,
      isTotal: norm === 'TOTAL',
      indexFutures: buildFiveDayLeg(chronological, norm, 'Future Index Long', 'Future Index Short'),
      stockFutures: buildFiveDayLeg(chronological, norm, 'Future Stock Long', 'Future Stock Short'),
      indexCall: buildFiveDayLeg(chronological, norm, 'Option Index Call Long', 'Option Index Call Short'),
      indexPut: buildFiveDayLeg(chronological, norm, 'Option Index Put Long', 'Option Index Put Short'),
      stockCall: buildFiveDayLeg(chronological, norm, 'Option Stock Call Long', 'Option Stock Call Short'),
      stockPut: buildFiveDayLeg(chronological, norm, 'Option Stock Put Long', 'Option Stock Put Short'),
      total: buildFiveDayLeg(chronological, norm, 'Total Long Contracts', 'Total Short Contracts'),
    };
  });

  return { historyDates, fiveDaySummary };
}

export { parseParticipantCsv };

export function parseDealsCsv(rawCsv: string): {
  rows: DealRow[];
  reportDate: string | null;
  emptyReason?: string;
} | null {
  if (!rawCsv || isHtmlPayload(rawCsv)) return null;
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const headerIdx = lines.findIndex((l) => l.toLowerCase().includes('symbol') && l.toLowerCase().includes('client'));
  if (headerIdx === -1) return null;

  const rows: DealRow[] = [];
  let reportDate: string | null = null;

  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/no records/i.test(line)) {
      return {
        rows: [],
        reportDate: null,
        emptyReason: 'Official NSE file reports NO RECORDS for the latest session.',
      };
    }
    const cols = parseCsvLine(line);
    if (cols.length < 7) continue;
    const [date, symbol, securityName, clientName, side, qtyStr, priceStr, remarks = ''] = cols;
    if (!symbol) continue;
    const quantity = toNum(qtyStr);
    const price = toNum(priceStr);
    const valueCr =
      quantity !== null && price !== null
        ? Math.round((quantity * price) / 1e5) / 100
        : null;
    if (!reportDate && date) reportDate = date;
    rows.push({
      date,
      symbol,
      securityName,
      clientName,
      side: side.toUpperCase(),
      quantity,
      price,
      valueCr,
      remarks: remarks.trim(),
    });
  }

  return { rows, reportDate };
}

export function parseCombineOiCsv(rawCsv: string, banSymbols: Set<string>): {
  rows: MwplRow[];
  reportDate: string | null;
} | null {
  if (!rawCsv || isHtmlPayload(rawCsv)) return null;
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const rows: MwplRow[] = [];
  let reportDate: string | null = null;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 7) continue;
    const date = cols[0];
    const isin = cols[1];
    const scripName = cols[2];
    const symbol = cols[3].toUpperCase();
    const mwpl = toNum(cols[4]);
    const oi = toNum(cols[5]);
    const futureEqOi = toNum(cols[6]) ?? oi;
    const limitForNextDay = cols[7] ?? '';
    if (!symbol || mwpl === null || mwpl <= 0 || oi === null) continue;
    if (!reportDate && date) reportDate = date;
    const effOi = futureEqOi ?? oi;
    const utilisationPct = Number(((effOi / mwpl) * 100).toFixed(2));
    rows.push({
      date,
      symbol,
      isin,
      scripName,
      mwpl,
      openInterest: oi,
      futureEqOi: futureEqOi ?? oi,
      utilisationPct,
      limitForNextDay,
      inBan:
        banSymbols.has(symbol) || /no fresh positions/i.test(limitForNextDay),
    });
  }

  rows.sort((a, b) => b.utilisationPct - a.utilisationPct);
  return rows.length > 0 ? { rows, reportDate } : null;
}

export function parseBoardMeetingsTxt(rawText: string): ResultCalendarRow[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 5 && !l.startsWith('COMPANY NAME'));

  const rows: ResultCalendarRow[] = [];
  for (const line of lines) {
    // Format: Company Name SYMBOL : DD-MON-YYYY : Purpose Details
    const parts = line.split(' : ');
    if (parts.length < 3) continue;
    const left = parts[0].trim();
    const meetingDate = parts[1].trim();
    const right = parts.slice(2).join(' : ').trim();

    const symMatch = left.match(/^(.+?)\s+([A-Z0-9&\-]+)$/);
    const company = symMatch ? symMatch[1].trim() : left;
    const symbol = symMatch ? symMatch[2].trim() : '';

    // Split purpose & description cleanly
    const isFinancialResult = /financial result|audited|unaudited|quarterly/i.test(right);
    const purpose = right.length > 48 ? right.slice(0, 48).trim() : right;
    rows.push({
      company,
      symbol,
      meetingDate,
      purpose: isFinancialResult ? 'Financial Results' : purpose,
      details: right,
      isFinancialResult,
    });
  }

  // Sort financial results first
  rows.sort((a, b) => Number(b.isFinancialResult) - Number(a.isFinancialResult));
  return rows;
}

export function parseCorporateActionsCsv(rawCsv: string): CorporateActionRow[] {
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const seriesRank = (s: string) =>
    s === 'EQ' ? 3 : s === 'SM' ? 2 : s === 'BE' ? 1 : 0;
  const deduped = new Map<string, CorporateActionRow>();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 10) continue;
    const [series, symbol, company, recordDate, , , exDate, , , purpose] = cols;
    if (!symbol || !purpose) continue;
    const cleanSeries = series.trim().toUpperCase();
    const upperP = purpose.toUpperCase().trim();
    if (cleanSeries !== 'EQ' && cleanSeries !== 'SM' && cleanSeries !== 'BE') {
      if (/INTEREST PAYMENT|REDEMPTION/i.test(upperP)) continue;
    }

    let actionType: CorporateActionRow['actionType'] = 'OTHER';
    if (/DIVIDEND|INT\s*DIV|INTDIV|FIN\s*DIV/i.test(upperP)) actionType = 'DIVIDEND';
    else if (/BONUS/i.test(upperP)) actionType = 'BONUS';
    else if (/SPLIT|FVSPLT|SUB-DIV/i.test(upperP)) actionType = 'SPLIT';
    else if (/RIGHTS/i.test(upperP)) actionType = 'RIGHTS';

    const dedupeKey = `${symbol.trim().toUpperCase()}|${exDate.trim()}|${upperP}`;
    const existing = deduped.get(dedupeKey);
    if (!existing || seriesRank(cleanSeries) > seriesRank(existing.series)) {
      deduped.set(dedupeKey, {
        symbol: symbol.trim(),
        series: cleanSeries,
        company: company.trim(),
        actionType,
        purpose: purpose.trim(),
        recordDate: recordDate.trim(),
        exDate: exDate.trim(),
      });
    }
  }

  const rows = Array.from(deduped.values());

  const order: Record<CorporateActionRow['actionType'], number> = {
    DIVIDEND: 0,
    BONUS: 1,
    SPLIT: 2,
    RIGHTS: 3,
    OTHER: 4,
  };
  rows.sort((a, b) => order[a.actionType] - order[b.actionType]);
  return rows;
}

export function parseAnnouncementsForDisclosures(
  rawText: string,
  reportDate: string,
): {
  insider: FilingDisclosureRow[];
  pledges: FilingDisclosureRow[];
} {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 10 && !l.startsWith('COMPANY NAME'));

  const insider: FilingDisclosureRow[] = [];
  const pledges: FilingDisclosureRow[] = [];

  for (const rawLine of lines) {
    // Strip broken latin1 NBSP chars
    const line = rawLine.replace(/\u00a0|\u00c2/g, ' ').replace(/\s+/g, ' ').trim();
    const parts = line.split(' : ');
    if (parts.length < 2) continue;

    const left = parts[0].trim();
    const symMatch = left.match(/^(.+?)\s+([A-Z0-9&\-]+)$/);
    const company = symMatch ? symMatch[1].trim() : left;
    const symbol = symMatch ? symMatch[2].trim() : '';
    const category = parts[1].trim();
    const summary = parts.slice(2).join(' : ').trim() || category;
    const lower = line.toLowerCase();

    if (
      /regulation 7\(2\)|trading plan|insider trading|prohibition of insider|pit /.test(lower) &&
      !/trading window/i.test(category)
    ) {
      insider.push({ company, symbol, category, summary: summary.slice(0, 260), reportDate });
    } else if (/trading window/i.test(category) && insider.length < 25) {
      insider.push({ company, symbol, category, summary: summary.slice(0, 260), reportDate });
    }

    if (
      /pledge|encumbrance|takeover|sast|regulation 29|regulation 31|substantial acquisition/.test(
        lower,
      )
    ) {
      pledges.push({ company, symbol, category, summary: summary.slice(0, 260), reportDate });
    }
  }

  return { insider: insider.slice(0, 60), pledges: pledges.slice(0, 60) };
}

export function parseNsdlFpiHtml(html: string): {
  reportDate: string | null;
  usdInrRate: string | null;
  rows: FiiCashFlowRow[];
} | null {
  const plain = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const dateMatch = plain.match(/Trends in FPI Investments on\s+([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i);
  const rateMatch = plain.match(/Rs\.\s*([0-9]+\.[0-9]+)/i);
  const rows: FiiCashFlowRow[] = [];

  const patterns: { category: string; route: string; regex: RegExp }[] = [
    {
      category: 'Equity',
      route: 'Stock Exchange',
      regex: /Equity\s+Stock Exchange\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)/i,
    },
    {
      category: 'Equity',
      route: 'Primary Market & Others',
      regex: /Equity[\s\S]{0,120}?Primary market & others\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)/i,
    },
    {
      category: 'Debt - General Limit',
      route: 'Stock Exchange',
      regex: /Debt-General Limit\s+Stock Exchange\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)/i,
    },
    {
      category: 'Debt - VRR',
      route: 'Stock Exchange',
      regex: /Debt-VRR\s+Stock Exchange\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)/i,
    },
    {
      category: 'Debt - FAR',
      route: 'Stock Exchange',
      regex: /Debt-FAR\s+Stock Exchange\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)\s+([0-9,().]+)/i,
    },
  ];

  for (const p of patterns) {
    const m = plain.match(p.regex);
    if (!m) continue;
    const grossBuyCr = toNum(m[1]);
    const grossSellCr = toNum(m[2]);
    const netCr = toNum(m[3]);
    const netUsdMn = toNum(m[4]);
    if (grossBuyCr !== null && grossSellCr !== null && netCr !== null) {
      rows.push({
        category: p.category,
        route: p.route,
        grossBuyCr,
        grossSellCr,
        netCr,
        netUsdMn,
      });
    }
  }

  if (rows.length === 0) return null;
  return {
    reportDate: dateMatch ? dateMatch[1] : null,
    usdInrRate: rateMatch ? `₹${rateMatch[1]}` : null,
    rows,
  };
}

export function parsePriceBandsCsv(rawCsv: string): Map<string, { bandPct: number; name: string }> {
  const map = new Map<string, { bandPct: number; name: string }>();
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 4) continue;
    const [symbol, series, name, bandStr] = cols;
    if (series !== 'EQ' && series !== 'BE' && series !== 'SM' && series !== 'ST') continue;
    const bandPct = toNum(bandStr);
    if (symbol && bandPct !== null && bandPct > 0 && bandPct <= 20) {
      map.set(`${symbol.toUpperCase()}|${series}`, { bandPct, name });
    }
  }
  return map;
}

export function parse52WeekHighLowCsv(rawCsv: string): {
  effectiveDate: string | null;
  highCount: number;
  lowCount: number;
  samples: HighLowStockRow[];
} | null {
  if (!rawCsv || isHtmlPayload(rawCsv)) return null;
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let effectiveDate: string | null = null;
  const parsedRows: HighLowStockRow[] = [];
  let maxDateTs = 0;
  let latestRowDate: string | null = null;

  const parseDmy = (d: string): number => {
    const ts = Date.parse(d.replace(/-/g, ' '));
    return Number.isFinite(ts) ? ts : 0;
  };

  for (const line of lines) {
    const eff = line.match(/Effective for\s+([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i);
    if (eff) {
      effectiveDate = eff[1];
      continue;
    }
    if (line.includes('Disclaimer') || line.includes('Adjusted_52_Week_High')) continue;
    const cols = parseCsvLine(line);
    if (cols.length < 6) continue;
    const [symbol, series, highStr, highDate, lowStr, lowDate] = cols;
    if (!symbol) continue;

    const cleanH = highDate.trim().toUpperCase();
    const cleanL = lowDate.trim().toUpperCase();
    const hTs = cleanH && cleanH !== '-' ? parseDmy(cleanH) : 0;
    const lTs = cleanL && cleanL !== '-' ? parseDmy(cleanL) : 0;
    if (hTs > maxDateTs) {
      maxDateTs = hTs;
      latestRowDate = cleanH;
    }
    if (lTs > maxDateTs) {
      maxDateTs = lTs;
      latestRowDate = cleanL;
    }

    parsedRows.push({
      symbol: symbol.trim(),
      series: series.trim(),
      high52w: toNum(highStr),
      highDate: cleanH,
      low52w: toNum(lowStr),
      lowDate: cleanL,
    });
  }

  let highCount = 0;
  let lowCount = 0;
  const samples: HighLowStockRow[] = [];
  if (latestRowDate) {
    for (const row of parsedRows) {
      const isH = row.highDate === latestRowDate;
      const isL = row.lowDate === latestRowDate;
      if (isH) highCount += 1;
      if (isL) lowCount += 1;
      if ((isH || isL) && samples.length < 40) {
        samples.push(row);
      }
    }
  }

  return { effectiveDate: latestRowDate ?? effectiveDate, highCount, lowCount, samples };
}

export function parseIndexCloseCsv(rawCsv: string): IndexBreadthRow[] {
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const wanted = new Set([
    'Nifty 50',
    'Nifty Bank',
    'Nifty Next 50',
    'Nifty 100',
    'Nifty 500',
    'Nifty Midcap 100',
    'Nifty Smallcap 100',
    'Nifty IT',
    'Nifty Pharma',
    'Nifty FMCG',
    'Nifty Auto',
    'Nifty Metal',
  ]);
  const rows: IndexBreadthRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const c = parseCsvLine(lines[i]);
    if (c.length < 13) continue;
    const name = c[0].trim();
    if (!wanted.has(name) && rows.length >= 12) continue;
    if (!wanted.has(name)) continue;
    rows.push({
      name,
      close: toNum(c[5]),
      pointsChange: toNum(c[6]),
      changePct: toNum(c[7]),
      turnoverCr: toNum(c[9]),
      pe: toNum(c[10]),
      pb: toNum(c[11]),
      divYield: toNum(c[12]),
    });
  }
  return rows;
}

export function parseCmBhavcopyForBreadthAndCircuits(
  rawCsv: string,
  priceBands: Map<string, { bandPct: number; name: string }>,
): {
  tradeDate: string | null;
  advances: number;
  declines: number;
  unchanged: number;
  totalStocks: number;
  totalVolume: number;
  totalTurnoverCr: number;
  circuits: CircuitStockRow[];
} | null {
  if (!rawCsv || isHtmlPayload(rawCsv)) return null;
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const headers = parseCsvLine(lines[0]);
  const idx = (name: string) => headers.findIndex((h) => h === name);

  const iDate = idx('TradDt');
  const iSym = idx('TckrSymb');
  const iSeries = idx('SctySrs');
  const iName = idx('FinInstrmNm');
  const iHigh = idx('HghPric');
  const iLow = idx('LwPric');
  const iClose = idx('ClsPric');
  const iPrev = idx('PrvsClsgPric');
  const iVol = idx('TtlTradgVol');
  const iVal = idx('TtlTrfVal');

  if (iSym < 0 || iClose < 0 || iPrev < 0) return null;

  let tradeDate: string | null = null;
  let advances = 0;
  let declines = 0;
  let unchanged = 0;
  let totalVolume = 0;
  let totalVal = 0;
  const circuits: CircuitStockRow[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const c = parseCsvLine(lines[i]);
    if (c.length < 20) continue;
    const series = c[iSeries] ?? '';
    if (series !== 'EQ' && series !== 'BE' && series !== 'SM' && series !== 'ST') {
      continue;
    }
    const sym = c[iSym]?.toUpperCase();
    const close = toNum(c[iClose]);
    const prev = toNum(c[iPrev]);
    const high = toNum(c[iHigh]) ?? close;
    const low = toNum(c[iLow]) ?? close;
    const vol = toNum(c[iVol]) ?? 0;
    const val = toNum(c[iVal]) ?? 0;
    if (!sym || close === null || prev === null || prev <= 0) continue;

    if (!tradeDate && iDate >= 0 && c[iDate]) tradeDate = c[iDate];
    if (series === 'EQ') {
      if (close > prev) advances += 1;
      else if (close < prev) declines += 1;
      else unchanged += 1;
      totalVolume += vol;
      totalVal += val;
    }

    const bandInfo = priceBands.get(`${sym}|${series}`);
    if (bandInfo && vol > 0) {
      const band = bandInfo.bandPct;
      const upperTarget = prev * (1 + band / 100);
      const lowerTarget = prev * (1 - band / 100);
      const pctChg = ((close - prev) / prev) * 100;
      const upperLocked = Math.abs(close - upperTarget) / prev <= 0.0025;
      const lowerLocked = Math.abs(close - lowerTarget) / prev <= 0.0025;
      const upperTouched =
        !upperLocked && high !== null && Math.abs(high - upperTarget) / prev <= 0.0025;
      const lowerTouched =
        !lowerLocked && low !== null && Math.abs(low - lowerTarget) / prev <= 0.0025;

      if (upperLocked || upperTouched) {
        circuits.push({
          symbol: sym,
          series,
          securityName: bandInfo.name || c[iName] || sym,
          bandPct: band,
          prevClose: prev,
          ltp: close,
          dayHigh: high ?? close,
          dayLow: low ?? close,
          changePct: Number(pctChg.toFixed(2)),
          circuitPrice: Number(upperTarget.toFixed(2)),
          circuitType: 'UPPER',
          volume: vol,
          status: upperLocked ? 'LOCKED' : 'TOUCHED',
        });
      } else if (lowerLocked || lowerTouched) {
        circuits.push({
          symbol: sym,
          series,
          securityName: bandInfo.name || c[iName] || sym,
          bandPct: band,
          prevClose: prev,
          ltp: close,
          dayHigh: high ?? close,
          dayLow: low ?? close,
          changePct: Number(pctChg.toFixed(2)),
          circuitPrice: Number(lowerTarget.toFixed(2)),
          circuitType: 'LOWER',
          volume: vol,
          status: lowerLocked ? 'LOCKED' : 'TOUCHED',
        });
      }
    }
  }

  circuits.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'LOCKED' ? -1 : 1;
    return Math.abs(b.changePct) - Math.abs(a.changePct);
  });

  return {
    tradeDate,
    advances,
    declines,
    unchanged,
    totalStocks: advances + declines + unchanged,
    totalVolume,
    totalTurnoverCr: Number((totalVal / 1e7).toFixed(2)),
    circuits: circuits.slice(0, 120),
  };
}
