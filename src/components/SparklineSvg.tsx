import type { MarketHistoryDay } from '../types/market';

interface SparklineSvgProps {
  history: MarketHistoryDay[];
  positive: boolean;
  height?: number;
}

export function SparklineSvg({ history, positive, height = 36 }: SparklineSvgProps) {
  const closes = history
    .map((d) => d.close)
    .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));

  if (closes.length < 2) {
    return <div className="h-9 flex items-center text-xs text-[#7688A3]">—</div>;
  }

  const width = 120;
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const pad = 3;

  const points = closes.map((v, i) => {
    const x = pad + (i / (closes.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (v - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const stroke = positive ? '#22C55E' : '#EF4444';
  const lastPoint = points[points.length - 1].split(',');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-label="5-day closing price trend"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points.join(' ')}
      />
      <circle cx={lastPoint[0]} cy={lastPoint[1]} r="2.5" fill={stroke} />
    </svg>
  );
}
