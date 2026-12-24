// Shared touch chart (owner decision 4 Dec 2026): tap/drag shows date + value, scrolls sideways when long, and the
// same numbers are always listed in a table under it. Drawn only with 3 or more points (fewer = table only).
import { useState } from 'preact/hooks';
import { dayText } from '../lib/dayText';

export type ChartSeries = {
  name: string;
  points: Array<{ date: string; value: number }>;
  dashed?: boolean;
};

export function TouchChart(props: {
  label: string;
  series: ChartSeries[];
  format: (v: number) => string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const dates = [...new Set(props.series.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const all = props.series.flatMap((s) => s.points.map((p) => p.value));
  const enough = dates.length >= 3;
  const W = Math.max(300, dates.length * 28);
  const H = 140;
  const pad = 8;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const x = (d: string) => pad + (dates.indexOf(d) * (W - 2 * pad)) / Math.max(1, dates.length - 1);
  const y = (v: number) =>
    max === min ? H / 2 : H - pad - ((v - min) * (H - 2 * pad)) / (max - min);
  // Step line: a price holds until the next change.
  const path = (s: ChartSeries) => {
    let d = '';
    let last: number | null = null;
    for (const date of dates) {
      const p = s.points.find((q) => q.date === date);
      if (!p) continue;
      const X = x(date).toFixed(1);
      if (last == null) d += `M${X},${y(p.value).toFixed(1)}`;
      else d += `L${X},${y(last).toFixed(1)}L${X},${y(p.value).toFixed(1)}`;
      last = p.value;
    }
    if (last != null && dates.length)
      d += `L${x(dates[dates.length - 1]!).toFixed(1)},${y(last).toFixed(1)}`;
    return d;
  };
  const valueAt = (s: ChartSeries, i: number) => {
    let v: number | null = null;
    for (const p of s.points) if (p.date <= dates[i]!) v = p.value;
    return v;
  };
  const pick = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setAt(
      Math.max(
        0,
        Math.min(dates.length - 1, Math.round(((px - pad) / (W - 2 * pad)) * (dates.length - 1))),
      ),
    );
  };
  return (
    <figure class="touch-chart" aria-label={props.label}>
      {enough && (
        <div class="touch-chart-scroll">
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={props.label}
            onPointerDown={pick}
            onPointerMove={(e) => e.buttons && pick(e)}
          >
            {props.series.map((s, i) => (
              <path
                key={s.name}
                d={path(s)}
                fill="none"
                stroke={i === 0 ? 'var(--brand)' : 'var(--text-muted)'}
                stroke-width="2"
                stroke-dasharray={s.dashed ? '4 3' : undefined}
              />
            ))}
            {at != null && (
              <line
                x1={x(dates[at]!)}
                x2={x(dates[at]!)}
                y1={0}
                y2={H}
                stroke="currentColor"
                opacity="0.3"
              />
            )}
          </svg>
        </div>
      )}
      {enough && at != null && (
        <p role="status" class="touch-chart-tip">
          {dayText(dates[at]!)}:{' '}
          {props.series
            .map((s) => {
              const v = valueAt(s, at);
              return `${s.name} ${v == null ? '—' : props.format(v)}`;
            })
            .join(' · ')}
        </p>
      )}
      <table class="touch-chart-table">
        <thead>
          <tr>
            <th>Date</th>
            {props.series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((d) => (
            <tr key={d}>
              <td>{dayText(d)}</td>
              {props.series.map((s) => {
                const p = s.points.find((q) => q.date === d);
                return <td key={s.name}>{p ? props.format(p.value) : ''}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
