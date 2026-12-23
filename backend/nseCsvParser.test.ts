import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeParticipantComparison,
  parseAnnouncementsForDisclosures,
  parseBoardMeetingsTxt,
  parseCmBhavcopyForBreadthAndCircuits,
  parseCombineOiCsv,
  parseCorporateActionsCsv,
  parseDealsCsv,
  parseNsdlFpiHtml,
  parseParticipantCsv,
  parsePriceBandsCsv,
} from './nseCsvParser';

test('normalizeParticipantComparison computes exact Net and Long/Short ratios', () => {
  const curCsv = `""Participant wise Open Interest (no. of contracts) as on Dec 21, 2026"",
Client Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short,Option Index Call Long,Option Index Call Short,Option Index Put Long,Option Index Put Short,Option Stock Call Long,Option Stock Call Short,Option Stock Put Long,Option Stock Put Short,Total Long Contracts,Total Short Contracts
FII,50000,100000,300000,200000,700000,800000,900000,600000,200000,300000,100000,100000,2250000,2100000`;

  const prevCsv = `""Participant wise Open Interest (no. of contracts) as on Dec 18, 2026"",
Client Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short,Option Index Call Long,Option Index Call Short,Option Index Put Long,Option Index Put Short,Option Stock Call Long,Option Stock Call Short,Option Stock Put Long,Option Stock Put Short,Total Long Contracts,Total Short Contracts
FII,40000,100000,280000,200000,650000,800000,850000,600000,200000,300000,100000,100000,2120000,2100000`;

  const cur = parseParticipantCsv(curCsv, { name: 'Participant OI' });
  const prev = parseParticipantCsv(prevCsv, { name: 'Participant OI' });
  const rows = normalizeParticipantComparison(cur, prev);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].clientType, 'FII');
  assert.equal(rows[0].indexFutures.net, -50000);
  assert.equal(rows[0].indexFutures.lsRatio, 0.5);
  assert.equal(rows[0].indexFutures.deltaNet, 10000);
  assert.equal(rows[0].total.lsRatio, 1.07);
});

test('parseDealsCsv handles active rows and NO RECORDS honestly', () => {
  const bulk = `Date,Symbol,Security Name,Client Name,Buy/Sell,Quantity Traded,Trade Price / Wght. Avg. Price,Remarks
21-DEC-2026,ACOL,Aditya Creative,YASH PATEL,BUY,100000,150.50,-`;
  const parsed = parseDealsCsv(bulk);
  assert.ok(parsed);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].valueCr, 1.51);

  const blockEmpty = `Date,Symbol,Security Name,Client Name,Buy/Sell,Quantity Traded,Trade Price / Wght. Avg. Price
NO RECORDS,,,,,,`;
  const emptyParsed = parseDealsCsv(blockEmpty);
  assert.ok(emptyParsed);
  assert.equal(emptyParsed.rows.length, 0);
  assert.ok(emptyParsed.emptyReason?.includes('NO RECORDS'));
});

test('parseCombineOiCsv calculates exact MWPL utilisation % and ban flag', () => {
  const csv = `Date, ISIN, Scrip Name, NSE Symbol, MWPL, Open Interest, Future Equivalent Open Interest, Limit for Next Day
21-DEC-2026,INE079A01024,AMBUJA CEMENTS,AMBUJACEM,100000,96500,90000,No Fresh Positions
21-DEC-2026,INE001A01001,NORMAL STOCK,NORM,100000,45000,42000,55000`;
  const parsed = parseCombineOiCsv(csv, new Set(['AMBUJACEM']));
  assert.ok(parsed);
  assert.equal(parsed.rows[0].symbol, 'AMBUJACEM');
  assert.equal(parsed.rows[0].utilisationPct, 90);
  assert.equal(parsed.rows[0].inBan, true);
  assert.equal(parsed.rows[1].inBan, false);
});

test('parseBoardMeetingsTxt and parseCorporateActionsCsv extract financial results and EQ actions', () => {
  const bm = `COMPANY NAME SYMBOL : BM DATE : BM PURPOSE
Aeroflex AEROFLEX : 23-DEC-2026 : Fund Raising
Ansal ANSALAPI : 23-DEC-2026 : Financial Results To consider Q2`;
  const bmRows = parseBoardMeetingsTxt(bm);
  assert.equal(bmRows[0].symbol, 'ANSALAPI');
  assert.equal(bmRows[0].isFinancialResult, true);

  const bc = `SERIES,SYMBOL,SECURITY,RECORD_DT,BC_STRT_DT,BC_END_DT,EX_DT,ND_STRT_DT,ND_END_DT,PURPOSE
EQ,GAIL,GAIL India,2026-12-22,,,2026-12-22,,,INTDIV - RS 5 PER SH
EQ,BOSCHLTD,Bosch Ltd,2026-12-23,,,2026-12-23,,,BONUS 3:1
BE,BOSCHLTD,Bosch Ltd,2026-12-23,,,2026-12-23,,,BONUS 3:1
NV,1003SCL30A,Bond,2026-12-24,,,2026-12-24,,,INTEREST PAYMENT`;
  const bcRows = parseCorporateActionsCsv(bc);
  assert.equal(bcRows.length, 2);
  assert.equal(bcRows[0].actionType, 'DIVIDEND');
  assert.equal(bcRows[1].actionType, 'BONUS');
});

test('parseAnnouncementsForDisclosures separates insider PIT and pledge/SAST filings', () => {
  const an = `COMPANY NAME SYMBOL : ANNOUNCEMENTS
SS Retail SSRETAIL : Updates : Disclosure under Regulation 7(2) of SEBI Insider Trading
JSW Holdings JSWHL : Disclosure under SEBI Takeover Regulations : Sajjan Jindal Trust reg 29`;
  const res = parseAnnouncementsForDisclosures(an, '21-12-2026');
  assert.equal(res.insider.length, 1);
  assert.equal(res.insider[0].symbol, 'SSRETAIL');
  assert.equal(res.pledges.length, 1);
  assert.equal(res.pledges[0].symbol, 'JSWHL');
});

test('parseNsdlFpiHtml parses Equity cash buy, sell, and net crores', () => {
  const html = `<html><body>Trends in FPI Investments on 21-Dec-2026
  Reporting Date Debt/Debt-VRR/Equity/Hybrid Investment Route Gross Purchases(Rs. Crore)
  21-Dec-2026 Equity Stock Exchange 37231.54 30192.33 7039.21 762.10 Rs.92.3659
  Primary market & others 3387.46 0.00 3387.46 366.74</body></html>`;
  const res = parseNsdlFpiHtml(html);
  assert.ok(res);
  assert.equal(res.reportDate, '21-Dec-2026');
  assert.equal(res.rows[0].grossBuyCr, 37231.54);
  assert.equal(res.rows[0].grossSellCr, 30192.33);
  assert.equal(res.rows[0].netCr, 7039.21);
});

test('parseCmBhavcopyForBreadthAndCircuits computes exact breadth and circuit hits', () => {
  const bands = parsePriceBandsCsv(`Symbol,Series,Security Name,Band,Remarks
UPSTOCK,EQ,Up Corp,5,"-"
DNSTOCK,EQ,Down Corp,10,"-"`);
  const bhav = `TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal,TtlNbOfTxsExctd,SsnId,NewBrdLotQty,Rmks
2026-12-21,2026-12-21,CM,NSE,STK,1,IN1,UPSTOCK,EQ,,,,,Up Corp,100,105,100,105,105,100,,105,,,10000,1050000,50,F1,1,
2026-12-21,2026-12-21,CM,NSE,STK,2,IN2,DNSTOCK,EQ,,,,,Down Corp,100,100,90,90,90,100,,90,,,8000,720000,40,F1,1,
2026-12-21,2026-12-21,CM,NSE,STK,3,IN3,FLAT,EQ,,,,,Flat Corp,50,51,49,50,50,50,,50,,,5000,250000,10,F1,1,`;
  const parsed = parseCmBhavcopyForBreadthAndCircuits(bhav, bands);
  assert.ok(parsed);
  assert.equal(parsed.advances, 1);
  assert.equal(parsed.declines, 1);
  assert.equal(parsed.unchanged, 1);
  assert.equal(parsed.circuits.length, 2);
  assert.equal(parsed.circuits[0].circuitType, 'LOWER'); // sorted by abs change% desc (10% > 5%)
  assert.equal(parsed.circuits[0].status, 'LOCKED');
  assert.equal(parsed.circuits[1].circuitType, 'UPPER');
});
