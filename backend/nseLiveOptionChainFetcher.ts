import type { IndexOptionSymbol } from '../src/types/intel.ts';
import {
  parseNseOptionChainJson,
  type StoredBridgeOptionChain,
} from './bridgeService.ts';
import { readDiskCache, writeDiskCache } from './diskCache.ts';
import { EXCEL_CORE_INDICES } from './optionChainLogic.ts';

const NSE_HOME_URL = 'https://www.nseindia.com/';
const NSE_OC_PAGE_URL = 'https://www.nseindia.com/option-chain';
const NSE_OC_API_BASE = 'https://www.nseindia.com/api/option-chain-indices?symbol=';
const NSE_OC_CONTRACT_INFO_BASE = 'https://www.nseindia.com/api/option-chain-contract-info?symbol=';
const NSE_OC_V3_BASE = 'https://www.nseindia.com/api/option-chain-v3?type=Indices&symbol=';

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const COOKIE_TTL_MS = 15 * 60 * 1000;
const SYMBOL_CACHE_TTL_MS = 45 * 1000;
const BLOCK_COOLDOWN_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const SCHEDULER_SPACING_MS = 1_200;

const cookieJar = new Map<string, string>();
let cookieWarmedAt = 0;
let blockedUntil = 0;
let lastBlockStatus = 0;
let warmingPromise: Promise<boolean> | null = null;
let schedulerStarted = false;
let schedulerTickRunning = false;

const memoryCache = new Map<IndexOptionSymbol, { data: StoredBridgeOptionChain; fetchedAtMs: number }>();
const inflightBySymbol = new Map<IndexOptionSymbol, Promise<StoredBridgeOptionChain | null>>();
let activeSymbol: IndexOptionSymbol = 'NIFTY';

export function parseSetCookieHeaders(headers: Headers): Map<string, string> {
  const result = new Map<string, string>();
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList: string[] =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : (() => {
          const single = headers.get('set-cookie');
          return single ? [single] : [];
        })();

  for (const raw of rawList) {
    const firstPair = raw.split(';', 1)[0]?.trim();
    if (!firstPair) continue;
    const eqIdx = firstPair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPair.slice(0, eqIdx).trim();
    const value = firstPair.slice(eqIdx + 1).trim();
    if (name && value) {
      result.set(name, value);
    }
  }
  return result;
}

export function mergeCookieJars(jar: Map<string, string>, incoming: Map<string, string>): void {
  for (const [k, v] of incoming.entries()) {
    if (k && v) jar.set(k, v);
  }
}

export function formatCookieHeader(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function buildBrowserHeaders(extra?: Record<string, string>): Record<string, string> {
  const cookieHeader = formatCookieHeader(cookieJar);
  return {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
    Referer: NSE_OC_PAGE_URL,
    Connection: 'keep-alive',
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...extra,
  };
}

async function warmNseCookies(force = false): Promise<boolean> {
  if (!force && cookieJar.size > 0 && Date.now() - cookieWarmedAt < COOKIE_TTL_MS) {
    return true;
  }
  if (warmingPromise) return warmingPromise;

  warmingPromise = (async () => {
    try {
      const homeRes = await fetch(NSE_HOME_URL, {
        headers: buildBrowserHeaders({
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          Referer: NSE_HOME_URL,
        }),
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      mergeCookieJars(cookieJar, parseSetCookieHeaders(homeRes.headers));
      void homeRes.body?.cancel();

      const ocRes = await fetch(NSE_OC_PAGE_URL, {
        headers: buildBrowserHeaders({
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          Referer: NSE_HOME_URL,
        }),
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      mergeCookieJars(cookieJar, parseSetCookieHeaders(ocRes.headers));
      void ocRes.body?.cancel();

      if (ocRes.status === 403 && cookieJar.size === 0) {
        blockedUntil = Date.now() + BLOCK_COOLDOWN_MS;
        lastBlockStatus = 403;
        return false;
      }

      if (cookieJar.size > 0) {
        cookieWarmedAt = Date.now();
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      warmingPromise = null;
    }
  })();

  return warmingPromise;
}

async function fetchJsonWithCookies(url: string): Promise<{
  ok: boolean;
  status: number;
  json: unknown;
}> {
  try {
    const res = await fetch(url, {
      headers: buildBrowserHeaders(),
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    mergeCookieJars(cookieJar, parseSetCookieHeaders(res.headers));
    if (!res.ok) {
      void res.body?.cancel();
      return { ok: false, status: res.status, json: null };
    }
    const text = await res.text();
    if (!text || text.trimStart().startsWith('<')) {
      return { ok: false, status: res.status, json: null };
    }
    return { ok: true, status: res.status, json: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 0, json: null };
  }
}

async function fetchV3OptionChain(symbol: IndexOptionSymbol): Promise<StoredBridgeOptionChain | null> {
  const infoRes = await fetchJsonWithCookies(
    `${NSE_OC_CONTRACT_INFO_BASE}${encodeURIComponent(symbol)}`,
  );
  if (!infoRes.ok || !infoRes.json || typeof infoRes.json !== 'object') return null;

  const infoObj = infoRes.json as { expiryDates?: unknown };
  const rawExpiries = Array.isArray(infoObj.expiryDates)
    ? infoObj.expiryDates.map((x) => String(x)).filter(Boolean)
    : [];
  const targetExpiries = rawExpiries.slice(0, 2);
  if (targetExpiries.length === 0) return null;

  let mergedRows: StoredBridgeOptionChain['rows'] = [];
  let spot: number | null = null;
  let tradeDate = new Date().toISOString().slice(0, 10);
  const expirySet = new Set<string>();

  for (const exp of targetExpiries) {
    const v3Url = `${NSE_OC_V3_BASE}${encodeURIComponent(symbol)}&expiry=${encodeURIComponent(exp)}`;
    const v3Res = await fetchJsonWithCookies(v3Url);
    if (!v3Res.ok || !v3Res.json) continue;
    const parsed = parseNseOptionChainJson(symbol, v3Res.json);
    if (!parsed) continue;
    mergedRows = mergedRows.concat(parsed.rows);
    spot = spot ?? parsed.spot;
    tradeDate = parsed.tradeDate || tradeDate;
    for (const e of parsed.expiries) expirySet.add(e);
  }

  if (mergedRows.length === 0) return null;

  return {
    symbol,
    tradeDate,
    receivedAt: new Date().toISOString(),
    spot,
    futures: null,
    rows: mergedRows,
    expiries: Array.from(expirySet).sort(),
  };
}

export function markActiveOptionSymbol(symbol: IndexOptionSymbol): void {
  activeSymbol = symbol;
}

export function loadCachedLiveNseOptionChain(
  symbol: IndexOptionSymbol,
): StoredBridgeOptionChain | null {
  const mem = memoryCache.get(symbol);
  if (mem?.data?.rows?.length) return mem.data;

  const disk = readDiskCache<StoredBridgeOptionChain>(`live_oc_${symbol}`);
  if (disk?.value?.rows?.length) {
    memoryCache.set(symbol, { data: disk.value, fetchedAtMs: 0 });
    return disk.value;
  }
  return null;
}

export function getLiveNseFetcherStatus(): {
  blocked: boolean;
  blockedUntil: string | null;
  lastBlockStatus: number;
  cookieCount: number;
  cachedSymbols: string[];
} {
  return {
    blocked: Date.now() < blockedUntil,
    blockedUntil: Date.now() < blockedUntil ? new Date(blockedUntil).toISOString() : null,
    lastBlockStatus,
    cookieCount: cookieJar.size,
    cachedSymbols: Array.from(memoryCache.keys()).sort(),
  };
}

/**
 * Fetches live official NSE Option Chain JSON directly from www.nseindia.com.
 * Works cleanly on residential / Indian mobile IPs (e.g. Android Termux / local PC).
 * Politely backs off for 5 minutes if blocked (HTTP 403) in cloud containers.
 */
export async function fetchLiveNseOptionChain(
  symbol: IndexOptionSymbol,
  force = false,
): Promise<StoredBridgeOptionChain | null> {
  const existing = memoryCache.get(symbol);
  if (!force && existing && Date.now() - existing.fetchedAtMs < SYMBOL_CACHE_TTL_MS) {
    return existing.data;
  }

  if (Date.now() < blockedUntil) {
    return null;
  }

  const inflight = inflightBySymbol.get(symbol);
  if (inflight) return inflight;

  const task = (async (): Promise<StoredBridgeOptionChain | null> => {
    try {
      const warmed = await warmNseCookies(false);
      if (!warmed && Date.now() < blockedUntil) {
        return null;
      }

      const url = `${NSE_OC_API_BASE}${encodeURIComponent(symbol)}`;
      let res = await fetchJsonWithCookies(url);

      // On 401/403, refresh cookies once and retry politely
      if (!res.ok && (res.status === 401 || res.status === 403)) {
        cookieJar.clear();
        const rewarmed = await warmNseCookies(true);
        if (rewarmed) {
          res = await fetchJsonWithCookies(url);
        }
      }

      let parsed: StoredBridgeOptionChain | null =
        res.ok && res.json ? parseNseOptionChainJson(symbol, res.json) : null;

      // Fallback to option-chain-v3 if legacy endpoint changed/empty
      if (!parsed && res.status !== 403 && Date.now() >= blockedUntil) {
        parsed = await fetchV3OptionChain(symbol);
      }

      if (parsed && parsed.rows.length > 0) {
        blockedUntil = 0;
        lastBlockStatus = 0;
        memoryCache.set(symbol, { data: parsed, fetchedAtMs: Date.now() });
        writeDiskCache(`live_oc_${symbol}`, parsed);
        return parsed;
      }

      if (res.status === 403 || res.status === 429) {
        blockedUntil = Date.now() + BLOCK_COOLDOWN_MS;
        lastBlockStatus = res.status;
      }
      return null;
    } finally {
      inflightBySymbol.delete(symbol);
    }
  })();

  inflightBySymbol.set(symbol, task);
  return task;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runSchedulerCycle(): Promise<void> {
  if (schedulerTickRunning || Date.now() < blockedUntil) return;
  schedulerTickRunning = true;
  try {
    // Always fetch active symbol first so the user's open chart is freshest
    const ordered: IndexOptionSymbol[] = [
      activeSymbol,
      ...EXCEL_CORE_INDICES.map((x) => x.symbol).filter((s) => s !== activeSymbol),
    ];

    for (const sym of ordered) {
      if (Date.now() < blockedUntil) break;
      await fetchLiveNseOptionChain(sym, true);
      await sleep(SCHEDULER_SPACING_MS);
    }
  } finally {
    schedulerTickRunning = false;
  }
}

/**
 * Starts the polite background 60s direct NSE Option Chain updater.
 * On cloud containers that return 403, it immediately backs off for 5 minutes
 * and stays silent. On Termux / local PC it streams fresh live OI every minute.
 */
export function startLiveOptionChainScheduler(intervalSec = 60): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const intervalMs = Math.max(30, intervalSec) * 1000;

  // Kick off shortly after startup without blocking server listen
  const startupTimer = setTimeout(() => {
    void runSchedulerCycle().catch(() => {});
  }, 4_000);
  startupTimer.unref?.();

  const loopTimer = setInterval(() => {
    void runSchedulerCycle().catch(() => {});
  }, intervalMs);
  loopTimer.unref?.();
}
