import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  buildMarket2DComparison,
  formatNumberIN,
  formatSignedIN,
  serializeTableToCsv,
} from '../utils/nseParsers';
import type { MarketQuoteRow } from '../types/market';
import { EmptyState } from './EmptyState';
import { SparklineSvg } from './SparklineSvg';

interface MarketTableViewProps {
  currentQuotes: MarketQuoteRow[];
  previousQuotes: MarketQuoteRow[];
  currentRunLabel: string;
  previousRunLabel: string;
  onRunScan: () => void;
  loading: boolean;
}

function triggerCsvDownload(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function MarketTableView({
  currentQuotes,
  previousQuotes,
  currentRunLabel,
  previousRunLabel,
  onRunScan,
  loading,
}: MarketTableViewProps) {
  const [selectedSymbol, setSelectedSymbol] = useState<string>(
    currentQuotes[0]?.symbol ?? '^NSEI',
  );

  if (currentQuotes.length === 0) {
    return (
      <EmptyState
        title="Data nahi mila"
        description="No Yahoo Finance market quotes were returned for NIFTY, BANK NIFTY, or INDIA VIX."
        onRetry={onRunScan}
        retrying={loading}
      />
    );
  }

  const rows = buildMarket2DComparison(currentQuotes, previousQuotes);
  const activeQuote =
    currentQuotes.find((q) => q.symbol === selectedSymbol) ?? currentQuotes[0];

  const handleExport = () => {
    const csv = serializeTableToCsv(
      [
        'Index',
        'Symbol',
        'LTP',
        'Previous Close',
        'Day Change',
        'Day Change %',
        'Prev Run LTP',
        'Run Delta',
        'Day High',
        'Day Low',
        'Status',
      ],
      rows.map((r) => [
        r.name,
        r.symbol,
        r.ltp,
        r.previousClose,
        r.dayChange !== null ? Number(r.dayChange.toFixed(2)) : null,
        r.dayChangePct !== null ? Number(r.dayChangePct.toFixed(2)) : null,
        r.prevRunLtp,
        r.runDelta !== null ? Number(r.runDelta.toFixed(2)) : null,
        r.dayHigh,
        r.dayLow,
        r.status,
      ]),
    );
    triggerCsvDownload('quantaxial_market_overview.csv', csv);
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#E6EDF7]">
              Market Overview — Yahoo EOD (2D Comparison)
            </h2>
            <p className="text-xs text-[#7688A3] mt-0.5 font-mono">
              Current: {currentRunLabel} · Previous Run: {previousRunLabel || 'None yet'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-400/25 text-[#E6EDF7] hover:bg-[#162136] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-5 py-3 whitespace-nowrap sticky left-0 bg-[#0D1526]">
                  Index
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Symbol</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">LTP</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">Prev Close</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">Day Δ</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">Day Δ %</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">Prev Run LTP</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">Run Δ</th>
                <th className="text-right px-4 py-3 whitespace-nowrap">Day Range</th>
                <th className="text-center px-4 py-3 whitespace-nowrap">5D Trend</th>
                <th className="text-left px-5 py-3 whitespace-nowrap">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-[13px]">
              {rows.map((row) => {
                const pos = (row.dayChangePct ?? 0) >= 0;
                const runPos = (row.runDelta ?? 0) >= 0;
                const isSelected = row.symbol === activeQuote.symbol;
                return (
                  <tr
                    key={row.symbol}
                    onClick={() => setSelectedSymbol(row.symbol)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#14B8A6]/10' : 'hover:bg-[#162136]'
                    }`}
                  >
                    <td
                      className={`px-5 py-3 text-left font-sans font-semibold text-[#E6EDF7] whitespace-nowrap sticky left-0 ${
                        isSelected ? 'bg-[#122536]' : 'bg-[#111A2B]'
                      }`}
                    >
                      {row.name}
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-[#7688A3] whitespace-nowrap">
                      {row.symbol}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {formatNumberIN(row.ltp, 2)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(row.previousClose, 2)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right whitespace-nowrap ${
                        pos ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {formatSignedIN(row.dayChange, 2)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-medium whitespace-nowrap ${
                        pos ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {row.dayChangePct !== null ? `${formatSignedIN(row.dayChangePct, 2)}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(row.prevRunLtp, 2)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right whitespace-nowrap ${
                        row.runDelta === null
                          ? 'text-[#7688A3]'
                          : row.runDelta === 0
                            ? 'text-[#A2B1C7]'
                            : runPos
                              ? 'text-[#22C55E]'
                              : 'text-[#EF4444]'
                      }`}
                    >
                      {formatSignedIN(row.runDelta, 2)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(row.dayLow, 0)} – {formatNumberIN(row.dayHigh, 0)}
                    </td>
                    <td className="px-4 py-2 text-center">
                      <div className="inline-flex justify-center">
                        <SparklineSvg history={row.history} positive={pos} height={28} />
                      </div>
                    </td>
                    <td className="px-5 py-3 text-left font-sans text-xs text-[#7688A3] whitespace-nowrap">
                      {row.status}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5-Day Daily OHLCV 2D Matrix */}
      <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#E6EDF7]">
              5-Day Session Matrix — {activeQuote.name}
            </h3>
            <p className="text-xs text-[#7688A3] mt-0.5">
              Select an index row above or switch tabs to inspect day-over-day closes
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15">
            {currentQuotes.map((q) => (
              <button
                key={q.symbol}
                type="button"
                onClick={() => setSelectedSymbol(q.symbol)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  q.symbol === activeQuote.symbol
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                {q.name}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Trade Date</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Open</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">High</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Low</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Close</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Prev Day Close</th>
                <th className="text-right px-5 py-2.5 whitespace-nowrap">Day Δ %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-[13px]">
              {[...activeQuote.history].reverse().map((day, idx, arr) => {
                const prev = arr[idx + 1]?.close ?? null;
                const diffPct =
                  day.close !== null && prev !== null && prev !== 0
                    ? ((day.close - prev) / prev) * 100
                    : null;
                return (
                  <tr key={day.date} className="hover:bg-[#162136] transition-colors">
                    <td className="px-5 py-2.5 text-left text-[#E6EDF7] whitespace-nowrap">
                      {day.date}
                      {idx === 0 && (
                        <span className="ml-2 font-sans text-xs text-[#14B8A6]">Latest</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(day.open, 2)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(day.high, 2)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(day.low, 2)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {formatNumberIN(day.close, 2)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#7688A3] whitespace-nowrap">
                      {formatNumberIN(prev, 2)}
                    </td>
                    <td
                      className={`px-5 py-2.5 text-right whitespace-nowrap ${
                        diffPct === null
                          ? 'text-[#7688A3]'
                          : diffPct >= 0
                            ? 'text-[#22C55E]'
                            : 'text-[#EF4444]'
                      }`}
                    >
                      {diffPct !== null ? `${formatSignedIN(diffPct, 2)}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
