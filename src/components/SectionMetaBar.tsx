import { ExternalLink, RefreshCw } from 'lucide-react';
import type { SourceMeta } from '../types/intel';
import { StatusIndicator } from './StatusIndicator';

interface SectionMetaBarProps {
  title: string;
  subtitle?: string;
  meta: SourceMeta | null;
  loading: boolean;
  onRetry: () => void;
  actions?: React.ReactNode;
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getEndpointLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : parsed.hostname;
  } catch {
    return url;
  }
}

export function formatUtcTimestamp(iso: string | null): string {
  if (!iso) return '—';
  return `${iso.slice(0, 19).replace('T', ' ')} UTC`;
}

export function SectionMetaBar({
  title,
  subtitle,
  meta,
  loading,
  onRetry,
  actions,
}: SectionMetaBarProps) {
  const safeUrl = meta?.endpoint && isSafeHttpUrl(meta.endpoint) ? meta.endpoint : null;

  return (
    <div className="px-5 py-4 border-b border-slate-400/15 space-y-3 bg-[#111A2B]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold text-[#E6EDF7]">{title}</h2>
            {meta ? (
              <StatusIndicator status={meta.status} compact />
            ) : loading ? (
              <span className="text-xs text-[#7688A3]">Checking source...</span>
            ) : (
              <StatusIndicator status="UNAVAILABLE" compact />
            )}
          </div>
          {subtitle && (
            <p className="text-xs text-[#A2B1C7] mt-0.5">{subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          {actions}
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-400/25 text-[#E6EDF7] hover:bg-[#162136] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{loading ? 'Fetching...' : 'Retry'}</span>
          </button>
        </div>
      </div>

      {meta && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#7688A3] font-mono tabular-nums">
          <span>
            <span className="font-sans text-[#A2B1C7]">Source:</span> {meta.provider}
          </span>
          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#14B8A6] hover:text-[#2DD4BF] transition-colors max-w-full min-w-0"
              title={safeUrl}
            >
              <span className="break-all">{getEndpointLabel(safeUrl)}</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          )}
          <span>
            <span className="font-sans text-[#A2B1C7]">Report Date:</span>{' '}
            {meta.reportDate ?? '—'}
          </span>
          <span>
            <span className="font-sans text-[#A2B1C7]">Fetched:</span>{' '}
            {formatUtcTimestamp(meta.fetchedAt)}
          </span>
          <span>
            <span className="font-sans text-[#A2B1C7]">HTTP:</span>{' '}
            {meta.httpStatus > 0 ? meta.httpStatus : '—'}
          </span>
          <span>
            <span className="font-sans text-[#A2B1C7]">Rows:</span> {meta.recordCount}
          </span>
        </div>
      )}

      {meta && meta.note && (meta.status !== 'CONNECTED' || meta.lastError) && (
        <p className="text-xs text-[#F59E0B] bg-[#211A10] border border-[#F59E0B]/25 rounded px-3 py-2">
          {meta.note}
          {meta.lastError ? ` (${meta.lastError})` : ''}
        </p>
      )}
    </div>
  );
}
