import { useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { isSafeHttpUrl } from '../utils/nseParsers';
import type { DiscoveredLink } from '../types/market';
import { EmptyState } from './EmptyState';

interface DiscoveredLinksViewProps {
  links: DiscoveredLink[];
  previousLinks: DiscoveredLink[];
  onRunScan: () => void;
  loading: boolean;
}

export function DiscoveredLinksView({
  links,
  previousLinks,
  onRunScan,
  loading,
}: DiscoveredLinksViewProps) {
  const [query, setQuery] = useState('');
  const [onlyMatched, setOnlyMatched] = useState(false);

  if (links.length === 0) {
    return (
      <EmptyState
        title="No report links discovered"
        description="Run a scan to inspect NSE derivatives report pages and dynamic FO report feeds."
        onRetry={onRunScan}
        retrying={loading}
      />
    );
  }

  const prevSet = new Set(previousLinks.map((l) => l.url));

  const filtered = links.filter((l) => {
    if (onlyMatched && l.matchType === 'Other Match') return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return (
        l.label.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        l.matchType.toLowerCase().includes(q) ||
        l.fileKey.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#E6EDF7]">
            Discovered NSE Report Links ({filtered.length} of {links.length})
          </h2>
          <p className="text-xs text-[#7688A3] mt-0.5">
            Auto-discovered from NSE HTML anchors, source scan, and daily-reports FO API
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <button
            type="button"
            aria-pressed={onlyMatched}
            onClick={() => setOnlyMatched((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onlyMatched
                ? 'bg-[#14B8A6]/15 border-[#14B8A6]/40 text-[#2DD4BF]'
                : 'border-slate-400/25 text-[#A2B1C7] hover:text-[#E6EDF7]'
            }`}
          >
            {onlyMatched ? 'Showing Core Reports' : 'Core Reports Only'}
          </button>

          <label className="relative block flex-1 sm:w-64">
            <span className="sr-only">Search discovered links</span>
            <Search
              className="h-4 w-4 text-[#7688A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter label, file key, URL..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-[#0B1220] border border-slate-400/20 text-[#E6EDF7] placeholder:text-[#7688A3] focus:outline-none focus:border-[#14B8A6]"
            />
          </label>
        </div>
      </div>

      <div className="bg-[#111A2B] border border-slate-400/15 rounded-lg overflow-hidden">
        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-10 bg-[#0D1526]">
              <tr className="border-b border-slate-400/15 text-xs text-[#7688A3] font-medium">
                <th className="text-left px-5 py-3 whitespace-nowrap">Label</th>
                <th className="text-left px-3.5 py-3 whitespace-nowrap">Category</th>
                <th className="text-left px-3.5 py-3 whitespace-nowrap">Section</th>
                <th className="text-left px-3.5 py-3 whitespace-nowrap">Date</th>
                <th className="text-left px-3.5 py-3 whitespace-nowrap">Type / Size</th>
                <th className="text-left px-3.5 py-3 whitespace-nowrap">Prev Run</th>
                <th className="text-left px-5 py-3 whitespace-nowrap">Endpoint</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10 text-xs">
              {filtered.map((link) => {
                const seenPrev = prevSet.has(link.url);
                const safeHref = isSafeHttpUrl(link.url) ? link.url : undefined;
                return (
                  <tr key={link.url} className="hover:bg-[#162136] transition-colors">
                    <td className="px-5 py-3 font-medium text-[#E6EDF7] min-w-[200px]">
                      {link.label}
                    </td>
                    <td
                      className={`px-3.5 py-3 whitespace-nowrap font-medium ${
                        link.matchType !== 'Other Match'
                          ? 'text-[#2DD4BF]'
                          : 'text-[#7688A3]'
                      }`}
                    >
                      {link.matchType}
                    </td>
                    <td className="px-3.5 py-3 text-[#A2B1C7] whitespace-nowrap">
                      {link.section}
                    </td>
                    <td className="px-3.5 py-3 font-mono tabular-nums text-[#A2B1C7] whitespace-nowrap">
                      {link.tradingDate || '—'}
                    </td>
                    <td className="px-3.5 py-3 font-mono tabular-nums text-[#A2B1C7] whitespace-nowrap">
                      {link.extension}
                      {link.fileSize ? ` · ${link.fileSize}` : ''}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <span
                        className={
                          previousLinks.length === 0
                            ? 'text-[#7688A3]'
                            : seenPrev
                              ? 'text-[#A2B1C7]'
                              : 'text-[#F59E0B]'
                        }
                      >
                        {previousLinks.length === 0 ? '—' : seenPrev ? 'Same' : 'New'}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono text-[11px] max-w-[300px]">
                      {safeHref ? (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group inline-flex items-center gap-1.5 text-[#14B8A6] hover:text-[#2DD4BF] max-w-full"
                          title={link.url}
                        >
                          <span className="truncate">
                            {(() => {
                              try {
                                const u = new URL(link.url);
                                const parts = u.pathname.split('/').filter(Boolean);
                                return parts[parts.length - 1] ?? u.hostname;
                              } catch {
                                return link.url;
                              }
                            })()}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-80 group-hover:opacity-100" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-[#7688A3]">{link.url}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
