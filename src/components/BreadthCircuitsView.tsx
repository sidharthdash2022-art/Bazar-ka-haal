import { useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { formatCompactIN, formatNumberIN, formatSignedIN } from '../utils/nseParsers';
import type {
  CircuitStocksPayload,
  IntelSectionId,
  MarketBreadthPayload,
} from '../types/intel';
import { SectionMetaBar } from './SectionMetaBar';

export function BreadthCircuitsView({
  breadth,
  circuits,
  loadingBreadth,
  loadingCircuits,
  onRetry,
}: {
  breadth: MarketBreadthPayload | null;
  circuits: CircuitStocksPayload | null;
  loadingBreadth: boolean;
  loadingCircuits: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  const [circuitFilter, setCircuitFilter] = useState<'ALL' | 'UPPER' | 'LOWER'>('ALL');
  const [query, setQuery] = useState('');

  const totalAD =
    breadth ? Math.max(1, breadth.advances + breadth.declines + breadth.unchanged) : 1;
  const advPct = breadth ? (breadth.advances / totalAD) * 100 : 0;
  const decPct = breadth ? (breadth.declines / totalAD) * 100 : 0;
  const uncPct = breadth ? (breadth.unchanged / totalAD) * 100 : 0;

  const filteredCircuits = (circuits?.rows ?? []).filter((r) => {
    if (circuitFilter !== 'ALL' && r.circuitType !== circuitFilter) return false;
    const q = query.trim().toLowerCase();
    if (q && !r.symbol.toLowerCase().includes(q) && !r.securityName.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Market Breadth */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title="NSE Total Market Breadth"
          subtitle="Computed directly from official NSE CM Bhavcopy + 52-Week High/Low + Index Close CSVs"
          meta={breadth?.meta ?? null}
          loading={loadingBreadth}
          onRetry={() => onRetry('market_breadth')}
        />

        {breadth && breadth.totalStocks > 0 ? (
          <div className="p-5 space-y-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                <span className="text-[#22C55E]">
                  Advances: {formatNumberIN(breadth.advances)} ({advPct.toFixed(1)}%)
                </span>
                <span className="text-[#94A3B8]">
                  Unchanged: {formatNumberIN(breadth.unchanged)} ({uncPct.toFixed(1)}%)
                </span>
                <span className="text-[#F87171]">
                  Declines: {formatNumberIN(breadth.declines)} ({decPct.toFixed(1)}%)
                </span>
              </div>
              <div
                className="h-3.5 w-full bg-[#0B1220] rounded overflow-hidden flex border border-slate-400/10"
                role="img"
                aria-label={`Advances ${advPct.toFixed(1)}%, Unchanged ${uncPct.toFixed(1)}%, Declines ${decPct.toFixed(1)}%`}
              >
                <div className="h-full bg-[#22C55E]/85" style={{ width: `${advPct}%` }} />
                <div className="h-full bg-[#64748B]/70" style={{ width: `${uncPct}%` }} />
                <div className="h-full bg-[#EF4444]/85" style={{ width: `${decPct}%` }} />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div className="bg-[#0B1220] border border-slate-400/10 rounded-md p-3.5">
                <div className="text-[#7688A3]">A/D Ratio</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-[#E6EDF7] mt-1">
                  {breadth.adRatio !== null ? breadth.adRatio.toFixed(2) : '—'}
                </div>
              </div>
              <div className="bg-[#0B1220] border border-slate-400/10 rounded-md p-3.5">
                <div className="text-[#7688A3]">52W High / Low</div>
                <div className="text-lg font-mono font-semibold tabular-nums mt-1">
                  <span className="text-[#22C55E]">{breadth.high52wCount ?? '—'}</span>
                  <span className="text-[#7688A3] mx-1.5">/</span>
                  <span className="text-[#F87171]">{breadth.low52wCount ?? '—'}</span>
                </div>
              </div>
              <div className="bg-[#0B1220] border border-slate-400/10 rounded-md p-3.5">
                <div className="text-[#7688A3]">EQ Turnover (₹ Cr)</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-[#E6EDF7] mt-1">
                  {formatNumberIN(breadth.totalTurnoverCr, 0)}
                </div>
              </div>
              <div className="bg-[#0B1220] border border-slate-400/10 rounded-md p-3.5">
                <div className="text-[#7688A3]">EQ Volume</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-[#E6EDF7] mt-1">
                  {formatCompactIN(breadth.totalVolume)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#7688A3] bg-[#0D1526]/70 border border-slate-400/10 rounded-md px-4 py-3">
              <div>
                Above 50 DMA:{' '}
                <span className="font-mono text-[#E6EDF7]">
                  {breadth.above50DmaCount ?? '—'}
                </span>
              </div>
              <div>
                Above 200 DMA:{' '}
                <span className="font-mono text-[#E6EDF7]">
                  {breadth.above200DmaCount ?? '—'}
                </span>
              </div>
              <div>
                NIFTY 50 A/D:{' '}
                <span className="font-mono text-[#E6EDF7]">
                  {breadth.nifty50Advances ?? '—'} / {breadth.nifty50Declines ?? '—'}
                </span>
              </div>
            </div>

            {breadth.indices.length > 0 && (
              <div className="overflow-x-auto border border-slate-400/15 rounded-md">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                      <th className="text-left px-4 py-2.5 whitespace-nowrap">Index</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">Close</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">Change</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">Change %</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">Turnover (₹ Cr)</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">P/E</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">P/B</th>
                      <th className="text-right px-4 py-2.5 whitespace-nowrap">Div Yield %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-xs">
                    {breadth.indices.map((idx) => {
                      const pos = (idx.changePct ?? 0) >= 0;
                      return (
                        <tr key={idx.name} className="hover:bg-[#162136]">
                          <td className="px-4 py-2.5 font-sans font-semibold text-[#E6EDF7] whitespace-nowrap">
                            {idx.name}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#E6EDF7] whitespace-nowrap">
                            {formatNumberIN(idx.close, 2)}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right whitespace-nowrap ${
                              pos ? 'text-[#22C55E]' : 'text-[#F87171]'
                            }`}
                          >
                            {formatSignedIN(idx.pointsChange, 2)}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-medium whitespace-nowrap ${
                              pos ? 'text-[#22C55E]' : 'text-[#F87171]'
                            }`}
                          >
                            {formatSignedIN(idx.changePct, 2)}%
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                            {formatNumberIN(idx.turnoverCr, 2)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                            {formatNumberIN(idx.pe, 2)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                            {formatNumberIN(idx.pb, 2)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                            {formatNumberIN(idx.divYield, 2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="px-5 py-10 text-center text-sm text-[#7688A3]">
            {loadingBreadth ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" />
                Loading official NSE CM Bhavcopy &amp; index breadth...
              </>
            ) : (
              'Market breadth data is currently unavailable. Use Retry to fetch again.'
            )}
          </div>
        )}
      </section>

      {/* Upper & Lower Circuit Stocks */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title="Upper & Lower Circuit Stocks"
          subtitle={`Cross-referenced against official NSE sec_list.csv price bands · Upper: ${circuits?.upperCount ?? 0} · Lower: ${circuits?.lowerCount ?? 0}`}
          meta={circuits?.meta ?? null}
          loading={loadingCircuits}
          onRetry={() => onRetry('circuit_stocks')}
        />

        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#0D1526]/60 border-b border-slate-400/15">
          <div
            role="group"
            aria-label="Filter circuit type"
            className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15"
          >
            {(
              [
                ['ALL', `All (${circuits?.rows.length ?? 0})`],
                ['UPPER', `Upper (${circuits?.upperCount ?? 0})`],
                ['LOWER', `Lower (${circuits?.lowerCount ?? 0})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={circuitFilter === id}
                onClick={() => setCircuitFilter(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  circuitFilter === id
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="relative block w-full sm:w-64">
            <span className="sr-only">Search circuit symbol</span>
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

        <div className="overflow-x-auto max-h-[520px]">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-[#0D1526] z-10">
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Symbol</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Company</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Band %</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Prev Close</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">LTP</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Circuit Price</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Change %</th>
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Circuit Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-xs font-mono tabular-nums">
              {loadingCircuits && !circuits ? (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center font-sans text-sm text-[#7688A3]">
                    <RefreshCw className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" />
                    Scanning Bhavcopy against official NSE price bands...
                  </td>
                </tr>
              ) : filteredCircuits.length > 0 ? (
                filteredCircuits.map((r) => {
                  const isUpper = r.circuitType === 'UPPER';
                  return (
                    <tr key={`${r.symbol}-${r.series}`} className="hover:bg-[#162136]">
                      <td className="px-5 py-2.5 font-semibold text-[#E6EDF7] whitespace-nowrap">
                        {r.symbol}
                      </td>
                      <td className="px-4 py-2.5 font-sans text-[#A2B1C7] max-w-[200px] truncate">
                        {r.securityName}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                        ±{r.bandPct}%
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                        {formatNumberIN(r.prevClose, 2)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[#E6EDF7] whitespace-nowrap">
                        {formatNumberIN(r.ltp, 2)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                        {formatNumberIN(r.circuitPrice, 2)}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-medium whitespace-nowrap ${
                          isUpper ? 'text-[#22C55E]' : 'text-[#F87171]'
                        }`}
                      >
                        {formatSignedIN(r.changePct, 2)}%
                      </td>
                      <td
                        className={`px-5 py-2.5 font-sans font-semibold whitespace-nowrap ${
                          isUpper ? 'text-[#22C55E]' : 'text-[#F87171]'
                        }`}
                      >
                        {isUpper ? 'Upper' : 'Lower'} {r.status === 'LOCKED' ? 'Locked' : 'Touched'}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center font-sans text-sm text-[#7688A3]">
                    No stocks match the selected circuit filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
