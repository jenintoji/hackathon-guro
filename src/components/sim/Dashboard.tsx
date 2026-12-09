"use client";

import { useState } from "react";
import { RISK_WEIGHTS } from "@/sim/engine";
import { DIRS, DIR_LABEL, KPI_VERSION } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { KPI_DEFS, RISK_LABEL } from "./kpiDefs";
import { LineChart } from "./LineChart";
import { fmt } from "./ui";

const CARD_KEYS = ["throughput", "avgWaitTime", "avgQueue", "avgSpeed", "congestionRate", "pedAvgWait", "pedCompletion", "pedStranded", "riskScore"] as const;

export function Dashboard({ c }: { c: SimController }) {
  useController(c);
  const [showFormula, setShowFormula] = useState(false);
  const sim = c.sim;
  const k = sim.kpi();
  const series = sim.series;
  const warm = sim.t < c.applied.run.warmup;
  const xy = (f: (s: (typeof series)[number]) => number) => series.map((s) => ({ x: s.t, y: f(s) }));
  const risks = sim.events.filter((e) => e.kind.startsWith("risk_")).slice(-30).reverse();

  return (
    <div className="flex h-full min-h-0 gap-3 p-3">
      <div className="flex min-w-0 flex-[3] flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <span className="font-semibold text-zinc-200">실시간 KPI</span>
            {warm ? <span className="text-amber-400">워밍업 중 ({fmt(c.applied.run.warmup - sim.t, 0)}초 남음) — KPI 집계 전</span> : <span>측정 {fmt(k.measuredTime, 0)}초 · 워밍업 {c.applied.run.warmup}초 제외</span>}
            <span className="text-zinc-600">· {KPI_VERSION} · 가상 시뮬레이션 결과</span>
          </div>
          <button className="text-[11px] text-sky-400 hover:underline" onClick={() => setShowFormula((v) => !v)}>
            {showFormula ? "계산식 숨기기" : "계산식·단위 보기"}
          </button>
        </div>
        <div className="grid grid-cols-9 gap-2">
          {CARD_KEYS.map((key) => {
            const def = KPI_DEFS.find((d) => d.key === key)!;
            const val = k[key] as number;
            return (
              <div key={key} className="rounded-md border border-zinc-800 bg-[#18181b] px-2 py-1.5" title={`${def.label}: ${def.formula} [${def.unit}]`}>
                <div className="truncate text-[10px] text-zinc-400">{def.label}</div>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-semibold tabular-nums text-zinc-50">{fmt(val, def.digits)}</span>
                  <span className="text-[10px] text-zinc-500">{def.unit}</span>
                </div>
                {key === "riskScore" && <div className="text-[9px] text-zinc-500">가상 위험도 (사고확률 아님)</div>}
              </div>
            );
          })}
        </div>
        {showFormula ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-zinc-800 bg-[#18181b] p-2">
            <table className="w-full text-[11px]">
              <thead className="text-left text-zinc-500">
                <tr>
                  <th className="py-1 font-medium">지표</th>
                  <th className="font-medium">현재값</th>
                  <th className="font-medium">단위</th>
                  <th className="font-medium">계산 정의</th>
                </tr>
              </thead>
              <tbody className="text-zinc-300">
                {KPI_DEFS.map((d) => (
                  <tr key={d.key} className="border-t border-zinc-800">
                    <td className="py-1">{d.label}</td>
                    <td className="tabular-nums">{fmt(k[d.key] as number, d.digits)}</td>
                    <td className="text-zinc-500">{d.unit}</td>
                    <td className="text-zinc-400">{d.formula}</td>
                  </tr>
                ))}
                <tr className="border-t border-zinc-800">
                  <td className="py-1">위험 가중치</td>
                  <td colSpan={3} className="text-zinc-400">
                    {Object.entries(RISK_WEIGHTS)
                      .map(([kk, w]) => `${RISK_LABEL[kk] ?? kk} ×${w}`)
                      .join(" · ")}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-5 gap-2">
            <LineChart title="유입량·처리량" unit="대/시" series={[{ name: "유입량", values: xy((s) => s.inflow) }, { name: "처리량", values: xy((s) => s.throughput) }]} />
            <LineChart title="방향별 대기열" unit="대" series={DIRS.map((d) => ({ name: `${DIR_LABEL[d]}`, values: xy((s) => s.queueByDir[d]) }))} />
            <LineChart title="평균속도" unit="km/h" series={[{ name: "평균속도", values: xy((s) => s.avgSpeed) }]} />
            <LineChart title="보행자 대기시간" unit="초" series={[{ name: "보행 대기", values: xy((s) => s.pedWait) }]} yDigits={1} />
            <LineChart title="누적 가상 위험도" unit="점" series={[{ name: "가상 위험도", values: xy((s) => s.risk), color: "#e76624" }]} />
          </div>
        )}
      </div>
      <div className="flex w-72 min-w-0 flex-col rounded-md border border-zinc-800 bg-[#18181b] p-2">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-zinc-200">위험 이벤트</span>
          <span className="text-[10px] text-zinc-500">
            {Object.entries(k.riskCounts)
              .map(([kk, n]) => `${RISK_LABEL[kk] ?? kk} ${n}`)
              .join(" · ") || "없음"}
          </span>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {risks.map((e, i) => (
            <li key={i} className="flex gap-1.5 border-t border-zinc-800/60 py-0.5 text-[11px] text-zinc-300">
              <span className="w-10 shrink-0 tabular-nums text-zinc-500">{fmt(e.t, 0)}s</span>
              <span className="shrink-0 text-red-400" aria-hidden>
                ▲
              </span>
              <span className="truncate" title={e.msg}>
                {e.msg}
              </span>
            </li>
          ))}
          {!risks.length && <li className="text-[11px] text-zinc-600">기록된 위험 이벤트가 없습니다.</li>}
        </ul>
      </div>
    </div>
  );
}
