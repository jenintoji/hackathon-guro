"use client";

import { useState } from "react";
import { cloneConfig, validateScenario, withoutITS } from "@/sim/config";
import { improvement, LOWER_IS_BETTER, runHeadless, type KPIResult } from "@/sim/engine";
import { DIRS, DIR_LABEL, ENGINE_VERSION, KPI_VERSION, type ScenarioConfig, type TimeSample } from "@/sim/types";
import type { SimController } from "./controller";
import { KPI_DEFS } from "./kpiDefs";
import { LineChart, SERIES_COLORS } from "./LineChart";
import { uid, type SavedComparison, type SavedRun } from "./storage";
import { Button, fmt } from "./ui";

type Kind = "pedExtension" | "smart" | "aiCrosswalk" | "all" | "current";
const KINDS: { id: Kind; label: string; focus: (keyof KPIResult)[] }[] = [
  { id: "pedExtension", label: "A. 보행신호 자동연장", focus: ["pedCompletion", "pedStranded", "avgWaitTime", "avgQueue", "pedExtCount"] },
  { id: "smart", label: "B. 스마트교차로", focus: ["avgWaitTime", "avgQueue", "throughput", "avgSpeed", "smartAdjustCount"] },
  { id: "aiCrosswalk", label: "C. AI 횡단보도", focus: ["slipApproachSpeed", "hardBrakes", "slipZoneRisk", "riskScore", "aiWarnCount"] },
  { id: "all", label: "복수 ITS 통합", focus: ["avgWaitTime", "pedStranded", "riskScore", "throughput"] },
  { id: "current", label: "현재 ITS 설정 그대로", focus: [] },
];

function variant(base: ScenarioConfig, kind: Kind): ScenarioConfig {
  if (kind === "current") return cloneConfig(base);
  const x = withoutITS(base);
  if (kind === "all" || kind === "pedExtension") x.its.pedExtension = { ...base.its.pedExtension, enabled: true };
  if (kind === "all" || kind === "smart") x.its.smart = { ...base.its.smart, enabled: true };
  if (kind === "all" || kind === "aiCrosswalk") x.its.aiCrosswalk = { ...base.its.aiCrosswalk, enabled: true };
  return x;
}

/** 공정 비교 조건 검사: ITS 외 모든 조건 동일 */
export function fairnessIssues(a: SavedRun, b: SavedRun): string[] {
  const issues: string[] = [];
  const strip = (c: ScenarioConfig) => JSON.stringify({ ...c, its: null });
  if (a.config.run.seed !== b.config.run.seed) issues.push("난수 시드가 다릅니다");
  if (a.config.run.duration !== b.config.run.duration || a.config.run.warmup !== b.config.run.warmup) issues.push("실행시간/워밍업이 다릅니다");
  if (a.engineVersion !== b.engineVersion) issues.push("엔진 버전이 다릅니다");
  if (a.kpiVersion !== b.kpiVersion) issues.push("KPI 계산 버전이 다릅니다");
  if (strip(a.config) !== strip(b.config) && !issues.length) issues.push("도로·수요·신호 설정이 다릅니다");
  if (a.engineVersion !== ENGINE_VERSION) issues.push(`저장 당시 엔진(${a.engineVersion})과 현재 엔진(${ENGINE_VERSION})이 다릅니다 — 재계산하지 않고 저장값 그대로 표시합니다`);
  return issues;
}

export function ComparePanel({ c, onSave, saved }: { c: SimController; onSave: (cmp: SavedComparison) => void; saved: SavedComparison[] }) {
  const [kind, setKind] = useState<Kind>("pedExtension");
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<SavedComparison | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setError(null);
    const src = cloneConfig(c.draft);
    const errs = validateScenario(src);
    if (errs.length) {
      setError(`설정 오류 ${errs.length}건: ${errs[0].message}`);
      return;
    }
    const baseCfg = withoutITS(src);
    const appCfg = variant(src, kind);
    if (kind === "aiCrosswalk" && !Object.values(src.intersection.approaches).some((a) => a.channelized)) {
      setError("AI 횡단보도는 우회전 도류화 횡단보도에 설치됩니다. 도로 탭에서 도류화 구간을 설치하세요.");
      return;
    }
    try {
      setProgress(0);
      const started = new Date().toISOString();
      const b = await runHeadless(baseCfg, (r) => setProgress(r * 0.5));
      const a = await runHeadless(appCfg, (r) => setProgress(0.5 + r * 0.5));
      const finished = new Date().toISOString();
      const mk = (label: string, cfg: ScenarioConfig, r: { kpi: KPIResult; series: TimeSample[] }): SavedRun => ({
        id: uid(),
        scenarioName: KINDS.find((k) => k.id === kind)!.label,
        label,
        startedAt: started,
        finishedAt: finished,
        status: "completed",
        duration: cfg.run.duration,
        config: cfg,
        engineVersion: ENGINE_VERSION,
        kpiVersion: KPI_VERSION,
        kpi: r.kpi,
        series: r.series,
      });
      setResult({ id: uid(), name: `${KINDS.find((k) => k.id === kind)!.label} vs 기준`, createdAt: finished, base: mk("기준 (ITS 미적용)", baseCfg, b), applied: mk("ITS 적용", appCfg, a) });
    } catch (e) {
      setError(`시뮬레이션 오류: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProgress(null);
    }
  };

  const r = result;
  const focus = r ? (KINDS.find((k) => r.name.startsWith(k.label))?.focus ?? []) : [];
  const issues = r ? fairnessIssues(r.base, r.applied) : [];
  const xy = (s: TimeSample[], f: (x: TimeSample) => number) => s.map((p) => ({ x: p.t, y: f(p) }));

  return (
    <div className="flex h-full min-h-0 gap-3 p-3">
      <div className="flex w-64 shrink-0 flex-col gap-2">
        <div className="text-[11px] font-semibold text-zinc-200">비교 시나리오</div>
        {KINDS.map((k) => (
          <label key={k.id} className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
            <input type="radio" name="cmp-kind" checked={kind === k.id} onChange={() => setKind(k.id)} className="accent-sky-500" />
            {k.label}
          </label>
        ))}
        <p className="text-[10px] leading-relaxed text-zinc-500">
          현재 좌측 설정(도로·수요·신호·시드·실행시간)으로 기준(ITS 미적용)과 적용 시나리오를 각각 실행합니다. ITS 활성화 여부와 해당 ITS 파라미터만 다릅니다.
        </p>
        <Button variant="primary" onClick={run} disabled={progress !== null}>
          {progress !== null ? `실행 중 ${Math.round(progress * 100)}%` : "비교 실행"}
        </Button>
        {progress !== null && (
          <div className="h-1.5 w-full overflow-hidden rounded bg-zinc-800" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-sky-500" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
        {error && <div className="rounded border border-red-800 bg-red-950/40 p-2 text-[11px] text-red-300">{error}</div>}
        {r && (
          <Button onClick={() => onSave(r)} disabled={saved.some((s) => s.id === r.id)}>
            {saved.some((s) => s.id === r.id) ? "프로젝트에 저장됨" : "비교 결과 저장"}
          </Button>
        )}
        {saved.length > 0 && (
          <div className="mt-1 flex min-h-0 flex-col gap-1 overflow-y-auto">
            <div className="text-[10px] text-zinc-500">저장된 비교 결과</div>
            {saved.map((s) => (
              <button key={s.id} onClick={() => setResult(s)} className={`truncate rounded px-2 py-1 text-left text-[11px] hover:bg-zinc-800 ${r?.id === s.id ? "bg-zinc-800 text-sky-300" : "text-zinc-300"}`}>
                {s.name} · {new Date(s.createdAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </button>
            ))}
          </div>
        )}
      </div>

      {!r ? (
        <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">비교 시나리오를 선택하고 실행하세요. 동일 난수 시드로 두 시나리오가 계산됩니다.</div>
      ) : (
        <div className="flex min-w-0 flex-1 gap-3">
          <div className="flex min-w-0 flex-[3] flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-semibold text-zinc-100">{r.name}</span>
              <span className="text-zinc-500">
                시드 {r.base.config.run.seed} · 실행 {r.base.duration}초 (워밍업 {r.base.config.run.warmup}초 제외) · {r.base.engineVersion} · {r.base.kpiVersion}
              </span>
              {issues.length ? (
                <span className="rounded border border-red-700 bg-red-950/50 px-1.5 py-0.5 text-red-300">⚠ 직접 비교 불가: {issues.join(", ")}</span>
              ) : (
                <span className="rounded border border-emerald-800 bg-emerald-950/40 px-1.5 py-0.5 text-emerald-300">✓ 공정 비교 조건 충족</span>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-zinc-800 bg-[#18181b]">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-[#18181b] text-left text-zinc-500">
                  <tr>
                    <th className="px-2 py-1 font-medium">지표</th>
                    <th className="px-2 font-medium">단위</th>
                    <th className="px-2 text-right font-medium">기준값</th>
                    <th className="px-2 text-right font-medium">적용값</th>
                    <th className="px-2 text-right font-medium">변화량</th>
                    <th className="px-2 text-right font-medium">개선율</th>
                  </tr>
                </thead>
                <tbody>
                  {KPI_DEFS.filter((d) => d.group !== "its")
                    .sort((a, b) => Number(focus.includes(b.key)) - Number(focus.includes(a.key)))
                    .map((d) => {
                      const bv = r.base.kpi[d.key] as number;
                      const av = r.applied.kpi[d.key] as number;
                      const lower = LOWER_IS_BETTER[d.key] ?? true;
                      const imp = improvement(bv, av, lower);
                      const tone = imp === null || Math.abs(imp) < 0.5 ? "text-zinc-400" : imp > 0 ? "text-emerald-400" : "text-red-400";
                      return (
                        <tr key={d.key} className={`border-t border-zinc-800 ${focus.includes(d.key) ? "bg-sky-950/20" : ""}`}>
                          <td className="px-2 py-1 text-zinc-200" title={d.formula}>
                            {focus.includes(d.key) && <span className="mr-1 text-sky-400">★</span>}
                            {d.label}
                          </td>
                          <td className="px-2 text-zinc-500">{d.unit}</td>
                          <td className="px-2 text-right tabular-nums text-zinc-300">{fmt(bv, d.digits)}</td>
                          <td className="px-2 text-right tabular-nums text-zinc-100">{fmt(av, d.digits)}</td>
                          <td className="px-2 text-right tabular-nums text-zinc-300">
                            {av - bv > 0 ? "+" : ""}
                            {fmt(av - bv, d.digits)}
                          </td>
                          <td className={`px-2 text-right tabular-nums ${tone}`}>
                            {imp === null ? "계산 불가" : `${imp > 0.5 ? "▲ 개선 " : imp < -0.5 ? "▼ 악화 " : ""}${fmt(Math.abs(imp), 1)}%`}
                          </td>
                        </tr>
                      );
                    })}
                  <tr className="border-t border-zinc-700">
                    <td className="px-2 py-1 text-zinc-400" colSpan={6}>
                      ITS 작동: 보행 연장 {r.applied.kpi.pedExtCount}회({r.applied.kpi.pedExtTotal}초) · 신호 조정 {r.applied.kpi.smartAdjustCount}회 · AI 경고 {r.applied.kpi.aiWarnCount}회 (차량 검지{" "}
                      {r.applied.kpi.aiVehDetect}대)
                    </td>
                  </tr>
                  <tr className="border-t border-zinc-800">
                    <td className="px-2 py-1 text-zinc-400" colSpan={6}>
                      방향별 처리량(대/시) 기준→적용: {DIRS.map((d) => `${DIR_LABEL[d]} ${fmt(r.base.kpi.throughputByDir[d], 0)}→${fmt(r.applied.kpi.throughputByDir[d], 0)}`).join(" · ")}
                    </td>
                  </tr>
                  <tr className="border-t border-zinc-800">
                    <td className="px-2 py-1 text-zinc-400" colSpan={6}>
                      방향별 최대 대기열(대) 기준→적용: {DIRS.map((d) => `${DIR_LABEL[d]} ${r.base.kpi.maxQueueByDir[d]}→${r.applied.kpi.maxQueueByDir[d]}`).join(" · ")}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[10px] leading-relaxed text-zinc-500">
              해석 시 주의: 가상 시뮬레이션 결과이며 실제 교통량·사고 확률을 의미하지 않습니다. 가상 위험도는 정의된 위험 이벤트의 대체 지표입니다. 단일 시드 결과이므로 여러 시드로 반복 비교하면 신뢰도가 높아집니다. 기준값이 0인 지표는 개선율을 계산하지 않습니다.
            </p>
          </div>
          <div className="grid min-w-0 flex-[2] grid-cols-2 gap-2 overflow-y-auto">
            {(
              [
                ["전체 대기열", "대", (s: TimeSample) => s.queue, 0],
                ["평균속도", "km/h", (s: TimeSample) => s.avgSpeed, 0],
                ["보행자 대기시간", "초", (s: TimeSample) => s.pedWait, 1],
                ["누적 가상 위험도", "점", (s: TimeSample) => s.risk, 0],
              ] as const
            ).map(([title, unit, f, digits]) => (
              <LineChart
                key={title}
                title={title}
                unit={unit}
                height={100}
                yDigits={digits}
                series={[
                  { name: "기준", values: xy(r.base.series, f), color: SERIES_COLORS[0] },
                  { name: "적용", values: xy(r.applied.series, f), color: SERIES_COLORS[1] },
                ]}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
