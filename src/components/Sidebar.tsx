import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  FileWarning,
  Gauge,
  Landmark,
  Layers,
  LayoutGrid,
  Link2,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  Terminal,
  TrendingUp,
  X,
} from 'lucide-react';
import type { NavTab } from '../types/market';

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  openMobile: boolean;
  onCloseMobile: () => void;
  counts: {
    market: number;
    ban: number;
    mwpl: number;
    deals: number;
    links: number;
    connected: number;
    totalStatuses: number;
  };
  lastRunLabel: string;
}

const NAV_GROUPS: {
  label: string;
  items: { id: NavTab; label: string; Icon: typeof LayoutGrid }[];
}[] = [
  {
    label: 'Command',
    items: [
      { id: 'overview', label: 'Overview', Icon: LayoutGrid },
      { id: 'market', label: 'Market Indices', Icon: Activity },
      { id: 'breadth', label: 'Breadth & Circuits', Icon: TrendingUp },
    ],
  },
  {
    label: 'Derivatives & Positioning',
    items: [
      { id: 'oi', label: 'Participant OI', Icon: Layers },
      { id: 'volume', label: 'Participant Volume', Icon: BarChart3 },
      { id: 'option_chain', label: 'Option Chain (AOC)', Icon: Table2 },
      { id: 'premium_analysis', label: 'Premium Analysis', Icon: SlidersHorizontal },
      { id: 'ban', label: 'F&O Ban List', Icon: ShieldAlert },
      { id: 'mwpl', label: 'MWPL Utilisation', Icon: Gauge },
    ],
  },
  {
    label: 'Flows & Corporate',
    items: [
      { id: 'fii_dii', label: 'FII / DII Flows', Icon: Landmark },
      { id: 'deals', label: 'Bulk & Block Deals', Icon: Briefcase },
      { id: 'corporate', label: 'Results & Actions', Icon: CalendarDays },
      { id: 'disclosures', label: 'Insider & Pledges', Icon: FileWarning },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'links', label: 'Discovered Links', Icon: Link2 },
      { id: 'diagnostics', label: 'Diagnostics', Icon: Terminal },
    ],
  },
];

export function Sidebar({
  activeTab,
  onSelect,
  openMobile,
  onCloseMobile,
  counts,
  lastRunLabel,
}: SidebarProps) {
  const getCount = (id: NavTab): string | null => {
    if (id === 'market' && counts.market > 0) return String(counts.market);
    if (id === 'ban' && counts.ban > 0) return String(counts.ban);
    if (id === 'mwpl' && counts.mwpl > 0) return String(counts.mwpl);
    if (id === 'deals' && counts.deals > 0) return String(counts.deals);
    if (id === 'links' && counts.links > 0) return String(counts.links);
    if (id === 'diagnostics' && counts.totalStatuses > 0) {
      return `${counts.connected}/${counts.totalStatuses}`;
    }
    return null;
  };

  const navContent = (
    <div className="flex h-full flex-col bg-[#0D1526] border-r border-slate-400/15">
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-400/15">
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            onSelect('overview');
            onCloseMobile();
          }}
          className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-[#E6EDF7] font-display whitespace-nowrap shrink-0"
        >
          <Building2 className="h-4.5 w-4.5 text-[#14B8A6] shrink-0" aria-hidden="true" />
          <span>Quantaxial</span>
        </a>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 -mr-2 text-[#A2B1C7] hover:text-[#E6EDF7] rounded-md cursor-pointer"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <nav
        aria-label="Primary dashboard sections"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-3.5"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-0.5">
            <div className="px-3 pb-0.5 text-[10px] font-medium text-[#7688A3] tracking-wide uppercase">
              {group.label}
            </div>
            {group.items.map(({ id, label, Icon }) => {
              const isActive = activeTab === id;
              const badge = getCount(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelect(id);
                    onCloseMobile();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#14B8A6]/15 text-[#2DD4BF]'
                      : 'text-[#A2B1C7] hover:bg-[#162136] hover:text-[#E6EDF7]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </span>
                  {badge && (
                    <span className="font-mono text-xs tabular-nums text-[#7688A3]">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="px-5 py-3 border-t border-slate-400/15 text-xs text-[#7688A3] space-y-0.5">
        <div className="text-[#A2B1C7] font-medium">Bazaar ka Haal</div>
        <div>Auto-Fetch · Official NSE &amp; NSDL</div>
        <div className="font-mono tabular-nums pt-1">{lastRunLabel}</div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {navContent}
      </aside>

      {openMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            className="fixed inset-0 bg-black/60 cursor-pointer"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-68 max-w-[82vw] h-full shadow-2xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
