import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBan2DComparison,
  buildMarket2DComparison,
  buildNetPositioning2D,
  buildParticipant2DComparison,
  discoverLinksFromHtml,
  filterParticipantColumns,
  isAllowedExternalUrl,
  parseBanCsv,
  parseCsvLine,
  parseParticipantCsv,
  serializeTableToCsv,
} from './nseParsers';

const SAMPLE_OI_CURRENT = `""Participant wise Open Interest (no. of contracts) in Equity Derivatives as on Dec 21, 2026"",,,,,,,,,,,,,,
Client Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short       ,Total Long Contracts      ,Total Short Contracts
Client,183229,71151,3416299,294819,15521218,11194202
FII,45190,145279,3483973,2781522,5849459,5305948
TOTAL,228419,216430,6900272,3076341,21370677,16500150`;

const SAMPLE_OI_PREV = `""Participant wise Open Interest (no. of contracts) in Equity Derivatives as on Dec 18, 2026"",,,,,,,,,,,,,,
Client Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short       ,Total Long Contracts      ,Total Short Contracts
Client,171363,72725,3363476,295019,14112319,10139305
FII,50000,140000,3400000,2750000,5800000,5200000
TOTAL,221363,212725,6763476,3045019,19912319,15339305`;

const SAMPLE_BAN_CURRENT = `Securities in Ban For Trade Date 22-DEC-2026:
1,AMBUJACEM
2,BANDHANBNK
3,KAYNES
4,MANAPPURAM`;

const SAMPLE_BAN_PREV = `Securities in Ban For Trade Date 21-DEC-2026:
1,AMBUJACEM
2,BANDHANBNK
3,SAIL`;

test('parseCsvLine handles quoted fields and escaped quotes', () => {
  const line = '"Hello, ""World""",123, 456 ';
  assert.deepEqual(parseCsvLine(line), ['Hello, "World"', '123', '456']);
});

test('parseParticipantCsv parses NSE banner date, trims headers, and parses numbers', () => {
  const parsed = parseParticipantCsv(SAMPLE_OI_CURRENT, {
    name: 'Participant OI',
    sourceUrl: 'https://nsearchives.nseindia.in/content/nsccl/fao_participant_oi_21122026.csv',
  });
  assert.ok(parsed);
  assert.equal(parsed.asOfDate, 'Dec 21, 2026');
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.columns[0], 'Client Type');
  assert.equal(parsed.columns[4], 'Future Stock Short');
  assert.equal(parsed.rows[1]['Future Index Long'], 45190);
});

test('parseParticipantCsv rejects HTML error pages disguised as CSV', () => {
  const html = '<!DOCTYPE html><html><head><title>403 Forbidden</title></head></html>';
  assert.equal(parseParticipantCsv(html, { name: 'Participant OI' }), null);
});

test('buildParticipant2DComparison calculates exact current, previous, delta, and net positions', () => {
  const cur = parseParticipantCsv(SAMPLE_OI_CURRENT, { name: 'Participant OI' });
  const prev = parseParticipantCsv(SAMPLE_OI_PREV, { name: 'Participant OI' });
  const { columns, rows } = buildParticipant2DComparison(cur, prev);

  assert.equal(columns.length, 6);
  const fii = rows.find((r) => r.clientType === 'FII');
  assert.ok(fii);
  assert.equal(fii.cells['Future Index Long'].current, 45190);
  assert.equal(fii.cells['Future Index Long'].previous, 50000);
  assert.equal(fii.cells['Future Index Long'].delta, -4810);

  const netRows = buildNetPositioning2D(rows);
  const fiiNet = netRows.find((r) => r.clientType === 'FII');
  assert.ok(fiiNet);
  // Cur net = 45190 - 145279 = -100089; Prev net = 50000 - 140000 = -90000; delta = -10089
  assert.equal(fiiNet.instruments.fut_idx.current, -100089);
  assert.equal(fiiNet.instruments.fut_idx.previous, -90000);
  assert.equal(fiiNet.instruments.fut_idx.delta, -10089);
});

test('filterParticipantColumns filters instrument groups cleanly', () => {
  const cols = [
    'Future Index Long',
    'Future Index Short',
    'Future Stock Long',
    'Option Index Call Long',
    'Total Long Contracts',
  ];
  assert.deepEqual(filterParticipantColumns(cols, 'index_futures'), [
    'Future Index Long',
    'Future Index Short',
  ]);
  assert.deepEqual(filterParticipantColumns(cols, 'totals'), ['Total Long Contracts']);
});

test('parseBanCsv and buildBan2DComparison classify stayed, added, and removed symbols', () => {
  const cur = parseBanCsv(SAMPLE_BAN_CURRENT);
  const prev = parseBanCsv(SAMPLE_BAN_PREV);
  assert.ok(cur);
  assert.ok(prev);
  assert.equal(cur.tradeDate, '22-DEC-2026');
  assert.equal(prev.tradeDate, '21-DEC-2026');

  const diff = buildBan2DComparison(cur, prev);
  const bySymbol = new Map(diff.map((d) => [d.symbol, d.status]));
  assert.equal(bySymbol.get('AMBUJACEM'), 'STAYED');
  assert.equal(bySymbol.get('KAYNES'), 'ADDED');
  assert.equal(bySymbol.get('SAIL'), 'REMOVED');
});

test('buildMarket2DComparison computes run-to-run LTP deltas', () => {
  const current = [
    {
      name: 'NIFTY 50',
      symbol: '^NSEI',
      ltp: 24550,
      previousClose: 24500,
      change: 50,
      changePct: 0.2,
      dayHigh: 24600,
      dayLow: 24480,
      currency: 'INR',
      marketTime: '2026-12-21T10:00:00Z',
      status: 'EOD / Yahoo',
      history: [],
    },
  ];
  const previous = [{ ...current[0], ltp: 24525 }];
  const res = buildMarket2DComparison(current, previous);
  assert.equal(res[0].runDelta, 25);
  assert.equal(res[0].prevRunLtp, 24525);
});

test('discoverLinksFromHtml finds allowlisted NSE report links and ignores unsafe URLs', () => {
  const html = `
    <a href="https://nsearchives.nseindia.in/content/nsccl/fao_participant_oi_21122026.csv">Participant OI</a>
    <a href="https://evil.example.com/fao_participant_oi.csv">Bad Host</a>
    <a href="javascript:void(0)">Ignore JS</a>
  `;
  const links = discoverLinksFromHtml('https://www.nseindia.in/all-reports-derivatives', html);
  assert.equal(links.length, 1);
  assert.equal(links[0].matchType, 'Participant OI');
});

test('isAllowedExternalUrl blocks loopback and untrusted domains', () => {
  assert.equal(isAllowedExternalUrl('https://www.nseindia.in/all-reports-derivatives'), true);
  assert.equal(isAllowedExternalUrl('https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI'), true);
  assert.equal(isAllowedExternalUrl('http://127.0.0.1:3000/api/health'), false);
  assert.equal(isAllowedExternalUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedExternalUrl('https://evil.example.org/data.csv'), false);
});

test('serializeTableToCsv guards spreadsheet formula injection on text cells', () => {
  const csv = serializeTableToCsv(['Label', 'Value'], [['=SUM(A1)', -42]]);
  assert.equal(csv, "Label,Value\n'=SUM(A1),-42");
});
