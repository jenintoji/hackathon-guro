"use client";

import { useState } from "react";
import { VEHICLE_SPECS } from "@/sim/config";
import { DIRS, DIR_LABEL, type Dir } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { RISK_LABEL, serviceGrade } from "./kpiDefs";
import { LineChart, SERIES_COLORS } from "./LineChart";
import { fmt, fmtTime } from "./ui";

function Panel({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-lg border border-zinc-800 bg-[#18181b] p-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold text-zinc-100">{title}</h3>
        {right}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

// ───────── 센서·교통 지도 ─────────

export function MiniMap({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const net = sim.net;
  const extActive = sim.pedExtActive();
  const R = 70;
  const its = c.applied.its;
  const sigColor = (d: Dir) => {
    const s = sim.headSignal(d);
    return s.T === "G" || s.L === "G" ? "#22c55e" : s.T === "Y" || s.L === "Y" ? "#eab308" : "#ef4444";
  };
  const legend = [
    { c: "#ef4444", l: "신호등", on: true },
    { c: "#338ced", l: "차량 대기열 감지", on: its.smart.enabled },
    { c: "#00a888", l: "보행자 감지", on: its.pedExtension.enabled },
    { c: "#22d3ee", l: "보행신호 연장 중", on: its.pedExtension.enabled },
    { c: "#d28e05", l: "AI 카메라·전광판", on: its.aiCrosswalk.enabled },
  ];
  return (
    <Panel title="교차로 지도 · 센서 위치">
      <div className="flex h-full gap-2">
        <ul className="flex w-[118px] shrink-0 flex-col gap-1.5 text-[11px]">
          {legend.map((x) => (
            <li key={x.l} className={`flex items-center gap-1.5 ${x.on ? "text-zinc-200" : "text-zinc-600"}`}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: x.on ? x.c : "#3f3f46" }} />
              {x.l}
              {!x.on && <span className="text-[9px]">(꺼짐)</span>}
            </li>
          ))}
          <li className="mt-auto text-[10px] leading-relaxed text-zinc-500">
            <span className="text-[#3b82f6]">●</span>승용 <span className="text-[#16a34a]">●</span>버스 <span className="text-[#f59e0b]">●</span>화물
            <br />
            <span className="text-zinc-200">●</span>보행자
          </li>
        </ul>
        <svg viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`} className="h-full min-w-0 flex-1 rounded bg-[#0f1115]" role="img" aria-label="교차로 평면 지도">
          {net.polygons.map((p, i) => (
            <polygon key={i} points={p.pts.map((q) => `${q.x},${q.y}`).join(" ")} fill={p.kind === "island" ? "#3f4a37" : p.kind === "median" ? "#52525b" : "#2a2a30"} />
          ))}
          {net.crosswalks.map((cw) => {
            const ext = cw.kind === "main" && extActive.has(cw.arm);
            return <line key={cw.id} x1={cw.a.x} y1={cw.a.y} x2={cw.b.x} y2={cw.b.y} stroke={ext ? "#22d3ee" : "#71717a"} strokeWidth={cw.width} strokeDasharray={ext ? undefined : "0.6 0.6"} />;
          })}
          {its.smart.enabled &&
            net.detectZones
              .filter((z) => z.kind === "smart")
              .map((z) => <polygon key={z.id} points={z.pts.map((q) => `${q.x},${q.y}`).join(" ")} fill="#338ced" opacity={0.18} />)}
          {sim.vehicles.map((v) => {
            const L = VEHICLE_SPECS[v.type].length;
            return <circle key={v.id} cx={v.pos.x - Math.cos(v.heading) * L * 0.5} cy={v.pos.y - Math.sin(v.heading) * L * 0.5} r={v.type === "car" ? 1.1 : 1.5} fill={VEHICLE_SPECS[v.type].color} />;
          })}
          {sim.peds.map((p) => (
            <circle key={p.id} cx={p.pos.x} cy={p.pos.y} r={0.7} fill={p.stranded ? "#ef4444" : "#e4e4e7"} />
          ))}
          {its.pedExtension.enabled && net.crosswalks.filter((x) => x.kind === "main").flatMap((cw) => [cw.a, cw.b].map((q, i) => <circle key={`${cw.id}${i}`} cx={q.x} cy={q.y} r={1.6} fill="#00a888" stroke="#0f1115" strokeWidth={0.5} />))}
          {its.aiCrosswalk.enabled && net.boards.map((b) => <circle key={b.id} cx={b.pos.x} cy={b.pos.y} r={2} fill="#d28e05" stroke="#0f1115" strokeWidth={0.5} />)}
          {net.signalHeads.map((h) => (
            <circle key={h.dir} cx={h.pos.x} cy={h.pos.y} r={1.8} fill={sigColor(h.dir)} stroke="#0f1115" strokeWidth={0.5} />
          ))}
          {DIRS.map((d) => {
            const p = { N: [0, -R + 6], S: [0, R - 3], E: [R - 6, 2], W: [-R + 6, 2] }[d];
            return (
              <text key={d} x={p[0]} y={p[1]} fontSize={5} fill="#71717a" textAnchor="middle">
                {DIR_LABEL[d]}
              </text>
            );
          })}
        </svg>
      </div>
    </Panel>
  );
}

// ───────── 교통량 ─────────

type Trend = "queue" | "speed" | "pedWait" | "risk";
const TRENDS: { id: Trend; label: string; unit: string }[] = [
  { id: "queue", label: "줄 선 차량", unit: "대" },
  { id: "speed", label: "평균 속도", unit: "km/h" },
  { id: "pedWait", label: "보행자 대기", unit: "초" },
  { id: "risk", label: "위험 점수", unit: "점" },
];

export function VolumePanel({ c }: { c: SimController }) {
  useController(c);
  const [trend, setTrend] = useState<Trend>("queue");
  const [hover, setHover] = useState<Dir | null>(null);
  const sim = c.sim;
  const flow = sim.moveFlow();
  const byDir = Object.fromEntries(DIRS.map((d) => [d, ((flow[`${d}L`] ?? 0) + (flow[`${d}T`] ?? 0) + (flow[`${d}R`] ?? 0)) * 60])) as Record<Dir, number>;
  const max = Math.max(300, ...DIRS.map((d) => byDir[d]));
  const tr = TRENDS.find((t) => t.id === trend)!;
  const series = sim.series.map((s) => ({ x: s.t, y: trend === "queue" ? s.queue : trend === "speed" ? s.avgSpeed : trend === "pedWait" ? s.pedWait : s.risk }));
  return (
    <Panel title="교통량 분석">
      <div className="grid h-full grid-cols-2 gap-2">
        <figure className="flex min-h-0 flex-col">
          <figcaption className="flex justify-between text-[11px] text-zinc-400">
            <span>방향별 통과 차량 (최근 1분)</span>
            <span className="text-zinc-500">대/시</span>
          </figcaption>
          <div className="relative flex min-h-0 flex-1 items-end gap-3 px-1 pb-4 pt-3">
            {DIRS.map((d) => (
              <div key={d} className="relative flex h-full flex-1 flex-col items-center justify-end" onPointerEnter={() => setHover(d)} onPointerLeave={() => setHover(null)}>
                {hover === d && <span className="absolute -top-3 z-10 whitespace-nowrap rounded bg-zinc-800 px-1.5 text-[10px] text-zinc-100">{fmt(byDir[d], 0)}대/시</span>}
                <div className="w-full max-w-7 rounded-t-[4px]" style={{ height: `${(byDir[d] / max) * 100}%`, background: SERIES_COLORS[0], opacity: hover && hover !== d ? 0.5 : 1, minHeight: 2 }} />
                <span className="absolute -bottom-4 text-[10px] text-zinc-400">{DIR_LABEL[d]}쪽</span>
              </div>
            ))}
          </div>
        </figure>
        <div className="flex min-h-0 flex-col gap-1">
          <div className="flex gap-1" role="tablist" aria-label="추이 지표">
            {TRENDS.map((t) => (
              <button key={t.id} role="tab" aria-selected={trend === t.id} onClick={() => setTrend(t.id)} className={`rounded px-1.5 py-0.5 text-[10px] ${trend === t.id ? "bg-sky-700 text-white" : "text-zinc-400 hover:bg-zinc-800"}`}>
                {t.label}
              </button>
            ))}
          </div>
          <LineChart title={`${tr.label} 추이`} unit={tr.unit} height={96} xLabel={(x) => fmtTime(x)} yDigits={trend === "pedWait" ? 1 : 0} series={[{ name: tr.label, values: series, color: trend === "risk" ? SERIES_COLORS[1] : SERIES_COLORS[0] }]} />
        </div>
      </div>
    </Panel>
  );
}

// ───────── 교차로 서비스 등급 ─────────

export function GradePanel({ c, onDetail }: { c: SimController; onDetail: () => void }) {
  useController(c);
  const k = c.sim.kpi();
  const warm = c.sim.t < c.applied.run.warmup;
  const g = serviceGrade(k.avgWaitTime);
  const angle = Math.PI * (1 - g.score / 100);
  const R = 42;
  const ex = 50 + R * Math.cos(angle);
  const ey = 52 - R * Math.sin(angle);
  return (
    <Panel
      title="교차로 소통 등급"
      right={
        <button onClick={onDetail} className="text-[10px] text-sky-300 hover:underline">
          전체 지표
        </button>
      }
    >
      <div className="flex h-full gap-2">
        <div className="flex w-[130px] shrink-0 flex-col items-center justify-center" title="차 1대당 멈춰 있던 평균 시간으로 A(매우 원활)~F(매우 혼잡) 판정. 정지 지체 기준 간이 판정입니다.">
          <svg viewBox="0 0 100 60" className="w-full" role="img" aria-label={`소통 등급 ${warm ? "집계 전" : g.grade}`}>
            <path d="M 8 52 A 42 42 0 0 1 92 52" fill="none" stroke="#27272a" strokeWidth="8" strokeLinecap="round" />
            {!warm && <path d={`M 8 52 A 42 42 0 0 1 ${ex} ${ey}`} fill="none" stroke={g.color} strokeWidth="8" strokeLinecap="round" />}
            <text x="50" y="44" textAnchor="middle" fontSize="22" fontWeight="700" fill={warm ? "#52525b" : g.color}>
              {warm ? "-" : g.grade}
            </text>
            <text x="50" y="57" textAnchor="middle" fontSize="7" fill="#a1a1aa">
              {warm ? "준비 시간 집계 전" : g.label}
            </text>
          </svg>
        </div>
        <dl className="grid min-w-0 flex-1 grid-cols-2 content-center gap-1.5">
          {[
            ["차 1대당 멈춘 시간", warm ? "-" : `${fmt(k.avgWaitTime)}초`],
            ["평균 속도", warm ? "-" : `${fmt(k.avgSpeed)}km/h`],
            ["다 건넌 보행자", warm ? "-" : `${fmt(k.pedCompletion)}%`],
            ["위험 점수 (가상)", warm ? "-" : `${fmt(k.riskScore)}점`],
          ].map(([l, v]) => (
            <div key={l} className="rounded-md bg-white/5 px-2 py-1">
              <dt className="truncate text-[10px] text-zinc-400">{l}</dt>
              <dd className="text-[14px] font-semibold tabular-nums text-zinc-50">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Panel>
  );
}

// ───────── 알림 ─────────

export function AlertsPanel({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const items = sim.events.filter((e) => e.kind !== "signal").slice(-40).reverse();
  const icon = (k: string) => (k.startsWith("risk_") ? { i: "▲", c: "text-red-400", t: "위험" } : k === "ai_warn" ? { i: "◆", c: "text-amber-400", t: "AI" } : { i: "●", c: "text-sky-400", t: "ITS" });
  const counts = sim.kpi().riskCounts;
  return (
    <Panel title="알림" right={<span className="text-[10px] text-zinc-500">{Object.entries(counts).map(([k, n]) => `${RISK_LABEL[k] ?? k} ${n}`).slice(0, 2).join(" · ")}</span>}>
      <ul className="h-full overflow-y-auto pr-1">
        {items.map((e, i) => {
          const ic = icon(e.kind);
          return (
            <li key={i} className="flex gap-1.5 border-b border-zinc-800/70 py-1 text-[11px] leading-snug">
              <span className={`shrink-0 ${ic.c}`} aria-label={ic.t}>
                {ic.i}
              </span>
              <span className="min-w-0 flex-1 text-zinc-200">{friendly(e.msg)}</span>
              <span className="shrink-0 tabular-nums text-zinc-500">{fmtTime(e.t)}</span>
            </li>
          );
        })}
        {!items.length && <li className="text-[11px] text-zinc-600">실행하면 위험 상황과 ITS 작동 알림이 여기에 표시됩니다.</li>}
      </ul>
    </Panel>
  );
}

/** 엔진 로그 문구를 일반 사용자용으로 */
function friendly(msg: string) {
  return msg
    .replace(/TTC ([\d.]+)초/, "충돌까지 $1초")
    .replace("차량-보행자 ", "차·보행자 ")
    .replace("최소거리 위반", "너무 가까움")
    .replace("급감속", "급브레이크")
    .replace("도류화", "교통섬 우회전로")
    .replace("보행 적색 시 잔류 보행자", "빨간불인데 보행자가 남아 있음")
    .replace(/P(\d) /, "")
    .replace("녹색", "초록불");
}
