import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCookieHeader,
  mergeCookieJars,
  parseSetCookieHeaders,
} from './nseLiveOptionChainFetcher';
import { buildIstTimeLabel, computeShiftState } from './optionChainService';

test('parseSetCookieHeaders extracts name=value pairs and strips attributes', () => {
  const headers = new Headers();
  headers.append('set-cookie', 'nsit=abc123; Path=/; HttpOnly; Secure');
  headers.append('set-cookie', 'nseappid=xyz_99; Domain=.nseindia.com; SameSite=Lax');
  headers.append('set-cookie', 'empty=; Path=/');

  const parsed = parseSetCookieHeaders(headers);
  assert.equal(parsed.get('nsit'), 'abc123');
  assert.equal(parsed.get('nseappid'), 'xyz_99');
  assert.equal(parsed.has('empty'), false);
  assert.equal(parsed.size, 2);
});

test('mergeCookieJars updates existing keys and formatCookieHeader formats properly', () => {
  const jar = new Map<string, string>([['nsit', 'old']]);
  const incoming = new Map<string, string>([
    ['nsit', 'new'],
    ['bm_sv', 'token42'],
  ]);

  mergeCookieJars(jar, incoming);
  assert.equal(jar.get('nsit'), 'new');
  assert.equal(jar.get('bm_sv'), 'token42');
  assert.equal(formatCookieHeader(jar), 'nsit=new; bm_sv=token42');
});

test('buildIstTimeLabel formats UTC timestamp into Asia/Kolkata HH:MM', () => {
  // 2026-12-23T09:00:00.000Z === 14:30 IST
  const label = buildIstTimeLabel('2026-12-23T09:00:00.000Z');
  assert.equal(label, '14:30');
  assert.equal(buildIstTimeLabel('not-a-date'), '—');
});

test('computeShiftState detects SFB/RFT shifts and avoids double-counting identical timestamps', () => {
  const t1 = '2026-12-23T09:00:00.000Z';
  const t2 = '2026-12-23T09:01:00.000Z';

  const first = computeShiftState(undefined, 24400, 24700, 24500, t1);
  assert.equal(first.updated.tickCount, 1);
  assert.equal(first.sShifted, false);
  assert.equal(first.rShifted, false);
  assert.equal(first.spotChange, null);

  // Same timestamp must not increment tickCount
  const same = computeShiftState(first.updated, 24400, 24700, 24500, t1);
  assert.equal(same.updated.tickCount, 1);

  // New timestamp with shifted support & spot movement
  const second = computeShiftState(first.updated, 24500, 24700, 24525, t2);
  assert.equal(second.updated.tickCount, 2);
  assert.equal(second.sShifted, true);
  assert.equal(second.rShifted, false);
  assert.equal(second.updated.supportShiftedFrom, 24400);
  assert.equal(second.spotChange, 25);
  assert.equal(second.spotChangePct, 0.1);
});
