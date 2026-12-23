import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Minus,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { formatCompactIN, formatNumberIN, formatSignedIN } from '../utils/nseParsers';
import type {
  AocLevelState,
  AocLiveConceptItem,
  IndexOptionSymbol,
  OptionChainResponse,
} from '../types/intel';
import { SectionMetaBar } from './SectionMetaBar';

interface OptionChainViewProps {
  data: OptionChainResponse | null;
  loading: boolean;
  selectedSymbol: IndexOptionSymbol;
  onSelectSymbol: (symbol: IndexOptionSymbol) => void;
  onSelectExpiry: (expiry: string) => void;
  onRefresh: () => void;
  liveEnabled: boolean;
  onToggleLive: () => void;
  countdownSec: number;
}

const MANUAL_AOC_RULES: {
  id: string;
  setup: string;
  signal: string;
  color: string;
  action: string;
}[] = [
  {
    id: 'bull_wtt',
    setup: 'Support Strong + Resistance WTT',
    signal: 'BULLISH',
    color: 'text-[#22C55E]',
    action: 'Buy on dips near EOS / Support; call writers are retreating to a higher strike.',
  },
  {
    id: 'bear_wtb',
    setup: 'Resistance Strong + Support WTB',
    signal: 'BEARISH',
    color: 'text-[#F87171]',
    action: 'Sell on rises near EOR / Resistance; put base is slipping lower.',
  },
  {
    id: 'sideways',
    setup: 'Support Strong + Resistance Strong',
    signal: 'RANGEBOUND',
    color: 'text-[#F59E0B]',
    action: 'Expect mean-reversion between EOS and EOR; positive GEX & theta dominate.',
  },
  {
    id: 'both_wtt',
    setup: 'Both Support WTT + Resistance WTT',
    signal: 'STRONG BULLISH',
    color: 'text-[#2DD4BF]',
    action: 'Fresh put writers stepping up + call writers retreating higher = momentum rally (SFB).',
  },
  {
    id: 'both_wtb',
    setup: 'Both Support WTB + Resistance WTB',
    signal: 'STRONG BEARISH',
    color: 'text-[#EF4444]',
    action: 'Entire option grid shifting lower (SFT) = breakdown risk below support.',
  },
  {
    id: 'pcr_extreme',
    setup: 'PCR OI ≥ 1.25 vs ≤ 0.72',
    signal: 'EXTREME BIAS',
    color: 'text-[#60A5FA]',
    action: '≥ 1.25 means heavy put writing (bullish floor). ≤ 0.72 means heavy call writing (bearish cap).',
  },
];

function stateChip(state: AocLevelState) {
  if (state === 'WTT') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#22C55E]">
        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        WTT
      </span>
    );
  }
  if (state === 'WTB') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#F87171]">
        <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
        WTB
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#F59E0B]">
      <Minus className="h-3 w-3" aria-hidden="true" />
      Strong
    </span>
  );
}

function heatBg(pct: number, side: 'CE' | 'PE'): string {
  if (pct >= 99) {
    return side === 'CE' ? 'bg-[#991B1B]/85 text-white' : 'bg-[#166534]/85 text-white';
  }
  if (pct >= 75) {
    return 'bg-[#854D0E]/85 text-[#FEF08A]';
  }
  if (pct >= 45) {
    return side === 'CE' ? 'bg-[#7F1D1D]/45' : 'bg-[#14532D]/45';
  }
  return '';
}

function conceptBadgeStyle(status: AocLiveConceptItem['status']): {
  border: string;
  text: string;
} {
  switch (status) {
    case 'BULLISH':
      return { border: 'border-[#22C55E]/35 bg-[#0F241F]/80', text: 'text-[#22C55E]' };
    case 'BEARISH':
      return { border: 'border-[#EF4444]/35 bg-[#28161C]/80', text: 'text-[#F87171]' };
    case 'ALERT':
      return { border: 'border-[#F59E0B]/45 bg-[#271F0E]/85', text: 'text-[#FBBF24]' };
    case 'ACTIVE':
      return { border: 'border-[#14B8A6]/40 bg-[#0D2527]/80', text: 'text-[#2DD4BF]' };
    default:
      return { border: 'border-slate-400/20 bg-[#0D1526]', text: 'text-[#A2B1C7]' };
  }
}

export function OptionChainView({
  data,
  loading,
  selectedSymbol,
  onSelectSymbol,
  onSelectExpiry,
  onRefresh,
  liveEnabled,
  onToggleLive,
  countdownSec,
}: OptionChainViewProps) {
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [strikeWindow, setStrikeWindow] = useState<8 | 14 | 999>(14);
  const [activeRuleId, setActiveRuleId] = useState<string>(MANUAL_AOC_RULES[0].id);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const atmRowRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    const scroller = tableScrollRef.current;
    const atmRow = atmRowRef.current;
    if (!scroller || !atmRow) return;
    const top = atmRow.offsetTop - scroller.clientHeight / 2 + atmRow.clientHeight / 2;
    scroller.scrollTop = Math.max(0, top);
  }, [data?.selectedSymbol, data?.selectedExpiry, data?.atmStrike, strikeWindow]);

  const verdict = data?.verdict;
  const futures = data?.futures;
  const monitor = data?.liveMonitor;
  const greeks = data?.greeks;
  const concepts = data?.liveConcepts ?? [];

  const biasColor =
    verdict?.bias === 'BULLISH' || verdict?.bias === 'MILDLY BULLISH'
      ? 'text-[#22C55E]'
      : verdict?.bias === 'BEARISH' || verdict?.bias === 'MILDLY BEARISH'
        ? 'text-[#F87171]'
        : 'text-[#F59E0B]';

  const biasBorder =
    verdict?.bias === 'BULLISH' || verdict?.bias === 'MILDLY BULLISH'
      ? 'bg-[#0F241F] border-[#22C55E]/30'
      : verdict?.bias === 'BEARISH' || verdict?.bias === 'MILDLY BEARISH'
        ? 'bg-[#28161C] border-[#EF4444]/30'
        : 'bg-[#221D11] border-[#F59E0B]/30';

  const allStrikes = data?.strikes ?? [];
  const atmIdx = allStrikes.findIndex((s) => s.isAtm);
  const visibleStrikes =
    strikeWindow >= 999 || atmIdx < 0
      ? allStrikes
      : allStrikes.slice(
          Math.max(0, atmIdx - strikeWindow),
          Math.min(allStrikes.length, atmIdx + strikeWindow + 1),
        );

  const activeRule = MANUAL_AOC_RULES.find((r) => r.id === activeRuleId) ?? MANUAL_AOC_RULES[0];

  return (
    <div className="space-y-5 pb-20">
      {/* Header + Top 6 KPI Strip (Screenshot 2 Style) */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title={`AOC Live Option Chain — ${data?.selectedSymbol ?? selectedSymbol}`}
          subtitle={
            monitor?.feedMode === 'LIVE_NSE_DIRECT'
              ? `Direct Live NSE Option Chain · Auto-updates OI, walls & 9 concepts every 60s · Lot ${data?.lotSize ?? '—'} · Expiry ${data?.selectedExpiry ?? '—'}`
              : `Official NSE Option Chain / F&O Bhavcopy · Lot ${data?.lotSize ?? '—'} · Expiry ${data?.selectedExpiry ?? '—'}`
          }
          meta={data?.meta ?? null}
          loading={loading}
          onRetry={onRefresh}
          actions={
            <div className="flex flex-wrap items-center gap-2">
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
                  aria-label="Select option chain expiry date"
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

        {/* 6 KPI Cards matching Screenshot 2 */}
        <div className="grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-slate-400/15 bg-[#0D1526]/70">
          <div className="p-3.5 text-xs">
            <div className="text-[#7688A3]">Spot</div>
            <div className="font-mono font-semibold text-sm text-[#E6EDF7] tabular-nums mt-1">
              {formatNumberIN(data?.spot ?? null, 1)}
            </div>
            <div
              className={`font-mono text-[11px] tabular-nums ${
                (monitor?.spotChange ?? 0) >= 0 ? 'text-[#22C55E]' : 'text-[#F87171]'
              }`}
            >
              {monitor?.spotChange !== null && monitor?.spotChange !== undefined
                ? `${formatSignedIN(monitor.spotChange, 1)} (${monitor.spotChangePct !== null ? `${monitor.spotChangePct >= 0 ? '+' : ''}${monitor.spotChangePct.toFixed(2)}%` : '—'})`
                : `ATM ${data?.atmStrike ?? '—'}`}
            </div>
          </div>

          <div className="p-3.5 text-xs">
            <div className="text-[#7688A3]">Future ({futures?.expiry?.slice(5) ?? '—'})</div>
            <div className="font-mono font-semibold text-sm text-[#E6EDF7] tabular-nums mt-1">
              {formatNumberIN(futures?.price ?? null, 1)}
            </div>
            <div className="font-mono text-[11px] text-[#2DD4BF] tabular-nums">
              Premium {futures ? formatSignedIN(futures.basis, 1) : '—'}
            </div>
          </div>

          <div className="p-3.5 text-xs">
            <div className="text-[#7688A3]">PCR OI</div>
            <div className="font-mono font-semibold text-sm text-[#E6EDF7] tabular-nums mt-1">
              {verdict?.pcrOi?.toFixed(2) ?? '—'}
            </div>
            <div className={`text-[11px] font-semibold ${biasColor}`}>
              {verdict?.bias ?? '—'}
            </div>
          </div>

          <div className="p-3.5 text-xs">
            <div className="text-[#7688A3]">Max Pain</div>
            <div className="font-mono font-semibold text-sm text-[#F59E0B] tabular-nums mt-1">
              {verdict?.maxPain ?? '—'}
            </div>
            <div className="text-[11px] text-[#7688A3]">{data?.selectedExpiry ?? '—'}</div>
          </div>

          <div className="p-3.5 text-xs">
            <div className="flex items-center justify-between text-[#7688A3]">
              <span>Support</span>
              {verdict && stateChip(verdict.supportState)}
            </div>
            <div className="font-mono font-semibold text-sm text-[#22C55E] tabular-nums mt-1">
              {verdict?.supportLevel ?? '—'}
            </div>
            <div className="text-[11px] text-[#7688A3] leading-tight mt-0.5">
              {verdict?.supportNote ?? '—'}
            </div>
          </div>

          <div className="p-3.5 text-xs">
            <div className="flex items-center justify-between text-[#7688A3]">
              <span>Resistance</span>
              {verdict && stateChip(verdict.resistanceState)}
            </div>
            <div className="font-mono font-semibold text-sm text-[#F87171] tabular-nums mt-1">
              {verdict?.resistanceLevel ?? '—'}
            </div>
            <div className="text-[11px] text-[#7688A3] leading-tight mt-0.5">
              {verdict?.resistanceNote ?? '—'}
            </div>
          </div>
        </div>

        {/* Live Running Banner (Screenshot 2 style) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-slate-400/15 bg-[#0A1324] text-xs font-mono">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                monitor?.feedMode === 'LIVE_NSE_DIRECT'
                  ? 'text-[#22C55E]'
                  : monitor?.feedMode === 'LIVE_BRIDGE'
                    ? 'text-[#2DD4BF]'
                    : 'text-[#FBBF24]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  liveEnabled
                    ? monitor?.feedMode === 'LIVE_NSE_DIRECT'
                      ? 'bg-[#22C55E] animate-pulse'
                      : monitor?.feedMode === 'LIVE_BRIDGE'
                        ? 'bg-[#2DD4BF] animate-pulse'
                        : 'bg-[#FBBF24] animate-pulse'
                    : 'bg-[#7688A3]'
                }`}
              />
              {monitor?.feedMode === 'LIVE_NSE_DIRECT'
                ? 'LIVE NSE DIRECT (1m AUTO)'
                : monitor?.feedMode === 'LIVE_BRIDGE'
                  ? 'LIVE BRIDGE (1m OI)'
                  : monitor?.liveSpotApplied
                    ? 'LIVE SPOT + BHAVCOPY'
                    : 'NSE BHAVCOPY EOD'}
            </span>
            <span className="text-[#F87171]">
              R {verdict?.resistanceLevel ?? '—'}
            </span>
            <span className="text-[#22C55E]">
              S {verdict?.supportLevel ?? '—'}
            </span>
            <span className="text-[#FBBF24]">
              {monitor?.shiftBanner ?? 'Monitoring shifts...'}
            </span>
          </div>
          <span className="text-[#7688A3] text-[11px]">
            Tick #{monitor?.tickCount ?? 1} ·{' '}
            {monitor?.lastTickAt
              ? `${new Date(monitor.lastTickAt).toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: false,
                })} IST`
              : '—'}
          </span>
        </div>
      </section>

      {/* 9-Concept Live AOC Monitor Grid */}
      {concepts.length > 0 && (
        <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#14B8A6]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#E6EDF7]">
                AOC 9-Concept Live Market Monitor (Auto-Updates Every 1m)
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[#7688A3]">
              WTB · WTT · STRONG · SFB/SFT · EOS/EOR · BOS/BOR · GEX · MAX PAIN · COI/TV
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {concepts.map((c) => {
              const sty = conceptBadgeStyle(c.status);
              return (
                <div key={c.id} className={`rounded-md border p-3 ${sty.border}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-xs font-bold ${sty.text}`}>{c.code}</span>
                    <span className={`text-[10px] font-semibold uppercase tracking-wide ${sty.text}`}>
                      {c.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#A2B1C7] mt-0.5">{c.name}</div>
                  <div className="flex items-baseline justify-between gap-2 mt-1.5 font-mono tabular-nums">
                    <span className="text-xs font-semibold text-[#E6EDF7]">{c.level}</span>
                    <span className={`text-[11px] ${sty.text}`}>{c.metric}</span>
                  </div>
                  <p className="text-[11px] text-[#A2B1C7] mt-1 leading-snug">{c.summary}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Auto Verdict / Manual Rules Toggle Card */}
      <section className={`rounded-lg border p-4 ${biasBorder}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-400/15">
          <div className="flex items-center gap-2">
            {mode === 'auto' ? (
              <Sparkles className={`h-4 w-4 ${biasColor}`} aria-hidden="true" />
            ) : (
              <BookOpen className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
            )}
            <h3 className="text-sm font-semibold text-[#E6EDF7]">
              {mode === 'auto'
                ? 'What Option Chain Says Right Now (Auto Logic)'
                : 'Manual AOC Scenario Rule Explorer'}
            </h3>
          </div>

          <div
            role="group"
            aria-label="Option chain logic mode"
            className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/20"
          >
            <button
              type="button"
              aria-pressed={mode === 'auto'}
              onClick={() => setMode('auto')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                mode === 'auto'
                  ? 'bg-[#14B8A6] text-[#061418]'
                  : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
              }`}
            >
              Auto Verdict
            </button>
            <button
              type="button"
              aria-pressed={mode === 'manual'}
              onClick={() => setMode('manual')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                mode === 'manual'
                  ? 'bg-[#14B8A6] text-[#061418]'
                  : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
              }`}
            >
              Manual Rules
            </button>
          </div>
        </div>

        {mode === 'auto' && verdict ? (
          <div className="pt-3 grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-4 items-start">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#A2B1C7]">
                Signal ({verdict.confidence} Confidence)
              </div>
              <div className={`text-xl font-bold font-display mt-0.5 ${biasColor}`}>
                {verdict.bias}
              </div>
              <p className="text-xs text-[#E6EDF7] mt-0.5">{verdict.headline}</p>
            </div>
            <ul className="space-y-1 text-xs text-[#E6EDF7]">
              {verdict.shortReasons.map((reason, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className={`font-mono font-bold ${biasColor}`}>•</span>
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="pt-3 space-y-2.5">
            <div className="flex flex-wrap gap-2">
              {MANUAL_AOC_RULES.map((rule) => (
                <button
                  key={rule.id}
                  type="button"
                  aria-pressed={activeRuleId === rule.id}
                  onClick={() => setActiveRuleId(rule.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                    activeRuleId === rule.id
                      ? 'border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF]'
                      : 'border-slate-400/20 bg-[#0B1220] text-[#A2B1C7] hover:text-[#E6EDF7]'
                  }`}
                >
                  {rule.setup}
                </button>
              ))}
            </div>
            <div className="bg-[#0B1220] border border-slate-400/15 rounded-md p-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[#A2B1C7]">Rule: {activeRule.setup}</div>
                <p className="text-sm text-[#E6EDF7] mt-0.5">{activeRule.action}</p>
              </div>
              <span className={`text-sm font-bold font-mono ${activeRule.color}`}>
                {activeRule.signal}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* AOC Heatmap Option Chain Table (Screenshot 2 Layout) */}
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        {/* Top TV ITM / Delta / R / S Ribbon matching Screenshot 2 */}
        <div className="px-3 sm:px-4 py-2 border-b border-slate-400/15 bg-[#0A1324] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[#F87171]">TV ITM {verdict?.tvItmCall?.toFixed(0) ?? '—'}</span>
            <span className="text-[#FCA5A5]">LTP Chg {verdict?.ltpChgCall?.toFixed(0) ?? '—'}</span>
            <span className="text-[#FDE68A]">Δ CE {greeks?.deltaCall?.toFixed(2) ?? '—'}</span>
            <span className="px-1.5 py-0.5 rounded bg-[#7F1D1D]/60 text-[#FCA5A5] font-bold">
              R {verdict?.resistanceLevel ?? '—'}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#14532D]/60 text-[#86EFAC] font-bold">
              S {verdict?.supportLevel ?? '—'}
            </span>
            <span className="text-[#99F6E4]">Δ PE {greeks?.deltaPut?.toFixed(2) ?? '—'}</span>
            <span className="text-[#86EFAC]">LTP Chg {verdict?.ltpChgPut?.toFixed(0) ?? '—'}</span>
            <span className="text-[#22C55E]">TV ITM {verdict?.tvItmPut?.toFixed(0) ?? '—'}</span>
          </div>

          <div
            role="group"
            aria-label="Strike range filter"
            className="flex items-center gap-1 p-0.5 bg-[#0B1220] rounded border border-slate-400/15"
          >
            {(
              [
                [8, 'ATM ± 8'],
                [14, 'ATM ± 14'],
                [999, 'All'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={strikeWindow === val}
                onClick={() => setStrikeWindow(val)}
                className={`px-2 py-0.5 text-[11px] font-sans rounded cursor-pointer ${
                  strikeWindow === val
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div ref={tableScrollRef} className="overflow-x-auto max-h-[580px] relative">
          <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
            <thead className="sticky top-0 z-20 bg-[#0D1526]">
              <tr className="border-b border-slate-400/20 text-[#A2B1C7] font-sans">
                <th className="text-left px-2 py-2 whitespace-nowrap bg-[#23141A]/80">IV / Δ</th>
                <th className="text-right px-2 py-2 whitespace-nowrap bg-[#23141A]/80">OI Chg</th>
                <th className="text-right px-2 py-2 whitespace-nowrap bg-[#23141A]/80">OI (%)</th>
                <th className="text-right px-2 py-2 whitespace-nowrap bg-[#23141A]/80">Volume</th>
                <th className="text-right px-2 py-2 whitespace-nowrap bg-[#23141A]/80">LTP/Chg</th>
                <th className="text-right px-2 py-2 whitespace-nowrap bg-[#23141A]/80 border-r border-slate-400/25">
                  Rev Spot
                </th>
                <th className="text-center px-2.5 py-2 whitespace-nowrap text-[#E6EDF7] bg-[#0F2428] border-r border-slate-400/25">
                  STRIKE / PCR
                </th>
                <th className="text-left px-2 py-2 whitespace-nowrap bg-[#10221C]/80">Rev Spot</th>
                <th className="text-left px-2 py-2 whitespace-nowrap bg-[#10221C]/80">LTP/Chg</th>
                <th className="text-left px-2 py-2 whitespace-nowrap bg-[#10221C]/80">Volume</th>
                <th className="text-left px-2 py-2 whitespace-nowrap bg-[#10221C]/80">OI (%)</th>
                <th className="text-left px-2 py-2 whitespace-nowrap bg-[#10221C]/80">OI Chg</th>
                <th className="text-right px-2 py-2 whitespace-nowrap bg-[#10221C]/80">IV / Δ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              {loading && visibleStrikes.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-5 py-10 text-center font-sans text-sm text-[#7688A3]">
                    <RefreshCw className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" />
                    Downloading official NSE F&amp;O Bhavcopy option chain...
                  </td>
                </tr>
              ) : visibleStrikes.length > 0 ? (
                visibleStrikes.map((row) => {
                  const ce = row.ce;
                  const pe = row.pe;
                  const ceItm = row.isAtm
                    ? 'bg-[#122D32]'
                    : ce?.isItm
                      ? 'bg-[#261F14]/75'
                      : 'bg-[#111A2B]';
                  const peItm = row.isAtm
                    ? 'bg-[#122D32]'
                    : pe?.isItm
                      ? 'bg-[#102520]/75'
                      : 'bg-[#111A2B]';

                  return (
                    <tr
                      key={row.strike}
                      ref={row.isAtm ? atmRowRef : undefined}
                      className={row.isAtm ? 'border-y-2 border-[#38BDF8]' : 'hover:brightness-110'}
                    >
                      {/* CE IV / Delta */}
                      <td className={`px-2 py-1.5 whitespace-nowrap ${ceItm}`}>
                        <div className="text-[#E6EDF7]">{ce?.ivPct?.toFixed(1) ?? '—'}</div>
                        <div className="text-[10px] text-[#7688A3]">{ce?.delta?.toFixed(2) ?? '—'}</div>
                      </td>
                      {/* CE OI Chg */}
                      <td className={`px-2 py-1.5 text-right whitespace-nowrap ${ceItm} ${ce ? heatBg(ce.chgOiPctOfMax, 'CE') : ''}`}>
                        <div className="text-[10px] opacity-85">{ce ? `${ce.chgOiPctOfMax.toFixed(0)}%` : '—'}</div>
                        <div className={ce && ce.chgOi > 0 ? 'text-[#FCA5A5]' : 'text-[#86EFAC]'}>
                          {ce ? formatSignedIN(ce.chgOi) : '—'}
                        </div>
                      </td>
                      {/* CE OI */}
                      <td className={`px-2 py-1.5 text-right whitespace-nowrap ${ceItm} ${ce ? heatBg(ce.oiPctOfMax, 'CE') : ''}`}>
                        <div className="text-[10px] opacity-85">
                          {ce ? `${ce.oiPctOfMax.toFixed(0)}%` : '—'}
                          {ce?.oiRank === 1 ? ' R1' : ce?.oiRank === 2 ? ' R2' : ''}
                        </div>
                        <div className="font-semibold">{ce ? formatCompactIN(ce.oi) : '—'}</div>
                      </td>
                      {/* CE Vol */}
                      <td className={`px-2 py-1.5 text-right whitespace-nowrap ${ceItm} ${ce ? heatBg(ce.volumePctOfMax, 'CE') : ''}`}>
                        <div className="text-[10px] opacity-85">{ce ? `${ce.volumePctOfMax.toFixed(0)}%` : '—'}</div>
                        <div>{ce ? formatCompactIN(ce.volume) : '—'}</div>
                      </td>
                      {/* CE LTP */}
                      <td className={`px-2 py-1.5 text-right whitespace-nowrap ${ceItm}`}>
                        <div className="font-semibold text-[#E6EDF7]">{ce ? ce.ltp.toFixed(2) : '—'}</div>
                        <div className={`text-[10px] ${ce && ce.change >= 0 ? 'text-[#22C55E]' : 'text-[#F87171]'}`}>
                          {ce ? formatSignedIN(ce.change, 1) : '—'}
                        </div>
                      </td>
                      {/* CE Rev Spot */}
                      <td className={`px-2 py-1.5 text-right whitespace-nowrap border-r border-slate-400/25 ${ceItm} text-[#A2B1C7]`}>
                        {ce?.revSpot ?? '—'}
                      </td>

                      {/* Center STRIKE */}
                      <td className={`px-2.5 py-1.5 text-center whitespace-nowrap border-r border-slate-400/25 ${row.isAtm ? 'bg-[#0284C7]/35' : 'bg-[#0D1526]'}`}>
                        <div className={`font-bold text-xs ${row.isAtm ? 'text-[#7DD3FC]' : 'text-[#E6EDF7]'}`}>
                          {row.strike}
                        </div>
                        <div className="text-[10px] text-[#A2B1C7]">
                          {row.isAtm
                            ? `Spot ${data?.spot?.toFixed(0) ?? ''}`
                            : `${row.pcrStrike?.toFixed(2) ?? '—'}/${row.pcrChgStrike?.toFixed(1) ?? '—'}`}
                        </div>
                      </td>

                      {/* PE Rev Spot */}
                      <td className={`px-2 py-1.5 text-left whitespace-nowrap ${peItm} text-[#A2B1C7]`}>
                        {pe?.revSpot ?? '—'}
                      </td>
                      {/* PE LTP */}
                      <td className={`px-2 py-1.5 text-left whitespace-nowrap ${peItm}`}>
                        <div className="font-semibold text-[#E6EDF7]">{pe ? pe.ltp.toFixed(2) : '—'}</div>
                        <div className={`text-[10px] ${pe && pe.change >= 0 ? 'text-[#22C55E]' : 'text-[#F87171]'}`}>
                          {pe ? formatSignedIN(pe.change, 1) : '—'}
                        </div>
                      </td>
                      {/* PE Vol */}
                      <td className={`px-2 py-1.5 text-left whitespace-nowrap ${peItm} ${pe ? heatBg(pe.volumePctOfMax, 'PE') : ''}`}>
                        <div className="text-[10px] opacity-85">{pe ? `${pe.volumePctOfMax.toFixed(0)}%` : '—'}</div>
                        <div>{pe ? formatCompactIN(pe.volume) : '—'}</div>
                      </td>
                      {/* PE OI */}
                      <td className={`px-2 py-1.5 text-left whitespace-nowrap ${peItm} ${pe ? heatBg(pe.oiPctOfMax, 'PE') : ''}`}>
                        <div className="text-[10px] opacity-85">
                          {pe ? `${pe.oiPctOfMax.toFixed(0)}%` : '—'}
                          {pe?.oiRank === 1 ? ' S1' : pe?.oiRank === 2 ? ' S2' : ''}
                        </div>
                        <div className="font-semibold">{pe ? formatCompactIN(pe.oi) : '—'}</div>
                      </td>
                      {/* PE OI Chg */}
                      <td className={`px-2 py-1.5 text-left whitespace-nowrap ${peItm} ${pe ? heatBg(pe.chgOiPctOfMax, 'PE') : ''}`}>
                        <div className="text-[10px] opacity-85">{pe ? `${pe.chgOiPctOfMax.toFixed(0)}%` : '—'}</div>
                        <div className={pe && pe.chgOi > 0 ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'}>
                          {pe ? formatSignedIN(pe.chgOi) : '—'}
                        </div>
                      </td>
                      {/* PE IV / Delta */}
                      <td className={`px-2 py-1.5 text-right whitespace-nowrap ${peItm}`}>
                        <div className="text-[#E6EDF7]">{pe?.ivPct?.toFixed(1) ?? '—'}</div>
                        <div className="text-[10px] text-[#7688A3]">{pe?.delta?.toFixed(2) ?? '—'}</div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={13} className="px-5 py-10 text-center font-sans text-sm text-[#7688A3]">
                    No option chain strikes loaded yet. Live 1-minute NSE updates run directly on Termux / local PC — click Retry to try again.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Summary Strip matching Screenshot 2 */}
        <div className="px-4 py-2.5 border-t border-slate-400/15 bg-[#0A1324] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[#F87171]">TV CE {verdict?.tvCallPct ?? 50}%</span>
            <span className="text-[#E6EDF7]">LTP CE {verdict?.ltpCallSharePct ?? 50}%</span>
            <span className="text-[#E6EDF7]">LTP PE {verdict?.ltpPutSharePct ?? 50}%</span>
            <span className="text-[#22C55E]">TV PE {verdict?.tvPutPct ?? 50}%</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[#22C55E]">S {verdict?.supportLevel ?? '—'}</span>
            <span className="text-[#F87171]">R {verdict?.resistanceLevel ?? '—'}</span>
            <span className="text-[#FBBF24] font-semibold">MAX PAIN {verdict?.maxPain ?? '—'}</span>
          </div>
        </div>
      </section>

      {/* 4 Summary Cards Under Option Chain (Screenshot 2 Exact Bottom Section) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-4 text-xs font-mono tabular-nums space-y-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-400/15">
            <span className="font-sans font-semibold text-[#E6EDF7]">PCR Volume</span>
            <span className="text-[#FBBF24] font-bold">{verdict?.pcrVolume?.toFixed(2) ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#A2B1C7]">Total Volume CE</span>
            <span className="text-[#E6EDF7]">{formatCompactIN(verdict?.totalCallVol ?? 0)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#A2B1C7]">Total Volume PE</span>
            <span className="text-[#E6EDF7]">{formatCompactIN(verdict?.totalPutVol ?? 0)}</span>
          </div>
        </div>

        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-4 text-xs font-mono tabular-nums space-y-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-400/15">
            <span className="font-sans font-semibold text-[#E6EDF7]">PCR OI</span>
            <span className="text-[#2DD4BF] font-bold">{verdict?.pcrOi?.toFixed(2) ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#A2B1C7]">Total OI CE</span>
            <span className="text-[#E6EDF7]">{formatCompactIN(verdict?.totalCallOi ?? 0)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#A2B1C7]">Total OI PE</span>
            <span className="text-[#E6EDF7]">{formatCompactIN(verdict?.totalPutOi ?? 0)}</span>
          </div>
        </div>

        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-4 text-xs font-mono tabular-nums space-y-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-400/15">
            <span className="font-sans font-semibold text-[#E6EDF7]">PCR OI Change</span>
            <span className="text-[#F87171] font-bold">{verdict?.pcrChgOi?.toFixed(2) ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#A2B1C7]">Total OI Change CE</span>
            <span className="text-[#FCA5A5]">{formatSignedIN(verdict?.totalCallChgOi ?? 0)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#A2B1C7]">Total OI Change PE</span>
            <span className="text-[#86EFAC]">{formatSignedIN(verdict?.totalPutChgOi ?? 0)}</span>
          </div>
        </div>

        <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-400/15">
            <span className="font-sans font-semibold text-[#E6EDF7]">Greeks (Aggregate)</span>
            <span className="text-[11px] text-[#2DD4BF]">
              GEX {greeks ? `${greeks.netGexCr >= 0 ? '+' : ''}${greeks.netGexCr.toFixed(1)} Cr` : '—'}
            </span>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[11px] text-[#7688A3] font-sans">
                <th className="text-left pb-1">Greek</th>
                <th className="text-right pb-1">Call</th>
                <th className="text-right pb-1">Put</th>
                <th className="text-right pb-1">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              {(
                [
                  ['IV Sum', greeks?.ivCall ?? 0, greeks?.ivPut ?? 0],
                  ['Delta', greeks?.deltaCall ?? 0, greeks?.deltaPut ?? 0],
                  ['Vega', greeks?.vegaCall ?? 0, greeks?.vegaPut ?? 0],
                  ['Gamma', greeks?.gammaCall ?? 0, greeks?.gammaPut ?? 0],
                  ['Theta', greeks?.thetaCall ?? 0, greeks?.thetaPut ?? 0],
                ] as const
              ).map(([label, cVal, pVal]) => {
                const diff = cVal - pVal;
                return (
                  <tr key={label}>
                    <td className="py-1 font-sans text-[#A2B1C7]">{label}</td>
                    <td className="py-1 text-right text-[#E6EDF7]">{cVal.toFixed(2)}</td>
                    <td className="py-1 text-right text-[#E6EDF7]">{pVal.toFixed(2)}</td>
                    <td className={`py-1 text-right font-semibold ${diff >= 0 ? 'text-[#22C55E]' : 'text-[#F87171]'}`}>
                      {diff >= 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Index Switcher Button Dock ("down button index") */}
      <div
        role="navigation"
        aria-label="Switch Index Option Chain"
        className="fixed bottom-3 left-3 right-3 lg:left-[268px] lg:right-6 z-30 flex items-center gap-2 overflow-x-auto bg-[#0D1526]/95 backdrop-blur border border-slate-400/25 rounded-lg p-2 shadow-2xl"
      >
        {(data?.availableSymbols && data.availableSymbols.length > 0
          ? data.availableSymbols
          : [
              { symbol: 'NIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
              { symbol: 'BANKNIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
              { symbol: 'FINNIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
              { symbol: 'MIDCPNIFTY' as IndexOptionSymbol, contractCount: 0, spot: null },
              { symbol: 'NIFTYNXT50' as IndexOptionSymbol, contractCount: 0, spot: null },
            ]
        ).map((item) => {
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
