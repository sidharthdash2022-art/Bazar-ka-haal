export type SectionHealth = 'CONNECTED' | 'PARTIAL' | 'STALE' | 'UNAVAILABLE';

export type IntelSectionId =
  | 'fii_dii'
  | 'bulk_deals'
  | 'block_deals'
  | 'mwpl'
  | 'results_calendar'
  | 'corporate_actions'
  | 'insider_trading'
  | 'share_pledges'
  | 'market_breadth'
  | 'circuit_stocks';

export interface SourceMeta {
  sectionId: IntelSectionId | 'participant_oi' | 'participant_vol' | 'fo_ban';
  title: string;
  provider: string;
  endpoint: string;
  reportDate: string | null;
  fetchedAt: string | null;
  httpStatus: number;
  status: SectionHealth;
  note: string;
  lastError: string | null;
  autoFetchSupported: boolean;
  recordCount: number;
}

export interface FiiCashFlowRow {
  category: string;
  route: string;
  grossBuyCr: number;
  grossSellCr: number;
  netCr: number;
  netUsdMn: number | null;
}

export interface FiiDerivativeRow {
  category: string;
  buyContracts: number | null;
  buyAmountCr: number | null;
  sellContracts: number | null;
  sellAmountCr: number | null;
  oiContracts: number | null;
  oiAmountCr: number | null;
  netAmountCr: number | null;
}

export interface FiiDiiPayload {
  meta: SourceMeta;
  cashRows: FiiCashFlowRow[];
  usdInrRate: string | null;
  derivativeDate: string | null;
  derivativeRows: FiiDerivativeRow[];
  diiCashAvailable: boolean;
}

export interface DealRow {
  date: string;
  symbol: string;
  securityName: string;
  clientName: string;
  side: 'BUY' | 'SELL' | string;
  quantity: number | null;
  price: number | null;
  valueCr: number | null;
  remarks: string;
}

export interface DealsPayload {
  meta: SourceMeta;
  rows: DealRow[];
  emptyReason?: string;
}

export interface MwplRow {
  date: string;
  symbol: string;
  isin: string;
  scripName: string;
  mwpl: number;
  openInterest: number;
  futureEqOi: number;
  utilisationPct: number;
  limitForNextDay: string;
  inBan: boolean;
}

export interface MwplPayload {
  meta: SourceMeta;
  rows: MwplRow[];
  inBanCount: number;
  above80Count: number;
}

export interface ResultCalendarRow {
  company: string;
  symbol: string;
  meetingDate: string;
  purpose: string;
  details: string;
  isFinancialResult: boolean;
}

export interface ResultsCalendarPayload {
  meta: SourceMeta;
  rows: ResultCalendarRow[];
}

export interface CorporateActionRow {
  symbol: string;
  series: string;
  company: string;
  actionType: 'DIVIDEND' | 'BONUS' | 'SPLIT' | 'RIGHTS' | 'OTHER';
  purpose: string;
  recordDate: string;
  exDate: string;
}

export interface CorporateActionsPayload {
  meta: SourceMeta;
  rows: CorporateActionRow[];
}

export interface FilingDisclosureRow {
  company: string;
  symbol: string;
  category: string;
  summary: string;
  reportDate: string;
}

export interface DisclosuresPayload {
  meta: SourceMeta;
  rows: FilingDisclosureRow[];
}

export interface IndexBreadthRow {
  name: string;
  close: number | null;
  pointsChange: number | null;
  changePct: number | null;
  turnoverCr: number | null;
  pe: number | null;
  pb: number | null;
  divYield: number | null;
}

export interface HighLowStockRow {
  symbol: string;
  series: string;
  high52w: number | null;
  highDate: string;
  low52w: number | null;
  lowDate: string;
}

export interface MarketBreadthPayload {
  meta: SourceMeta;
  totalStocks: number;
  advances: number;
  declines: number;
  unchanged: number;
  adRatio: number | null;
  totalVolume: number;
  totalTurnoverCr: number;
  high52wCount: number | null;
  low52wCount: number | null;
  above50DmaCount: number | null;
  above200DmaCount: number | null;
  nifty50Advances: number | null;
  nifty50Declines: number | null;
  indices: IndexBreadthRow[];
  recent52wSample: HighLowStockRow[];
}

export interface CircuitStockRow {
  symbol: string;
  series: string;
  securityName: string;
  bandPct: number;
  prevClose: number;
  ltp: number;
  dayHigh: number;
  dayLow: number;
  changePct: number;
  circuitPrice: number;
  circuitType: 'UPPER' | 'LOWER';
  volume: number;
  status: 'LOCKED' | 'TOUCHED';
}

export interface CircuitStocksPayload {
  meta: SourceMeta;
  upperCount: number;
  lowerCount: number;
  rows: CircuitStockRow[];
}

export interface AllIntelResponse {
  generatedAt: string;
  fiiDii: FiiDiiPayload;
  bulkDeals: DealsPayload;
  blockDeals: DealsPayload;
  mwpl: MwplPayload;
  resultsCalendar: ResultsCalendarPayload;
  corporateActions: CorporateActionsPayload;
  insiderTrading: DisclosuresPayload;
  sharePledges: DisclosuresPayload;
  marketBreadth: MarketBreadthPayload;
  circuitStocks: CircuitStocksPayload;
  diagnostics: SourceMeta[];
}

export interface ParticipantLegMetric {
  long: number | null;
  short: number | null;
  net: number | null;
  lsRatio: number | null;
  prevLong: number | null;
  prevShort: number | null;
  prevNet: number | null;
  deltaLong: number | null;
  deltaShort: number | null;
  deltaNet: number | null;
}

export interface NormalizedParticipantRow {
  clientType: string;
  isTotal: boolean;
  indexFutures: ParticipantLegMetric;
  stockFutures: ParticipantLegMetric;
  indexCall: ParticipantLegMetric;
  indexPut: ParticipantLegMetric;
  stockCall: ParticipantLegMetric;
  stockPut: ParticipantLegMetric;
  total: ParticipantLegMetric;
}

export interface DailyParticipantNetPoint {
  date: string;
  long: number | null;
  short: number | null;
  net: number | null;
  qty: number | null;
}

export interface LegFiveDayStats {
  avgLong: number | null;
  avgShort: number | null;
  avgNet: number | null;
  avgQty: number | null;
  currentVsAvgNet: number | null;
  daysCount: number;
  dailySeries: DailyParticipantNetPoint[];
}

export interface ParticipantFiveDaySummary {
  clientType: string;
  isTotal: boolean;
  indexFutures: LegFiveDayStats;
  stockFutures: LegFiveDayStats;
  indexCall: LegFiveDayStats;
  indexPut: LegFiveDayStats;
  stockCall: LegFiveDayStats;
  stockPut: LegFiveDayStats;
  total: LegFiveDayStats;
}

export interface AutoParticipantReportResponse {
  kind: 'oi' | 'volume';
  meta: SourceMeta;
  reportUrl: string;
  filename: string;
  previousReportUrl: string | null;
  previousFilename: string | null;
  reportDate: string | null;
  previousReportDate: string | null;
  rowCount: number;
  historyDates: string[];
  fiveDaySummary: ParticipantFiveDaySummary[];
  participants: NormalizedParticipantRow[];
  rawCurrent: import('./market.ts').ParticipantDataset | null;
  rawPrevious: import('./market.ts').ParticipantDataset | null;
}

export type IndexOptionSymbol =
  | 'NIFTY'
  | 'BANKNIFTY'
  | 'FINNIFTY'
  | 'MIDCPNIFTY'
  | 'NIFTYNXT50'
  | 'NIFTYFPI';

export type AocLevelState = 'STRONG' | 'WTT' | 'WTB';

export interface OptionChainLeg {
  ltp: number;
  prevClose: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  volumePctOfMax: number;
  oi: number;
  chgOi: number;
  oiPctOfMax: number;
  chgOiPctOfMax: number;
  ivPct: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  intrinsic: number;
  extrinsic: number;
  revSpot: number | null;
  lotSize: number;
  isItm: boolean;
  oiRank: 1 | 2 | null;
  chgOiRank: 1 | 2 | null;
  buildup:
    | 'LONG BUILDUP'
    | 'SHORT BUILDUP'
    | 'SHORT COVERING'
    | 'LONG UNWINDING'
    | 'NEUTRAL';
}

export interface OptionChainStrikeRow {
  strike: number;
  isAtm: boolean;
  ce: OptionChainLeg | null;
  pe: OptionChainLeg | null;
  straddlePrice: number | null;
  paritySyntheticSpot: number | null;
  pcrStrike: number | null;
  pcrChgStrike: number | null;
}

export interface AocVerdict {
  bias: 'BULLISH' | 'MILDLY BULLISH' | 'RANGEBOUND' | 'MILDLY BEARISH' | 'BEARISH';
  headline: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  shortReasons: string[];
  supportLevel: number | null;
  supportState: AocLevelState;
  supportNote: string;
  resistanceLevel: number | null;
  resistanceState: AocLevelState;
  resistanceNote: string;
  maxPain: number | null;
  pcrOi: number | null;
  pcrChgOi: number | null;
  pcrVolume: number | null;
  totalCallOi: number;
  totalPutOi: number;
  totalCallChgOi: number;
  totalPutChgOi: number;
  totalCallVol: number;
  totalPutVol: number;
  tvItmCall: number;
  tvItmPut: number;
  ltpChgCall: number;
  ltpChgPut: number;
  tvCallPct: number;
  tvPutPct: number;
  ltpCallSharePct: number;
  ltpPutSharePct: number;
}

export interface AggregateGreeksSummary {
  ivCall: number;
  ivPut: number;
  deltaCall: number;
  deltaPut: number;
  vegaCall: number;
  vegaPut: number;
  gammaCall: number;
  gammaPut: number;
  thetaCall: number;
  thetaPut: number;
  netGexCr: number;
  gexRegime: 'POSITIVE (PINNED / MEAN-REVERT)' | 'NEGATIVE (TRENDING / VOLATILE)' | 'NEUTRAL';
}

export interface AocLiveConceptItem {
  id:
    | 'wtb'
    | 'wtt'
    | 'strong'
    | 'sfb_sft'
    | 'eos_eor'
    | 'bos_bor'
    | 'gex'
    | 'max_pain'
    | 'pcr_reversal';
  code: string;
  name: string;
  status: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'ACTIVE' | 'ALERT';
  level: string;
  metric: string;
  summary: string;
}

export interface FuturesSnapshot {
  expiry: string;
  price: number;
  prevClose: number;
  change: number;
  basis: number;
  oi: number;
  volume: number;
}

export interface LiveMonitorState {
  feedMode: 'LIVE_NSE_DIRECT' | 'LIVE_BRIDGE' | 'LIVE_SPOT_WITH_BHAVCOPY' | 'EOD_BHAVCOPY';
  pollIntervalSec: number;
  lastTickAt: string;
  tickCount: number;
  liveSpotApplied: boolean;
  spotChange: number | null;
  spotChangePct: number | null;
  shiftBanner: string;
  supportShiftedFrom: number | null;
  resistanceShiftedFrom: number | null;
}

export interface BridgeStatus {
  active: boolean;
  authRequired: boolean;
  lastPushAt: string | null;
  optionChainTicks: number;
  participantTicks: number;
  archiveTicks?: number;
  lastSymbols: string[];
  cachedFiles: { key: string; savedAt: string; bytes: number }[];
  scriptDownloadPath: string;
}

export interface ExcelStrengthRow {
  bucket: 'ITM' | 'ATM' | 'OTM' | 'TTL';
  writerCallPct: number;
  writerPutPct: number;
  buyerCallPct: number;
  buyerPutPct: number;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface ExcelPremiumScreenerIndex {
  symbol: IndexOptionSymbol;
  displayName: string;
  expiry: string | null;
  closePrice: number | null;
  futurePrice: number | null;
  downProbabilityPct: number | null;
  upProbabilityPct: number | null;
  targetPrice: number | null;
  movementPts: number | null;
  premiumLevel: number | null;
  shortCoveringLevel: number | null;
  supportLevel: number | null;
  neutralPoint: number | null;
  resistanceLevel: number | null;
  writerPivot: number | null;
  buyerPivot: number | null;
  lowerZonePct: number | null;
  lowerZoneLevel: number | null;
  upperZonePct: number | null;
  upperZoneLevel: number | null;
  fairTarget: number | null;
  overallDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  strengthRows: ExcelStrengthRow[];
}

export interface PremiumMatrixResponse {
  meta: SourceMeta;
  tradeDate: string | null;
  formulaNote: string;
  indices: ExcelPremiumScreenerIndex[];
  liveMonitor: LiveMonitorState;
}

export interface PremiumRuleRow {
  strike: number;
  moneynessLabel: string;
  isAtm: boolean;
  ceLtp: number | null;
  peLtp: number | null;
  straddle: number | null;
  ceExtrinsic: number | null;
  peExtrinsic: number | null;
  ceIvPct: number | null;
  peIvPct: number | null;
  ivSkewPct: number | null;
  syntheticBasis: number | null;
  dailyDecayEst: number | null;
  efficiencySignal: 'CHEAP CALL' | 'CHEAP PUT' | 'FAIR / BALANCED' | 'EXPENSIVE PREMIUM' | 'HEDGED';
}

export interface PremiumAnalysisSnapshot {
  atmStrike: number | null;
  spot: number | null;
  dteDays: number;
  atmStraddle: number | null;
  expectedMovePct: number | null;
  upperBreakeven: number | null;
  lowerBreakeven: number | null;
  syntheticSpot: number | null;
  impliedBasis: number | null;
  callIvAtmPct: number | null;
  putIvAtmPct: number | null;
  skew25DeltaProxyPct: number | null;
  dailyThetaBurnPerStraddle: number | null;
  extrinsicSharePct: number | null;
  regimeLabel: string;
  bestFitLogicSummary: string[];
  rows: PremiumRuleRow[];
}

export interface OptionChainResponse {
  meta: SourceMeta;
  availableSymbols: { symbol: IndexOptionSymbol; contractCount: number; spot: number | null }[];
  selectedSymbol: IndexOptionSymbol;
  availableExpiries: string[];
  selectedExpiry: string | null;
  tradeDate: string | null;
  spot: number | null;
  futures: FuturesSnapshot | null;
  lotSize: number;
  atmStrike: number | null;
  maxCallOi: number;
  maxPutOi: number;
  maxCallChgOi: number;
  maxPutChgOi: number;
  maxCallVol: number;
  maxPutVol: number;
  strikes: OptionChainStrikeRow[];
  verdict: AocVerdict;
  greeks: AggregateGreeksSummary;
  liveConcepts: AocLiveConceptItem[];
  liveMonitor: LiveMonitorState;
  excelScreener: ExcelPremiumScreenerIndex;
  premiumAnalysis: PremiumAnalysisSnapshot;
}
