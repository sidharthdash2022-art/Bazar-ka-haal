import type {
  BanComparisonRow,
  BanDataset,
  CellComparison,
  DiscoveredLink,
  MarketComparisonRow,
  MarketQuoteRow,
  NetPositionRow,
  ParticipantCell,
  ParticipantComparisonRow,
  ParticipantDataset,
  ParticipantGroupFilter,
} from '../types/market.ts';

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'www.nseindia.com',
  'nseindia.com',
  'www.nseindia.in',
  'nseindia.in',
  'www.nse.in',
  'nse.in',
  'nsearchives.nseindia.com',
  'nsearchives.nseindia.in',
  'archives.nseindia.com',
  'archives.nseindia.in',
  'query1.finance.yahoo.com',
]);

export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    return ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function isHtmlPayload(content: string): boolean {
  const sample = content.slice(0, 600).toLowerCase();
  return (
    sample.includes('<html') ||
    sample.includes('<!doctype html') ||
    sample.includes('<head>')
  );
}

function parseNumericValue(raw: string): ParticipantCell {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned === '' || cleaned === '-' || cleaned.toUpperCase() === 'NA') {
    return null;
  }
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : raw.trim();
  }
  return raw.trim();
}

function toFiniteNumber(val: ParticipantCell | undefined): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

export function parseParticipantCsv(
  rawCsv: string,
  meta: {
    name: string;
    sourceUrl?: string;
    sourceKind?: 'live' | 'archive' | 'uploaded';
    downloadedAt?: string;
  },
): ParticipantDataset | null {
  if (!rawCsv || rawCsv.trim().length < 10 || isHtmlPayload(rawCsv)) {
    return null;
  }

  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) return null;

  let headerIdx = lines.findIndex((line) => {
    const lower = line.toLowerCase();
    return (
      lower.includes('client type') &&
      (lower.includes('future index') || lower.includes('total long'))
    );
  });

  let title = meta.name;
  let asOfDate = 'Unknown';

  if (headerIdx === -1) {
    // Fallback for generic CSV uploads without NSE banner
    headerIdx = 0;
  } else if (headerIdx > 0) {
    const rawBanner = lines[0]
      .replace(/,+$/g, '')
      .replace(/^"+|"+$/g, '')
      .trim();
    if (rawBanner.length > 0) {
      title = rawBanner;
      const dateMatch = title.match(/as on\s+([A-Za-z0-9 ,\-/]+)$/i);
      if (dateMatch) {
        asOfDate = dateMatch[1].trim();
      }
    }
  }

  const rawHeaders = parseCsvLine(lines[headerIdx]);
  const columns = rawHeaders
    .map((h) => h.replace(/\s+/g, ' ').trim())
    .filter((h, idx, arr) => h.length > 0 || idx < arr.length - 1);

  // Drop trailing blank header columns
  while (columns.length > 0 && columns[columns.length - 1] === '') {
    columns.pop();
  }

  if (columns.length < 2) return null;

  const rows: Record<string, ParticipantCell>[] = [];
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i]);
    if (values.every((v) => v === '')) continue;

    const row: Record<string, ParticipantCell> = {};
    columns.forEach((col, colIdx) => {
      const rawVal = values[colIdx] ?? '';
      row[col] = colIdx === 0 ? rawVal.trim() : parseNumericValue(rawVal);
    });

    const firstKey = columns[0];
    if (String(row[firstKey] ?? '').trim() !== '') {
      rows.push(row);
    }
  }

  if (rows.length === 0) return null;

  return {
    name: meta.name,
    title,
    asOfDate,
    columns,
    rows,
    sourceUrl: meta.sourceUrl ?? '',
    downloadedAt: meta.downloadedAt ?? new Date().toISOString(),
    sourceKind: meta.sourceKind ?? 'live',
  };
}

export function parseBanCsv(
  rawCsv: string,
  meta?: {
    sourceUrl?: string;
    sourceKind?: 'live' | 'archive' | 'uploaded';
    downloadedAt?: string;
  },
): BanDataset | null {
  if (!rawCsv || rawCsv.trim().length < 8 || isHtmlPayload(rawCsv)) {
    return null;
  }

  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return null;

  let tradeDate = 'Unknown';
  const symbols: string[] = [];

  for (const line of lines) {
    const dateMatch = line.match(
      /trade date\s+([0-9]{1,2}[-/ ][A-Za-z0-9]+[-/ ][0-9]{2,4})/i,
    );
    if (dateMatch) {
      tradeDate = dateMatch[1].trim().replace(/:$/, '');
      continue;
    }

    if (/securities in ban/i.test(line)) {
      continue;
    }

    const cells = parseCsvLine(line);
    if (cells.length >= 2 && /^\d+$/.test(cells[0])) {
      const sym = cells[1].toUpperCase().trim();
      if (sym && /^[A-Z0-9&\-]+$/.test(sym)) {
        symbols.push(sym);
      }
    } else if (cells.length === 1) {
      const sym = cells[0].toUpperCase().trim();
      if (
        sym &&
        /^[A-Z0-9&\-]+$/.test(sym) &&
        !['NIL', 'NONE', 'SYMBOL', 'SECURITY'].includes(sym)
      ) {
        symbols.push(sym);
      }
    }
  }

  const uniqueSymbols = Array.from(new Set(symbols)).sort((a, b) =>
    a.localeCompare(b),
  );

  if (tradeDate === 'Unknown' && uniqueSymbols.length === 0) {
    return null;
  }

  return {
    tradeDate,
    symbols: uniqueSymbols,
    sourceUrl: meta?.sourceUrl ?? '',
    downloadedAt: meta?.downloadedAt ?? new Date().toISOString(),
    sourceKind: meta?.sourceKind ?? 'live',
  };
}

function makeCellComparison(
  current: number | null,
  previous: number | null,
): CellComparison {
  if (current === null || previous === null) {
    return {
      current,
      previous,
      delta: null,
      pctChange: null,
    };
  }
  const delta = current - previous;
  const pctChange = previous !== 0 ? (delta / Math.abs(previous)) * 100 : null;
  return { current, previous, delta, pctChange };
}

export function buildParticipant2DComparison(
  current: ParticipantDataset | null,
  previous: ParticipantDataset | null,
): { columns: string[]; rows: ParticipantComparisonRow[] } {
  const base = current ?? previous;
  if (!base) return { columns: [], rows: [] };

  const clientCol = base.columns[0];
  const metricCols = base.columns.slice(1);

  const curMap = new Map<string, Record<string, ParticipantCell>>();
  const prevMap = new Map<string, Record<string, ParticipantCell>>();

  if (current) {
    const cKey = current.columns[0];
    for (const r of current.rows) {
      const label = String(r[cKey] ?? '').trim();
      if (label) curMap.set(label.toUpperCase(), r);
    }
  }
  if (previous) {
    const pKey = previous.columns[0];
    for (const r of previous.rows) {
      const label = String(r[pKey] ?? '').trim();
      if (label) prevMap.set(label.toUpperCase(), r);
    }
  }

  const orderedLabels: string[] = [];
  const seen = new Set<string>();
  const addLabel = (raw: string) => {
    const norm = raw.toUpperCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      orderedLabels.push(raw);
    }
  };

  if (current) {
    const cKey = current.columns[0];
    current.rows.forEach((r) => addLabel(String(r[cKey] ?? '').trim()));
  }
  if (previous) {
    const pKey = previous.columns[0];
    previous.rows.forEach((r) => addLabel(String(r[pKey] ?? '').trim()));
  }

  const rows: ParticipantComparisonRow[] = orderedLabels.map((label) => {
    const norm = label.toUpperCase();
    const curRow = curMap.get(norm);
    const prevRow = prevMap.get(norm);

    const cells: Record<string, CellComparison> = {};
    for (const col of metricCols) {
      const cVal = curRow ? toFiniteNumber(curRow[col]) : null;
      const pVal = prevRow ? toFiniteNumber(prevRow[col]) : null;
      cells[col] = makeCellComparison(cVal, pVal);
    }

    return {
      clientType: label || clientCol,
      isTotal: norm === 'TOTAL',
      cells,
    };
  });

  return { columns: metricCols, rows };
}

export const NET_INSTRUMENT_PAIRS: {
  key: string;
  label: string;
  longCol: string;
  shortCol: string;
}[] = [
  {
    key: 'fut_idx',
    label: 'Index Futures Net',
    longCol: 'Future Index Long',
    shortCol: 'Future Index Short',
  },
  {
    key: 'fut_stk',
    label: 'Stock Futures Net',
    longCol: 'Future Stock Long',
    shortCol: 'Future Stock Short',
  },
  {
    key: 'opt_idx_call',
    label: 'Index Call Net',
    longCol: 'Option Index Call Long',
    shortCol: 'Option Index Call Short',
  },
  {
    key: 'opt_idx_put',
    label: 'Index Put Net',
    longCol: 'Option Index Put Long',
    shortCol: 'Option Index Put Short',
  },
  {
    key: 'opt_stk_call',
    label: 'Stock Call Net',
    longCol: 'Option Stock Call Long',
    shortCol: 'Option Stock Call Short',
  },
  {
    key: 'opt_stk_put',
    label: 'Stock Put Net',
    longCol: 'Option Stock Put Long',
    shortCol: 'Option Stock Put Short',
  },
  {
    key: 'total',
    label: 'Total Net Contracts',
    longCol: 'Total Long Contracts',
    shortCol: 'Total Short Contracts',
  },
];

export function buildNetPositioning2D(
  comparisonRows: ParticipantComparisonRow[],
): NetPositionRow[] {
  return comparisonRows.map((row) => {
    const instruments: Record<string, CellComparison> = {};
    for (const pair of NET_INSTRUMENT_PAIRS) {
      const l = row.cells[pair.longCol];
      const s = row.cells[pair.shortCol];
      const curNet =
        l?.current !== null && l?.current !== undefined &&
        s?.current !== null && s?.current !== undefined
          ? l.current - s.current
          : null;
      const prevNet =
        l?.previous !== null && l?.previous !== undefined &&
        s?.previous !== null && s?.previous !== undefined
          ? l.previous - s.previous
          : null;
      instruments[pair.key] = makeCellComparison(curNet, prevNet);
    }
    return {
      clientType: row.clientType,
      isTotal: row.isTotal,
      instruments,
    };
  });
}

export function filterParticipantColumns(
  columns: string[],
  group: ParticipantGroupFilter,
): string[] {
  if (group === 'all') return columns;
  return columns.filter((col) => {
    const lower = col.toLowerCase();
    if (group === 'index_futures') return lower.includes('future index');
    if (group === 'stock_futures') return lower.includes('future stock');
    if (group === 'index_options') return lower.includes('option index');
    if (group === 'stock_options') return lower.includes('option stock');
    if (group === 'totals') return lower.includes('total');
    return true;
  });
}

export function buildBan2DComparison(
  current: BanDataset | null,
  previous: BanDataset | null,
): BanComparisonRow[] {
  const curRanks = new Map<string, number>();
  const prevRanks = new Map<string, number>();

  (current?.symbols ?? []).forEach((s, i) => curRanks.set(s.toUpperCase(), i + 1));
  (previous?.symbols ?? []).forEach((s, i) => prevRanks.set(s.toUpperCase(), i + 1));

  const allSymbols = Array.from(
    new Set([...curRanks.keys(), ...prevRanks.keys()]),
  ).sort((a, b) => a.localeCompare(b));

  return allSymbols.map((symbol) => {
    const inCurrent = curRanks.has(symbol);
    const inPrevious = prevRanks.has(symbol);
    const status =
      inCurrent && inPrevious
        ? 'STAYED'
        : inCurrent
          ? 'ADDED'
          : 'REMOVED';
    return {
      symbol,
      status,
      inCurrent,
      inPrevious,
      currentRank: curRanks.get(symbol) ?? null,
      previousRank: prevRanks.get(symbol) ?? null,
    };
  });
}

export function buildMarket2DComparison(
  currentQuotes: MarketQuoteRow[],
  previousQuotes: MarketQuoteRow[],
): MarketComparisonRow[] {
  const prevMap = new Map<string, MarketQuoteRow>();
  for (const q of previousQuotes) {
    prevMap.set(q.symbol, q);
  }

  return currentQuotes.map((cur) => {
    const prev = prevMap.get(cur.symbol);
    const prevRunLtp = prev?.ltp ?? null;
    const runDelta =
      cur.ltp !== null && prevRunLtp !== null ? cur.ltp - prevRunLtp : null;
    const runDeltaPct =
      runDelta !== null && prevRunLtp !== null && prevRunLtp !== 0
        ? (runDelta / prevRunLtp) * 100
        : null;

    return {
      name: cur.name,
      symbol: cur.symbol,
      ltp: cur.ltp,
      previousClose: cur.previousClose,
      dayChange: cur.change,
      dayChangePct: cur.changePct,
      prevRunLtp,
      runDelta,
      runDeltaPct,
      dayHigh: cur.dayHigh,
      dayLow: cur.dayLow,
      status: cur.status,
      history: cur.history,
    };
  });
}

export function classifyDiscoveredLink(
  url: string,
  label: string,
  fileKey = '',
): DiscoveredLink['matchType'] {
  const combined = `${url} ${label} ${fileKey}`.toLowerCase();
  if (combined.includes('fao_participant_oi') || combined.includes('participantwise-oi')) {
    return 'Participant OI';
  }
  if (
    combined.includes('fao_participant_vol') ||
    combined.includes('participantwise-trading-vol')
  ) {
    return 'Participant Volume';
  }
  if (combined.includes('fo_secban') || combined.includes('sec-ban') || combined.includes('ban period')) {
    return 'F&O Ban';
  }
  if (combined.includes('fii_stats') || combined.includes('fii-derivative-stat')) {
    return 'FII Stats';
  }
  return 'Other Match';
}

export function discoverLinksFromHtml(
  pageUrl: string,
  html: string,
): DiscoveredLink[] {
  const found = new Map<string, DiscoveredLink>();
  const keywords = [
    'fao_participant_oi',
    'fao_participant_vol',
    'participant_oi',
    'participant_vol',
    'fo_secban',
    'secban',
    'ban period',
    'fii_stats',
  ];

  const resolveUrl = (href: string): string | null => {
    try {
      const resolved = new URL(href, pageUrl).toString();
      return isAllowedExternalUrl(resolved) ? resolved : null;
    } catch {
      return null;
    }
  };

  const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const innerText = (match[2] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const hrefMatch = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1].trim();
    if (!href || href.toLowerCase().startsWith('javascript:')) continue;

    const combined = `${innerText} ${attrs} ${href}`.toLowerCase();
    if (!keywords.some((k) => combined.includes(k))) continue;

    const fullUrl = resolveUrl(href);
    if (!fullUrl) continue;

    const extMatch = fullUrl.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
    found.set(fullUrl, {
      url: fullUrl,
      label: innerText || href,
      source: 'HTML Anchor',
      section: 'Report Page',
      fileKey: '',
      tradingDate: '',
      fileSize: '',
      matchType: classifyDiscoveredLink(fullUrl, innerText),
      extension: extMatch ? extMatch[1].toUpperCase() : 'LINK',
    });
  }

  const srcRegex =
    /https?:\/\/[^"'\s<>]+(?:fao_participant_oi|fao_participant_vol|fo_secban|fii_stats)[^"'\s<>]*/gi;
  while ((match = srcRegex.exec(html)) !== null) {
    const fullUrl = resolveUrl(match[0]);
    if (!fullUrl || found.has(fullUrl)) continue;
    const extMatch = fullUrl.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
    found.set(fullUrl, {
      url: fullUrl,
      label: 'Discovered from HTML source',
      source: 'HTML Source',
      section: 'Report Page',
      fileKey: '',
      tradingDate: '',
      fileSize: '',
      matchType: classifyDiscoveredLink(fullUrl, ''),
      extension: extMatch ? extMatch[1].toUpperCase() : 'LINK',
    });
  }

  return Array.from(found.values());
}

export function sanitizeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  let text = String(val);
  // Mitigate spreadsheet formula injection on text fields
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function serializeTableToCsv(
  columns: string[],
  rows: (string | number | null | undefined)[][],
): string {
  const headerLine = columns.map((c) => sanitizeCsvCell(c)).join(',');
  const bodyLines = rows.map((r) => r.map((cell) => sanitizeCsvCell(cell)).join(','));
  return [headerLine, ...bodyLines].join('\n');
}

export function formatDateDDMMYYYY(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getUTCFullYear());
  return `${dd}${mm}${yyyy}`;
}

export function getRecentWeekdays(fromDate: Date, count = 7): Date[] {
  const results: Date[] = [];
  const cursor = new Date(fromDate.getTime());
  while (results.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      results.push(new Date(cursor.getTime()));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return results;
}

export function formatNumberIN(
  val: number | null | undefined,
  fractionDigits = 0,
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(val);
}

export function formatSignedIN(
  val: number | null | undefined,
  fractionDigits = 0,
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${formatNumberIN(val, fractionDigits)}`;
}

export function formatCompactIN(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)} K`;
  return formatNumberIN(val, 0);
}

export function formatShortColumnName(col: string): string {
  return col
    .replace('Option Index ', 'Idx Opt ')
    .replace('Option Stock ', 'Stk Opt ')
    .replace('Future Index ', 'Idx Fut ')
    .replace('Future Stock ', 'Stk Fut ')
    .replace('Total Long Contracts', 'Total Long')
    .replace('Total Short Contracts', 'Total Short');
}
