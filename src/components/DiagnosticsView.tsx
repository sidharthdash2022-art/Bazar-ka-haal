import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  Radio,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { CompareTarget, ScanSnapshot } from '../types/market';
import type { BridgeStatus, IntelSectionId, SourceMeta } from '../types/intel';
import { StatusIndicator } from './StatusIndicator';
import { EmptyState } from './EmptyState';
import {
  formatUtcTimestamp,
  getEndpointLabel,
  isSafeHttpUrl,
} from './SectionMetaBar';

interface DiagnosticsViewProps {
  snapshot: ScanSnapshot | null;
  history: ScanSnapshot[];
  diagnostics: SourceMeta[];
  bridgeStatus: BridgeStatus | null;
  loadingIntel: Record<string, boolean>;
  onRetryIntel: (id: IntelSectionId) => void;
  onRetryParticipant: () => void;
  compareTarget: CompareTarget;
  onChangeCompareTarget: (target: CompareTarget) => void;
  selectedPrevScanId: string | null;
  onSelectPrevScanId: (id: string) => void;
  onClearHistory: () => void;
  onRunScan: () => void;
  loading: boolean;
}

const INTEL_IDS = new Set<string>([
  'fii_dii',
  'bulk_deals',
  'block_deals',
  'mwpl',
  'results_calendar',
  'corporate_actions',
  'insider_trading',
  'share_pledges',
  'market_breadth',
  'circuit_stocks',
]);

export function DiagnosticsView({
  snapshot,
  history,
  diagnostics,
  bridgeStatus,
  loadingIntel,
  onRetryIntel,
  onRetryParticipant,
  compareTarget,
  onChangeCompareTarget,
  selectedPrevScanId,
  onSelectPrevScanId,
  onClearHistory,
  onRunScan,
  loading,
}: DiagnosticsViewProps) {
  const [copiedId, setCopiedId] = useState<'pc' | 'termux' | null>(null);

  const appOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://YOUR-APP-URL';
  const pcCommand = `pip install requests && python nse_live_bridge.py --url "${appOrigin}"`;
  const termuxCommand = `pkg install python -y && pip install requests && curl -sSL "${appOrigin}/api/bridge/script" -o nse_live_bridge.py && python nse_live_bridge.py --url "${appOrigin}"`;

  const handleCopy = async (id: 'pc' | 'termux', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard API may be blocked in restricted iframes
    }
  };

  const bridgeCard = (
    <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-5 space-y-4 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <Radio
              className={`h-4 w-4 shrink-0 ${
                bridgeStatus?.active ? 'text-[#2DD4BF]' : 'text-[#7688A3]'
              }`}
              aria-hidden="true"
            />
            <h2 className="text-base font-semibold text-[#E6EDF7]">
              Live Bridge &amp; Disk Cache
            </h2>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                bridgeStatus?.active
                  ? 'bg-[#0D2527] border-[#14B8A6]/40 text-[#2DD4BF]'
                  : 'bg-[#0D1526] border-slate-400/20 text-[#A2B1C7]'
              }`}
            >
              {bridgeStatus?.active ? 'ACTIVE' : 'WAITING'}
            </span>
          </div>
          <p className="text-xs text-[#7688A3]">
            One script streams live NSE option chains (60s) plus all 13 official NSE archives (Participant OI/Vol, F&amp;O Ban, Bulk/Block, MWPL, Results, Actions, PIT, Pledges, Breadth, Circuits, FII XLS, F&amp;O Bhavcopy) from your own home/mobile IP. Zero broker API required.
          </p>
        </div>

        <a
          href={bridgeStatus?.scriptDownloadPath || '/api/bridge/script'}
          download="nse_live_bridge.py"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#14B8A6] text-[#041316] hover:bg-[#2DD4BF] transition-colors whitespace-nowrap shrink-0 self-start"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Download nse_live_bridge.py</span>
        </a>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-md bg-[#0B1220] border border-slate-400/15 p-3">
          <div className="text-[#7688A3]">Option Chain Ticks</div>
          <div className="font-mono font-semibold text-sm text-[#E6EDF7] tabular-nums mt-1">
            {bridgeStatus?.optionChainTicks ?? 0}
          </div>
          <div className="text-[11px] text-[#7688A3] mt-0.5 truncate">
            {bridgeStatus?.lastSymbols?.length
              ? bridgeStatus.lastSymbols.join(', ')
              : 'No symbols pushed yet'}
          </div>
        </div>

        <div className="rounded-md bg-[#0B1220] border border-slate-400/15 p-3">
          <div className="text-[#7688A3]">Archive &amp; OI Ticks</div>
          <div className="font-mono font-semibold text-sm text-[#E6EDF7] tabular-nums mt-1">
            {(bridgeStatus?.participantTicks ?? 0) + (bridgeStatus?.archiveTicks ?? 0)}
          </div>
          <div className="text-[11px] text-[#7688A3] mt-0.5">
            5D OI/Vol + all 10 intel archives
          </div>
        </div>

        <div className="rounded-md bg-[#0B1220] border border-slate-400/15 p-3">
          <div className="flex items-center gap-1 text-[#7688A3]">
            <HardDrive className="h-3 w-3" aria-hidden="true" />
            <span>Cached Files</span>
          </div>
          <div className="font-mono font-semibold text-sm text-[#E6EDF7] tabular-nums mt-1">
            {bridgeStatus?.cachedFiles?.length ?? 0}
          </div>
          <div className="text-[11px] text-[#7688A3] mt-0.5">
            Last push: {bridgeStatus?.lastPushAt ? formatUtcTimestamp(bridgeStatus.lastPushAt).replace(' UTC', '') : '—'}
          </div>
        </div>

        <div className="rounded-md bg-[#0B1220] border border-slate-400/15 p-3">
          <div className="flex items-center gap-1 text-[#7688A3]">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            <span>Bridge Auth</span>
          </div>
          <div
            className={`font-mono font-semibold text-sm mt-1 ${
              bridgeStatus?.authRequired ? 'text-[#22C55E]' : 'text-[#F59E0B]'
            }`}
          >
            {bridgeStatus?.authRequired ? 'PROTECTED' : 'OPEN (DEV)'}
          </div>
          <div className="text-[11px] text-[#7688A3] mt-0.5 leading-tight">
            {bridgeStatus?.authRequired
              ? 'Protected by BRIDGE_API_KEY'
              : 'Set BRIDGE_API_KEY in Secrets for public URLs'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-400/10">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#E6EDF7]">Windows / Mac PC</span>
            <button
              type="button"
              onClick={() => void handleCopy('pc', pcCommand)}
              className="inline-flex items-center gap-1 text-[11px] text-[#14B8A6] hover:text-[#2DD4BF] cursor-pointer shrink-0"
            >
              {copiedId === 'pc' ? (
                <Check className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{copiedId === 'pc' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-2.5 rounded-md bg-[#0B1220] border border-slate-400/15 text-[11px] font-mono text-[#A2B1C7] overflow-x-auto whitespace-pre max-w-full">
            {pcCommand}
          </pre>
        </div>

        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#E6EDF7]">Android Termux (No PC needed)</span>
            <button
              type="button"
              onClick={() => void handleCopy('termux', termuxCommand)}
              className="inline-flex items-center gap-1 text-[11px] text-[#14B8A6] hover:text-[#2DD4BF] cursor-pointer shrink-0"
            >
              {copiedId === 'termux' ? (
                <Check className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{copiedId === 'termux' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-2.5 rounded-md bg-[#0B1220] border border-slate-400/15 text-[11px] font-mono text-[#A2B1C7] overflow-x-auto whitespace-pre max-w-full">
            {termuxCommand}
          </pre>
        </div>
      </div>

      {bridgeStatus?.authRequired && (
        <p className="text-[11px] text-[#A2B1C7] font-mono">
          Add <span className="text-[#2DD4BF]">--key &quot;YOUR_BRIDGE_API_KEY&quot;</span> to the command above when BRIDGE_API_KEY is configured.
        </p>
      )}
    </section>
  );

  if (!snapshot && diagnostics.length === 0) {
    return (
      <div className="space-y-6">
        {bridgeCard}
        <EmptyState
          title="No diagnostic logs yet"
          description="Refresh to inspect full automatic source diagnostics across NSE, NSDL, and Yahoo Finance."
          onRetry={onRunScan}
          retryLabel="Refresh All"
          retrying={loading}
        />
      </div>
    );
  }

  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      diagnostics,
      snapshot,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quantaxial_diagnostics_${snapshot?.runNumber ?? 0}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const olderScans = snapshot ? history.filter((h) => h.id !== snapshot.id) : [];

  return (
    <div className="space-y-6">
      {bridgeCard}
      {/* Full 13-Source Automated Diagnostics Panel */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#E6EDF7]">
              Automated Source Diagnostics ({diagnostics.length} Feeds)
            </h2>
            <p className="text-xs text-[#7688A3] mt-0.5">
              Server-side auto-fetch scheduler runs every 30 minutes · Manual CSV upload: Disabled / Not Required
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-400/25 text-[#E6EDF7] hover:bg-[#162136] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse table-fixed min-w-[920px]">
            <thead>
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-4 py-2.5 w-[17%]">Data Section</th>
                <th className="text-left px-3 py-2.5 w-[17%]">Provider</th>
                <th className="text-left px-3 py-2.5 w-[15%]">Endpoint</th>
                <th className="text-center px-2 py-2.5 w-[6%]">HTTP</th>
                <th className="text-left px-3 py-2.5 w-[11%]">Status</th>
                <th className="text-left px-3 py-2.5 w-[13%]">Last Fetch (UTC)</th>
                <th className="text-left px-3 py-2.5 w-[15%]">Notes</th>
                <th className="text-right px-4 py-2.5 w-[6%]">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-xs">
              {diagnostics.map((d) => {
                const isIntel = INTEL_IDS.has(d.sectionId);
                const busy = isIntel ? Boolean(loadingIntel[d.sectionId]) : loading;
                const safeUrl = isSafeHttpUrl(d.endpoint) ? d.endpoint : null;
                return (
                  <tr key={d.sectionId} className="hover:bg-[#162136] transition-colors align-top">
                    <td className="px-4 py-2.5 font-medium text-[#E6EDF7] leading-snug">
                      {d.title}
                    </td>
                    <td className="px-3 py-2.5 text-[#A2B1C7] leading-snug">
                      {d.provider}
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={safeUrl}
                          className="inline-flex items-center gap-1 max-w-full text-[#14B8A6] hover:text-[#2DD4BF]"
                        >
                          <span className="truncate">{getEndpointLabel(safeUrl)}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-[#7688A3]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-center font-mono tabular-nums text-[#E6EDF7] whitespace-nowrap">
                      {d.httpStatus > 0 ? d.httpStatus : '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <StatusIndicator status={d.status} compact />
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-[#A2B1C7] leading-snug">
                      {formatUtcTimestamp(d.fetchedAt).replace(' UTC', '')}
                    </td>
                    <td className="px-3 py-2.5 text-[#A2B1C7] leading-snug break-words">
                      {d.lastError ? (
                        <span className="text-[#F87171]">{d.lastError}</span>
                      ) : (
                        <span>{d.note}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          isIntel
                            ? onRetryIntel(d.sectionId as IntelSectionId)
                            : onRetryParticipant()
                        }
                        aria-label={`Retry ${d.title}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>Retry</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Previous Comparison Basis Controls */}
      {snapshot && (
        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#E6EDF7]">
                2D Comparison Basis &amp; Run History
              </h2>
              <p className="text-xs text-[#7688A3] mt-0.5">
                Choose whether participant tables compare against official NSE previous trading day CSVs or a saved prior scan run
              </p>
            </div>
            {history.length > 1 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-400/25 text-[#FCA5A5] hover:bg-[#2A181D] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear Old Runs</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-400/10">
            <div
              role="group"
              aria-label="Select previous comparison source"
              className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15"
            >
              <button
                type="button"
                aria-pressed={compareTarget === 'official_prev'}
                onClick={() => onChangeCompareTarget('official_prev')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  compareTarget === 'official_prev'
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                Official Previous Trading Day
              </button>
              <button
                type="button"
                aria-pressed={compareTarget === 'previous_scan'}
                onClick={() => onChangeCompareTarget('previous_scan')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  compareTarget === 'previous_scan'
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                Saved Previous Scan ({olderScans.length})
              </button>
            </div>

            {compareTarget === 'previous_scan' && olderScans.length > 0 && (
              <label className="flex items-center gap-2 text-xs text-[#A2B1C7]">
                <span>Compare vs:</span>
                <select
                  value={selectedPrevScanId ?? olderScans[0].id}
                  onChange={(e) => onSelectPrevScanId(e.target.value)}
                  className="px-3 py-1.5 rounded-md bg-[#0B1220] border border-slate-400/25 text-xs font-mono text-[#E6EDF7] focus:outline-none focus:border-[#14B8A6]"
                >
                  {olderScans.map((s) => (
                    <option key={s.id} value={s.id}>
                      Run {s.runNumber} · {s.timestamp.slice(0, 19).replace('T', ' ')} UTC
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      )}

      {/* Step-by-step Execution Trace */}
      {snapshot && (
        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-400/15">
            <h3 className="text-sm font-semibold text-[#E6EDF7]">Scan Execution Log (UTC)</h3>
          </div>
          <div className="overflow-x-auto max-h-[380px]">
            <table className="w-full text-sm border-collapse">
              <thead className="sticky top-0 bg-[#0D1526]">
                <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                  <th className="text-left px-5 py-2.5 whitespace-nowrap">Time</th>
                  <th className="text-left px-4 py-2.5 whitespace-nowrap">Step</th>
                  <th className="text-left px-4 py-2.5 whitespace-nowrap">Result</th>
                  <th className="text-left px-5 py-2.5 whitespace-nowrap">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/10 font-mono text-xs">
                {snapshot.logs.map((entry, idx) => (
                  <tr key={`${entry.timestamp}-${idx}`} className="hover:bg-[#162136]">
                    <td className="px-5 py-2 text-[#7688A3] whitespace-nowrap tabular-nums">
                      {entry.timestamp.slice(11, 19)}
                    </td>
                    <td className="px-4 py-2 text-[#E6EDF7] whitespace-nowrap">
                      {entry.step}
                    </td>
                    <td
                      className={`px-4 py-2 uppercase whitespace-nowrap ${
                        entry.level === 'ok'
                          ? 'text-[#22C55E]'
                          : entry.level === 'warn'
                            ? 'text-[#F59E0B]'
                            : entry.level === 'error'
                              ? 'text-[#EF4444]'
                              : 'text-[#7688A3]'
                      }`}
                    >
                      {entry.level}
                    </td>
                    <td className="px-5 py-2 text-[#A2B1C7]">{entry.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
