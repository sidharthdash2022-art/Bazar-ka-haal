import { useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { formatNumberIN, formatSignedIN } from '../utils/nseParsers';
import type {
  CorporateActionsPayload,
  DealsPayload,
  DisclosuresPayload,
  FiiDiiPayload,
  IntelSectionId,
  MwplPayload,
  ResultsCalendarPayload,
} from '../types/intel';
import { SectionMetaBar } from './SectionMetaBar';

function LoadingRow({ cols, label }: { cols: number; label: string }) {
  return (
    <tr>
      <td colSpan={cols} className="px-5 py-8 text-center text-sm text-[#7688A3]">
        <RefreshCw className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" />
        {label}
      </td>
    </tr>
  );
}

export function FiiDiiView({
  data,
  loading,
  onRetry,
}: {
  data: FiiDiiPayload | null;
  loading: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  return (
    <div className="space-y-6">
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title="FII / FPI Cash Flows & Derivatives (₹ Crore)"
          subtitle="Official NSDL FPI daily cash investments + NSE FII derivative statistics (.xls)"
          meta={data?.meta ?? null}
          loading={loading}
          onRetry={() => onRetry('fii_dii')}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-400/15 bg-[#0D1526]/60">
          <div className="px-5 py-3.5 text-xs">
            <div className="text-[#7688A3]">FII / FPI Cash Market</div>
            <div className="text-sm font-medium text-[#E6EDF7] mt-0.5">
              {data && data.cashRows.length > 0
                ? `${data.cashRows.length} segments · USD/INR ${data.usdInrRate ?? '—'}`
                : loading
                  ? 'Loading NSDL FPI report...'
                  : 'Unavailable'}
            </div>
          </div>
          <div className="px-5 py-3.5 text-xs">
            <div className="text-[#7688A3]">DII Cash Market (₹ Cr)</div>
            <div className="text-sm font-medium text-[#F59E0B] mt-0.5">
              {data?.diiCashAvailable
                ? 'Connected'
                : 'Unavailable — requires NSE fiidiiTradeReact API (blocked 403 from server IP)'}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-slate-400/15">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Segment</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Route</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Gross Buy (₹ Cr)</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Gross Sell (₹ Cr)</th>
                <th className="text-right px-4 py-2.5 whitespace-nowrap">Net (₹ Cr)</th>
                <th className="text-right px-5 py-2.5 whitespace-nowrap">Net ($ Mn)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-xs">
              {loading && !data ? (
                <LoadingRow cols={6} label="Fetching NSDL FPI cash flows..." />
              ) : data && data.cashRows.length > 0 ? (
                data.cashRows.map((row) => {
                  const pos = row.netCr >= 0;
                  return (
                    <tr
                      key={`${row.category}-${row.route}`}
                      className="hover:bg-[#162136] transition-colors"
                    >
                      <td className="px-5 py-3 font-sans font-semibold text-[#E6EDF7] whitespace-nowrap">
                        {row.category}
                      </td>
                      <td className="px-4 py-3 font-sans text-[#A2B1C7] whitespace-nowrap">
                        {row.route}
                      </td>
                      <td className="px-4 py-3 text-right text-[#E6EDF7] whitespace-nowrap">
                        {formatNumberIN(row.grossBuyCr, 2)}
                      </td>
                      <td className="px-4 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                        {formatNumberIN(row.grossSellCr, 2)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${
                          pos ? 'text-[#22C55E]' : 'text-[#F87171]'
                        }`}
                      >
                        {formatSignedIN(row.netCr, 2)}
                      </td>
                      <td className="px-5 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                        {row.netUsdMn !== null ? formatSignedIN(row.netUsdMn, 2) : '—'}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    No FII/FPI cash rows available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-400/15 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#E6EDF7]">
              NSE FII Derivative Statistics
            </h3>
            <p className="text-xs text-[#7688A3] mt-0.5 font-mono">
              Source: nsearchives.nseindia.com fii_stats.xls · Date: {data?.derivativeDate ?? '—'}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium bg-[#0D1526]">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Product</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Buy Contracts</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Buy (₹ Cr)</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Sell Contracts</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Sell (₹ Cr)</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">Net (₹ Cr)</th>
                <th className="text-right px-3.5 py-2.5 whitespace-nowrap">OI Contracts</th>
                <th className="text-right px-5 py-2.5 whitespace-nowrap">OI (₹ Cr)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 font-mono tabular-nums text-xs">
              {data && data.derivativeRows.length > 0 ? (
                data.derivativeRows.map((r) => (
                  <tr key={r.category} className="hover:bg-[#162136] transition-colors">
                    <td className="px-5 py-3 font-sans font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {r.category}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(r.buyContracts)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[#E6EDF7] whitespace-nowrap">
                      {formatNumberIN(r.buyAmountCr, 2)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(r.sellContracts)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(r.sellAmountCr, 2)}
                    </td>
                    <td
                      className={`px-3.5 py-3 text-right font-semibold whitespace-nowrap ${
                        r.netAmountCr === null
                          ? 'text-[#7688A3]'
                          : r.netAmountCr >= 0
                            ? 'text-[#22C55E]'
                            : 'text-[#F87171]'
                      }`}
                    >
                      {formatSignedIN(r.netAmountCr, 2)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(r.oiContracts)}
                    </td>
                    <td className="px-5 py-3 text-right text-[#E6EDF7] whitespace-nowrap">
                      {formatNumberIN(r.oiAmountCr, 2)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    {loading
                      ? 'Parsing official NSE fii_stats.xls...'
                      : 'No FII derivative statistics rows parsed from the latest XLS report.'}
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

function DealTableSection({
  title,
  sectionId,
  payload,
  loading,
  onRetry,
}: {
  title: string;
  sectionId: IntelSectionId;
  payload: DealsPayload | null;
  loading: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  const [query, setQuery] = useState('');
  const rows = (payload?.rows ?? []).filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.symbol.toLowerCase().includes(q) ||
      r.securityName.toLowerCase().includes(q) ||
      r.clientName.toLowerCase().includes(q)
    );
  });

  return (
    <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
      <SectionMetaBar
        title={title}
        meta={payload?.meta ?? null}
        loading={loading}
        onRetry={() => onRetry(sectionId)}
        actions={
          <label className="relative block w-44 sm:w-56">
            <span className="sr-only">Filter {title}</span>
            <Search
              className="h-3.5 w-3.5 text-[#7688A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search symbol or client..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-[#0B1220] border border-slate-400/20 text-[#E6EDF7] placeholder:text-[#7688A3] focus:outline-none focus:border-[#14B8A6]"
            />
          </label>
        }
      />

      <div className="overflow-x-auto max-h-[460px]">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 bg-[#0D1526] z-10">
            <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
              <th className="text-left px-5 py-2.5 whitespace-nowrap">Symbol</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Company</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Client Name</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Side</th>
              <th className="text-right px-4 py-2.5 whitespace-nowrap">Qty</th>
              <th className="text-right px-4 py-2.5 whitespace-nowrap">Price (₹)</th>
              <th className="text-right px-4 py-2.5 whitespace-nowrap">Value (₹ Cr)</th>
              <th className="text-left px-5 py-2.5 whitespace-nowrap">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-400/10 text-xs">
            {loading && !payload ? (
              <LoadingRow cols={8} label={`Fetching ${title}...`} />
            ) : rows.length > 0 ? (
              rows.map((r, i) => (
                <tr
                  key={`${r.symbol}-${r.clientName}-${r.side}-${i}`}
                  className="hover:bg-[#162136] transition-colors"
                >
                  <td className="px-5 py-2.5 font-mono font-semibold text-[#E6EDF7] whitespace-nowrap">
                    {r.symbol}
                  </td>
                  <td className="px-4 py-2.5 text-[#A2B1C7] max-w-[200px] truncate">
                    {r.securityName}
                  </td>
                  <td className="px-4 py-2.5 text-[#E6EDF7] max-w-[220px] truncate">
                    {r.clientName}
                  </td>
                  <td
                    className={`px-4 py-2.5 font-semibold whitespace-nowrap ${
                      r.side === 'BUY' ? 'text-[#22C55E]' : 'text-[#F87171]'
                    }`}
                  >
                    {r.side}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#E6EDF7] whitespace-nowrap">
                    {formatNumberIN(r.quantity)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#A2B1C7] whitespace-nowrap">
                    {formatNumberIN(r.price, 2)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#E6EDF7] whitespace-nowrap">
                    {formatNumberIN(r.valueCr, 2)}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-[#7688A3] whitespace-nowrap">
                    {r.date}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={8} className="px-5 py-8 text-center text-sm text-[#A2B1C7]">
                  {payload?.emptyReason ?? 'No matching deals found in the latest official file.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DealsView({
  bulkDeals,
  blockDeals,
  loadingBulk,
  loadingBlock,
  onRetry,
}: {
  bulkDeals: DealsPayload | null;
  blockDeals: DealsPayload | null;
  loadingBulk: boolean;
  loadingBlock: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  return (
    <div className="space-y-6">
      <DealTableSection
        title="NSE Bulk Deals"
        sectionId="bulk_deals"
        payload={bulkDeals}
        loading={loadingBulk}
        onRetry={onRetry}
      />
      <DealTableSection
        title="NSE Block Deals"
        sectionId="block_deals"
        payload={blockDeals}
        loading={loadingBlock}
        onRetry={onRetry}
      />
    </div>
  );
}

export function MwplView({
  data,
  loading,
  onRetry,
}: {
  data: MwplPayload | null;
  loading: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  const [filter, setFilter] = useState<'ALL' | 'BAN' | 'HIGH'>('ALL');
  const [query, setQuery] = useState('');

  const rows = (data?.rows ?? []).filter((r) => {
    if (filter === 'BAN' && !r.inBan) return false;
    if (filter === 'HIGH' && r.utilisationPct < 80) return false;
    const q = query.trim().toLowerCase();
    if (q && !r.symbol.toLowerCase().includes(q) && !r.scripName.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  return (
    <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
      <SectionMetaBar
        title="MWPL Utilisation & F&O Ban Thresholds"
        subtitle={`Sorted by utilisation % descending · In Ban: ${data?.inBanCount ?? 0} · ≥80% MWPL: ${data?.above80Count ?? 0}`}
        meta={data?.meta ?? null}
        loading={loading}
        onRetry={() => onRetry('mwpl')}
      />

      <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#0D1526]/60 border-b border-slate-400/15">
        <div
          role="group"
          aria-label="Filter MWPL stocks"
          className="flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15"
        >
          {(
            [
              ['ALL', `All (${data?.rows.length ?? 0})`],
              ['BAN', `In Ban (${data?.inBanCount ?? 0})`],
              ['HIGH', `≥80% (${data?.above80Count ?? 0})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
          <span className="sr-only">Search MWPL symbol</span>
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

      <div className="overflow-x-auto max-h-[560px]">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 bg-[#0D1526] z-10">
            <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
              <th className="text-left px-5 py-2.5 whitespace-nowrap">Symbol</th>
              <th className="text-right px-4 py-2.5 whitespace-nowrap">MWPL Limit</th>
              <th className="text-right px-4 py-2.5 whitespace-nowrap">Future Eq. OI</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap min-w-[180px]">Utilisation %</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Next Day Limit</th>
              <th className="text-left px-5 py-2.5 whitespace-nowrap">Ban Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-400/10 text-xs font-mono tabular-nums">
            {loading && !data ? (
              <LoadingRow cols={6} label="Extracting NSE MWPL combineoi archive..." />
            ) : rows.length > 0 ? (
              rows.map((r) => {
                const width = Math.min(100, Math.max(0, r.utilisationPct));
                const barColor = r.inBan
                  ? 'bg-[#EF4444]'
                  : r.utilisationPct >= 80
                    ? 'bg-[#F59E0B]'
                    : 'bg-[#14B8A6]';
                return (
                  <tr key={r.symbol} className="hover:bg-[#162136] transition-colors">
                    <td className="px-5 py-2.5 font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {r.symbol}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#A2B1C7] whitespace-nowrap">
                      {formatNumberIN(r.mwpl)}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right text-[#E6EDF7] whitespace-nowrap"
                      title={`Gross Open Interest: ${formatNumberIN(r.openInterest)}`}
                    >
                      {formatNumberIN(r.futureEqOi)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <div className="w-24 h-2 bg-[#0B1220] rounded overflow-hidden">
                          <div className={`h-full ${barColor}`} style={{ width: `${width}%` }} />
                        </div>
                        <span
                          className={
                            r.inBan
                              ? 'text-[#F87171] font-semibold'
                              : r.utilisationPct >= 80
                                ? 'text-[#F59E0B]'
                                : 'text-[#E6EDF7]'
                          }
                        >
                          {r.utilisationPct.toFixed(2)}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[#A2B1C7] whitespace-nowrap">
                      {r.limitForNextDay || '—'}
                    </td>
                    <td
                      className={`px-5 py-2.5 font-sans font-semibold whitespace-nowrap ${
                        r.inBan ? 'text-[#F87171]' : 'text-[#7688A3]'
                      }`}
                    >
                      {r.inBan ? 'In F&O Ban' : 'Normal'}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center font-sans text-sm text-[#7688A3]">
                  No securities match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function CorporateView({
  resultsCalendar,
  corporateActions,
  loadingResults,
  loadingActions,
  onRetry,
}: {
  resultsCalendar: ResultsCalendarPayload | null;
  corporateActions: CorporateActionsPayload | null;
  loadingResults: boolean;
  loadingActions: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  const [onlyResults, setOnlyResults] = useState(false);
  const [actionFilter, setActionFilter] = useState<'ALL' | 'DIVIDEND' | 'BONUS' | 'SPLIT' | 'RIGHTS'>('ALL');

  const meetingRows = (resultsCalendar?.rows ?? []).filter(
    (r) => !onlyResults || r.isFinancialResult,
  );
  const actionRows = (corporateActions?.rows ?? []).filter(
    (r) => actionFilter === 'ALL' || r.actionType === actionFilter,
  );

  return (
    <div className="space-y-6">
      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title="Corporate Results Calendar & Board Meetings"
          subtitle="Extracted automatically from official NSE PR bhavcopy archive (bm.txt)"
          meta={resultsCalendar?.meta ?? null}
          loading={loadingResults}
          onRetry={() => onRetry('results_calendar')}
          actions={
            <button
              type="button"
              aria-pressed={onlyResults}
              onClick={() => setOnlyResults((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                onlyResults
                  ? 'border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF]'
                  : 'border-slate-400/25 text-[#A2B1C7] hover:text-[#E6EDF7]'
              }`}
            >
              {onlyResults ? 'Showing Financial Results' : 'Filter: Financial Results'}
            </button>
          }
        />

        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-[#0D1526] z-10">
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Symbol</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Company</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Meeting / Result Date</th>
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-xs">
              {loadingResults && !resultsCalendar ? (
                <LoadingRow cols={4} label="Extracting NSE board meetings calendar..." />
              ) : meetingRows.length > 0 ? (
                meetingRows.slice(0, 100).map((r, idx) => (
                  <tr key={`${r.symbol}-${r.meetingDate}-${idx}`} className="hover:bg-[#162136]">
                    <td className="px-5 py-2.5 font-mono font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {r.symbol || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-[#E6EDF7] max-w-[240px] truncate">
                      {r.company}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#A2B1C7] whitespace-nowrap">
                      {r.meetingDate}
                    </td>
                    <td className="px-5 py-2.5 text-[#A2B1C7] max-w-[440px]">
                      {r.isFinancialResult && (
                        <span className="text-[#14B8A6] font-medium mr-2">Results</span>
                      )}
                      <span>{r.details}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    No board meetings match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <SectionMetaBar
          title="Dividend, Split & Bonus Corporate Actions"
          subtitle="Extracted automatically from official NSE PR bhavcopy archive (bc.csv)"
          meta={corporateActions?.meta ?? null}
          loading={loadingActions}
          onRetry={() => onRetry('corporate_actions')}
        />

        <div className="px-5 py-3 bg-[#0D1526]/60 border-b border-slate-400/15">
          <div
            role="group"
            aria-label="Filter corporate action type"
            className="inline-flex items-center gap-1 p-1 bg-[#0B1220] rounded-md border border-slate-400/15 overflow-x-auto max-w-full"
          >
            {(['ALL', 'DIVIDEND', 'BONUS', 'SPLIT', 'RIGHTS'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={actionFilter === t}
                onClick={() => setActionFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  actionFilter === t
                    ? 'bg-[#162136] text-[#2DD4BF]'
                    : 'text-[#A2B1C7] hover:text-[#E6EDF7]'
                }`}
              >
                {t === 'ALL' ? 'All' : t.charAt(0) + t.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-[#0D1526] z-10">
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Symbol</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Company</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Type</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Ex-Date</th>
                <th className="text-left px-4 py-2.5 whitespace-nowrap">Record Date</th>
                <th className="text-left px-5 py-2.5 whitespace-nowrap">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-xs">
              {loadingActions && !corporateActions ? (
                <LoadingRow cols={6} label="Extracting NSE corporate actions..." />
              ) : actionRows.length > 0 ? (
                actionRows.map((r, idx) => (
                  <tr key={`${r.symbol}-${r.exDate}-${idx}`} className="hover:bg-[#162136]">
                    <td className="px-5 py-2.5 font-mono font-semibold text-[#E6EDF7] whitespace-nowrap">
                      {r.symbol}
                    </td>
                    <td className="px-4 py-2.5 text-[#E6EDF7] max-w-[220px] truncate">
                      {r.company}
                    </td>
                    <td
                      className={`px-4 py-2.5 font-medium whitespace-nowrap ${
                        r.actionType === 'BONUS' || r.actionType === 'SPLIT'
                          ? 'text-[#14B8A6]'
                          : r.actionType === 'DIVIDEND'
                            ? 'text-[#22C55E]'
                            : 'text-[#A2B1C7]'
                      }`}
                    >
                      {r.actionType}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#E6EDF7] whitespace-nowrap">
                      {r.exDate || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#A2B1C7] whitespace-nowrap">
                      {r.recordDate || '—'}
                    </td>
                    <td className="px-5 py-2.5 text-[#A2B1C7]">{r.purpose}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                    No corporate actions match this filter.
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

function DisclosureSection({
  title,
  subtitle,
  sectionId,
  payload,
  loading,
  onRetry,
}: {
  title: string;
  subtitle: string;
  sectionId: IntelSectionId;
  payload: DisclosuresPayload | null;
  loading: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  const rows = payload?.rows ?? [];
  return (
    <section className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
      <SectionMetaBar
        title={title}
        subtitle={subtitle}
        meta={payload?.meta ?? null}
        loading={loading}
        onRetry={() => onRetry(sectionId)}
      />

      <div className="overflow-x-auto max-h-[420px]">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 bg-[#0D1526] z-10">
            <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
              <th className="text-left px-5 py-2.5 whitespace-nowrap">Symbol</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Company</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Filing Category</th>
              <th className="text-left px-4 py-2.5 whitespace-nowrap">Disclosure Summary</th>
              <th className="text-left px-5 py-2.5 whitespace-nowrap">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-400/10 text-xs">
            {loading && !payload ? (
              <LoadingRow cols={5} label={`Scanning official NSE filings for ${title}...`} />
            ) : rows.length > 0 ? (
              rows.map((r, idx) => (
                <tr key={`${r.symbol}-${idx}`} className="hover:bg-[#162136]">
                  <td className="px-5 py-2.5 font-mono font-semibold text-[#E6EDF7] whitespace-nowrap">
                    {r.symbol || '—'}
                  </td>
                  <td className="px-4 py-2.5 text-[#E6EDF7] max-w-[200px] truncate">
                    {r.company}
                  </td>
                  <td className="px-4 py-2.5 text-[#F59E0B] max-w-[180px] truncate">
                    {r.category}
                  </td>
                  <td className="px-4 py-2.5 text-[#A2B1C7] max-w-[460px]">
                    {r.summary}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-[#7688A3] whitespace-nowrap">
                    {r.reportDate}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#7688A3]">
                  No matching official disclosures found in the latest PR announcements archive.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DisclosuresView({
  insiderTrading,
  sharePledges,
  loadingInsider,
  loadingPledges,
  onRetry,
}: {
  insiderTrading: DisclosuresPayload | null;
  sharePledges: DisclosuresPayload | null;
  loadingInsider: boolean;
  loadingPledges: boolean;
  onRetry: (id: IntelSectionId) => void;
}) {
  return (
    <div className="space-y-6">
      <DisclosureSection
        title="Insider Trading Disclosures (PIT / Reg 7(2))"
        subtitle="Official NSE PR archive filing text. Structured quantity/price columns require NSE corporates-pit API (blocked 403)."
        sectionId="insider_trading"
        payload={insiderTrading}
        loading={loadingInsider}
        onRetry={onRetry}
      />
      <DisclosureSection
        title="Share Pledge & Takeover Disclosures (SAST / Reg 29 / Reg 31)"
        subtitle="Official NSE PR archive filing text. Numeric promoter pledge % history requires NSE corporate-pledgedata API (blocked 403)."
        sectionId="share_pledges"
        payload={sharePledges}
        loading={loadingPledges}
        onRetry={onRetry}
      />
    </div>
  );
}
