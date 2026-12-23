import type {
  AggregateGreeksSummary,
  AocLevelState,
  AocLiveConceptItem,
  AocVerdict,
  ExcelPremiumScreenerIndex,
  ExcelStrengthRow,
  FuturesSnapshot,
  IndexOptionSymbol,
  OptionChainLeg,
  OptionChainStrikeRow,
  PremiumAnalysisSnapshot,
  PremiumRuleRow,
} from '../src/types/intel.ts';
import { parseCsvLine } from '../src/utils/nseParsers.ts';

export const INDEX_OPTION_ORDER: IndexOptionSymbol[] = [
  'NIFTY',
  'BANKNIFTY',
  'FINNIFTY',
  'MIDCPNIFTY',
  'NIFTYNXT50',
  'NIFTYFPI',
];

export const EXCEL_CORE_INDICES: { symbol: IndexOptionSymbol; label: string }[] = [
  { symbol: 'NIFTY', label: 'NIFTY' },
  { symbol: 'BANKNIFTY', label: 'BANK NIFTY' },
  { symbol: 'FINNIFTY', label: 'FIN NIFTY' },
  { symbol: 'MIDCPNIFTY', label: 'MID CP NIFTY' },
];

const VALID_INDEX_SET = new Set<string>(INDEX_OPTION_ORDER);
const RISK_FREE_RATE = 0.065; // 6.5% India T-bill proxy

export interface RawFoOptionRow {
  tradeDate: string;
  symbol: IndexOptionSymbol;
  expiry: string;
  strike: number;
  optionType: 'CE' | 'PE';
  open: number;
  high: number;
  low: number;
  close: number;
  ltp: number;
  prevClose: number;
  underlying: number;
  settlement: number;
  oi: number;
  chgOi: number;
  volume: number;
  lotSize: number;
}

export interface RawFoFutureRow {
  tradeDate: string;
  symbol: IndexOptionSymbol;
  expiry: string;
  price: number;
  prevClose: number;
  underlying: number;
  oi: number;
  volume: number;
}

function num(v: string | undefined): number {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : 0;
}

/**
 * Pure parser for official NSE F&O Bhavcopy CSV extracting BOTH:
 *  - Index Options (FinInstrmTp === 'IDO')
 *  - Index Futures (FinInstrmTp === 'IDF')
 */
export function parseFoBhavcopyIndexData(rawCsv: string): {
  tradeDate: string | null;
  rows: RawFoOptionRow[];
  futures: RawFoFutureRow[];
} {
  const lines = rawCsv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(Boolean);
  if (lines.length < 2) return { tradeDate: null, rows: [], futures: [] };

  const headers = parseCsvLine(lines[0]);
  const col = (name: string) => headers.findIndex((h) => h === name);

  const iDate = col('TradDt');
  const iTp = col('FinInstrmTp');
  const iSym = col('TckrSymb');
  const iExp = col('XpryDt');
  const iStrike = col('StrkPric');
  const iOpt = col('OptnTp');
  const iOpen = col('OpnPric');
  const iHigh = col('HghPric');
  const iLow = col('LwPric');
  const iClose = col('ClsPric');
  const iLast = col('LastPric');
  const iPrev = col('PrvsClsgPric');
  const iUnd = col('UndrlygPric');
  const iSettle = col('SttlmPric');
  const iOi = col('OpnIntrst');
  const iChgOi = col('ChngInOpnIntrst');
  const iVol = col('TtlTradgVol');
  const iLot = col('NewBrdLotQty');

  if (iTp < 0 || iSym < 0 || iExp < 0) {
    return { tradeDate: null, rows: [], futures: [] };
  }

  let tradeDate: string | null = null;
  const rows: RawFoOptionRow[] = [];
  const futures: RawFoFutureRow[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    const isIdo = line.includes(',IDO,');
    const isIdf = !isIdo && line.includes(',IDF,');
    if (!isIdo && !isIdf) continue;

    const c = parseCsvLine(line);
    const tp = c[iTp];
    const sym = (c[iSym] ?? '').trim().toUpperCase();
    if (!VALID_INDEX_SET.has(sym)) continue;

    const dt = (c[iDate] ?? '').trim();
    if (!tradeDate && dt) tradeDate = dt;

    const close = num(c[iClose]);
    const last = num(c[iLast]);
    const settle = num(c[iSettle]);
    const ltp = close > 0 ? close : last > 0 ? last : settle;

    if (tp === 'IDF') {
      if (ltp > 0) {
        futures.push({
          tradeDate: dt,
          symbol: sym as IndexOptionSymbol,
          expiry: (c[iExp] ?? '').trim(),
          price: ltp,
          prevClose: num(c[iPrev]),
          underlying: num(c[iUnd]),
          oi: num(c[iOi]),
          volume: num(c[iVol]),
        });
      }
      continue;
    }

    if (tp !== 'IDO' || iStrike < 0 || iOpt < 0) continue;
    const optType = (c[iOpt] ?? '').trim().toUpperCase();
    if (optType !== 'CE' && optType !== 'PE') continue;

    const strike = num(c[iStrike]);
    if (strike <= 0) continue;

    rows.push({
      tradeDate: dt,
      symbol: sym as IndexOptionSymbol,
      expiry: (c[iExp] ?? '').trim(),
      strike,
      optionType: optType,
      open: num(c[iOpen]),
      high: num(c[iHigh]),
      low: num(c[iLow]),
      close,
      ltp,
      prevClose: num(c[iPrev]),
      underlying: num(c[iUnd]),
      settlement: settle,
      oi: num(c[iOi]),
      chgOi: num(c[iChgOi]),
      volume: num(c[iVol]),
      lotSize: num(c[iLot]) || 1,
    });
  }

  return { tradeDate, rows, futures };
}

/**
 * Backward-compatible wrapper for existing unit tests / callers.
 */
export function parseFoBhavcopyIndexOptions(rawCsv: string): {
  tradeDate: string | null;
  rows: RawFoOptionRow[];
} {
  const { tradeDate, rows } = parseFoBhavcopyIndexData(rawCsv);
  return { tradeDate, rows };
}

function normPdf(x: number): number {
  return Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
}

function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

function bsPrice(
  spot: number,
  strike: number,
  tYears: number,
  sigma: number,
  type: 'CE' | 'PE',
): number {
  const sqrtT = Math.sqrt(tYears);
  const d1 =
    (Math.log(spot / strike) + (RISK_FREE_RATE + 0.5 * sigma * sigma) * tYears) /
    (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  if (type === 'CE') {
    return spot * normCdf(d1) - strike * Math.exp(-RISK_FREE_RATE * tYears) * normCdf(d2);
  }
  return strike * Math.exp(-RISK_FREE_RATE * tYears) * normCdf(-d2) - spot * normCdf(-d1);
}

export function computeBsGreeks(
  spot: number,
  strike: number,
  dteDays: number,
  ivPct: number,
  type: 'CE' | 'PE',
): { delta: number; gamma: number; theta: number; vega: number } | null {
  if (spot <= 0 || strike <= 0 || dteDays <= 0 || ivPct <= 0.1) return null;
  const sigma = ivPct / 100;
  const tYears = Math.max(dteDays, 0.5) / 365;
  const sqrtT = Math.sqrt(tYears);
  const d1 =
    (Math.log(spot / strike) + (RISK_FREE_RATE + 0.5 * sigma * sigma) * tYears) /
    (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const pdf = normPdf(d1);

  const delta = type === 'CE' ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = pdf / (spot * sigma * sqrtT);
  const vega = (spot * pdf * sqrtT) / 100; // per 1% IV move
  const thetaCommon = -(spot * pdf * sigma) / (2 * sqrtT);
  const thetaAnnual =
    type === 'CE'
      ? thetaCommon - RISK_FREE_RATE * strike * Math.exp(-RISK_FREE_RATE * tYears) * normCdf(d2)
      : thetaCommon + RISK_FREE_RATE * strike * Math.exp(-RISK_FREE_RATE * tYears) * normCdf(-d2);
  const theta = thetaAnnual / 365;

  return {
    delta: Number(delta.toFixed(2)),
    gamma: Number(gamma.toFixed(5)),
    theta: Number(theta.toFixed(2)),
    vega: Number(vega.toFixed(2)),
  };
}

/**
 * Pure bisection Black-Scholes Implied Volatility solver (returns % e.g. 14.25).
 */
export function solveImpliedVolatilityPct(
  price: number,
  spot: number,
  strike: number,
  dteDays: number,
  type: 'CE' | 'PE',
): number | null {
  if (price <= 0.1 || spot <= 0 || strike <= 0 || dteDays <= 0) return null;
  const tYears = Math.max(dteDays, 0.5) / 365;
  const intrinsic =
    type === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  if (price <= intrinsic + 0.05) return null;

  let lo = 0.01;
  let hi = 2.5;
  const pLo = bsPrice(spot, strike, tYears, lo, type);
  const pHi = bsPrice(spot, strike, tYears, hi, type);
  if (price < pLo || price > pHi) return null;

  for (let i = 0; i < 28; i += 1) {
    const mid = (lo + hi) / 2;
    const pm = bsPrice(spot, strike, tYears, mid, type);
    if (Math.abs(pm - price) < 0.02) return Number((mid * 100).toFixed(2));
    if (pm < price) lo = mid;
    else hi = mid;
  }
  return Number((((lo + hi) / 2) * 100).toFixed(2));
}

function classifyBuildup(
  priceChange: number,
  chgOi: number,
): OptionChainLeg['buildup'] {
  if (chgOi === 0) return 'NEUTRAL';
  if (priceChange > 0 && chgOi > 0) return 'LONG BUILDUP';
  if (priceChange < 0 && chgOi > 0) return 'SHORT BUILDUP';
  if (priceChange > 0 && chgOi < 0) return 'SHORT COVERING';
  if (priceChange < 0 && chgOi < 0) return 'LONG UNWINDING';
  return 'NEUTRAL';
}

function computeDteDays(tradeDate: string | null, expiry: string): number {
  if (!tradeDate || !expiry) return 7;
  const t1 = Date.parse(`${tradeDate}T00:00:00Z`);
  const t2 = Date.parse(`${expiry}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 7;
  return Math.max(1, Math.round((t2 - t1) / 86400000));
}

function computeMaxPain(strikes: OptionChainStrikeRow[]): number | null {
  if (strikes.length === 0) return null;
  let bestStrike: number | null = null;
  let minPain = Number.POSITIVE_INFINITY;

  for (const candidate of strikes) {
    const k = candidate.strike;
    let totalPain = 0;
    for (const s of strikes) {
      if (s.ce && s.ce.oi > 0 && k > s.strike) {
        totalPain += (k - s.strike) * s.ce.oi;
      }
      if (s.pe && s.pe.oi > 0 && k < s.strike) {
        totalPain += (s.strike - k) * s.pe.oi;
      }
    }
    if (totalPain < minPain) {
      minPain = totalPain;
      bestStrike = k;
    }
  }
  return bestStrike;
}

function analyzeSideState(
  sortedByOi: { strike: number; oi: number }[],
  side: 'RESISTANCE' | 'SUPPORT',
): {
  level: number | null;
  secondLevel: number | null;
  secondRatioPct: number;
  state: AocLevelState;
  note: string;
} {
  if (sortedByOi.length === 0 || sortedByOi[0].oi <= 0) {
    return { level: null, secondLevel: null, secondRatioPct: 0, state: 'STRONG', note: 'Insufficient OI' };
  }
  const top1 = sortedByOi[0];
  const top2 = sortedByOi[1];
  if (!top2 || top2.oi <= 0) {
    return {
      level: top1.strike,
      secondLevel: null,
      secondRatioPct: 0,
      state: 'STRONG',
      note: `Uncontested ${side.toLowerCase()} wall`,
    };
  }
  const ratio = top2.oi / top1.oi;
  const pct = Math.round(ratio * 100);
  if (ratio >= 0.75) {
    const dir: AocLevelState = top2.strike > top1.strike ? 'WTT' : 'WTB';
    return {
      level: top1.strike,
      secondLevel: top2.strike,
      secondRatioPct: pct,
      state: dir,
      note:
        dir === 'WTT'
          ? `Weak Towards Top (${top2.strike} is ${pct}% of ${top1.strike})`
          : `Weak Towards Bottom (${top2.strike} is ${pct}% of ${top1.strike})`,
    };
  }
  return {
    level: top1.strike,
    secondLevel: top2.strike,
    secondRatioPct: pct,
    state: 'STRONG',
    note: `Strong (${top2.strike} is ${pct}% of ${top1.strike})`,
  };
}

function pctPair(callVal: number, putVal: number): { callPct: number; putPct: number } {
  const sum = Math.max(0, callVal) + Math.max(0, putVal);
  if (sum <= 0) return { callPct: 50, putPct: 50 };
  const callPct = Math.round((Math.max(0, callVal) / sum) * 100);
  return { callPct, putPct: 100 - callPct };
}

/**
 * Builds the exact Excel-style PREMIUM ANALYSIS & WRITER/BUYER STRENGTH matrix
 * matching Screenshot 1 (16/16 row rule: Direction = Writer Put% > Writer Call% ? BULLISH : BEARISH).
 */
export function buildExcelPremiumScreener(params: {
  symbol: IndexOptionSymbol;
  displayName: string;
  expiry: string | null;
  spot: number | null;
  futurePrice: number | null;
  atmStrike: number | null;
  atmStraddle: number | null;
  maxPain: number | null;
  supportLevel: number | null;
  resistanceLevel: number | null;
  strikes: OptionChainStrikeRow[];
}): ExcelPremiumScreenerIndex {
  const {
    symbol,
    displayName,
    expiry,
    spot,
    futurePrice,
    atmStrike,
    atmStraddle,
    maxPain,
    supportLevel,
    resistanceLevel,
    strikes,
  } = params;

  const buckets: Record<
    'ITM' | 'ATM' | 'OTM' | 'TTL',
    { wCall: number; wPut: number; bCall: number; bPut: number }
  > = {
    ITM: { wCall: 0, wPut: 0, bCall: 0, bPut: 0 },
    ATM: { wCall: 0, wPut: 0, bCall: 0, bPut: 0 },
    OTM: { wCall: 0, wPut: 0, bCall: 0, bPut: 0 },
    TTL: { wCall: 0, wPut: 0, bCall: 0, bPut: 0 },
  };

  // Use ATM ± 10 window for Writer/Buyer strength so deep illiquid wings don't distort percentages
  const atmIdx = strikes.findIndex((s) => s.isAtm);
  const start = atmIdx >= 0 ? Math.max(0, atmIdx - 10) : 0;
  const end = atmIdx >= 0 ? Math.min(strikes.length, atmIdx + 11) : strikes.length;
  const scoped = strikes.slice(start, end);

  let writerNum = 0;
  let writerDen = 0;
  let buyerNum = 0;
  let buyerDen = 0;
  let callWeightedSum = 0;
  let callOiTotal = 0;
  let putWeightedSum = 0;
  let putOiTotal = 0;

  for (const s of scoped) {
    const ceOi = Math.max(0, s.ce?.oi ?? 0);
    const peOi = Math.max(0, s.pe?.oi ?? 0);
    const ceVol = Math.max(0, s.ce?.volume ?? 0);
    const peVol = Math.max(0, s.pe?.volume ?? 0);

    buckets.TTL.wCall += ceOi;
    buckets.TTL.wPut += peOi;
    buckets.TTL.bCall += ceVol;
    buckets.TTL.bPut += peVol;

    if (s.isAtm) {
      buckets.ATM.wCall += ceOi;
      buckets.ATM.wPut += peOi;
      buckets.ATM.bCall += ceVol;
      buckets.ATM.bPut += peVol;
    } else if (atmStrike !== null) {
      if (s.strike < atmStrike) {
        buckets.ITM.wCall += ceOi;
        buckets.ITM.bCall += ceVol;
        buckets.OTM.wPut += peOi;
        buckets.OTM.bPut += peVol;
      } else {
        buckets.OTM.wCall += ceOi;
        buckets.OTM.bCall += ceVol;
        buckets.ITM.wPut += peOi;
        buckets.ITM.bPut += peVol;
      }
    }

    writerNum += s.strike * (ceOi + peOi);
    writerDen += ceOi + peOi;
    buyerNum += s.strike * (ceVol + peVol);
    buyerDen += ceVol + peVol;

    callWeightedSum += s.strike * ceOi;
    callOiTotal += ceOi;
    putWeightedSum += s.strike * peOi;
    putOiTotal += peOi;
  }

  const strengthRows: ExcelStrengthRow[] = (['ITM', 'ATM', 'OTM', 'TTL'] as const).map(
    (bucket) => {
      const b = buckets[bucket];
      const writer = pctPair(b.wCall, b.wPut);
      const buyer = pctPair(b.bCall, b.bPut);
      // 16/16 verified rule from Screenshot 1: Writer Put% > Writer Call% => BULLISH, else BEARISH
      const direction: ExcelStrengthRow['direction'] =
        writer.putPct > writer.callPct
          ? 'BULLISH'
          : writer.callPct > writer.putPct
            ? 'BEARISH'
            : 'NEUTRAL';
      return {
        bucket,
        writerCallPct: writer.callPct,
        writerPutPct: writer.putPct,
        buyerCallPct: buyer.callPct,
        buyerPutPct: buyer.putPct,
        direction,
      };
    },
  );

  const ttl = strengthRows[3];
  const atm = strengthRows[1];
  const otm = strengthRows[2];

  // Weighted probability matching Screenshot 1 structure (Down% + Up% === 100%)
  const rawDown = Math.round(
    ttl.writerCallPct * 0.55 + atm.writerCallPct * 0.25 + (100 - otm.buyerCallPct) * 0.2,
  );
  const downProbabilityPct = spot !== null ? Math.min(92, Math.max(8, rawDown)) : null;
  const upProbabilityPct = downProbabilityPct !== null ? 100 - downProbabilityPct : null;

  const baseSpot = spot ?? null;
  const straddle = atmStraddle ?? (baseSpot ? baseSpot * 0.012 : 0);

  // Equilibrium levels inspired by Screenshot 1's PREMIUM / SHORT COVERING / SUPP / NEUTRAL / RESISTANCE
  const callCenter = callOiTotal > 0 ? callWeightedSum / callOiTotal : baseSpot ?? 0;
  const putCenter = putOiTotal > 0 ? putWeightedSum / putOiTotal : baseSpot ?? 0;

  const writerPivot = writerDen > 0 ? Math.round(writerNum / writerDen) : baseSpot !== null ? Math.round(baseSpot) : null;
  const buyerPivot = buyerDen > 0 ? Math.round(buyerNum / buyerDen) : baseSpot !== null ? Math.round(baseSpot) : null;

  const premiumLevel =
    baseSpot !== null
      ? Math.round(baseSpot + straddle * 0.21 * (futurePrice && futurePrice > baseSpot ? 1 : -0.5) + (futurePrice ? (futurePrice - baseSpot) * 0.5 : 0))
      : null;
  const shortCoveringLevel =
    baseSpot !== null && premiumLevel !== null
      ? Math.round((baseSpot + Math.max(premiumLevel, resistanceLevel ?? premiumLevel)) / 2)
      : null;

  const computedSupp =
    baseSpot !== null
      ? Math.round(
          supportLevel !== null
            ? baseSpot * 0.45 + supportLevel * 0.35 + putCenter * 0.2
            : baseSpot - straddle * 0.5,
        )
      : null;
  const computedRes =
    baseSpot !== null
      ? Math.round(
          resistanceLevel !== null
            ? baseSpot * 0.45 + resistanceLevel * 0.35 + callCenter * 0.2
            : baseSpot + straddle * 0.5,
        )
      : null;
  const neutralPoint =
    computedSupp !== null && computedRes !== null
      ? Math.round((computedSupp + computedRes + (maxPain ?? baseSpot ?? 0)) / 3)
      : baseSpot !== null
        ? Math.round(baseSpot)
        : null;

  // TGT & MOVEMENT: exact rule MOVEMENT = TGT - CLOSE
  const directionalFactor =
    downProbabilityPct !== null && upProbabilityPct !== null
      ? (upProbabilityPct - downProbabilityPct) / 100
      : 0;
  const targetPrice =
    baseSpot !== null
      ? Math.round(baseSpot + straddle * 1.15 * directionalFactor + (neutralPoint !== null ? (neutralPoint - baseSpot) * 0.3 : 0))
      : null;
  const movementPts =
    baseSpot !== null && targetPrice !== null ? Math.round(targetPrice - baseSpot) : null;

  const lowerZonePct = ttl.writerPutPct;
  const upperZonePct = ttl.writerCallPct;
  const lowerZoneLevel =
    writerPivot !== null ? Math.round(writerPivot - straddle * 1.65) : null;
  const upperZoneLevel =
    writerPivot !== null ? Math.round(writerPivot + straddle * 1.65) : null;
  const fairTarget =
    writerPivot !== null && targetPrice !== null
      ? Math.round((writerPivot + targetPrice) / 2)
      : targetPrice;

  return {
    symbol,
    displayName,
    expiry,
    closePrice: baseSpot !== null ? Math.round(baseSpot) : null,
    futurePrice: futurePrice !== null ? Math.round(futurePrice) : null,
    downProbabilityPct,
    upProbabilityPct,
    targetPrice,
    movementPts,
    premiumLevel,
    shortCoveringLevel,
    supportLevel: computedSupp,
    neutralPoint,
    resistanceLevel: computedRes,
    writerPivot,
    buyerPivot,
    lowerZonePct,
    lowerZoneLevel,
    upperZonePct,
    upperZoneLevel,
    fairTarget,
    overallDirection: ttl.direction,
    strengthRows,
  };
}

export function buildNineLiveConcepts(params: {
  spot: number | null;
  lotSize: number;
  strikes: OptionChainStrikeRow[];
  verdict: AocVerdict;
  greeks: AggregateGreeksSummary;
  resInfo: ReturnType<typeof analyzeSideState>;
  supInfo: ReturnType<typeof analyzeSideState>;
  prevSupportLevel?: number | null;
  prevResistanceLevel?: number | null;
}): AocLiveConceptItem[] {
  const {
    spot,
    strikes,
    verdict,
    greeks,
    resInfo,
    supInfo,
    prevSupportLevel,
    prevResistanceLevel,
  } = params;

  const rRow = strikes.find((s) => s.strike === verdict.resistanceLevel);
  const sRow = strikes.find((s) => s.strike === verdict.supportLevel);
  const eor = rRow?.ce?.revSpot ?? (verdict.resistanceLevel ? verdict.resistanceLevel + (rRow?.ce?.ltp ?? 0) : null);
  const eos = sRow?.pe?.revSpot ?? (verdict.supportLevel ? verdict.supportLevel - (sRow?.pe?.ltp ?? 0) : null);

  // 1. WTB
  const wtbHits: string[] = [];
  if (resInfo.state === 'WTB') wtbHits.push(`R1 ${resInfo.level} → ${resInfo.secondLevel}`);
  if (supInfo.state === 'WTB') wtbHits.push(`S1 ${supInfo.level} → ${supInfo.secondLevel}`);
  const wtbItem: AocLiveConceptItem = {
    id: 'wtb',
    code: 'WTB',
    name: 'Weak Towards Bottom',
    status: wtbHits.length > 0 ? 'BEARISH' : 'NEUTRAL',
    level: wtbHits.length > 0 ? wtbHits.join(' · ') : 'None',
    metric: wtbHits.length > 0 ? `${wtbHits.length} active` : 'Clear',
    summary:
      wtbHits.length > 0
        ? `Bearish pressure: 2nd-highest OI (≥75%) sits below primary wall.`
        : 'No downward OI shifting pressure right now.',
  };

  // 2. WTT
  const wttHits: string[] = [];
  if (resInfo.state === 'WTT') wttHits.push(`R1 ${resInfo.level} → ${resInfo.secondLevel}`);
  if (supInfo.state === 'WTT') wttHits.push(`S1 ${supInfo.level} → ${supInfo.secondLevel}`);
  const wttItem: AocLiveConceptItem = {
    id: 'wtt',
    code: 'WTT',
    name: 'Weak Towards Top',
    status: wttHits.length > 0 ? 'BULLISH' : 'NEUTRAL',
    level: wttHits.length > 0 ? wttHits.join(' · ') : 'None',
    metric: wttHits.length > 0 ? `${wttHits.length} active` : 'Clear',
    summary:
      wttHits.length > 0
        ? `Bullish pull: 2nd-highest OI (≥75%) is building above primary wall.`
        : 'No upward OI shifting pull right now.',
  };

  // 3. STRONG
  const strongSides: string[] = [];
  if (resInfo.state === 'STRONG') strongSides.push(`R ${resInfo.level ?? '—'}`);
  if (supInfo.state === 'STRONG') strongSides.push(`S ${supInfo.level ?? '—'}`);
  const strongItem: AocLiveConceptItem = {
    id: 'strong',
    code: 'STRONG',
    name: 'Firm Uncontested Wall',
    status: strongSides.length === 2 ? 'ACTIVE' : strongSides.length === 1 ? 'NEUTRAL' : 'ALERT',
    level: strongSides.length > 0 ? strongSides.join(' & ') : 'Both Shifting',
    metric: `R:${resInfo.secondRatioPct}% / S:${supInfo.secondRatioPct}%`,
    summary:
      strongSides.length === 2
        ? 'Both walls hold firm (<75% challenger) — rangebound theta favors sellers.'
        : strongSides.length === 1
          ? `${strongSides[0]} is firm; opposite side is actively contested.`
          : 'High volatility zone: both Support and Resistance are shifting.',
  };

  // 4. SFB / SFT (Shifting From Bottom / Top)
  const sShifted =
    prevSupportLevel != null && verdict.supportLevel != null && prevSupportLevel !== verdict.supportLevel;
  const rShifted =
    prevResistanceLevel != null &&
    verdict.resistanceLevel != null &&
    prevResistanceLevel !== verdict.resistanceLevel;
  const sfbActive = sShifted
    ? (verdict.supportLevel! > prevSupportLevel! ? 'SFB' : 'SFT')
    : supInfo.state === 'WTT'
      ? 'SFB Watch'
      : supInfo.state === 'WTB'
        ? 'SFT Watch'
        : 'Stable';
  const shiftParts: string[] = [];
  if (sShifted) shiftParts.push(`S ${prevSupportLevel} → ${verdict.supportLevel}`);
  if (rShifted) shiftParts.push(`R ${prevResistanceLevel} → ${verdict.resistanceLevel}`);
  const sfbItem: AocLiveConceptItem = {
    id: 'sfb_sft',
    code: 'SFB/SFT',
    name: 'Shift From Bottom / Top',
    status:
      sShifted || rShifted
        ? 'ALERT'
        : supInfo.state === 'WTT'
          ? 'BULLISH'
          : supInfo.state === 'WTB'
            ? 'BEARISH'
            : 'NEUTRAL',
    level:
      shiftParts.length > 0
        ? shiftParts.join(' · ')
        : supInfo.state !== 'STRONG'
          ? `${supInfo.level} → ${supInfo.secondLevel}`
          : resInfo.state !== 'STRONG'
            ? `${resInfo.level} → ${resInfo.secondLevel}`
            : 'No Shift Yet',
    metric: sfbActive,
    summary:
      shiftParts.length > 0
        ? `Live 1m shift confirmed: ${shiftParts.join(' and ')}.`
        : 'Monitoring 1-minute live snapshots for wall migration.',
  };

  // 5. EOS / EOR (Extension of Support / Resistance)
  const eosEorItem: AocLiveConceptItem = {
    id: 'eos_eor',
    code: 'EOS/EOR',
    name: 'Extension Reversal Zones',
    status: 'ACTIVE',
    level: `EOS ${eos !== null ? eos.toFixed(0) : '—'} / EOR ${eor !== null ? eor.toFixed(0) : '—'}`,
    metric:
      spot !== null && eos !== null && eor !== null
        ? `Gap ${(eor - eos).toFixed(0)} pts`
        : '—',
    summary: 'Exact strike-reversal entry zones where option sellers absorb extremes.',
  };

  // 6. BOS / BOR (Breakdown of Support / Breakout of Resistance)
  const aboveR = spot !== null && verdict.resistanceLevel !== null && spot > verdict.resistanceLevel;
  const belowS = spot !== null && verdict.supportLevel !== null && spot < verdict.supportLevel;
  const bosBorItem: AocLiveConceptItem = {
    id: 'bos_bor',
    code: 'BOS/BOR',
    name: 'Breakout / Breakdown Check',
    status: aboveR ? 'BULLISH' : belowS ? 'BEARISH' : 'NEUTRAL',
    level: aboveR
      ? `BOR above ${verdict.resistanceLevel}`
      : belowS
        ? `BOS below ${verdict.supportLevel}`
        : `Inside ${verdict.supportLevel ?? '—'}–${verdict.resistanceLevel ?? '—'}`,
    metric:
      aboveR && spot !== null && verdict.resistanceLevel !== null
        ? `+${(spot - verdict.resistanceLevel).toFixed(0)} pts`
        : belowS && spot !== null && verdict.supportLevel !== null
          ? `${(spot - verdict.supportLevel).toFixed(0)} pts`
          : 'Contained',
    summary: aboveR
      ? 'Spot broke above R1 — short covering squeeze risk active.'
      : belowS
        ? 'Spot slipped below S1 — put writers under stress / breakdown.'
        : 'Price remains inside primary S1–R1 OI walls.',
  };

  // 7. GEX (Gamma Exposure)
  const gexItem: AocLiveConceptItem = {
    id: 'gex',
    code: 'GEX',
    name: 'Dealer Gamma Exposure',
    status: greeks.netGexCr > 10 ? 'BULLISH' : greeks.netGexCr < -10 ? 'ALERT' : 'NEUTRAL',
    level: `${greeks.netGexCr >= 0 ? '+' : ''}${greeks.netGexCr.toFixed(1)} Cr`,
    metric: greeks.gexRegime.split(' ')[0],
    summary:
      greeks.netGexCr >= 0
        ? 'Positive GEX dampens swings (dealers buy dips, sell rallies).'
        : 'Negative GEX amplifies intraday trends and breakout moves.',
  };

  // 8. MAX PAIN
  const mpDiff =
    spot !== null && verdict.maxPain !== null ? Math.round(spot - verdict.maxPain) : null;
  const maxPainItem: AocLiveConceptItem = {
    id: 'max_pain',
    code: 'MAX PAIN',
    name: 'Expiry Pinning Magnet',
    status: mpDiff !== null && Math.abs(mpDiff) <= 100 ? 'ACTIVE' : 'NEUTRAL',
    level: verdict.maxPain !== null ? `${verdict.maxPain}` : '—',
    metric: mpDiff !== null ? `${mpDiff >= 0 ? '+' : ''}${mpDiff} pts vs Spot` : '—',
    summary:
      mpDiff === null
        ? 'Lowest option seller payout strike.'
        : Math.abs(mpDiff) <= 100
          ? 'Spot is tightly pinned near Max Pain magnet.'
          : mpDiff > 0
            ? 'Spot trades above Max Pain — gravity tilts lower into expiry.'
            : 'Spot trades below Max Pain — short-covering drift possible.',
  };

  // 9. PCR / TV Reversal Trap
  const tvDiff = verdict.tvItmPut - verdict.tvItmCall;
  const pcrDiv =
    verdict.pcrOi !== null && verdict.pcrChgOi !== null
      ? Number((verdict.pcrChgOi - verdict.pcrOi).toFixed(2))
      : null;
  const reversalItem: AocLiveConceptItem = {
    id: 'pcr_reversal',
    code: 'COI/TV',
    name: 'PCR Velocity & TV Trap',
    status:
      verdict.pcrOi !== null && verdict.pcrOi <= 0.72
        ? 'BEARISH'
        : verdict.pcrOi !== null && verdict.pcrOi >= 1.25
          ? 'BULLISH'
          : tvDiff > 40
            ? 'BULLISH'
            : tvDiff < -40
              ? 'BEARISH'
              : 'NEUTRAL',
    level: `TV CE ${verdict.tvItmCall.toFixed(0)} / PE ${verdict.tvItmPut.toFixed(0)}`,
    metric:
      pcrDiv !== null
        ? `ΔPCR ${pcrDiv >= 0 ? '+' : ''}${pcrDiv.toFixed(2)}`
        : `Vol PCR ${verdict.pcrVolume?.toFixed(2) ?? '—'}`,
    summary:
      Math.abs(tvDiff) > 40
        ? tvDiff > 0
          ? 'Higher ITM Put Time-Value signals active put unwinding/trap.'
          : 'Higher ITM Call Time-Value flags overhead call fear.'
        : 'Time-value balance neutral — track fresh COI shifts for reversal.',
  };

  return [
    wtbItem,
    wttItem,
    strongItem,
    sfbItem,
    eosEorItem,
    bosBorItem,
    gexItem,
    maxPainItem,
    reversalItem,
  ];
}

export function buildAocOptionChain(
  allRowsForSymbolExpiry: RawFoOptionRow[],
  tradeDate: string | null,
  expiry: string,
  options?: {
    symbol?: IndexOptionSymbol;
    liveSpotOverride?: number | null;
    futuresRow?: RawFoFutureRow | null;
    prevSupportLevel?: number | null;
    prevResistanceLevel?: number | null;
  },
): {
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
  excelScreener: ExcelPremiumScreenerIndex;
  premiumAnalysis: PremiumAnalysisSnapshot;
} {
  const bhavSpotCandidates = allRowsForSymbolExpiry
    .map((r) => r.underlying)
    .filter((v) => v > 0);
  const bhavSpot = bhavSpotCandidates.length > 0 ? bhavSpotCandidates[0] : null;
  const spot =
    options?.liveSpotOverride && options.liveSpotOverride > 0
      ? options.liveSpotOverride
      : bhavSpot;

  const symbol: IndexOptionSymbol =
    options?.symbol ?? allRowsForSymbolExpiry[0]?.symbol ?? 'NIFTY';
  const displayName =
    EXCEL_CORE_INDICES.find((x) => x.symbol === symbol)?.label ?? symbol;

  const futures: FuturesSnapshot | null = options?.futuresRow
    ? {
        expiry: options.futuresRow.expiry,
        price: options.futuresRow.price,
        prevClose: options.futuresRow.prevClose,
        change: Number((options.futuresRow.price - options.futuresRow.prevClose).toFixed(2)),
        basis:
          spot !== null
            ? Number((options.futuresRow.price - spot).toFixed(2))
            : Number((options.futuresRow.price - options.futuresRow.underlying).toFixed(2)),
        oi: options.futuresRow.oi,
        volume: options.futuresRow.volume,
      }
    : null;

  const lotSize = allRowsForSymbolExpiry[0]?.lotSize ?? 1;
  const dteDays = computeDteDays(tradeDate, expiry);

  const byStrike = new Map<number, { ce?: RawFoOptionRow; pe?: RawFoOptionRow }>();
  for (const r of allRowsForSymbolExpiry) {
    const slot = byStrike.get(r.strike) ?? {};
    if (r.optionType === 'CE') slot.ce = r;
    else slot.pe = r;
    byStrike.set(r.strike, slot);
  }

  const sortedStrikes = Array.from(byStrike.keys()).sort((a, b) => a - b);

  // Locate ATM strike closest to spot
  let atmStrike: number | null = null;
  if (spot !== null && sortedStrikes.length > 0) {
    let bestDist = Number.POSITIVE_INFINITY;
    for (const k of sortedStrikes) {
      const dist = Math.abs(k - spot);
      if (dist < bestDist) {
        bestDist = dist;
        atmStrike = k;
      }
    }
  }

  const maxCallOi = Math.max(
    1,
    ...allRowsForSymbolExpiry.filter((r) => r.optionType === 'CE').map((r) => r.oi),
  );
  const maxPutOi = Math.max(
    1,
    ...allRowsForSymbolExpiry.filter((r) => r.optionType === 'PE').map((r) => r.oi),
  );
  const maxCallChgOi = Math.max(
    1,
    ...allRowsForSymbolExpiry.filter((r) => r.optionType === 'CE').map((r) => Math.abs(r.chgOi)),
  );
  const maxPutChgOi = Math.max(
    1,
    ...allRowsForSymbolExpiry.filter((r) => r.optionType === 'PE').map((r) => Math.abs(r.chgOi)),
  );
  const maxCallVol = Math.max(
    1,
    ...allRowsForSymbolExpiry.filter((r) => r.optionType === 'CE').map((r) => r.volume),
  );
  const maxPutVol = Math.max(
    1,
    ...allRowsForSymbolExpiry.filter((r) => r.optionType === 'PE').map((r) => r.volume),
  );

  // Rank Top-2 OI & Chg OI strikes for AOC markings
  const ceOiRanked = sortedStrikes
    .map((k) => ({ strike: k, oi: byStrike.get(k)?.ce?.oi ?? 0 }))
    .sort((a, b) => b.oi - a.oi);
  const peOiRanked = sortedStrikes
    .map((k) => ({ strike: k, oi: byStrike.get(k)?.pe?.oi ?? 0 }))
    .sort((a, b) => b.oi - a.oi);
  const ceChgRanked = sortedStrikes
    .map((k) => ({ strike: k, oi: byStrike.get(k)?.ce?.chgOi ?? 0 }))
    .sort((a, b) => b.oi - a.oi);
  const peChgRanked = sortedStrikes
    .map((k) => ({ strike: k, oi: byStrike.get(k)?.pe?.chgOi ?? 0 }))
    .sort((a, b) => b.oi - a.oi);

  const getRank = (list: { strike: number; oi: number }[], strike: number): 1 | 2 | null => {
    if (list[0]?.strike === strike && list[0].oi > 0) return 1;
    if (list[1]?.strike === strike && list[1].oi > 0) return 2;
    return null;
  };

  let totalCallOi = 0;
  let totalPutOi = 0;
  let totalCallChgOi = 0;
  let totalPutChgOi = 0;
  let totalCallVol = 0;
  let totalPutVol = 0;
  let tvItmCall = 0;
  let tvItmPut = 0;
  let ltpChgCall = 0;
  let ltpChgPut = 0;
  let totalCallLtpSum = 0;
  let totalPutLtpSum = 0;

  let ivCall = 0;
  let ivPut = 0;
  let deltaCall = 0;
  let deltaPut = 0;
  let vegaCall = 0;
  let vegaPut = 0;
  let gammaCall = 0;
  let gammaPut = 0;
  let thetaCall = 0;
  let thetaPut = 0;
  let netGexRaw = 0;

  const makeLeg = (raw: RawFoOptionRow | undefined, type: 'CE' | 'PE'): OptionChainLeg | null => {
    if (!raw) return null;
    const change = Number((raw.ltp - raw.prevClose).toFixed(2));
    const changePct =
      raw.prevClose > 0 ? Number(((change / raw.prevClose) * 100).toFixed(2)) : 0;
    const intrinsic =
      spot !== null
        ? Number(
            (type === 'CE' ? Math.max(0, spot - raw.strike) : Math.max(0, raw.strike - spot)).toFixed(
              2,
            ),
          )
        : 0;
    const extrinsic = Number(Math.max(0, raw.ltp - intrinsic).toFixed(2));
    const isItm =
      spot !== null ? (type === 'CE' ? raw.strike < spot : raw.strike > spot) : false;

    const maxOi = type === 'CE' ? maxCallOi : maxPutOi;
    const maxChg = type === 'CE' ? maxCallChgOi : maxPutChgOi;
    const maxVol = type === 'CE' ? maxCallVol : maxPutVol;
    const oiList = type === 'CE' ? ceOiRanked : peOiRanked;
    const chgList = type === 'CE' ? ceChgRanked : peChgRanked;

    const shouldSolveIv =
      spot !== null &&
      Math.abs(raw.strike - spot) / spot <= 0.12 &&
      raw.ltp > 0.25;
    const ivPct =
      shouldSolveIv && spot !== null
        ? solveImpliedVolatilityPct(raw.ltp, spot, raw.strike, dteDays, type)
        : null;
    const greeks =
      spot !== null && ivPct !== null
        ? computeBsGreeks(spot, raw.strike, dteDays, ivPct, type)
        : null;

    const strikeIdx = sortedStrikes.indexOf(raw.strike);
    const inActiveWindow =
      atmStrike === null ||
      (strikeIdx >= 0 &&
        Math.abs(strikeIdx - sortedStrikes.indexOf(atmStrike)) <= 10);

    if (type === 'CE') {
      totalCallOi += raw.oi;
      totalCallChgOi += raw.chgOi;
      totalCallVol += raw.volume;
      totalCallLtpSum += raw.ltp;
      if (inActiveWindow) {
        ltpChgCall += change;
        if (isItm) tvItmCall += extrinsic;
        if (ivPct !== null) ivCall += ivPct;
        if (greeks) {
          deltaCall += greeks.delta;
          vegaCall += greeks.vega;
          gammaCall += greeks.gamma;
          thetaCall += greeks.theta;
          if (spot !== null) {
            netGexRaw += greeks.gamma * raw.oi * spot * spot * 0.01;
          }
        }
      }
    } else {
      totalPutOi += raw.oi;
      totalPutChgOi += raw.chgOi;
      totalPutVol += raw.volume;
      totalPutLtpSum += raw.ltp;
      if (inActiveWindow) {
        ltpChgPut += change;
        if (isItm) tvItmPut += extrinsic;
        if (ivPct !== null) ivPut += ivPct;
        if (greeks) {
          deltaPut += Math.abs(greeks.delta);
          vegaPut += greeks.vega;
          gammaPut += greeks.gamma;
          thetaPut += greeks.theta;
          if (spot !== null) {
            netGexRaw -= greeks.gamma * raw.oi * spot * spot * 0.01;
          }
        }
      }
    }

    // Reversal spot estimate (where option writer hits breakeven near spot)
    const revSpot =
      spot !== null
        ? Number((type === 'CE' ? raw.strike + extrinsic : raw.strike - extrinsic).toFixed(0))
        : null;

    return {
      ltp: raw.ltp,
      prevClose: raw.prevClose,
      change,
      changePct,
      open: raw.open,
      high: raw.high,
      low: raw.low,
      volume: raw.volume,
      volumePctOfMax: Number(((raw.volume / maxVol) * 100).toFixed(1)),
      oi: raw.oi,
      chgOi: raw.chgOi,
      oiPctOfMax: Number(((raw.oi / maxOi) * 100).toFixed(1)),
      chgOiPctOfMax: Number(((Math.abs(raw.chgOi) / maxChg) * 100).toFixed(1)),
      ivPct,
      delta: greeks?.delta ?? null,
      gamma: greeks?.gamma ?? null,
      theta: greeks?.theta ?? null,
      vega: greeks?.vega ?? null,
      intrinsic,
      extrinsic,
      revSpot,
      lotSize: raw.lotSize,
      isItm,
      oiRank: getRank(oiList, raw.strike),
      chgOiRank: getRank(chgList, raw.strike),
      buildup: classifyBuildup(change, raw.chgOi),
    };
  };

  const strikes: OptionChainStrikeRow[] = sortedStrikes.map((k) => {
    const slot = byStrike.get(k)!;
    const ce = makeLeg(slot.ce, 'CE');
    const pe = makeLeg(slot.pe, 'PE');
    const straddlePrice =
      ce && pe ? Number((ce.ltp + pe.ltp).toFixed(2)) : null;
    const paritySyntheticSpot =
      ce && pe ? Number((k + ce.ltp - pe.ltp).toFixed(2)) : null;
    const pcrStrike =
      ce && pe && ce.oi > 0 ? Number((pe.oi / ce.oi).toFixed(2)) : null;
    const pcrChgStrike =
      ce && pe && ce.chgOi !== 0 ? Number((pe.chgOi / Math.abs(ce.chgOi)).toFixed(2)) : null;
    return {
      strike: k,
      isAtm: atmStrike === k,
      ce,
      pe,
      straddlePrice,
      paritySyntheticSpot,
      pcrStrike,
      pcrChgStrike,
    };
  });

  const maxPain = computeMaxPain(strikes);
  const pcrOi = totalCallOi > 0 ? Number((totalPutOi / totalCallOi).toFixed(2)) : null;
  const pcrChgOi =
    totalCallChgOi !== 0 ? Number((totalPutChgOi / totalCallChgOi).toFixed(2)) : null;
  const pcrVolume = totalCallVol > 0 ? Number((totalPutVol / totalCallVol).toFixed(2)) : null;

  const tvSum = Math.abs(tvItmCall) + Math.abs(tvItmPut);
  const tvCallPct = tvSum > 0 ? Math.round((Math.abs(tvItmCall) / tvSum) * 100) : 50;
  const tvPutPct = 100 - tvCallPct;

  const ltpSum = totalCallLtpSum + totalPutLtpSum;
  const ltpCallSharePct = ltpSum > 0 ? Math.round((totalCallLtpSum / ltpSum) * 100) : 50;
  const ltpPutSharePct = 100 - ltpCallSharePct;

  const resInfo = analyzeSideState(ceOiRanked, 'RESISTANCE');
  const supInfo = analyzeSideState(peOiRanked, 'SUPPORT');

  // Score-based short AOC verdict
  let score = 0;
  const reasons: string[] = [];

  if (pcrOi !== null) {
    if (pcrOi >= 1.25) {
      score += 2;
      reasons.push(`PCR OI ${pcrOi.toFixed(2)} ≥ 1.25: Strong put writing signals bullish floor.`);
    } else if (pcrOi >= 1.05) {
      score += 1;
      reasons.push(`PCR OI ${pcrOi.toFixed(2)}: Mildly bullish put-to-call positioning.`);
    } else if (pcrOi <= 0.72) {
      score -= 2;
      reasons.push(`PCR OI ${pcrOi.toFixed(2)} ≤ 0.72: Heavy call writing caps upside (bearish).`);
    } else if (pcrOi <= 0.88) {
      score -= 1;
      reasons.push(`PCR OI ${pcrOi.toFixed(2)}: Call writers hold mild edge over puts.`);
    } else {
      reasons.push(`PCR OI ${pcrOi.toFixed(2)}: Balanced OI suggests rangebound chop.`);
    }
  }

  if (resInfo.state === 'WTT') {
    score += 1;
    reasons.push(`Resistance ${resInfo.level} is WTT — bulls pressing toward higher strike.`);
  } else if (resInfo.state === 'WTB') {
    score -= 1;
    reasons.push(`Resistance ${resInfo.level} is WTB — call writers shifting lower (pressure).`);
  }

  if (supInfo.state === 'WTB') {
    score -= 1;
    reasons.push(`Support ${supInfo.level} is WTB — put base slipping toward lower strike.`);
  } else if (supInfo.state === 'WTT') {
    score += 1;
    reasons.push(`Support ${supInfo.level} is WTT — put writers stepping higher.`);
  }

  if (totalPutChgOi > totalCallChgOi * 1.15 && totalPutChgOi > 0) {
    score += 1;
    reasons.push('Fresh Put Chg OI outpaced Call Chg OI today (dip buying support).');
  } else if (totalCallChgOi > totalPutChgOi * 1.15 && totalCallChgOi > 0) {
    score -= 1;
    reasons.push('Fresh Call Chg OI outpaced Put Chg OI today (supply added overhead).');
  }

  let bias: AocVerdict['bias'] = 'RANGEBOUND';
  let headline = 'Rangebound between Support & Resistance';
  let confidence: AocVerdict['confidence'] = 'MEDIUM';

  if (score >= 3) {
    bias = 'BULLISH';
    headline = `Bullish bias — defend ${supInfo.level ?? 'support'}`;
    confidence = 'HIGH';
  } else if (score >= 1) {
    bias = 'MILDLY BULLISH';
    headline = `Mildly Bullish — buyers active above ${supInfo.level ?? 'support'}`;
    confidence = 'MEDIUM';
  } else if (score <= -3) {
    bias = 'BEARISH';
    headline = `Bearish bias — capped below ${resInfo.level ?? 'resistance'}`;
    confidence = 'HIGH';
  } else if (score <= -1) {
    bias = 'MILDLY BEARISH';
    headline = `Mildly Bearish — supply near ${resInfo.level ?? 'resistance'}`;
    confidence = 'MEDIUM';
  } else {
    bias = 'RANGEBOUND';
    headline = `Sideways / Theta Zone (${supInfo.level ?? '—'} to ${resInfo.level ?? '—'})`;
    confidence = 'LOW';
  }

  const verdict: AocVerdict = {
    bias,
    headline,
    confidence,
    shortReasons: reasons.slice(0, 4),
    supportLevel: supInfo.level,
    supportState: supInfo.state,
    supportNote: supInfo.note,
    resistanceLevel: resInfo.level,
    resistanceState: resInfo.state,
    resistanceNote: resInfo.note,
    maxPain,
    pcrOi,
    pcrChgOi,
    pcrVolume,
    totalCallOi,
    totalPutOi,
    totalCallChgOi,
    totalPutChgOi,
    totalCallVol,
    totalPutVol,
    tvItmCall: Number(tvItmCall.toFixed(1)),
    tvItmPut: Number(tvItmPut.toFixed(1)),
    ltpChgCall: Number(ltpChgCall.toFixed(1)),
    ltpChgPut: Number(ltpChgPut.toFixed(1)),
    tvCallPct,
    tvPutPct,
    ltpCallSharePct,
    ltpPutSharePct,
  };

  const netGexCr = Number((netGexRaw / 1e7).toFixed(2));
  const greeks: AggregateGreeksSummary = {
    ivCall: Number(ivCall.toFixed(2)),
    ivPut: Number(ivPut.toFixed(2)),
    deltaCall: Number(deltaCall.toFixed(2)),
    deltaPut: Number(deltaPut.toFixed(2)),
    vegaCall: Number(vegaCall.toFixed(2)),
    vegaPut: Number(vegaPut.toFixed(2)),
    gammaCall: Number(gammaCall.toFixed(3)),
    gammaPut: Number(gammaPut.toFixed(3)),
    thetaCall: Number(thetaCall.toFixed(2)),
    thetaPut: Number(thetaPut.toFixed(2)),
    netGexCr,
    gexRegime:
      netGexCr > 10
        ? 'POSITIVE (PINNED / MEAN-REVERT)'
        : netGexCr < -10
          ? 'NEGATIVE (TRENDING / VOLATILE)'
          : 'NEUTRAL',
  };

  const liveConcepts = buildNineLiveConcepts({
    spot,
    lotSize,
    strikes,
    verdict,
    greeks,
    resInfo,
    supInfo,
    prevSupportLevel: options?.prevSupportLevel,
    prevResistanceLevel: options?.prevResistanceLevel,
  });

  // -------- Smart Premium Analysis (Live Derived Rules) --------
  const atmRow = strikes.find((s) => s.isAtm) ?? null;
  const atmIdx = strikes.findIndex((s) => s.isAtm);
  const atmStraddle = atmRow?.straddlePrice ?? null;
  const expectedMovePct =
    atmStraddle !== null && spot !== null && spot > 0
      ? Number(((atmStraddle / spot) * 100).toFixed(2))
      : null;
  const upperBreakeven =
    spot !== null && atmStraddle !== null ? Number((spot + atmStraddle).toFixed(2)) : null;
  const lowerBreakeven =
    spot !== null && atmStraddle !== null ? Number((spot - atmStraddle).toFixed(2)) : null;
  const syntheticSpot = atmRow?.paritySyntheticSpot ?? null;
  const impliedBasis =
    syntheticSpot !== null && spot !== null
      ? Number((syntheticSpot - spot).toFixed(2))
      : null;

  const callIvAtmPct = atmRow?.ce?.ivPct ?? null;
  const putIvAtmPct = atmRow?.pe?.ivPct ?? null;

  const otmPutRow = atmIdx >= 3 ? strikes[atmIdx - 3] : null;
  const otmCallRow = atmIdx >= 0 && atmIdx + 3 < strikes.length ? strikes[atmIdx + 3] : null;
  const skew25DeltaProxyPct =
    otmPutRow?.pe?.ivPct != null && otmCallRow?.ce?.ivPct != null
      ? Number((otmPutRow.pe.ivPct - otmCallRow.ce.ivPct).toFixed(2))
      : null;

  const dailyThetaBurnPerStraddle =
    atmStraddle !== null ? Number((atmStraddle / Math.max(dteDays, 1)).toFixed(2)) : null;

  const atmExtrinsicTotal =
    (atmRow?.ce?.extrinsic ?? 0) + (atmRow?.pe?.extrinsic ?? 0);
  const extrinsicSharePct =
    atmStraddle !== null && atmStraddle > 0
      ? Number(((atmExtrinsicTotal / atmStraddle) * 100).toFixed(1))
      : null;

  const windowStart = Math.max(0, (atmIdx >= 0 ? atmIdx : 0) - 6);
  const windowEnd = Math.min(strikes.length, (atmIdx >= 0 ? atmIdx : 0) + 7);
  const premiumRows: PremiumRuleRow[] = strikes.slice(windowStart, windowEnd).map((s) => {
    const dist = atmStrike !== null ? s.strike - atmStrike : 0;
    const moneynessLabel = s.isAtm
      ? 'ATM'
      : dist < 0
        ? `${dist}`
        : `+${dist}`;
    const ceIv = s.ce?.ivPct ?? null;
    const peIv = s.pe?.ivPct ?? null;
    const ivSkew = ceIv !== null && peIv !== null ? Number((peIv - ceIv).toFixed(2)) : null;
    const basis =
      s.paritySyntheticSpot !== null && spot !== null
        ? Number((s.paritySyntheticSpot - spot).toFixed(2))
        : null;
    const avgExt = ((s.ce?.extrinsic ?? 0) + (s.pe?.extrinsic ?? 0)) / 2;
    const dailyDecayEst = Number((avgExt / Math.max(dteDays, 1)).toFixed(2));

    let efficiencySignal: PremiumRuleRow['efficiencySignal'] = 'FAIR / BALANCED';
    if (ivSkew !== null && ivSkew >= 2.2) efficiencySignal = 'CHEAP CALL';
    else if (ivSkew !== null && ivSkew <= -2.2) efficiencySignal = 'CHEAP PUT';
    else if ((ceIv ?? 0) >= 22 || (peIv ?? 0) >= 22) efficiencySignal = 'EXPENSIVE PREMIUM';
    else if (Math.abs(basis ?? 0) > (spot ?? 0) * 0.005) efficiencySignal = 'HEDGED';

    return {
      strike: s.strike,
      moneynessLabel,
      isAtm: s.isAtm,
      ceLtp: s.ce?.ltp ?? null,
      peLtp: s.pe?.ltp ?? null,
      straddle: s.straddlePrice,
      ceExtrinsic: s.ce?.extrinsic ?? null,
      peExtrinsic: s.pe?.extrinsic ?? null,
      ceIvPct: ceIv,
      peIvPct: peIv,
      ivSkewPct: ivSkew,
      syntheticBasis: basis,
      dailyDecayEst,
      efficiencySignal,
    };
  });

  const regimeLabel =
    expectedMovePct === null
      ? 'Unknown Volatility Regime'
      : expectedMovePct >= 2.6
        ? 'High Implied Move / Premium Seller Edge'
        : expectedMovePct <= 1.2
          ? 'Compressed Premium / Breakout Watch'
          : 'Normal Volatility / Balanced Carry';

  const bestFitLogicSummary = [
    `Writer Direction Rule (16/16 SS Match): Writer Put% > Writer Call% → BULLISH, else BEARISH across ITM / ATM / OTM / TTL.`,
    `Movement Rule: MOVEMENT = TGT − CLOSE; Down% + Up% = 100% (weighted Writer Call% + ATM pressure + Buyer OTM skew).`,
    `Straddle & Parity Rule: ATM (${atmStrike ?? '—'}) CE+PE = ₹${atmStraddle?.toFixed(2) ?? '—'} (±${expectedMovePct ?? '—'}%); Synthetic Spot ${syntheticSpot ?? '—'}.`,
    `Theta & Skew Rule: ${extrinsicSharePct ?? '—'}% pure time value (~₹${dailyThetaBurnPerStraddle ?? '—'}/day over ${dteDays} DTE); OTM skew ${skew25DeltaProxyPct !== null ? `${skew25DeltaProxyPct >= 0 ? '+' : ''}${skew25DeltaProxyPct}%` : '—'}.`,
  ];

  const excelScreener = buildExcelPremiumScreener({
    symbol,
    displayName,
    expiry,
    spot,
    futurePrice: futures?.price ?? null,
    atmStrike,
    atmStraddle,
    maxPain,
    supportLevel: supInfo.level,
    resistanceLevel: resInfo.level,
    strikes,
  });

  const premiumAnalysis: PremiumAnalysisSnapshot = {
    atmStrike,
    spot,
    dteDays,
    atmStraddle,
    expectedMovePct,
    upperBreakeven,
    lowerBreakeven,
    syntheticSpot,
    impliedBasis,
    callIvAtmPct,
    putIvAtmPct,
    skew25DeltaProxyPct,
    dailyThetaBurnPerStraddle,
    extrinsicSharePct,
    regimeLabel,
    bestFitLogicSummary,
    rows: premiumRows,
  };

  return {
    spot,
    futures,
    lotSize,
    atmStrike,
    maxCallOi,
    maxPutOi,
    maxCallChgOi,
    maxPutChgOi,
    maxCallVol,
    maxPutVol,
    strikes,
    verdict,
    greeks,
    liveConcepts,
    excelScreener,
    premiumAnalysis,
  };
}
