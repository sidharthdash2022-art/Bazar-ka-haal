import { AlertTriangle, CheckCircle2, Clock3, MinusCircle, XCircle } from 'lucide-react';
import type { ConnectionStatus } from '../types/market';

interface StatusIndicatorProps {
  status: ConnectionStatus;
  compact?: boolean;
}

const CONFIG: Record<
  ConnectionStatus,
  { label: string; colorClass: string; Icon: typeof CheckCircle2 }
> = {
  CONNECTED: {
    label: 'Connected',
    colorClass: 'text-[#22C55E]',
    Icon: CheckCircle2,
  },
  PARTIAL: {
    label: 'Partial',
    colorClass: 'text-[#F59E0B]',
    Icon: AlertTriangle,
  },
  STALE: {
    label: 'Stale',
    colorClass: 'text-[#F59E0B]',
    Icon: Clock3,
  },
  UNAVAILABLE: {
    label: 'Unavailable',
    colorClass: 'text-[#94A3B8]',
    Icon: MinusCircle,
  },
  FAILED: {
    label: 'Failed',
    colorClass: 'text-[#EF4444]',
    Icon: XCircle,
  },
};

export function StatusIndicator({ status, compact = false }: StatusIndicatorProps) {
  const { label, colorClass, Icon } = CONFIG[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap shrink-0 ${
        compact ? 'text-xs' : 'text-[13px]'
      } ${colorClass}`}
    >
      <Icon className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
