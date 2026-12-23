import { Pause, Play, RefreshCw } from 'lucide-react';
import { formatNumberIN, formatSignedIN } from '../utils/nseParsers';
import type {
  ExcelPremiumScreenerIndex,
  IndexOptionSymbol,
  OptionChainResponse,
  PremiumMatrixResponse,
  PremiumRuleRow,
} from '../types/intel';
import { SectionMetaBar } from './SectionMetaBar';

interface PremiumAnalysisViewProps {
  data: OptionChainResponse | null;
  matrix: PremiumMatrixResponse | null;
  loading: boolean;
  selectedSymbol: IndexOptionSymbol;
  onSelectSymbol: (symbol: IndexOptionSymbol) => void;
  onSelectExpiry: (expiry: string) => void;
  onRefresh: () => void;
  liveEnabled: boolean;
  onToggleLive: () => void;
  countdownSec: number;
}

function signalClass(s: PremiumRuleRow['efficiencySignal']): string {
  switch (s) {
    case 'CHEAP CALL':
      return 'text-[#22C55E]';
    case 'CHEAP PUT':
      return 'text-[#F87171]';
    case 'EXPENSIVE PREMIUM':
      return 'text-[#F59E0B]';
    case 'HEDGED':
      return 'text-[#60A5FA]';
    default:
      return 'text-[#A2B1C7]';
  }
}

function dirClass(dir: 'BULLISH' | 'BEARISH' | 'NEUTRAL'): string {
  if (dir === 'BULLISH') return 'text-[#22C55E] bg-[#0F241F]';
  if (dir === 'BEARISH') return 'text-[#F87171] bg-[#28161C]';
  return 'text-[#F59E0B] bg-[#221D11]';
}

function formatExpiryShort(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${Number(m)}/${Number(d)}/${y}`;
}

function IndexStrengthCard({
  item,
  isSelected,
  onSelect,
}: {
  item: ExcelPremiumScreenerIndex;
  isSelected: boolean;
  onSelect: (sym: IndexOptionSymbol) => void;
}) {
  return (
    <div
      className={`rounded-lg border overflow-hidden transition-colors ${
        isSelected ? 'border-[#14B8A6]/70 bg-[#111A2B]' : 'border-slate-400/15 bg-[#111A2B]'
      }`}
    >
      <table className="w-full text-xs border-collapse font-mono tabular-nums">
        <thead>
          <tr className="border-b border-slate-400/20 bg-[#0D1526] font-sans">
            <th
              rowSpan={2}
              className="text-left px-3 py-2 border-r border-slate-400/20 w-[86px]"
            >
              <button
                type="button"
                onClick={() => onSelect(item.symbol)}
                className={`font-bold text-xs tracking-wide cursor-pointer hover:underline ${
                  isSelected ? 'text-[#2DD4BF]' : 'text-[#60A5FA]'
                }`}
              >
                {item.displayName}
              </button>
            </th>
            <th
              colSpan={2}
              className="text-center py-1.5 px-2 text-[11px] font-semibold text-[#F87171] border-r border-slate-400/20"
            >
              WRITER STRENGTH
            </th>
            <th
              colSpan={2}
              className="text-center py-1.5 px-2 text-[11px] font-semibold text-[#22C55E] border-r border-slate-400/20"
            >
              BUYER STRENGTH
            </th>
            <th
              rowSpan={2}
              className="text-center py-1.5 px-2 text-[11px] font-semibold text-[#E6EDF7] w-[82px]"
            >
              DIRECTION
            </th>
          </tr>
          <tr className="border-b border-slate-400/15 bg-[#0D1526]/70 text-[10px] font-sans text-[#A2B1C7]">
            <th className="py-1 px-2 text-center border-r border-slate-400/10">CALL</th>
            <th className="py-1 px-2 text-center border-r border-slate-400/20">PUT</th>
            <th className="py-1 px-2 text-center border-r border-slate-400/10">CALL</th>
            <th className="py-1 px-2 text-center border-r border-slate-400/20">PUT</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-400/10">
          {item.strengthRows.map((row) => (
            <tr
              key={row.bucket}
              className={row.bucket === 'TTL' ? 'bg-[#0D1526]/80 font-semibold' : 'hover:bg-[#162136]'}
            >
              <td className="px-3 py-1.5 font-sans font-semibold text-[#E6EDF7] border-r border-slate-400/20">
                {row.bucket}
              </td>
              <td className="px-2 py-1.5 text-center text-[#FCA5A5] border-r border-slate-400/10">
                {row.writerCallPct}%
              </td>
              <td className="px-2 py-1.5 text-center text-[#86EFAC] border-r border-slate-400/20">
                {row.writerPutPct}%
              </td>
              <td className="px-2 py-1.5 text-center text-[#E6EDF7] border-r border-slate-400/10">
                {row.buyerCallPct}%
              </td>
              <td className="px-2 py-1.5 text-center text-[#A2B1C7] border-r border-slate-400/20">
                {row.buyerPutPct}%
              </td>
              <td className={`px-2 py-1.5 text-center font-sans font-bold italic text-[11px] ${dirClass(row.direction)}`}>
                {row.direction}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PremiumAnalysisView({
  data,
  matrix,
  loading,
  selectedSymbol,
  onSelectSymbol,
  onSelectExpiry,
  onRefresh,
  liveEnabled,
  onToggleLive,
  countdownSec,
}: PremiumAnalysisViewProps) {
  const pa = data?.premiumAnalysis;
  const rows = matrix?.indices ?? [];
  const activeScreener =
    rows.find((r) => r.symbol === selectedSymbol) ?? data?.excelScreener ?? rows[0] ?? null;

  return (
    <div className="space-y-5 pb-20">
      {/* Section 1: Exact Excel-Style PREMIUM ANALYSIS Table (Screenshot 1) */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title={`PREMIUM ANALYSIS — Live 4-Index Screener`}
          subtitle="Matched rule logic from your Excel Screener · Writer OI% / Buyer Vol% / Movement = TGT − Close · Auto-updates every 1 min"
          meta={matrix?.meta ?? data?.meta ?? null}
          loading={loading}
          onRetry={onRefresh}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleLive}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-mono border cursor-pointer ${
                  liveEnabled
                    ? 'bg-[#0F241F] border-[#22C55E]/40 text-[#22C55E]'
                    : 'bg-[#0B1220] border-slate-400/25 text-[#A2B1C7]'
                }`}
              >
                {liveEnabled ? (
                  <Pause className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{liveEnabled ? `LIVE 1m · ${countdownSec}s` : 'PAUSED'}</span>
              </button>
              {data && data.availableExpiries.length > 0 && (
                <select
                  aria-label="Select expiry for premium analysis"
                  value={data.selectedExpiry ?? ''}
                  onChange={(e) => onSelectExpiry(e.target.value)}
                  className="px-2.5 py-1.5 rounded-md bg-[#0B1220] border border-slate-400/25 font-mono text-xs text-[#E6EDF7] focus:outline-none focus:border-[#14B8A6]"
                >
                  {data.availableExpiries.map((exp) => (
                    <option key={exp} value={exp}>
                      {exp}
                    </option>
                  ))}
                </select>
              )}
            </div>
          }
        />

        {/* Yellow Title Bar matching Screenshot 1 */}
        <div className="bg-[#FACC15] text-[#0B1220] text-center font-bold text-xs tracking-wider py-1.5 font-sans">
          PREMIUM ANALYSIS ({matrix?.tradeDate ?? data?.tradeDate ?? 'NSE F&O'})
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-400/20 bg-[#0D1526] text-[11px] font-sans text-[#E6EDF7]">
                <th className="text-left px-3 py-2.5 whitespace-nowrap">INDEX</th>
                <th className="text-center px-2.5 py-2.5 whitespace-nowrap">EXPIRY</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap">CLOSE PRICE</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap text-[#F87171]">DOWN PROB</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap text-[#2DD4BF]">TGT</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap text-[#22C55E]">UP PROB</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap">MOVEMENT</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap">PREMIUM</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap">SHORT COVERING</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap text-[#22C55E]">SUPP</th>
                <th className="text-right px-2.5 py-2.5 whitespace-nowrap text-[#F59E0B]">NEUTRAL POINT</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap text-[#F87171]">RESISTANCE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              {rows.length > 0 ? (
                rows.map((r) => {
                  const isSel = r.symbol === selectedSymbol;
                  const movePos = (r.movementPts ?? 0) >= 0;
                  return (
                    <tr
                      key={r.symbol}
                      onClick={() => onSelectSymbol(r.symbol)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-[#122D32]' : 'hover:bg-[#162136]'
                      }`}
                    >
                      <td className="px-3 py-2.5 font-sans font-bold text-[#E6EDF7] whitespace-nowrap">
                        {r.displayName}
                      </td>
                      <td className="px-2.5 py-2.5 text-center text-[#A2B1C7] whitespace-nowrap">
                        {formatExpiryShort(r.expiry)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-semibold text-[#E6EDF7] whitespace-nowrap">
                        {r.closePrice !== null ? formatNumberIN(r.closePrice, 0) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-semibold text-[#FCA5A5] whitespace-nowrap">
                        {r.downProbabilityPct !== null ? `${r.downProbabilityPct}%` : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-semibold text-[#2DD4BF] whitespace-nowrap">
                        {r.targetPrice !== null ? formatNumberIN(r.targetPrice, 0) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-semibold text-[#86EFAC] whitespace-nowrap">
                        {r.upProbabilityPct !== null ? `${r.upProbabilityPct}%` : '—'}
                      </td>
                      <td
                        className={`px-2.5 py-2.5 text-right font-bold whitespace-nowrap ${
                          movePos ? 'text-[#22C55E]' : 'text-[#F87171]'
                        }`}
                      >
                        {r.movementPts !== null ? (movePos ? `+${r.movementPts}` : `${r.movementPts}`) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-[#E6EDF7] whitespace-nowrap">
                        {r.premiumLevel !== null ? formatNumberIN(r.premiumLevel, 0) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                        {r.shortCoveringLevel !== null ? formatNumberIN(r.shortCoveringLevel, 0) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-[#86EFAC] whitespace-nowrap">
                        {r.supportLevel !== null ? formatNumberIN(r.supportLevel, 0) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-[#FDE68A] whitespace-nowrap">
                        {r.neutralPoint !== null ? formatNumberIN(r.neutralPoint, 0) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#FCA5A5] whitespace-nowrap">
                        {r.resistanceLevel !== null ? formatNumberIN(r.resistanceLevel, 0) : '—'}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={12} className="px-4 py-8 text-center font-sans text-sm text-[#7688A3]">
                    <RefreshCw className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" />
                    Computing 4-index Excel Premium Analysis Screener...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Highlighted Writer / Buyer Zone Strip matching Screenshot 1 */}
        {activeScreener && (
          <div className="grid grid-cols-2 lg:grid-cols-5 border-t border-slate-400/20 text-xs font-mono tabular-nums">
            <div className="bg-[#FACC15] text-[#0B1220] px-3 py-2 font-bold text-center">
              {activeScreener.lowerZonePct ?? '—'}% &lt;&gt;{' '}
              {activeScreener.lowerZoneLevel !== null
                ? formatNumberIN(activeScreener.lowerZoneLevel, 0)
                : '—'}
            </div>
            <div className="bg-[#28161C] text-[#FCA5A5] px-3 py-2 font-bold text-center border-l border-slate-400/15">
              WRITER &lt;&gt;{' '}
              {activeScreener.writerPivot !== null
                ? formatNumberIN(activeScreener.writerPivot, 0)
                : '—'}
            </div>
            <div className="bg-[#0F241F] text-[#86EFAC] px-3 py-2 font-bold text-center border-l border-slate-400/15">
              BUYER &lt;&gt;{' '}
              {activeScreener.buyerPivot !== null
                ? formatNumberIN(activeScreener.buyerPivot, 0)
                : '—'}
            </div>
            <div className="bg-[#FACC15] text-[#0B1220] px-3 py-2 font-bold text-center border-l border-slate-400/15">
              {activeScreener.upperZonePct ?? '—'}% &lt;&gt;{' '}
              {activeScreener.upperZoneLevel !== null
                ? formatNumberIN(activeScreener.upperZoneLevel, 0)
                : '—'}
            </div>
            <div className="bg-[#FEF08A] text-[#0B1220] px-3 py-2 font-bold text-center col-span-2 lg:col-span-1 border-l border-slate-400/25">
              {activeScreener.displayName} FAIR TGT:{' '}
              {activeScreener.fairTarget !== null
                ? formatNumberIN(activeScreener.fairTarget, 0)
                : '—'}
            </div>
          </div>
        )}
      </section>

      {/* Section 2: 2x2 WRITER STRENGTH & BUYER STRENGTH Cards (Screenshot 1) */}
      {rows.length > 0 && (
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {rows.map((item) => (
            <IndexStrengthCard
              key={item.symbol}
              item={item}
              isSelected={item.symbol === selectedSymbol}
              onSelect={onSelectSymbol}
            />
          ))}
        </section>
      )}

      {/* Rule Match Explanation */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <h3 className="text-sm font-semibold text-[#E6EDF7]">
            Matched Logic Rules (Screenshot 1 Scanner)
          </h3>
          <span className="text-xs font-mono text-[#2DD4BF]">{pa?.regimeLabel ?? '—'}</span>
        </div>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#E6EDF7]">
          {(pa?.bestFitLogicSummary ?? []).map((line, i) => (
            <li
              key={i}
              className="bg-[#0B1220] border border-slate-400/10 rounded px-3 py-2 leading-relaxed"
            >
              {line}
            </li>
          ))}
        </ul>
      </section>

      {/* Section 3: Strike-by-Strike Straddle / Parity / IV Skew Matrix (ATM ± 6) */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-400/15 bg-[#0D1526] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#E6EDF7]">
            {data?.selectedSymbol ?? selectedSymbol} — Strike-by-Strike Straddle, IV Skew &amp; Parity Matrix (ATM ± 6)
          </h3>
          <span className="text-xs font-mono text-[#A2B1C7]">
            ATM Straddle ₹{pa?.atmStraddle?.toFixed(2) ?? '—'} · Synth{' '}
            {formatNumberIN(pa?.syntheticSpot ?? null, 1)} · {pa?.dteDays ?? '—'} DTE
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-400/15 text-[11px] text-[#7688A3] font-sans font-medium bg-[#0D1526]/70">
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Strike</th>
                <th className="text-left px-3 py-2.5 whitespace-nowrap">Moneyness</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">CE LTP</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">PE LTP</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">Straddle</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">CE / PE Ext.</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">CE / PE IV%</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">IV Skew</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">Parity Basis</th>
                <th className="text-right px-3 py-2.5 whitespace-nowrap">Decay/Day</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Rule Signal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              {pa && pa.rows.length > 0 ? (
                pa.rows.map((r) => (
                  <tr
                    key={r.strike}
                    className={
                      r.isAtm
                        ? 'bg-[#122D32] border-y border-[#14B8A6]/70'
                        : 'hover:bg-[#162136] transition-colors'
                    }
                  >
                    <td className={`px-4 py-2 font-semibold whitespace-nowrap ${r.isAtm ? 'text-[#2DD4BF]' : 'text-[#E6EDF7]'}`}>
                      {r.strike}
                    </td>
                    <td className="px-3 py-2 text-[#A2B1C7] whitespace-nowrap">
                      {r.moneynessLabel}
                    </td>
                    <td className="px-3 py-2 text-right text-[#E6EDF7] whitespace-nowrap">
                      {r.ceLtp?.toFixed(2) ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-[#E6EDF7] whitespace-nowrap">
                      {r.peLtp?.toFixed(2) ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-[#2DD4BF] whitespace-nowrap">
                      {r.straddle?.toFixed(2) ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-[#A2B1C7] whitespace-nowrap">
                      {r.ceExtrinsic?.toFixed(1) ?? '—'} / {r.peExtrinsic?.toFixed(1) ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-[#F59E0B] whitespace-nowrap">
                      {r.ceIvPct?.toFixed(1) ?? '—'} / {r.peIvPct?.toFixed(1) ?? '—'}
                    </td>
                    <td
                      className={`px-3 py-2 text-right whitespace-nowrap ${
                        r.ivSkewPct === null
                          ? 'text-[#7688A3]'
                          : r.ivSkewPct >= 0
                            ? 'text-[#22C55E]'
                            : 'text-[#F87171]'
                      }`}
                    >
                      {r.ivSkewPct !== null ? `${r.ivSkewPct >= 0 ? '+' : ''}${r.ivSkewPct.toFixed(2)}%` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-[#A2B1C7] whitespace-nowrap">
                      {r.syntheticBasis !== null ? formatSignedIN(r.syntheticBasis, 2) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-[#E6EDF7] whitespace-nowrap">
                      ₹{r.dailyDecayEst?.toFixed(2) ?? '—'}
                    </td>
                    <td className={`px-4 py-2 text-right font-sans font-semibold whitespace-nowrap ${signalClass(r.efficiencySignal)}`}>
                      {r.efficiencySignal}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center font-sans text-sm text-[#7688A3]">
                    No premium matrix rows loaded. Click Retry to refresh.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Index Switcher Dock */}
      <div
        role="navigation"
        aria-label="Switch Index for Premium Analysis"
        className="fixed bottom-3 left-3 right-3 lg:left-[268px] lg:right-6 z-30 flex items-center gap-2 overflow-x-auto bg-[#0D1526]/95 backdrop-blur border border-slate-400/25 rounded-lg p-2 shadow-2xl"
      >
        {(data?.availableSymbols ?? [
          { symbol: 'NIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
          { symbol: 'BANKNIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
          { symbol: 'FINNIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
          { symbol: 'MIDCPNIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
          { symbol: 'NIFTYNXT50' as IndexOptionSymbol, contractCount: 0, spot: null },
        ]).map((item) => {
          const isActive = item.symbol === (data?.selectedSymbol ?? selectedSymbol);
          return (
            <button
              key={item.symbol}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelectSymbol(item.symbol)}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                isActive
                  ? 'bg-[#14B8A6] text-[#061418]'
                  : 'bg-[#111A2B] text-[#E6EDF7] border border-slate-400/15 hover:bg-[#162136]'
              }`}
            >
              <span>{item.symbol}</span>
              {item.spot !== null && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isActive ? 'text-[#061418]/80' : 'text-[#7688A3]'
                  }`}
                >
                  {formatNumberIN(item.spot, 0)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
