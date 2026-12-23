import { useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';
import { buildBan2DComparison, serializeTableToCsv } from '../utils/nseParsers';
import type { BanDataset, BanStatusChange } from '../types/market';
import type { SourceMeta } from '../types/intel';
import { EmptyState } from './EmptyState';
import { SectionMetaBar } from './SectionMetaBar';

interface BanListViewProps {
  current: BanDataset | null;
  previous: BanDataset | null;
  meta: SourceMeta | null;
  onRetry: () => void;
  loading: boolean;
}

type BanFilter = 'ALL' | BanStatusChange;

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function BanListView({
  current,
  previous,
  meta,
  onRetry,
  loading,
}: BanListViewProps) {
  const [filter, setFilter] = useState<BanFilter>('ALL');
  const [query, setQuery] = useState('');

  if (!current && !previous) {
    return (
      <EmptyState
        title="F&O Ban List — Data nahi mila"
        description="Official NSE F&O ban CSV could not be retrieved automatically from nsearchives.nseindia.com."
        onRetry={onRetry}
        retrying={loading}
      />
    );
  }

  const allRows = buildBan2DComparison(current, previous);
  const counts = {
    ALL: allRows.length,
    STAYED: allRows.filter((r) => r.status === 'STAYED').length,
    ADDED: allRows.filter((r) => r.status === 'ADDED').length,
    REMOVED: allRows.filter((r) => r.status === 'REMOVED').length,
  };

  const filtered = allRows.filter((r) => {
    if (filter !== 'ALL' && r.status !== filter) return false;
    if (query.trim() && !r.symbol.toLowerCase().includes(query.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const handleExport = () => {
    const csv = serializeTableToCsv(
      ['Symbol', 'Change Status', 'Current Trade Date', 'Current Rank', 'Previous Trade Date', 'Previous Rank'],
      filtered.map((r) => [
        r.symbol,
        r.status,
        r.inCurrent ? current?.tradeDate ?? 'Yes' : 'No',
        r.currentRank,
        r.inPrevious ? previous?.tradeDate ?? 'Yes' : 'No',
        r.previousRank,
      ]),
    );
    downloadCsv('quantaxial_f_o_ban.csv', csv);
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title="Official NSE F&O Ban List — 2D Comparison"
          subtitle={`Current: ${current?.tradeDate ?? 'Unavailable'} (${current?.symbols.length ?? 0} securities) · Previous: ${previous?.tradeDate ?? 'Unavailable'} (${previous?.symbols.length ?? 0} securities)`}
          meta={meta}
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
            aria-label="Filter ban status"
            className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15 overflow-x-auto max-w-full"
          >
            {(
              [
                ['ALL', `All (${counts.ALL})`],
                ['STAYED', `Stayed (${counts.STAYED})`],
                ['ADDED', `Added (${counts.ADDED})`],
                ['REMOVED', `Exited (${counts.REMOVED})`],
              ] as [BanFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === id
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="relative block w-full sm:w-64">
            <span className="sr-only">Filter F&amp;O ban symbol</span>
            <Search
              className="h-4 w-4 text-[#7688A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search symbol..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-[#0B1220] border border-slate-400/20 text-[#E6EDF7] placeholder:text-[#7688A3] focus:outline-none focus:border-[#14B8A6]"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-y border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-5 py-3 whitespace-nowrap">Security Symbol</th>
                <th className="text-left px-4 py-3 whitespace-nowrap">2D Change</th>
                <th className="text-center px-4 py-3 whitespace-nowrap">
                  Current ({current?.tradeDate ?? '—'})
                </th>
                <th className="text-center px-4 py-3 whitespace-nowrap">
                  Previous ({previous?.tradeDate ?? '—'})
                </th>
                <th className="text-right px-5 py-3 whitespace-nowrap">Rank (Cur / Prev)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-[13px]">
              {loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    <RefreshCw className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" />
                    Fetching official NSE F&amp;O ban report...
                  </td>
                </tr>
              ) : filtered.length > 0 ? (
                filtered.map((row) => (
                  <tr key={row.symbol} className="hover:bg-[#162136] transition-colors">
                    <td className="px-5 py-3 font-mono font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {row.symbol}
                    </td>
                    <td
                      className={`px-4 py-3 font-medium whitespace-nowrap ${
                        row.status === 'ADDED'
                          ? 'text-[#F59E0B]'
                          : row.status === 'REMOVED'
                            ? 'text-[#22C55E]'
                            : 'text-[#A2B1C7]'
                      }`}
                    >
                      {row.status === 'ADDED'
                        ? 'Entered Ban'
                        : row.status === 'REMOVED'
                          ? 'Exited Ban'
                          : 'Stayed in Ban'}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-xs whitespace-nowrap">
                      <span className={row.inCurrent ? 'text-[#E6EDF7]' : 'text-[#7688A3]'}>
                        {row.inCurrent ? 'In Ban' : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-xs whitespace-nowrap">
                      <span className={row.inPrevious ? 'text-[#A2B1C7]' : 'text-[#7688A3]'}>
                        {row.inPrevious ? 'In Ban' : '—'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-xs text-[#A2B1C7] whitespace-nowrap">
                      {row.currentRank ?? '—'} / {row.previousRank ?? '—'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    No securities match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
