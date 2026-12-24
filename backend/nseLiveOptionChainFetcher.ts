import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { IndexOptionSymbol } from '../src/types/intel.ts';
import {
  parseNseOptionChainJson,
  type StoredBridgeOptionChain,
} from './bridgeService.ts';
import { readDiskCache, writeDiskCache } from './diskCache.ts';
import { EXCEL_CORE_INDICES, INDEX_OPTION_ORDER } from './optionChainLogic.ts';

const execFileAsync = promisify(execFile);

const NSE_HOME_URL = 'https://www.nseindia.com/';
const NSE_OC_PAGE_URL = 'https://www.nseindia.com/option-chain';
const NSE_OC_API_BASE = 'https://www.nseindia.com/api/option-chain-indices?symbol=';
const NSE_OC_CONTRACT_INFO_BASE = 'https://www.nseindia.com/api/option-chain-contract-info?symbol=';
const NSE_OC_V3_BASE = 'https://www.nseindia.com/api/option-chain-v3?type=Indices&symbol=';

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const COOKIE_TTL_MS = 12 * 60 * 1000;
const SYMBOL_CACHE_TTL_MS = 45 * 1000;
const BLOCK_COOLDOWN_MS = 3 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const SCHEDULER_SPACING_MS = 1_500;
const CURL_COOKIE_JAR_PATH = path.join(os.tmpdir(), 'quantaxial_nse_cookies.txt');

const ALLOWED_SYMBOLS = new Set<string>(INDEX_OPTION_ORDER);

const cookieJar = new Map<string, string>();
let cookieWarmedAt = 0;
let curlCookieWarmedAt = 0;
let curlUnavailable = false;
let blockedUntil = 0;
let lastBlockStatus = 0;
let lastAttemptError: string | null = null;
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

function buildHtmlHeaders(referer: string): Record<string, string> {
  const cookieHeader = formatCookieHeader(cookieJar);
  return {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
    'Accept-Encoding': 'gzip, deflate, br',
    Referer: referer,
    'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': referer === NSE_HOME_URL ? 'none' : 'same-origin',
    'Upgrade-Insecure-Requests': '1',
    Connection: 'keep-alive',
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
  };
}

function buildApiHeaders(extra?: Record<string, string>): Record<string, string> {
  const cookieHeader = formatCookieHeader(cookieJar);
  return {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
    'Accept-Encoding': 'gzip, deflate, br',
    Referer: NSE_OC_PAGE_URL,
    'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    'X-Requested-With': 'XMLHttpRequest',
    Connection: 'keep-alive',
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...extra,
  };
}

function recordBlock(status: number, reason: string): void {
  blockedUntil = Date.now() + BLOCK_COOLDOWN_MS;
  lastBlockStatus = status;
  lastAttemptError = reason;
  console.warn(`[LiveNSE] Backing off 3m: ${reason}`);
}

async function warmNseCookies(force = false): Promise<boolean> {
  if (!force && cookieJar.size > 0 && Date.now() - cookieWarmedAt < COOKIE_TTL_MS) {
    return true;
  }
  if (warmingPromise) return warmingPromise;

  warmingPromise = (async () => {
    try {
      const homeRes = await fetch(NSE_HOME_URL, {
        headers: buildHtmlHeaders(NSE_HOME_URL),
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      mergeCookieJars(cookieJar, parseSetCookieHeaders(homeRes.headers));
      void homeRes.body?.cancel();

      const ocRes = await fetch(NSE_OC_PAGE_URL, {
        headers: buildHtmlHeaders(NSE_HOME_URL),
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      mergeCookieJars(cookieJar, parseSetCookieHeaders(ocRes.headers));
      void ocRes.body?.cancel();

      if (cookieJar.size > 0) {
        cookieWarmedAt = Date.now();
        return true;
      }
      lastAttemptError = `Warm-up HTTP ${ocRes.status} (no cookies)`;
      lastBlockStatus = ocRes.status;
      return false;
    } catch (err) {
      lastAttemptError = err instanceof Error ? err.message : 'Cookie warm-up failed';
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
  note?: string;
}> {
  try {
    const res = await fetch(url, {
      headers: buildApiHeaders(),
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    mergeCookieJars(cookieJar, parseSetCookieHeaders(res.headers));
    if (!res.ok) {
      void res.body?.cancel();
      return { ok: false, status: res.status, json: null, note: `HTTP ${res.status}` };
    }
    const text = await res.text();
    if (!text || text.trimStart().startsWith('<')) {
      return { ok: false, status: res.status, json: null, note: 'HTML challenge instead of JSON' };
    }
    return { ok: true, status: res.status, json: JSON.parse(text) as unknown };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      json: null,
      note: err instanceof Error ? err.message : 'Network error',
    };
  }
}

/**
 * Fallback via system curl (HTTP/2 + OpenSSL TLS fingerprint).
 * Often succeeds on Android Termux / home PC when Node undici fetch gets HTTP 403.
 */
async function curlFetchJson(url: string, forceWarm = false): Promise<{
  ok: boolean;
  status: number;
  json: unknown;
  note?: string;
}> {
  if (curlUnavailable) {
    return { ok: false, status: 0, json: null, note: 'curl unavailable' };
  }
  try {
    const needWarm =
      forceWarm ||
      !fs.existsSync(CURL_COOKIE_JAR_PATH) ||
      Date.now() - curlCookieWarmedAt > COOKIE_TTL_MS;

    if (needWarm) {
      await execFileAsync(
        'curl',
        [
          '-sS',
          '-L',
          '--compressed',
          '--max-time',
          '12',
          '-A',
          BROWSER_USER_AGENT,
          '-H',
          'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          '-H',
          'Accept-Language: en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
          '-H',
          'Sec-Fetch-Dest: document',
          '-H',
          'Sec-Fetch-Mode: navigate',
          '-H',
          'Sec-Fetch-Site: none',
          '-c',
          CURL_COOKIE_JAR_PATH,
          '-b',
          CURL_COOKIE_JAR_PATH,
          '-o',
          '/dev/null',
          NSE_OC_PAGE_URL,
        ],
        { timeout: REQUEST_TIMEOUT_MS + 2000, maxBuffer: 2 * 1024 * 1024 },
      );
      curlCookieWarmedAt = Date.now();
    }

    const { stdout } = await execFileAsync(
      'curl',
      [
        '-sS',
        '-L',
        '--compressed',
        '--max-time',
        '12',
        '-w',
        '\n__HTTP_CODE__:%{http_code}',
        '-A',
        BROWSER_USER_AGENT,
        '-H',
        'Accept: application/json, text/plain, */*',
        '-H',
        'Accept-Language: en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
        '-H',
        `Referer: ${NSE_OC_PAGE_URL}`,
        '-H',
        'X-Requested-With: XMLHttpRequest',
        '-H',
        'Sec-Fetch-Dest: empty',
        '-H',
        'Sec-Fetch-Mode: cors',
        '-H',
        'Sec-Fetch-Site: same-origin',
        '-b',
        CURL_COOKIE_JAR_PATH,
        '-c',
        CURL_COOKIE_JAR_PATH,
        url,
      ],
      { timeout: REQUEST_TIMEOUT_MS + 2000, maxBuffer: 12 * 1024 * 1024 },
    );

    const marker = '\n__HTTP_CODE__:';
    const idx = stdout.lastIndexOf(marker);
    const body = idx >= 0 ? stdout.slice(0, idx) : stdout;
    const status = idx >= 0 ? Number(stdout.slice(idx + marker.length).trim()) || 0 : 0;

    if (status < 200 || status >= 300) {
      return { ok: false, status, json: null, note: `curl HTTP ${status}` };
    }
    const trimmed = body.trimStart();
    if (!trimmed || trimmed.startsWith('<')) {
      return { ok: false, status, json: null, note: 'curl got HTML challenge' };
    }
    return { ok: true, status, json: JSON.parse(trimmed) as unknown };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      curlUnavailable = true;
      return { ok: false, status: 0, json: null, note: 'curl not installed' };
    }
    return {
      ok: false,
      status: 0,
      json: null,
      note: err instanceof Error ? `curl error: ${err.message}` : 'curl failed',
    };
  }
}

async function fetchV3OptionChain(
  symbol: IndexOptionSymbol,
  useCurl: boolean,
): Promise<{ data: StoredBridgeOptionChain | null; status: number; note?: string }> {
  const fetcher = useCurl ? curlFetchJson : fetchJsonWithCookies;
  const infoRes = await fetcher(
    `${NSE_OC_CONTRACT_INFO_BASE}${encodeURIComponent(symbol)}`,
  );
  if (!infoRes.ok || !infoRes.json || typeof infoRes.json !== 'object') {
    return { data: null, status: infoRes.status, note: infoRes.note };
  }

  const infoObj = infoRes.json as { expiryDates?: unknown };
  const rawExpiries = Array.isArray(infoObj.expiryDates)
    ? infoObj.expiryDates.map((x) => String(x)).filter(Boolean)
    : [];
  const targetExpiries = rawExpiries.slice(0, 2);
  if (targetExpiries.length === 0) {
    return { data: null, status: infoRes.status, note: 'No expiryDates in contract-info' };
  }

  let mergedRows: StoredBridgeOptionChain['rows'] = [];
  let spot: number | null = null;
  let tradeDate = new Date().toISOString().slice(0, 10);
  const expirySet = new Set<string>();
  let lastDiag = '';

  for (const exp of targetExpiries) {
    const v3Url = `${NSE_OC_V3_BASE}${encodeURIComponent(symbol)}&expiry=${encodeURIComponent(exp)}`;
    const v3Res = await fetcher(v3Url);
    if (!v3Res.ok || !v3Res.json) {
      lastDiag = `v3 ${exp} -> ${v3Res.note ?? `HTTP ${v3Res.status}`}`;
      continue;
    }
    const parsed = parseNseOptionChainJson(symbol, v3Res.json, exp);
    if (!parsed) {
      const root = v3Res.json as Record<string, unknown>;
      const recs = root.records && typeof root.records === 'object' ? (root.records as Record<string, unknown>) : null;
      const filt = root.filtered && typeof root.filtered === 'object' ? (root.filtered as Record<string, unknown>) : null;
      const rLen = Array.isArray(recs?.data) ? recs.data.length : -1;
      const fLen = Array.isArray(filt?.data) ? filt.data.length : -1;
      const sample =
        Array.isArray(recs?.data) && recs.data[0] && typeof recs.data[0] === 'object'
          ? Object.keys(recs.data[0] as Record<string, unknown>).join(',')
          : Array.isArray(filt?.data) && filt.data[0] && typeof filt.data[0] === 'object'
            ? Object.keys(filt.data[0] as Record<string, unknown>).join(',')
            : Object.keys(root).join(',');
      lastDiag = `v3 ${exp} keys=[${sample}] rLen=${rLen} fLen=${fLen}`;
      continue;
    }
    mergedRows = mergedRows.concat(parsed.rows);
    spot = spot ?? parsed.spot;
    tradeDate = parsed.tradeDate || tradeDate;
    for (const e of parsed.expiries) expirySet.add(e);
  }

  if (mergedRows.length === 0) {
    return { data: null, status: 200, note: lastDiag || 'Empty v3 rows' };
  }

  return {
    data: {
      symbol,
      tradeDate,
      receivedAt: new Date().toISOString(),
      spot,
      futures: null,
      rows: mergedRows,
      expiries: Array.from(expirySet).sort(),
    },
    status: 200,
  };
}

export function markActiveOptionSymbol(symbol: IndexOptionSymbol): void {
  if (ALLOWED_SYMBOLS.has(symbol)) {
    activeSymbol = symbol;
  }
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
  lastError: string | null;
  cookieCount: number;
  cachedSymbols: string[];
} {
  return {
    blocked: Date.now() < blockedUntil,
    blockedUntil: Date.now() < blockedUntil ? new Date(blockedUntil).toISOString() : null,
    lastBlockStatus,
    lastError: lastAttemptError,
    cookieCount: cookieJar.size,
    cachedSymbols: Array.from(memoryCache.keys()).sort(),
  };
}

/**
 * Fetches live official NSE Option Chain JSON directly from www.nseindia.com.
 * Strategy:
 * 1) Node.js fetch with browser Client-Hint + Sec-Fetch cookies (legacy + v3)
 * 2) System curl fallback (OpenSSL / HTTP/2 TLS fingerprint) if Node fetch gets 401/403
 * Persists last valid snapshot to `.cache/live_oc_<SYMBOL>.json`.
 */
export async function fetchLiveNseOptionChain(
  symbol: IndexOptionSymbol,
  force = false,
): Promise<StoredBridgeOptionChain | null> {
  if (!ALLOWED_SYMBOLS.has(symbol)) return null;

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
      const legacyUrl = `${NSE_OC_API_BASE}${encodeURIComponent(symbol)}`;

      // Attempt 1: Native Node fetch (legacy -> rewarm -> v3)
      await warmNseCookies(false);
      let res = await fetchJsonWithCookies(legacyUrl);

      if (!res.ok && (res.status === 401 || res.status === 403)) {
        cookieJar.clear();
        const rewarmed = await warmNseCookies(true);
        if (rewarmed) {
          res = await fetchJsonWithCookies(legacyUrl);
        }
      }

      let parsed: StoredBridgeOptionChain | null =
        res.ok && res.json ? parseNseOptionChainJson(symbol, res.json) : null;
      let lastNote = res.note ?? (res.ok ? 'Empty NSE JSON payload' : `HTTP ${res.status}`);
      let lastStatus = res.status;

      if (!parsed) {
        const v3Attempt = await fetchV3OptionChain(symbol, false);
        parsed = v3Attempt.data;
        if (!parsed) {
          lastNote = v3Attempt.note ?? lastNote;
          lastStatus = v3Attempt.status || lastStatus;
        }
      }

      // Attempt 2: curl fallback (great on Termux when Node undici TLS gets 403)
      if (!parsed && !curlUnavailable) {
        const curlLegacy = await curlFetchJson(legacyUrl, false);
        if (curlLegacy.ok && curlLegacy.json) {
          parsed = parseNseOptionChainJson(symbol, curlLegacy.json);
        }
        if (!parsed) {
          const curlV3 = await fetchV3OptionChain(symbol, true);
          parsed = curlV3.data;
          if (!parsed) {
            lastNote = curlV3.note || curlLegacy.note || lastNote;
            lastStatus = curlV3.status || curlLegacy.status || lastStatus;
          }
        }
      }

      if (parsed && parsed.rows.length > 0) {
        blockedUntil = 0;
        lastBlockStatus = 0;
        lastAttemptError = null;
        memoryCache.set(symbol, { data: parsed, fetchedAtMs: Date.now() });
        writeDiskCache(`live_oc_${symbol}`, parsed);
        return parsed;
      }

      lastAttemptError = lastNote;
      lastBlockStatus = lastStatus;
      if (lastStatus === 403 || lastStatus === 429 || lastStatus === 401) {
        recordBlock(lastStatus, `NSE live ${lastNote}`);
      } else {
        console.warn(`[LiveNSE] ${symbol} fetch fell back: ${lastNote}`);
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

export function startLiveOptionChainScheduler(intervalSec = 60): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const intervalMs = Math.max(30, intervalSec) * 1000;

  const startupTimer = setTimeout(() => {
    void runSchedulerCycle().catch(() => {});
  }, 4_000);
  startupTimer.unref?.();

  const loopTimer = setInterval(() => {
    void runSchedulerCycle().catch(() => {});
  }, intervalMs);
  loopTimer.unref?.();
}
