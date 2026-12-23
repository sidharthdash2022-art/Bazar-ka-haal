import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFiveDayParticipantStats, parseParticipantCsv } from './nseCsvParser.ts';
import {
  buildAocOptionChain,
  computeBsGreeks,
  parseFoBhavcopyIndexData,
  parseFoBhavcopyIndexOptions,
  solveImpliedVolatilityPct,
} from './optionChainLogic.ts';

test('buildFiveDayParticipantStats computes exact 5-day Avg Long, Avg Short, Avg Qty, Avg Net, and chronological series', () => {
  const mkCsv = (date: string, fLong: number, fShort: number) =>
    `""Participant wise Open Interest (no. of contracts) as on ${date}"",
Client Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short,Option Index Call Long,Option Index Call Short,Option Index Put Long,Option Index Put Short,Option Stock Call Long,Option Stock Call Short,Option Stock Put Long,Option Stock Put Short,Total Long Contracts,Total Short Contracts
FII,${fLong},${fShort},0,0,0,0,0,0,0,0,0,0,${fLong},${fShort}`;

  // Newest-first input (5 days)
  const ds = [
    parseParticipantCsv(mkCsv('Dec 22, 2026', 60000, 140000), { name: 'OI' })!,
    parseParticipantCsv(mkCsv('Dec 21, 2026', 50000, 130000), { name: 'OI' })!,
    parseParticipantCsv(mkCsv('Dec 18, 2026', 40000, 120000), { name: 'OI' })!,
    parseParticipantCsv(mkCsv('Dec 17, 2026', 30000, 110000), { name: 'OI' })!,
    parseParticipantCsv(mkCsv('Dec 16, 2026', 20000, 100000), { name: 'OI' })!,
  ];

  const res = buildFiveDayParticipantStats(ds);
  assert.deepEqual(res.historyDates, [
    'Dec 16, 2026',
    'Dec 17, 2026',
    'Dec 18, 2026',
    'Dec 21, 2026',
    'Dec 22, 2026',
  ]);
  const fii = res.fiveDaySummary.find((r) => r.clientType === 'FII')!;
  assert.equal(fii.indexFutures.avgLong, 40000);
  assert.equal(fii.indexFutures.avgShort, 120000);
  assert.equal(fii.indexFutures.avgNet, -80000);
  assert.equal(fii.indexFutures.avgQty, 160000);
  assert.equal(fii.indexFutures.dailySeries.length, 5);
  assert.equal(fii.indexFutures.dailySeries[0].net, -80000);
  assert.equal(fii.indexFutures.dailySeries[4].net, -80000);
  assert.equal(fii.indexFutures.currentVsAvgNet, 0);
});

test('solveImpliedVolatilityPct and computeBsGreeks return valid values', () => {
  const iv = solveImpliedVolatilityPct(210, 25000, 25000, 7, 'CE');
  assert.ok(iv !== null && iv > 10 && iv < 25);
  const gCe = computeBsGreeks(25000, 25000, 7, iv!, 'CE');
  const gPe = computeBsGreeks(25000, 25000, 7, iv!, 'PE');
  assert.ok(gCe && gCe.delta > 0.4 && gCe.delta < 0.7 && gCe.gamma > 0 && gCe.theta < 0 && gCe.vega > 0);
  assert.ok(gPe && gPe.delta < -0.3 && gPe.delta > -0.6 && gPe.gamma > 0 && gPe.vega > 0);
});

test('parseFoBhavcopyIndexData extracts IDO options and IDF futures, computes 9 concepts & Excel screener rules', () => {
  const csv = `TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal,TtlNbOfTxsExctd,SsnId,NewBrdLotQty
2026-12-22,2026-12-22,FO,NSE,IDF,0,,NIFTY,,2026-12-29,2026-12-29,,,NF1,25540,25590,25500,25545,25545,25595,25510.00,25545,11650000,-12000,44300,1,1,F1,65
2026-12-22,2026-12-22,FO,NSE,IDO,1,,NIFTY,,2026-12-29,2026-12-29,25400.00,CE,N1,180,220,170,210,210,190,25510.00,210,50000,10000,1000,1,1,F1,65
2026-12-22,2026-12-22,FO,NSE,IDO,2,,NIFTY,,2026-12-29,2026-12-29,25400.00,PE,N2,100,115,85,95,95,110,25510.00,95,120000,45000,2000,1,1,F1,65
2026-12-22,2026-12-22,FO,NSE,IDO,3,,NIFTY,,2026-12-29,2026-12-29,25500.00,CE,N3,130,160,120,150,150,140,25510.00,150,100000,20000,3000,1,1,F1,65
2026-12-22,2026-12-22,FO,NSE,IDO,4,,NIFTY,,2026-12-29,2026-12-29,25500.00,PE,N4,135,155,125,140,140,155,25510.00,140,150000,60000,4000,1,1,F1,65
2026-12-22,2026-12-22,FO,NSE,IDO,5,,NIFTY,,2026-12-29,2026-12-29,25600.00,CE,N5,90,110,80,100,100,95,25510.00,100,85000,15000,2500,1,1,F1,65
2026-12-22,2026-12-22,FO,NSE,IDO,6,,NIFTY,,2026-12-29,2026-12-29,25600.00,PE,N6,180,210,170,190,190,200,25510.00,190,40000,5000,1000,1,1,F1,65`;

  const parsedBoth = parseFoBhavcopyIndexData(csv);
  assert.equal(parsedBoth.rows.length, 6);
  assert.equal(parsedBoth.futures.length, 1);
  assert.equal(parsedBoth.futures[0].price, 25545);

  const parsed = parseFoBhavcopyIndexOptions(csv);
  assert.equal(parsed.rows.length, 6);

  const aoc = buildAocOptionChain(parsedBoth.rows, parsedBoth.tradeDate, '2026-12-29', {
    symbol: 'NIFTY',
    futuresRow: parsedBoth.futures[0],
    prevSupportLevel: 25400,
    prevResistanceLevel: 25500,
  });
  assert.equal(aoc.atmStrike, 25500);
  assert.equal(aoc.futures?.basis, 35);
  assert.equal(aoc.verdict.supportLevel, 25500);
  assert.equal(aoc.verdict.resistanceLevel, 25500);
  assert.equal(aoc.verdict.resistanceState, 'WTT');
  assert.equal(aoc.verdict.supportState, 'WTB');
  assert.equal(aoc.verdict.pcrOi, 1.32);
  assert.equal(aoc.premiumAnalysis.atmStraddle, 290);
  assert.equal(aoc.premiumAnalysis.syntheticSpot, 25510);
  assert.equal(aoc.premiumAnalysis.impliedBasis, 0);
  assert.ok(aoc.premiumAnalysis.dteDays === 7);

  // 9 Live Concepts check
  assert.equal(aoc.liveConcepts.length, 9);
  const sfb = aoc.liveConcepts.find((c) => c.id === 'sfb_sft')!;
  assert.equal(sfb.metric, 'SFB');

  // Excel Screener rules check
  const ex = aoc.excelScreener;
  assert.equal(ex.strengthRows.length, 4);
  assert.equal((ex.downProbabilityPct ?? 0) + (ex.upProbabilityPct ?? 0), 100);
  assert.equal(ex.movementPts, (ex.targetPrice ?? 0) - (ex.closePrice ?? 0));
  for (const row of ex.strengthRows) {
    assert.equal(row.writerCallPct + row.writerPutPct, 100);
    assert.equal(row.buyerCallPct + row.buyerPutPct, 100);
    const expectedDir =
      row.writerPutPct > row.writerCallPct
        ? 'BULLISH'
        : row.writerCallPct > row.writerPutPct
          ? 'BEARISH'
          : 'NEUTRAL';
    assert.equal(row.direction, expectedDir);
  }
});
