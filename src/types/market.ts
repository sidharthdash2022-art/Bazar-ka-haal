export type ConnectionStatus =
  | 'CONNECTED'
  | 'PARTIAL'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'FAILED';

export type NavTab =
  | 'overview'
  | 'market'
  | 'oi'
  | 'volume'
  | 'option_chain'
  | 'premium_analysis'
  | 'ban'
  | 'fii_dii'
  | 'deals'
  | 'mwpl'
  | 'corporate'
  | 'disclosures'
  | 'breadth'
  | 'links'
  | 'diagnostics';

export type ViewMode = 'matrix' | 'current' | 'previous' | 'delta';

export type CompareTarget = 'official_prev' | 'previous_scan';

export type ParticipantGroupFilter =
  | 'all'
  | 'index_futures'
  | 'stock_futures'
  | 'index_options'
  | 'stock_options'
  | 'totals';

export interface StatusEntry {
  key: string;
  name: string;
  status: ConnectionStatus;
  detail: string;
  sourceUrl?: string;
}

export interface DiscoveredLink {
  url: string;
  label: string;
  source: 'HTML Anchor' | 'HTML Source' | 'NSE FO API';
  section: string;
  fileKey: string;
  tradingDate: string;
  fileSize: string;
  matchType:
    | 'Participant OI'
    | 'Participant Volume'
    | 'F&O Ban'
    | 'FII Stats'
    | 'Other Match';
  extension: string;
}

export interface MarketHistoryDay {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

export interface MarketQuoteRow {
  name: string;
  symbol: string;
  ltp: number | null;
  previousClose: number | null;
  change: number | null;
  changePct: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  currency: string;
  marketTime: string;
  status: string;
  history: MarketHistoryDay[];
}

export type ParticipantCell = string | number | null;

export interface ParticipantDataset {
  name: string;
  title: string;
  asOfDate: string;
  columns: string[];
  rows: Record<string, ParticipantCell>[];
  sourceUrl: string;
  downloadedAt: string;
  sourceKind: 'live' | 'archive' | 'uploaded';
}

export interface BanDataset {
  tradeDate: string;
  symbols: string[];
  sourceUrl: string;
  downloadedAt: string;
  sourceKind: 'live' | 'archive' | 'uploaded';
}

export interface DiagnosticLogEntry {
  step: string;
  level: 'info' | 'ok' | 'warn' | 'error';
  message: string;
  timestamp: string;
}

export interface ScanSnapshot {
  id: string;
  runNumber: number;
  timestamp: string;
  nsePageUrl: string | null;
  nseApiCurrentDate: string | null;
  nseApiPreviousDate: string | null;
  statuses: StatusEntry[];
  discoveredLinks: DiscoveredLink[];
  marketData: MarketQuoteRow[];
  participantOI: ParticipantDataset | null;
  previousParticipantOI: ParticipantDataset | null;
  participantVolume: ParticipantDataset | null;
  previousParticipantVolume: ParticipantDataset | null;
  foBan: BanDataset | null;
  previousFoBan: BanDataset | null;
  logs: DiagnosticLogEntry[];
}

export interface CellComparison {
  current: number | null;
  previous: number | null;
  delta: number | null;
  pctChange: number | null;
}

export interface ParticipantComparisonRow {
  clientType: string;
  isTotal: boolean;
  cells: Record<string, CellComparison>;
}

export interface NetPositionRow {
  clientType: string;
  isTotal: boolean;
  instruments: Record<string, CellComparison>;
}

export type BanStatusChange = 'STAYED' | 'ADDED' | 'REMOVED';

export interface BanComparisonRow {
  symbol: string;
  status: BanStatusChange;
  inCurrent: boolean;
  inPrevious: boolean;
  currentRank: number | null;
  previousRank: number | null;
}

export interface MarketComparisonRow {
  name: string;
  symbol: string;
  ltp: number | null;
  previousClose: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  prevRunLtp: number | null;
  runDelta: number | null;
  runDeltaPct: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  status: string;
  history: MarketHistoryDay[];
}
