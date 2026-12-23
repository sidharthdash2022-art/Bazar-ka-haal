import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  normalizeIsoDate,
  parseNseOptionChainJson,
  verifyBridgeAuth,
} from './bridgeService.ts';
import { readDiskCache, writeDiskCache } from './diskCache.ts';

const TEST_CACHE_KEY = '__unit_test_bridge_roundtrip__';
const TEST_CACHE_FILE = path.resolve(process.cwd(), '.cache', `${TEST_CACHE_KEY}.json`);

after(() => {
  if (fs.existsSync(TEST_CACHE_FILE)) {
    fs.unlinkSync(TEST_CACHE_FILE);
  }
});

describe('bridgeService.normalizeIsoDate', () => {
  it('converts NSE DD-MMM-YYYY format to ISO YYYY-MM-DD', () => {
    assert.equal(normalizeIsoDate('29-Dec-2026'), '2026-12-29');
    assert.equal(normalizeIsoDate('5-Jan-2027'), '2027-01-05');
    assert.equal(normalizeIsoDate('2026-12-30'), '2026-12-30');
  });
});

describe('bridgeService.verifyBridgeAuth', () => {
  it('allows requests when BRIDGE_API_KEY is unset and enforces exact match when set', () => {
    const prev = process.env.BRIDGE_API_KEY;
    try {
      delete process.env.BRIDGE_API_KEY;
      assert.equal(verifyBridgeAuth(undefined).ok, true);

      process.env.BRIDGE_API_KEY = 'super-secret-bridge-token';
      assert.equal(verifyBridgeAuth(undefined).ok, false);
      assert.equal(verifyBridgeAuth('wrong-token').ok, false);
      assert.equal(verifyBridgeAuth('super-secret-bridge-token').ok, true);
    } finally {
      if (prev === undefined) delete process.env.BRIDGE_API_KEY;
      else process.env.BRIDGE_API_KEY = prev;
    }
  });
});

describe('bridgeService.parseNseOptionChainJson', () => {
  it('rejects disallowed symbols and empty payloads', () => {
    assert.equal(parseNseOptionChainJson('FAKEIDX', { records: { data: [] } }), null);
    assert.equal(parseNseOptionChainJson('NIFTY', null), null);
  });

  it('parses raw NSE records.data JSON and scales OI by lot size', () => {
    const parsed = parseNseOptionChainJson('NIFTY', {
      records: {
        timestamp: '23-Dec-2026 14:30:00',
        underlyingValue: 24520.5,
        data: [
          {
            strikePrice: 24500,
            expiryDate: '29-Dec-2026',
            CE: {
              lastPrice: 125.4,
              change: 10.4,
              underlyingValue: 24520.5,
              openInterest: 1000,
              changeinOpenInterest: 120,
              totalTradedVolume: 45000,
            },
            PE: {
              lastPrice: 98.2,
              change: -5.8,
              underlyingValue: 24520.5,
              openInterest: 1500,
              changeinOpenInterest: 200,
              totalTradedVolume: 52000,
            },
          },
        ],
      },
      futures: {
        expiry: '29-Dec-2026',
        price: 24595,
        prevClose: 24510,
        oi: 12500000,
        volume: 88000,
      },
    });

    assert.ok(parsed);
    assert.equal(parsed.symbol, 'NIFTY');
    assert.equal(parsed.tradeDate, '2026-12-23');
    assert.equal(parsed.spot, 24520.5);
    assert.equal(parsed.rows.length, 2);
    assert.deepEqual(parsed.expiries, ['2026-12-29']);

    const ce = parsed.rows.find((r) => r.optionType === 'CE')!;
    const pe = parsed.rows.find((r) => r.optionType === 'PE')!;
    assert.equal(ce.oi, 1000 * 65);
    assert.equal(ce.chgOi, 120 * 65);
    assert.equal(ce.prevClose, 115);
    assert.equal(pe.oi, 1500 * 65);
    assert.equal(pe.prevClose, 104);
    assert.equal(parsed.futures?.price, 24595);
  });
});

describe('diskCache', () => {
  it('round-trips JSON atomically to disk', () => {
    const ok = writeDiskCache(TEST_CACHE_KEY, { hello: 'nse', count: 42 });
    assert.equal(ok, true);
    const read = readDiskCache<{ hello: string; count: number }>(TEST_CACHE_KEY);
    assert.ok(read);
    assert.equal(read.value.hello, 'nse');
    assert.equal(read.value.count, 42);
    assert.ok(read.savedAt.length > 0);
  });
});
