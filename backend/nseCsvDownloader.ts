import crypto from 'node:crypto';
import { isAllowedExternalUrl, isHtmlPayload } from '../src/utils/nseParsers.ts';

export interface DownloadResult {
  ok: boolean;
  status: number;
  url: string;
  finalUrl: string;
  contentType: string;
  buffer: Buffer;
  text: string;
  hash: string;
  attempts: number;
  error?: string;
}

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json,text/csv,application/zip,*/*',
  'Accept-Language': 'en-IN,en;q=0.9',
  Referer: 'https://www.nseindia.com/',
};

// Also allow official NSDL FPI & SEBI public feeds
const EXTRA_ALLOWED_HOSTS = new Set([
  'www.fpi.nsdl.co.in',
  'fpi.nsdl.co.in',
  'www.sebi.gov.in',
  'sebi.gov.in',
]);

export function isAllowedMarketSourceUrl(rawUrl: string): boolean {
  if (isAllowedExternalUrl(rawUrl)) return true;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return EXTRA_ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function downloadWithBackoff(
  url: string,
  options?: {
    timeoutMs?: number;
    maxRetries?: number;
    expectCsvOrBinary?: boolean;
    headers?: Record<string, string>;
  },
): Promise<DownloadResult> {
  const timeoutMs = options?.timeoutMs ?? 12000;
  const maxRetries = options?.maxRetries ?? 2;
  const expectCsvOrBinary = options?.expectCsvOrBinary ?? false;

  if (!isAllowedMarketSourceUrl(url)) {
    return {
      ok: false,
      status: 0,
      url,
      finalUrl: url,
      contentType: '',
      buffer: Buffer.alloc(0),
      text: '',
      hash: '',
      attempts: 0,
      error: 'Host rejected by outbound allowlist',
    };
  }

  let lastError = 'Request failed';
  let lastStatus = 0;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        headers: { ...DEFAULT_HEADERS, ...(options?.headers ?? {}) },
        redirect: 'follow',
        signal: controller.signal,
      });

      lastStatus = res.status;

      if (!isAllowedMarketSourceUrl(res.url)) {
        return {
          ok: false,
          status: res.status,
          url,
          finalUrl: res.url,
          contentType: '',
          buffer: Buffer.alloc(0),
          text: '',
          hash: '',
          attempts: attempt,
          error: 'Redirected to disallowed host',
        };
      }

      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const contentType = res.headers.get('content-type') ?? '';
      const text = buffer.toString('utf8');

      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        // Do not retry 404 (archive file not published for holiday/future date)
        if (res.status === 404) {
          return {
            ok: false,
            status: res.status,
            url,
            finalUrl: res.url,
            contentType,
            buffer: Buffer.alloc(0),
            text: '',
            hash: '',
            attempts: attempt,
            error: 'HTTP 404 (Not published for this date)',
          };
        }
      } else if (expectCsvOrBinary && buffer.length > 0 && isHtmlPayload(text)) {
        lastError = 'Received HTML error page instead of report file';
      } else if (buffer.length < 10) {
        lastError = 'Received empty response payload';
      } else {
        const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
        return {
          ok: true,
          status: res.status,
          url,
          finalUrl: res.url,
          contentType,
          buffer,
          text,
          hash,
          attempts: attempt,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error';
    } finally {
      clearTimeout(timer);
    }

    if (attempt <= maxRetries) {
      // Exponential backoff: 250ms, 700ms
      const backoffMs = Math.min(2000, 250 * Math.pow(2.5, attempt - 1));
      await sleep(backoffMs);
    }
  }

  return {
    ok: false,
    status: lastStatus,
    url,
    finalUrl: url,
    contentType: '',
    buffer: Buffer.alloc(0),
    text: '',
    hash: '',
    attempts: maxRetries + 1,
    error: lastError,
  };
}
