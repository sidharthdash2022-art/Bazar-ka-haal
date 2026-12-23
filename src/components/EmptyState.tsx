import { RefreshCw } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
}

export function EmptyState({
  title,
  description,
  onRetry,
  retryLabel = 'Retry Auto-Fetch',
  retrying = false,
}: EmptyStateProps) {
  return (
    <div className="border border-slate-400/15 bg-[#111A2B] rounded-lg px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-[#E6EDF7]">{title}</h3>
      <p className="mt-2 text-sm text-[#A2B1C7] max-w-md mx-auto">{description}</p>
      {onRetry && (
        <div className="mt-6 flex items-center justify-center">
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md bg-[#14B8A6] text-[#071318] hover:bg-[#2DD4BF] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{retrying ? 'Fetching...' : retryLabel}</span>
          </button>
        </div>
      )}
    </div>
  );
}
