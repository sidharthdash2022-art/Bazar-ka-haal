import crypto from 'node:crypto';
import type { BridgeStatus, IndexOptionSymbol } from '../src/types/intel.ts';
import { listDiskCacheKeys, readDiskCache, writeDiskCache } from './diskCache.ts';
import {
  INDEX_OPTION_ORDER,
  type RawFoFutureRow,
  type RawFoOptionRow,
} from './optionChainLogic.ts';

export interface StoredBridgeOptionChain {
  symbol: IndexOptionSymbol;
  tradeDate: string;
  receivedAt: string;
  spot: number | null;
  futures: RawFoFutureRow | null;
  rows: RawFoOptionRow[];
  expiries: string[];
}

const VALID_SYMBOLS = new Set<string>(INDEX_OPTION_ORDER);
const LOT_SIZE_DEFAULTS: Record<IndexOptionSymbol, number> = {
  NIFTY: 65,
  BANKNIFTY: 30,
  FINNIFTY: 60,
  MIDCPNIFTY: 120,
  NIFTYNXT50: 25,
  NIFTYFPI: 50,
};

const MONTH_MAP: Record<string, string> = {
  JAN: '01',
  FEB: '02',
  MAR: '03',
  APR: '04',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AUG: '08',
  SEP: '09',
  OCT: '10',
  NOV: '11',
  DEC: '12',
};

const bridgeMeta = {
  lastPushAt: null as string | null,
  optionChainTicks: 0,
  participantTicks: 0,
  archiveTicks: 0,
  lastSymbols: new Set<string>(),
};

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Converts NSE date strings like "29-Dec-2026" or "2026-12-29" -> "2026-12-29".
 */
export function normalizeIsoDate(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = MONTH_MAP[m[2].toUpperCase()];
    if (mm) return `${m[3]}-${mm}-${dd}`;
  }
  return s;
}

/**
 * Constant-time check against BRIDGE_API_KEY env var when configured.
 * If BRIDGE_API_KEY is empty/unset, bridge push is allowed in dev preview mode.
 */
export function verifyBridgeAuth(providedHeader: string | undefined): {
  ok: boolean;
  reason?: string;
} {
  const expected = (process.env.BRIDGE_API_KEY ?? '').trim();
  if (!expected) return { ok: true };
  const got = (providedHeader ?? '').trim();
  if (!got) return { ok: false, reason: 'Missing X-Bridge-Key header' };
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(got, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'Invalid X-Bridge-Key token' };
  }
  return { ok: true };
}

/**
 * Pure converter: parses raw NSE option-chain JSON (`records.data`) into RawFoOptionRow[].
 */
export function parseNseOptionChainJson(
  rawSymbol: unknown,
  payload: unknown,
  fallbackExpiry?: string,
): StoredBridgeOptionChain | null {
  const symUpper = String(rawSymbol ?? '').trim().toUpperCase();
  if (!VALID_SYMBOLS.has(symUpper)) return null;
  const symbol = symUpper as IndexOptionSymbol;

  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const records =
    obj.records && typeof obj.records === 'object'
      ? (obj.records as Record<string, unknown>)
      : obj;
  const filtered =
    obj.filtered && typeof obj.filtered === 'object'
      ? (obj.filtered as Record<string, unknown>)
      : null;

  const dataArr =
    Array.isArray(records.data) && records.data.length > 0
      ? records.data
      : filtered && Array.isArray(filtered.data) && filtered.data.length > 0
        ? filtered.data
        : Array.isArray(obj.rows) && obj.rows.length > 0
          ? obj.rows
          : null;
  if (!dataArr || dataArr.length === 0) return null;

  const rawSpot = toNum(records.underlyingValue ?? obj.underlyingValue ?? obj.spot, 0);
  const spot = rawSpot > 0 ? rawSpot : null;
  const tsRaw = String(records.timestamp ?? obj.timestamp ?? '');
  const tradeDate =
    normalizeIsoDate(tsRaw.split(' ')[0]) || new Date().toISOString().slice(0, 10);
  const lotSize = toNum(obj.lotSize, LOT_SIZE_DEFAULTS[symbol]);
  const normalizedFallbackExpiry = fallbackExpiry ? normalizeIsoDate(fallbackExpiry) : '';

  const rows: RawFoOptionRow[] = [];
  const expirySet = new Set<string>();

  for (const item of dataArr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    // Case A: Already normalized RawFoOptionRow-like object
    if (rec.optionType === 'CE' || rec.optionType === 'PE') {
      const strike = toNum(rec.strike, 0);
      const expiry = normalizeIsoDate(rec.expiry) || normalizedFallbackExpiry;
      if (strike <= 0 || !expiry) continue;
      expirySet.add(expiry);
      const ltp = toNum(rec.ltp, 0);
      rows.push({
        tradeDate: normalizeIsoDate(rec.tradeDate) || tradeDate,
        symbol,
        expiry,
        strike,
        optionType: rec.optionType,
        open: toNum(rec.open, ltp),
        high: toNum(rec.high, ltp),
        low: toNum(rec.low, ltp),
        close: toNum(rec.close, ltp),
        ltp,
        prevClose: toNum(rec.prevClose, Math.max(0, ltp - toNum(rec.change, 0))),
        underlying: toNum(rec.underlying, spot ?? 0),
        settlement: toNum(rec.settlement, ltp),
        oi: Math.max(0, Math.round(toNum(rec.oi, 0))),
        chgOi: Math.round(toNum(rec.chgOi, 0)),
        volume: Math.max(0, Math.round(toNum(rec.volume, 0))),
        lotSize: toNum(rec.lotSize, lotSize) || 1,
      });
      continue;
    }

    // Case B: Raw NSE option-chain-indices / option-chain-v3 record entry
    const ceObj = rec.CE && typeof rec.CE === 'object' ? (rec.CE as Record<string, unknown>) : null;
    const peObj = rec.PE && typeof rec.PE === 'object' ? (rec.PE as Record<string, unknown>) : null;
    const strike = toNum(
      rec.strikePrice ?? ceObj?.strikePrice ?? peObj?.strikePrice,
      0,
    );
    const expiry =
      normalizeIsoDate(
        rec.expiryDate ??
          (typeof rec.expiryDates === 'string' ? rec.expiryDates : undefined) ??
          ceObj?.expiryDate ??
          peObj?.expiryDate ??
          normalizedFallbackExpiry,
      ) || normalizedFallbackExpiry;
    if (strike <= 0 || !expiry) continue;

    for (const side of ['CE', 'PE'] as const) {
      const l = side === 'CE' ? ceObj : peObj;
      if (!l) continue;
      const ltp = toNum(l.lastPrice, 0);
      const chg = toNum(l.change, 0);
      const und = toNum(l.underlyingValue, spot ?? 0);
      const oiContracts = toNum(l.openInterest, 0);
      const chgOiContracts = toNum(l.changeinOpenInterest, 0);
      const volContracts = toNum(l.totalTradedVolume, 0);

      expirySet.add(expiry);
      rows.push({
        tradeDate,
        symbol,
        expiry,
        strike,
        optionType: side,
        open: ltp,
        high: ltp,
        low: ltp,
        close: ltp,
        ltp,
        prevClose: Math.max(0, Number((ltp - chg).toFixed(2))),
        underlying: und,
        settlement: ltp,
        // NSE live JSON reports OI in contracts; multiply by lotSize to match Bhavcopy units
        oi: Math.max(0, Math.round(oiContracts * lotSize)),
        chgOi: Math.round(chgOiContracts * lotSize),
        volume: Math.max(0, Math.round(volContracts)),
        lotSize,
      });
    }
  }

  if (rows.length === 0) return null;

  let futures: RawFoFutureRow | null = null;
  if (obj.futures && typeof obj.futures === 'object') {
    const f = obj.futures as Record<string, unknown>;
    const fPrice = toNum(f.price, 0);
    if (fPrice > 0) {
      futures = {
        tradeDate,
        symbol,
        expiry: normalizeIsoDate(f.expiry) || Array.from(expirySet).sort()[0] || tradeDate,
        price: fPrice,
        prevClose: toNum(f.prevClose, fPrice),
        underlying: spot ?? fPrice,
        oi: Math.max(0, Math.round(toNum(f.oi, 0))),
        volume: Math.max(0, Math.round(toNum(f.volume, 0))),
      };
    }
  }

  return {
    symbol,
    tradeDate,
    receivedAt: new Date().toISOString(),
    spot: spot ?? rows.find((r) => r.underlying > 0)?.underlying ?? null,
    futures,
    rows,
    expiries: Array.from(expirySet).sort(),
  };
}

export function saveBridgeOptionChain(data: StoredBridgeOptionChain): void {
  writeDiskCache(`bridge_oc_${data.symbol}`, data);
  bridgeMeta.lastPushAt = data.receivedAt;
  bridgeMeta.optionChainTicks += 1;
  bridgeMeta.lastSymbols.add(data.symbol);
}

export function loadBridgeOptionChain(symbol: IndexOptionSymbol): StoredBridgeOptionChain | null {
  const cached = readDiskCache<StoredBridgeOptionChain>(`bridge_oc_${symbol}`);
  if (!cached || !cached.value?.rows?.length) return null;
  return cached.value;
}

export function recordParticipantBridgePush(): void {
  bridgeMeta.lastPushAt = new Date().toISOString();
  bridgeMeta.participantTicks += 1;
}

export function recordArchiveBridgePush(): void {
  bridgeMeta.lastPushAt = new Date().toISOString();
  bridgeMeta.archiveTicks += 1;
}

export function getBridgeStatus(): BridgeStatus {
  const files = listDiskCacheKeys();
  const active =
    bridgeMeta.lastPushAt !== null &&
    Date.now() - Date.parse(bridgeMeta.lastPushAt) < 10 * 60 * 1000;
  return {
    active,
    authRequired: Boolean((process.env.BRIDGE_API_KEY ?? '').trim()),
    lastPushAt: bridgeMeta.lastPushAt,
    optionChainTicks: bridgeMeta.optionChainTicks,
    participantTicks: bridgeMeta.participantTicks,
    archiveTicks: bridgeMeta.archiveTicks,
    lastSymbols: Array.from(bridgeMeta.lastSymbols).sort(),
    cachedFiles: files.slice(0, 20),
    scriptDownloadPath: '/api/bridge/script',
  };
}
