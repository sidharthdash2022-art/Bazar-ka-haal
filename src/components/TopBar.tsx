import { Menu, RefreshCw } from 'lucide-react';
import type { NavTab } from '../types/market';

interface TopBarProps {
  activeTab: NavTab;
  onOpenMobileNav: () => void;
  onRunScan: () => void;
  loading: boolean;
  runNumber: number | null;
}

const TITLES: Record<NavTab, string> = {
  overview: 'Overview',
  market: 'Market Indices',
  oi: 'Participant OI',
  volume: 'Participant Volume',
  option_chain: 'Option Chain (AOC)',
  premium_analysis: 'Premium Analysis',
  ban: 'F&O Ban List',
  fii_dii: 'FII / DII Flows',
  deals: 'Bulk & Block Deals',
  mwpl: 'MWPL Utilisation',
  corporate: 'Results & Actions',
  disclosures: 'Insider & Pledges',
  breadth: 'Breadth & Circuits',
  links: 'Discovered Links',
  diagnostics: 'Source Diagnostics',
};

export function TopBar({
  activeTab,
  onOpenMobileNav,
  onRunScan,
  loading,
  runNumber,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-16 bg-[#0B1220]/95 backdrop-blur border-b border-slate-400/15 px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 text-[#A2B1C7] hover:text-[#E6EDF7] rounded-md cursor-pointer shrink-0"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline text-[#7688A3] whitespace-nowrap shrink-0">
            Bazaar ka Haal
          </span>
          <span className="hidden sm:inline text-[#7688A3]" aria-hidden="true">
            /
          </span>
          <h1 className="text-base sm:text-lg font-semibold text-[#E6EDF7] truncate whitespace-nowrap">
            {TITLES[activeTab]}
          </h1>
          {runNumber !== null && (
            <span className="hidden md:inline font-mono text-xs text-[#7688A3] tabular-nums whitespace-nowrap shrink-0">
              · Run {runNumber}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onRunScan}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-md bg-[#14B8A6] text-[#061418] hover:bg-[#2DD4BF] transition-colors disabled:opacity-65 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{loading ? 'Refreshing...' : 'Refresh All'}</span>
        </button>
      </div>
    </header>
  );
}
