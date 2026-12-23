import { ArrowRight, Download } from 'lucide-react';
import {
  buildBan2DComparison,
  buildMarket2DComparison,
  buildNetPositioning2D,
  buildParticipant2DComparison,
  formatCompactIN,
  formatNumberIN,
  formatSignedIN,
} from '../utils/nseParsers';
import type {
  BanDataset,
  NavTab,
  ParticipantDataset,
  ScanSnapshot,
} from '../types/market';
import type { SourceMeta } from '../types/intel';
import { StatusIndicator } from './StatusIndicator';
import { SparklineSvg } from './SparklineSvg';
import { EmptyState } from './EmptyState';

interface OverviewViewProps {
  snapshot: ScanSnapshot | null;
  previousScan: ScanSnapshot | null;
  currentOI: ParticipantDataset | null;
  previousOI: ParticipantDataset | null;
  currentBan: BanDataset | null;
  previousBan: BanDataset | null;
  diagnostics: SourceMeta[];
  loading: boolean;
  onNavigate: (tab: NavTab) => void;
  onRunScan: () => void;
  onExportSummary: () => void;
}

const SECTION_TAB_MAP: Record<SourceMeta['sectionId'], NavTab> = {
  fii_dii: 'fii_dii',
  bulk_deals: 'deals',
  block_deals: 'deals',
  mwpl: 'mwpl',
  results_calendar: 'corporate',
  corporate_actions: 'corporate',
  insider_trading: 'disclosures',
  share_pledges: 'disclosures',
  market_breadth: 'breadth',
  circuit_stocks: 'breadth',
  participant_oi: 'oi',
  participant_vol: 'volume',
  fo_ban: 'ban',
};

export function OverviewView({
  snapshot,
  previousScan,
  currentOI,
  previousOI,
  currentBan,
  previousBan,
  diagnostics,
  loading,
  onNavigate,
  onRunScan,
  onExportSummary,
}: OverviewViewProps) {
  if (!snapshot && diagnostics.length === 0) {
    return (
      <EmptyState
        title={loading ? 'Running live NSE and Yahoo scan...' : 'No market snapshot yet'}
        description="Automatically fetch live NIFTY, BANK NIFTY, INDIA VIX prices, Participant OI/Volume CSVs, F&O Ban, MWPL, FII/DII, Breadth, and Corporate reports."
        onRetry={onRunScan}
        retryLabel="Refresh All"
        retrying={loading}
      />
    );
  }

  const marketRows = buildMarket2DComparison(
    snapshot?.marketData ?? [],
    previousScan?.marketData ?? [],
  );

  const oiComp = buildParticipant2DComparison(currentOI, previousOI);
  const netOI = buildNetPositioning2D(oiComp.rows).filter((r) => !r.isTotal);

  const banRows = buildBan2DComparison(currentBan, previousBan);
  const banAdded = banRows.filter((r) => r.status === 'ADDED');
  const banRemoved = banRows.filter((r) => r.status === 'REMOVED');
  const banStayed = banRows.filter((r) => r.status === 'STAYED');

  const connectedIntel = diagnostics.filter((d) => d.status === 'CONNECTED').length;
  const partialIntel = diagnostics.filter((d) => d.status === 'PARTIAL').length;

  return (
    <div className="space-y-8">
      {/* Market Indices 2D KPI Row */}
      <section aria-labelledby="indices-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="indices-heading" className="text-lg font-semibold text-[#E6EDF7]">
              Market Pulse
            </h2>
            <p className="text-xs text-[#7688A3] mt-0.5">
              Yahoo Finance EOD · Current vs Previous Close
              {snapshot && previousScan
                ? ` · Run ${snapshot.runNumber} vs Run ${previousScan.runNumber}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExportSummary}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A2B1C7] hover:text-[#E6EDF7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export Summary</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('market')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Full 2D History</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {marketRows.length > 0 ? (
            marketRows.map((m) => {
              const isPos = (m.dayChangePct ?? 0) >= 0;
              return (
                <div
                  key={m.symbol}
                  className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#E6EDF7]">{m.name}</div>
                      <div className="text-xs font-mono text-[#7688A3] mt-0.5">{m.symbol}</div>
                    </div>
                    <SparklineSvg history={m.history} positive={isPos} />
                  </div>

                  <div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-[#E6EDF7]">
                      {formatNumberIN(m.ltp, 2)}
                    </div>
                    <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-mono tabular-nums">
                      <span className={isPos ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                        {formatSignedIN(m.dayChange, 2)} ({formatSignedIN(m.dayChangePct, 2)}%)
                      </span>
                      <span className="text-[#7688A3]" aria-hidden="true">·</span>
                      <span className="text-[#A2B1C7]">
                        Prev {formatNumberIN(m.previousClose, 2)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="md:col-span-3 bg-[#111A2B] border border-slate-400/15 rounded-lg p-6 text-sm text-[#A2B1C7]">
              {loading
                ? 'Loading live index quotes...'
                : 'Data nahi mila — Yahoo Finance quotes could not be loaded on this scan.'}
            </div>
          )}
        </div>
      </section>

      {/* Big Player Net Index Futures Positioning + F&O Ban Shift */}
      <section aria-labelledby="big-player-heading" className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="big-player-heading" className="text-base font-semibold text-[#E6EDF7]">
                Big Player Net Index Futures (OI)
              </h2>
              <p className="text-xs text-[#7688A3] mt-0.5 font-mono">
                {currentOI?.asOfDate ?? '—'} vs {previousOI?.asOfDate ?? '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('oi')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Open L/S Bars &amp; Matrix</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {netOI.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                    <th className="text-left px-5 py-2.5 whitespace-nowrap">Client Type</th>
                    <th className="text-right px-4 py-2.5 whitespace-nowrap">Current Net</th>
                    <th className="text-right px-4 py-2.5 whitespace-nowrap">Previous Net</th>
                    <th className="text-right px-4 py-2.5 whitespace-nowrap">Change (Δ)</th>
                    <th className="text-right px-5 py-2.5 whitespace-nowrap">Total Net OI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-[13px]">
                  {netOI.map((row) => {
                    const fut = row.instruments.fut_idx;
                    const tot = row.instruments.total;
                    const deltaPos = (fut?.delta ?? 0) >= 0;
                    return (
                      <tr key={row.clientType} className="hover:bg-[#162136] transition-colors">
                        <td className="px-5 py-3 text-left font-sans font-semibold text-[#E6EDF7] whitespace-nowrap">
                          {row.clientType}
                        </td>
                        <td
                          className={`px-4 py-3 text-right whitespace-nowrap ${
                            (fut?.current ?? 0) >= 0 ? 'text-[#E6EDF7]' : 'text-[#F87171]'
                          }`}
                        >
                          {formatSignedIN(fut?.current)}
                        </td>
                        <td className="px-4 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                          {formatSignedIN(fut?.previous)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-medium whitespace-nowrap ${
                            fut?.delta === null || fut?.delta === undefined
                              ? 'text-[#7688A3]'
                              : deltaPos
                                ? 'text-[#22C55E]'
                                : 'text-[#EF4444]'
                          }`}
                        >
                          {formatSignedIN(fut?.delta)}
                        </td>
                        <td className="px-5 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                          {formatCompactIN(tot?.current)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-8 text-sm text-[#A2B1C7]">
              {loading
                ? 'Automatically downloading official NSE Participant OI CSV...'
                : 'Data nahi mila — Official Participant OI CSV is currently unavailable. Click Refresh All to retry automatic download.'}
            </div>
          )}
        </div>

        {/* F&O Ban 2D Summary */}
        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-slate-400/15 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#E6EDF7]">F&amp;O Ban Shift</h2>
              <p className="text-xs text-[#7688A3] mt-0.5 font-mono">
                {currentBan?.tradeDate ?? '—'} vs {previousBan?.tradeDate ?? '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('ban')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Inspect</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-5 flex-1">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="py-2.5 rounded-md bg-[#0B1220] border border-slate-400/10">
                <div className="text-xl font-mono font-semibold tabular-nums text-[#E6EDF7]">
                  {banStayed.length}
                </div>
                <div className="text-[11px] text-[#7688A3] mt-0.5">Stayed</div>
              </div>
              <div className="py-2.5 rounded-md bg-[#0B1220] border border-slate-400/10">
                <div className="text-xl font-mono font-semibold tabular-nums text-[#F59E0B]">
                  {banAdded.length > 0 ? `+${banAdded.length}` : '0'}
                </div>
                <div className="text-[11px] text-[#7688A3] mt-0.5">Added</div>
              </div>
              <div className="py-2.5 rounded-md bg-[#0B1220] border border-slate-400/10">
                <div className="text-xl font-mono font-semibold tabular-nums text-[#22C55E]">
                  {banRemoved.length > 0 ? `-${banRemoved.length}` : '0'}
                </div>
                <div className="text-[11px] text-[#7688A3] mt-0.5">Exited</div>
              </div>
            </div>

            {banRows.length > 0 ? (
              <div className="divide-y divide-slate-400/10 text-[13px]">
                {banRows.slice(0, 8).map((item) => (
                  <div key={item.symbol} className="flex items-center justify-between py-2">
                    <span className="font-mono font-medium text-[#E6EDF7]">{item.symbol}</span>
                    <span
                      className={`text-xs font-medium ${
                        item.status === 'ADDED'
                          ? 'text-[#F59E0B]'
                          : item.status === 'REMOVED'
                            ? 'text-[#22C55E]'
                            : 'text-[#7688A3]'
                      }`}
                    >
                      {item.status === 'ADDED'
                        ? 'Entered'
                        : item.status === 'REMOVED'
                          ? 'Exited'
                          : 'Active'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm text-[#A2B1C7]">No active ban symbols loaded yet.</div>
            )}
          </div>
        </div>
      </section>

      {/* Automated 13-Source Health Matrix */}
      <section
        aria-labelledby="intel-matrix-heading"
        className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="intel-matrix-heading" className="text-base font-semibold text-[#E6EDF7]">
              Automated Market Data Status Matrix
            </h2>
            <p className="text-xs text-[#7688A3] mt-0.5">
              {connectedIntel} connected · {partialIntel} partial · {diagnostics.length} total official feeds · Auto-fetch active (no manual upload)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('diagnostics')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Open Source Diagnostics</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Data Section</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Provider</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Status</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Report Date</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Rows</th>
                <th className="text-right px-5 py-2.5 whitespace-nowrap">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-[13px]">
              {diagnostics.length > 0 ? (
                diagnostics.map((d) => (
                  <tr key={d.sectionId} className="hover:bg-[#162136] transition-colors">
                    <td className="px-5 py-2.5 font-medium text-[#E6EDF7] whitespace-nowrap">
                      {d.title}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#A2B1C7] whitespace-nowrap">
                      {d.provider}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusIndicator status={d.status} compact />
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#A2B1C7] whitespace-nowrap">
                      {d.reportDate ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-[#E6EDF7] whitespace-nowrap">
                      {formatNumberIN(d.recordCount)}
                    </td>
                    <td className="px-5 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onNavigate(SECTION_TAB_MAP[d.sectionId])}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] cursor-pointer"
                      >
                        <span>View</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    {loading
                      ? 'Loading automated source diagnostics...'
                      : 'No automated source diagnostics loaded yet.'}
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
