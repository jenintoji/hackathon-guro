"use client";

import { useMemo, useRef, useState } from "react";

// dataviz 팔레트 (다크 서피스 #18181b 검증 완료: 4슬롯 CVD/대비 PASS)
export const SERIES_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05"];

export interface Series {
  name: string;
  values: { x: number; y: number }[];
  color?: string;
  dashed?: boolean;
}

/** 단일 축 선 그래프 + 크로스헤어 툴팁 */
export function LineChart({
  title,
  unit,
  series,
  height = 120,
  xLabel = (x: number) => `${Math.round(x / 60)}분`,
  yDigits = 0,
}: {
  title: string;
  unit: string;
  series: Series[];
  height?: number;
  xLabel?: (x: number) => string;
  yDigits?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 320;
  const H = height;
  const pad = { l: 34, r: 8, t: 6, b: 18 };

  const { xMin, xMax, yMax, xs } = useMemo(() => {
    const all = series.flatMap((s) => s.values);
    const xs = Array.from(new Set(all.map((p) => p.x))).sort((a, b) => a - b);
    const yMax = Math.max(1, ...all.map((p) => p.y)) * 1.1;
    return { xMin: xs[0] ?? 0, xMax: xs[xs.length - 1] ?? 1, yMax, xs };
  }, [series]);

  const sx = (x: number) => pad.l + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - y / yMax) * (H - pad.t - pad.b);
  const ticks = [0, 0.5, 1].map((f) => f * yMax);

  const onMove = (e: React.PointerEvent) => {
    if (!ref.current || !xs.length) return;
    const r = ref.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = xs[0];
    for (const x of xs) if (Math.abs(sx(x) - px) < Math.abs(sx(best) - px)) best = x;
    setHover(best);
  };

  const empty = !xs.length;
  return (
    <figure className="flex min-w-0 flex-col rounded-md border border-zinc-800 bg-[#18181b] p-2">
      <figcaption className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-zinc-200">
          {title} <span className="font-normal text-zinc-500">({unit})</span>
        </span>
        {series.length >= 2 && (
          <span className="flex flex-wrap gap-2">
            {series.map((s, i) => (
              <span key={s.name} className="flex items-center gap-1 text-[10px] text-zinc-400">
                <svg width="14" height="6" aria-hidden>
                  <line x1="0" y1="3" x2="14" y2="3" stroke={s.color ?? SERIES_COLORS[i]} strokeWidth="2" strokeDasharray={s.dashed ? "3 2" : undefined} />
                </svg>
                {s.name}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      {empty ? (
        <div className="flex items-center justify-center text-[11px] text-zinc-600" style={{ height: H }}>
          실행 후 데이터가 표시됩니다
        </div>
      ) : (
        <div className="relative">
          <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`${title} 그래프`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} stroke="#27272a" strokeWidth="1" />
                <text x={pad.l - 4} y={sy(t) + 3} textAnchor="end" fontSize="9" fill="#71717a">
                  {t.toFixed(yMax < 5 ? 1 : 0)}
                </text>
              </g>
            ))}
            <text x={pad.l} y={H - 4} fontSize="9" fill="#71717a">
              {xLabel(xMin)}
            </text>
            <text x={W - pad.r} y={H - 4} fontSize="9" fill="#71717a" textAnchor="end">
              {xLabel(xMax)}
            </text>
            {series.map((s, i) => (
              <polyline
                key={s.name}
                fill="none"
                stroke={s.color ?? SERIES_COLORS[i]}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={s.dashed ? "4 3" : undefined}
                points={s.values.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")}
              />
            ))}
            {hover !== null && (
              <g>
                <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={H - pad.b} stroke="#52525b" strokeWidth="1" />
                {series.map((s, i) => {
                  const p = s.values.find((v) => v.x === hover);
                  return p ? <circle key={s.name} cx={sx(p.x)} cy={sy(p.y)} r="4" fill={s.color ?? SERIES_COLORS[i]} stroke="#18181b" strokeWidth="2" /> : null;
                })}
              </g>
            )}
          </svg>
          {hover !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 rounded border border-zinc-700 bg-zinc-900/95 px-2 py-1 text-[10px] shadow-lg"
              style={{ left: `${(sx(hover) / W) * 100 > 60 ? (sx(hover) / W) * 100 - 42 : (sx(hover) / W) * 100 + 3}%` }}
            >
              <div className="text-zinc-400">{xLabel(hover)}</div>
              {series.map((s, i) => {
                const p = s.values.find((v) => v.x === hover);
                return (
                  <div key={s.name} className="flex items-center gap-1 text-zinc-100">
                    <span className="inline-block h-0.5 w-2.5" style={{ background: s.color ?? SERIES_COLORS[i] }} />
                    <span className="text-zinc-400">{s.name}</span>
                    <span className="ml-auto tabular-nums">{p ? p.y.toFixed(yDigits) : "-"}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
