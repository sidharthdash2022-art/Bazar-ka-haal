import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  buildNetPositioning2D,
  buildParticipant2DComparison,
  filterParticipantColumns,
  formatNumberIN,
  formatShortColumnName,
  formatSignedIN,
  NET_INSTRUMENT_PAIRS,
  serializeTableToCsv,
} from '../utils/nseParsers';
import type {
  ParticipantDataset,
  ParticipantGroupFilter,
  ViewMode,
} from '../types/market';
import type {
  AutoParticipantReportResponse,
  NormalizedParticipantRow,
  ParticipantLegMetric,
} from '../types/intel';
import { EmptyState } from './EmptyState';
import { SectionMetaBar } from './SectionMetaBar';

interface ParticipantMatrixViewProps {
  title: string;
  filename: string;
  report: AutoParticipantReportResponse | null;
  current: ParticipantDataset | null;
  previous: ParticipantDataset | null;
  onRetry: () => void;
  loading: boolean;
}

type LegKey =
  | 'indexFutures'
  | 'stockFutures'
  | 'indexCall'
  | 'indexPut'
  | 'total';

const LEG_OPTIONS: { id: LegKey; label: string }[] = [
  { id: 'indexFutures', label: 'Index Futures' },
  { id: 'stockFutures', label: 'Stock Futures' },
  { id: 'indexCall', label: 'Index Calls' },
  { id: 'indexPut', label: 'Index Puts' },
  { id: 'total', label: 'Total Contracts' },
];

const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: 'matrix', label: '2D Matrix' },
  { id: 'current', label: 'Current' },
  { id: 'previous', label: 'Previous' },
  { id: 'delta', label: 'Change (Δ)' },
];

const GROUP_FILTERS: { id: ParticipantGroupFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'index_futures', label: 'Index Futures' },
  { id: 'stock_futures', label: 'Stock Futures' },
  { id: 'index_options', label: 'Index Options' },
  { id: 'stock_options', label: 'Stock Options' },
  { id: 'totals', label: 'Totals' },
];

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getLeg(row: NormalizedParticipantRow, leg: LegKey): ParticipantLegMetric {
  return row[leg];
}

export function ParticipantMatrixView({
  title,
  filename,
  report,
  current,
  previous,
  onRetry,
  loading,
}: ParticipantMatrixViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('matrix');
  const [groupFilter, setGroupFilter] = useState<ParticipantGroupFilter>('all');
  const [selectedLeg, setSelectedLeg] = useState<LegKey>('indexFutures');

  if (!current && !previous) {
    return (
      <EmptyState
        title={`${title} — Data nahi mila`}
        description="Official NSE CSV could not be retrieved automatically from nsearchives.nseindia.com. Click Retry to trigger a fresh server-side download."
        onRetry={onRetry}
        retrying={loading}
      />
    );
  }

  const { columns, rows } = buildParticipant2DComparison(current, previous);
  const visibleColumns = filterParticipantColumns(columns, groupFilter);
  const netRows = buildNetPositioning2D(rows);
  const nonTotalNet = netRows.filter((r) => !r.isTotal);
  const normalizedRows = (report?.participants ?? []).filter((r) => !r.isTotal);

  const maxAbsFutDelta = Math.max(
    1,
    ...nonTotalNet.map((r) => Math.abs(r.instruments.fut_idx?.delta ?? 0)),
  );

  const handleExport = () => {
    const header = ['Client Type'];
    visibleColumns.forEach((col) => {
      if (viewMode === 'matrix') {
        header.push(`${col} (Current)`, `${col} (Previous)`, `${col} (Delta)`);
      } else if (viewMode === 'current') {
        header.push(`${col} (Current)`);
      } else if (viewMode === 'previous') {
        header.push(`${col} (Previous)`);
      } else {
        header.push(`${col} (Delta)`);
      }
    });

    const csvRows = rows.map((row) => {
      const out: (string | number | null)[] = [row.clientType];
      visibleColumns.forEach((col) => {
        const c = row.cells[col];
        if (viewMode === 'matrix') {
          out.push(c?.current ?? null, c?.previous ?? null, c?.delta ?? null);
        } else if (viewMode === 'current') {
          out.push(c?.current ?? null);
        } else if (viewMode === 'previous') {
          out.push(c?.previous ?? null);
        } else {
          out.push(c?.delta ?? null);
        }
      });
      return out;
    });

    downloadCsv(filename, serializeTableToCsv(header, csvRows));
  };

  return (
    <div className="space-y-6">
      {/* Header & Automatic Fetch Metadata */}
      <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title={title}
          subtitle={`Automatic NSE Fetch · ${report?.filename ?? '—'} (${current?.asOfDate ?? '—'}) vs ${report?.previousFilename ?? '—'} (${previous?.asOfDate ?? '—'})`}
          meta={report?.meta ?? null}
          loading={loading}
          onRetry={onRetry}
          actions={
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#14B8A6] text-[#061418] hover:bg-[#2DD4BF] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          }
        />

        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#0D1526]/60">
          <div
            role="group"
            aria-label="Comparison display mode"
            className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15 overflow-x-auto max-w-full"
          >
            {VIEW_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={viewMode === m.id}
                onClick={() => setViewMode(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === m.id
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Instrument group filter"
            className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15 overflow-x-auto max-w-full"
          >
            {GROUP_FILTERS.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={groupFilter === g.id}
                onClick={() => setGroupFilter(g.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  groupFilter === g.id
                    ? 'bg-[#162136] text-[#E6EDF7]'
                    : 'text-[#7688A3] hover:text-[#E6EDF7]'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Long vs Short Horizontal Comparison Bars + Net + L/S Ratio + Daily Change */}
      {normalizedRows.length > 0 && (
        <section
          aria-labelledby={`${filename}-ls-heading`}
          className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id={`${filename}-ls-heading`} className="text-sm font-semibold text-[#E6EDF7]">
                FII / DII / Pro / Client — Long vs Short Positioning
              </h3>
              <p className="text-xs text-[#7688A3] mt-0.5">
                Proportional Long vs Short bars, Net position, Long/Short ratio, and daily change vs previous report
              </p>
            </div>
            <div
              role="group"
              aria-label="Select contract leg for Long vs Short comparison"
              className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15 overflow-x-auto max-w-full"
            >
              {LEG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selectedLeg === opt.id}
                  onClick={() => setSelectedLeg(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedLeg === opt.id
                      ? 'bg-[#162136] text-[#2DD4BF]'
                      : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-400/10">
            {normalizedRows.map((row) => {
              const leg = getLeg(row, selectedLeg);
              const longVal = Math.max(0, leg.long ?? 0);
              const shortVal = Math.max(0, leg.short ?? 0);
              const sum = longVal + shortVal;
              const longPct = sum > 0 ? (longVal / sum) * 100 : 50;
              const shortPct = sum > 0 ? (shortVal / sum) * 100 : 50;
              const netPos = (leg.net ?? 0) >= 0;
              const deltaPos = (leg.deltaNet ?? 0) >= 0;

              return (
                <div
                  key={row.clientType}
                  className="px-5 py-4 grid grid-cols-1 lg:grid-cols-[100px_1fr_360px] gap-4 items-center hover:bg-[#162136]/50 transition-colors"
                >
                  <div className="font-semibold text-sm text-[#E6EDF7]">
                    {row.clientType}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-[#22C55E]">
                        Long {formatNumberIN(leg.long)} ({longPct.toFixed(1)}%)
                      </span>
                      <span className="text-[#F87171]">
                        Short {formatNumberIN(leg.short)} ({shortPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div
                      className="h-3.5 w-full bg-[#0B1220] rounded overflow-hidden flex border border-slate-400/10"
                      role="img"
                      aria-label={`${row.clientType} Long ${longPct.toFixed(1)}% vs Short ${shortPct.toFixed(1)}%`}
                    >
                      <div
                        className="h-full bg-[#22C55E]/85 transition-all"
                        style={{ width: `${longPct}%` }}
                      />
                      <div
                        className="h-full bg-[#EF4444]/85 transition-all"
                        style={{ width: `${shortPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-right font-mono tabular-nums text-xs">
                    <div>
                      <div className="font-sans text-[11px] text-[#7688A3]">Net Position</div>
                      <div
                        className={`font-semibold mt-0.5 ${
                          leg.net === null
                            ? 'text-[#7688A3]'
                            : netPos
                              ? 'text-[#22C55E]'
                              : 'text-[#F87171]'
                        }`}
                      >
                        {formatSignedIN(leg.net)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-[#7688A3]">L/S Ratio</div>
                      <div className="font-semibold text-[#E6EDF7] mt-0.5">
                        {leg.lsRatio !== null ? leg.lsRatio.toFixed(2) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-[#7688A3]">Daily Δ Net</div>
                      <div
                        className={`font-semibold mt-0.5 ${
                          leg.deltaNet === null
                            ? 'text-[#7688A3]'
                            : deltaPos
                              ? 'text-[#22C55E]'
                              : 'text-[#F87171]'
                        }`}
                      >
                        {formatSignedIN(leg.deltaNet)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5-Day Avg Long / Avg Short / Avg Qty & Last 5 Days Net Position History */}
      {report && report.fiveDaySummary && report.fiveDaySummary.length > 0 && (
        <section
          aria-labelledby={`${filename}-5d-heading`}
          className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id={`${filename}-5d-heading`} className="text-sm font-semibold text-[#E6EDF7]">
                Last {report.historyDates.length}-Day Averages &amp; Net Position History —{' '}
                {LEG_OPTIONS.find((l) => l.id === selectedLeg)?.label}
              </h3>
              <p className="text-xs text-[#7688A3] mt-0.5 font-mono">
                Rolling {report.historyDates.length}-session official NSE average · Avg Qty = mean(Long + Short) · Window: {report.historyDates[0] ?? '—'} → {report.historyDates[report.historyDates.length - 1] ?? '—'}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15 overflow-x-auto max-w-full">
              {LEG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selectedLeg === opt.id}
                  onClick={() => setSelectedLeg(opt.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedLeg === opt.id
                      ? 'bg-[#162136] text-[#2DD4BF]'
                      : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-400/15 text-[11px] text-[#7688A3] font-medium bg-[#0D1526]">
                  <th className="text-left px-4 py-2.5 whitespace-nowrap">Client Type</th>
                  <th className="text-right px-3 py-2.5 whitespace-nowrap">Avg Long (5D)</th>
                  <th className="text-right px-3 py-2.5 whitespace-nowrap">Avg Short (5D)</th>
                  <th className="text-right px-3 py-2.5 whitespace-nowrap">Avg Qty (5D)</th>
                  <th className="text-right px-3 py-2.5 whitespace-nowrap">Avg Net (5D)</th>
                  <th className="text-right px-3 py-2.5 whitespace-nowrap">Today vs Avg</th>
                  {report.historyDates.map((d) => (
                    <th key={d} className="text-right px-3 py-2.5 whitespace-nowrap font-mono">
                      {d.replace(/,\s*\d{4}$/, '')}
                    </th>
                  ))}
                  <th className="text-left px-4 py-2.5 whitespace-nowrap min-w-[116px]">
                    5D Trend
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-xs">
                {report.fiveDaySummary.map((row) => {
                  const st = row[selectedLeg];
                  const maxAbs = Math.max(
                    1,
                    ...st.dailySeries.map((pt) => Math.abs(pt.net ?? 0)),
                  );
                  const vsPos = (st.currentVsAvgNet ?? 0) >= 0;
                  return (
                    <tr
                      key={row.clientType}
                      className={
                        row.isTotal
                          ? 'bg-[#0D1526] font-semibold'
                          : 'hover:bg-[#162136] transition-colors'
                      }
                    >
                      <td className="px-4 py-2.5 text-left font-sans font-semibold text-[#E6EDF7] whitespace-nowrap">
                        {row.clientType}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#22C55E] whitespace-nowrap">
                        {formatNumberIN(st.avgLong)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#F87171] whitespace-nowrap">
                        {formatNumberIN(st.avgShort)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#E6EDF7] whitespace-nowrap">
                        {formatNumberIN(st.avgQty)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${
                          st.avgNet === null
                            ? 'text-[#7688A3]'
                            : st.avgNet >= 0
                              ? 'text-[#22C55E]'
                              : 'text-[#F87171]'
                        }`}
                      >
                        {formatSignedIN(st.avgNet)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right whitespace-nowrap ${
                          st.currentVsAvgNet === null
                            ? 'text-[#7688A3]'
                            : vsPos
                              ? 'text-[#22C55E]'
                              : 'text-[#F87171]'
                        }`}
                      >
                        {formatSignedIN(st.currentVsAvgNet)}
                      </td>
                      {st.dailySeries.map((pt) => (
                        <td
                          key={pt.date}
                          className={`px-3 py-2.5 text-right whitespace-nowrap ${
                            pt.net === null
                              ? 'text-[#7688A3]'
                              : pt.net >= 0
                                ? 'text-[#86EFAC]'
                                : 'text-[#FCA5A5]'
                          }`}
                          title={`Long: ${formatNumberIN(pt.long)} | Short: ${formatNumberIN(pt.short)} | Qty: ${formatNumberIN(pt.qty)}`}
                        >
                          {formatSignedIN(pt.net)}
                        </td>
                      ))}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex items-end gap-1 h-6" role="img" aria-label={`${row.clientType} 5-day net trend`}>
                          {st.dailySeries.map((pt) => {
                            const h = Math.max(18, Math.round((Math.abs(pt.net ?? 0) / maxAbs) * 100));
                            const pos = (pt.net ?? 0) >= 0;
                            return (
                              <span
                                key={pt.date}
                                title={`${pt.date}: Net ${formatSignedIN(pt.net)}`}
                                className={`w-3.5 rounded-t ${
                                  pt.net === null
                                    ? 'bg-slate-600/40'
                                    : pos
                                      ? 'bg-[#22C55E]/85'
                                      : 'bg-[#EF4444]/85'
                                }`}
                                style={{ height: `${h}%` }}
                              />
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Diverging 2D Net Index Futures Change Bar Chart */}
      {nonTotalNet.length > 0 && previous && (
        <section
          aria-labelledby={`${filename}-bar-heading`}
          className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 id={`${filename}-bar-heading`} className="text-sm font-semibold text-[#E6EDF7]">
              Net Index Futures Shift (Current vs Previous)
            </h3>
            <span className="text-xs text-[#7688A3] font-mono">
              Positive = Net Long Addition · Negative = Net Short Addition
            </span>
          </div>
          <div className="space-y-3">
            {nonTotalNet.map((r) => {
              const delta = r.instruments.fut_idx?.delta ?? 0;
              const pctWidth = Math.min(100, (Math.abs(delta) / maxAbsFutDelta) * 100);
              const isPos = delta >= 0;
              return (
                <div
                  key={r.clientType}
                  className="grid grid-cols-[72px_1fr_96px] sm:grid-cols-[90px_1fr_112px] items-center gap-3 text-xs"
                >
                  <span className="font-semibold text-[#E6EDF7]">{r.clientType}</span>
                  <div className="grid grid-cols-2 items-center h-5 bg-[#0B1220] rounded overflow-hidden relative">
                    <div className="flex justify-end h-full pr-px border-r border-slate-400/30">
                      {!isPos && (
                        <div
                          className="h-full bg-[#EF4444]/85"
                          style={{ width: `${pctWidth}%` }}
                        />
                      )}
                    </div>
                    <div className="flex justify-start h-full pl-px">
                      {isPos && (
                        <div
                          className="h-full bg-[#22C55E]/85"
                          style={{ width: `${pctWidth}%` }}
                        />
                      )}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums text-right font-medium ${
                      isPos ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }`}
                  >
                    {formatSignedIN(delta)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Derived Net Positioning 2D Table (Long - Short) */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#E6EDF7]">
            Net Positioning Matrix (Long − Short)
          </h3>
          <span className="text-xs text-[#7688A3]">
            Derived directly from official NSE contract columns
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-400/15 text-[11px] text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-4 py-2 sticky left-0 z-10 bg-[#0D1526] border-r border-slate-400/15 whitespace-nowrap">
                  Client Type
                </th>
                {NET_INSTRUMENT_PAIRS.map((pair) => (
                  <th
                    key={pair.key}
                    className="text-right px-3.5 py-2 whitespace-nowrap min-w-[132px]"
                  >
                    {pair.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-xs">
              {netRows.map((row) => (
                <tr
                  key={row.clientType}
                  className={
                    row.isTotal
                      ? 'bg-[#0D1526] font-semibold'
                      : 'hover:bg-[#162136] transition-colors'
                  }
                >
                  <td
                    className={`px-4 py-2 text-left font-sans font-semibold text-[#E6EDF7] sticky left-0 z-10 border-r border-slate-400/15 whitespace-nowrap ${
                      row.isTotal ? 'bg-[#0D1526]' : 'bg-[#111A2B]'
                    }`}
                  >
                    {row.clientType}
                  </td>
                  {NET_INSTRUMENT_PAIRS.map((pair) => {
                    const cell = row.instruments[pair.key];
                    const d = cell?.delta;
                    return (
                      <td key={pair.key} className="px-3.5 py-2 text-right whitespace-nowrap">
                        {viewMode === 'matrix' && (
                          <div className="flex flex-col items-end gap-0.5">
                            <span
                              className={
                                (cell?.current ?? 0) < 0
                                  ? 'text-[#FCA5A5] font-medium'
                                  : 'text-[#E6EDF7] font-medium'
                              }
                            >
                              {formatSignedIN(cell?.current)}
                            </span>
                            <span className="text-[11px] text-[#7688A3]">
                              Prev {formatSignedIN(cell?.previous)}
                            </span>
                            {d !== null && d !== undefined && (
                              <span
                                className={`text-[11px] ${
                                  d === 0
                                    ? 'text-[#7688A3]'
                                    : d > 0
                                      ? 'text-[#22C55E]'
                                      : 'text-[#EF4444]'
                                }`}
                              >
                                Δ {formatSignedIN(d)}
                              </span>
                            )}
                          </div>
                        )}
                        {viewMode === 'current' && (
                          <span className="text-[#E6EDF7]">
                            {formatSignedIN(cell?.current)}
                          </span>
                        )}
                        {viewMode === 'previous' && (
                          <span className="text-[#A2B1C7]">
                            {formatSignedIN(cell?.previous)}
                          </span>
                        )}
                        {viewMode === 'delta' && (
                          <span
                            className={
                              d === null || d === undefined
                                ? 'text-[#7688A3]'
                                : d >= 0
                                  ? 'text-[#22C55E]'
                                  : 'text-[#EF4444]'
                            }
                          >
                            {formatSignedIN(d)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Full Raw Official NSE 2D Grid */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#E6EDF7]">
            Official NSE 2D Contract Table ({visibleColumns.length} columns)
          </h3>
          <span className="text-xs text-[#7688A3]">
            Scroll horizontally to inspect all derivative contract columns
          </span>
        </div>

        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-20 bg-[#0D1526]">
              <tr className="border-b border-slate-400/15 text-[11px] text-[#A2B1C7] font-medium">
                <th className="text-left px-4 py-3 sticky left-0 z-30 bg-[#0D1526] border-r border-slate-400/15 whitespace-nowrap">
                  Client Type
                </th>
                {visibleColumns.map((col) => (
                  <th
                    key={col}
                    title={col}
                    className="text-right px-3.5 py-3 whitespace-nowrap min-w-[128px] border-r border-slate-400/10 last:border-r-0"
                  >
                    <div>{formatShortColumnName(col)}</div>
                    <div className="text-[10px] text-[#7688A3] font-normal mt-0.5">
                      {viewMode === 'matrix'
                        ? 'Cur / Prev / Δ'
                        : viewMode === 'current'
                          ? current?.asOfDate ?? 'Current'
                          : viewMode === 'previous'
                            ? previous?.asOfDate ?? 'Previous'
                            : 'Change (Δ)'}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-xs">
              {rows.map((row) => (
                <tr
                  key={row.clientType}
                  className={
                    row.isTotal
                      ? 'bg-[#0D1526] font-semibold'
                      : 'hover:bg-[#162136] transition-colors'
                  }
                >
                  <td
                    className={`px-4 py-2.5 text-left font-sans font-semibold text-[#E6EDF7] sticky left-0 z-10 border-r border-slate-400/15 whitespace-nowrap ${
                      row.isTotal ? 'bg-[#0D1526]' : 'bg-[#111A2B]'
                    }`}
                  >
                    {row.clientType}
                  </td>
                  {visibleColumns.map((col) => {
                    const cell = row.cells[col];
                    const d = cell?.delta;
                    const pct = cell?.pctChange;
                    return (
                      <td
                        key={col}
                        className="px-3.5 py-2.5 text-right whitespace-nowrap border-r border-slate-400/5 last:border-r-0"
                      >
                        {viewMode === 'matrix' && (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="text-[#E6EDF7] font-medium">
                              {formatNumberIN(cell?.current)}
                            </span>
                            <span className="text-[11px] text-[#7688A3]">
                              {formatNumberIN(cell?.previous)}
                            </span>
                            {d !== null && d !== undefined ? (
                              <span
                                className={`text-[11px] ${
                                  d === 0
                                    ? 'text-[#7688A3]'
                                    : d > 0
                                      ? 'text-[#22C55E]'
                                      : 'text-[#EF4444]'
                                }`}
                              >
                                {formatSignedIN(d)}
                                {pct !== null && pct !== undefined && (
                                  <span className="ml-1 opacity-80">
                                    ({formatSignedIN(pct, 1)}%)
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#7688A3]">—</span>
                            )}
                          </div>
                        )}
                        {viewMode === 'current' && (
                          <span className="text-[#E6EDF7]">
                            {formatNumberIN(cell?.current)}
                          </span>
                        )}
                        {viewMode === 'previous' && (
                          <span className="text-[#A2B1C7]">
                            {formatNumberIN(cell?.previous)}
                          </span>
                        )}
                        {viewMode === 'delta' && (
                          <div className="flex flex-col items-end gap-0.5">
                            <span
                              className={
                                d === null || d === undefined
                                  ? 'text-[#7688A3]'
                                  : d >= 0
                                    ? 'text-[#22C55E]'
                                    : 'text-[#EF4444]'
                              }
                            >
                              {formatSignedIN(d)}
                            </span>
                            {pct !== null && pct !== undefined && (
                              <span className="text-[10px] text-[#7688A3]">
                                {formatSignedIN(pct, 1)}%
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
