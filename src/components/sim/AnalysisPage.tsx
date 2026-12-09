"use client";

import { matchDemandPreset, DEMAND_PRESETS, WEATHER, cloneConfig } from "@/sim/config";
import { RISK_WEIGHTS, improvement, runHeadless, type DirStats, type KPIResult } from "@/sim/engine";
import { DIRS, DIR_LABEL, KPI_VERSION, type Dir, type EventKind, type ScenarioConfig, type Weather } from "@/sim/types";
import type { Simulation } from "@/sim/engine";
import { type SimController, useController } from "./controller";
import { KPI_DEFS, RISK_LABEL, serviceGrade } from "./kpiDefs";
import { LineChart, SERIES_COLORS } from "./LineChart";
import { downloadJSON } from "./storage";
import { useState } from "react";
import { Button, fmt, fmtTime, Term } from "./ui";
import { downloadXlsx, type Cell, type Sheet } from "./xlsx";

// 통계·분석 탭: 실행 결과 전체를 한 화면에서 자세히 보는 페이지
// 방향 색은 모든 그래프에서 같게 (북·동·남·서 = 팔레트 1~4번)

const DIR_COLOR: Record<Dir, string> = { N: SERIES_COLORS[0], E: SERIES_COLORS[1], S: SERIES_COLORS[2], W: SERIES_COLORS[3] };

/** AI 경고 종류 (전광판 색상 등급과 맞춤) */
const WARN_KINDS = [
  { key: "case1", label: "CASE 1 과속+보행자", short: "CASE 1", color: "#dc2626" },
  { key: "case2", label: "CASE 2 과속 경고", short: "CASE 2", color: "#f97316" },
  { key: "case3", label: "CASE 3 보행자 주의", short: "CASE 3", color: "#eab308" },
  { key: "approach", label: "보행자용 차량 접근", short: "차량 접근", color: "#38bdf8" },
] as const;

// ───────── 엑셀 시트 (분석 자료별) ─────────

const r1 = (v: number, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
type SheetDef = { title: string; build: (sim: Simulation) => Sheet };
const SHEETS: Record<string, SheetDef> = {
  kpi: {
    title: "핵심 지표",
    build: (sim) => {
      const k = sim.kpi();
      return { name: "핵심 지표", rows: [["구분", "지표", "값", "단위", "정의"], ...KPI_DEFS.map((d) => [{ traffic: "차량", ped: "보행", safety: "안전(가상)", its: "시스템", weather: "날씨" }[d.group], d.label, r1(k[d.key] as number, d.digits), d.unit, d.formula] as Cell[]), ["", "서비스 수준(LOS)", serviceGrade(k.avgWaitTime).grade, "", "평균 정지지체 기준"]] };
    },
  },
  series: {
    title: "시간대별 추이",
    build: (sim) => ({
      name: "시간대별 추이",
      rows: [
        ["시간(초)", "경과", ...DIRS.map((d) => `대기행렬 ${DIR_LABEL[d]}(대)`), "대기행렬 합계(대)", "평균 통행속도(km/h)", "보행 대기시간(초)", "가상 위험도 누적(점)", "유입교통량(대/시)", "처리교통량(대/시)", "차량 수", "보행자 수"],
        ...sim.series.map((p) => [r1(p.t, 1), fmtTime(p.t), ...DIRS.map((d) => p.queueByDir[d]), p.queue, r1(p.avgSpeed), r1(p.pedWait), r1(p.risk), r1(p.inflow, 0), r1(p.throughput, 0), p.activeVehicles, p.activePeds]),
      ],
    }),
  },
  vehDir: {
    title: "방향별 차량",
    build: (sim) => {
      const k = sim.kpi();
      return { name: "방향별 차량", rows: [["진입 방향", "유입교통량(대/시)", "처리교통량(대/시)", "평균 정지지체(초/대)", "최대 대기행렬(대)"], ...DIRS.map((d) => [`${DIR_LABEL[d]}쪽`, r1(k.byDir[d].inflow, 0), r1(k.byDir[d].throughput, 0), r1(k.byDir[d].avgWait), k.byDir[d].maxQueue])] };
    },
  },
  pedDir: {
    title: "방향별 보행자",
    build: (sim) => {
      const k = sim.kpi();
      return { name: "방향별 보행자", rows: [["횡단보도 방향", "도착 보행자(명)", "횡단 완료(명)", "보행 대기시간(초)", "잔류 보행자(명)"], ...DIRS.map((d) => [`${DIR_LABEL[d]}쪽`, k.byDir[d].pedArrived, k.byDir[d].pedCompleted, r1(k.byDir[d].pedAvgWait), k.byDir[d].pedStranded])] };
    },
  },
  aiWarn: {
    title: "AI 횡단보도 방향별 경고",
    build: (sim) => {
      const k = sim.kpi();
      const slip = new Set(sim.net.crosswalks.filter((x) => x.kind === "slip").map((x) => x.arm));
      return { name: "AI 경고 방향별", rows: [["방향", "설치", ...WARN_KINDS.map((w) => `${w.label}(회)`), "합계(회)"], ...DIRS.map((d) => [`${DIR_LABEL[d]}쪽`, slip.has(d) ? "설치" : "미설치", ...WARN_KINDS.map((w) => (slip.has(d) ? k.byDir[d].aiWarn[w.key] : null)), slip.has(d) ? k.byDir[d].aiWarn.total : null])] };
    },
  },
  pedExt: {
    title: "보행신호 자동연장 방향별",
    build: (sim) => {
      const k = sim.kpi();
      const cfg = sim.cfg.its.pedExtension;
      return { name: "보행신호 연장 방향별", rows: [["횡단보도 방향", "설정 연장시간(초)", "연장 횟수(회)", "총 연장시간(초)", "잔류 보행자(명)"], ...DIRS.map((d) => [`${DIR_LABEL[d]}쪽`, cfg.extendSec[d], k.byDir[d].pedExtCount, r1(k.byDir[d].pedExtTotal, 0), k.byDir[d].pedStranded])] };
    },
  },
  risk: {
    title: "위험 상황 종류별",
    build: (sim) => {
      const k = sim.kpi();
      return { name: "위험 상황", rows: [["종류", "횟수(회)", "가중치"], ...Object.entries(k.riskCounts).map(([key, v]) => [RISK_LABEL[key] ?? key, v, RISK_WEIGHTS[key] ?? 1])] };
    },
  },
  pedExtSeries: {
    title: "보행신호 연장 추이",
    build: (sim) => ({ name: "보행신호 연장 추이", rows: [["시간(초)", "경과", "누적 연장 횟수(회)", "누적 연장시간(초)", "보행 대기시간(초)"], ...sim.series.map((p) => [r1(p.t, 1), fmtTime(p.t), p.pedExtCount, r1(p.pedExtTotal, 0), r1(p.pedWait)])] }),
  },
  pedExtLog: { title: "보행신호 연장 기록", build: (sim) => logSheet(sim, "보행신호 연장 기록", ["ped_ext_start", "ped_ext_end", "ped_ext_fail"]) },
  aiSeries: {
    title: "AI 경고 추이",
    build: (sim) => ({ name: "AI 경고 추이", rows: [["시간(초)", "경과", "누적 경고(회)", "가상 위험도 누적(점)"], ...sim.series.map((p) => [r1(p.t, 1), fmtTime(p.t), p.aiWarn, r1(p.risk)])] }),
  },
  aiLog: { title: "AI 경고 기록", build: (sim) => logSheet(sim, "AI 경고 기록", ["ai_warn"]) },
  smartSeries: {
    title: "스마트교차로 조정 추이",
    build: (sim) => ({ name: "스마트교차로 조정 추이", rows: [["시간(초)", "경과", "누적 녹색 연장(회)", "누적 조기 종료(회)", ...DIRS.map((d) => `대기행렬 ${DIR_LABEL[d]}(대)`)], ...sim.series.map((p) => [r1(p.t, 1), fmtTime(p.t), p.smartExtend, p.smartGapOut, ...DIRS.map((d) => p.queueByDir[d])])] }),
  },
  smartLog: { title: "스마트교차로 조정 기록", build: (sim) => logSheet(sim, "스마트교차로 조정 기록", ["smart_adjust"]) },
  weather: {
    title: "날씨 영향",
    build: (sim) => {
      const k = sim.kpi();
      const w = WEATHER[k.weather] ?? WEATHER.clear;
      return {
        name: "날씨 영향",
        rows: [
          ["항목", "값", "단위"],
          ["현재 날씨", w.label, ""],
          ["날씨 적용 목표속도", r1(k.targetSpeed), "km/h"],
          ["목표속도 감소율", r1(k.targetSpeedDrop), "%"],
          ["평균 통행속도", r1(k.avgSpeed), "km/h"],
          ["평균 제동거리", r1(k.avgBrakeDist), "m"],
          ["안전거리 위반", k.gapViolations, "회"],
          ["급감속", k.hardBrakes, "회"],
          ["미끄러짐 위험", k.riskCounts.risk_skid ?? 0, "회"],
          ["평균 보행속도", r1(k.pedAvgSpeed, 2), "m/s"],
          ["가상 위험도 (날씨 가중치 적용 전)", r1(k.riskScore / k.riskWeatherFactor), "점"],
          ["가상 위험도 (날씨 가중치 적용 후)", r1(k.riskScore), "점"],
          ["위험도 날씨 가중치", k.riskWeatherFactor, "배"],
          [],
          ["날씨 계수", "목표속도", "가속", "감속", "안전거리", "보행속도", "가시거리", "위험도 가중치"],
          ...(Object.keys(WEATHER) as Weather[]).map((x) => [WEATHER[x].label, WEATHER[x].speed, WEATHER[x].accel, WEATHER[x].decel, WEATHER[x].gap, WEATHER[x].ped, WEATHER[x].visibility, WEATHER[x].risk] as Cell[]),
        ],
      };
    },
  },
  events: {
    title: "이벤트 기록",
    build: (sim) => ({ name: "이벤트 기록", rows: [["시간(초)", "경과", "종류", "내용"], ...sim.events.filter((e) => e.kind !== "signal").map((e) => [r1(e.t, 1), fmtTime(e.t), e.kind, e.msg])] }),
  },
};
function logSheet(sim: Simulation, name: string, kinds: EventKind[]): Sheet {
  return { name, rows: [["시간(초)", "경과", "내용"], ...sim.events.filter((e) => kinds.includes(e.kind)).map((e) => [r1(e.t, 1), fmtTime(e.t), e.msg] as Cell[])] };
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
function exportSheets(sim: Simulation, keys: string[], file: string) {
  downloadXlsx(`${file}-${stamp()}.xlsx`, keys.map((k) => SHEETS[k].build(sim)));
}

function XlsxButton({ onClick, label = "엑셀" }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} className="rounded border border-emerald-800 bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-emerald-900/60" title="엑셀(.xlsx)로 다운로드">
      ⤓ {label}
    </button>
  );
}

function Card({ title, sub, children, className = "", onExport }: { title: React.ReactNode; sub?: string; children: React.ReactNode; className?: string; onExport?: () => void }) {
  return (
    <section className={`rounded-lg border border-zinc-800 bg-[#14151a] p-3 ${className}`}>
      <header className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-zinc-100">{title}</h3>
        <span className="flex items-center gap-2">
          {sub && <span className="text-[10px] text-zinc-500">{sub}</span>}
          {onExport && <XlsxButton onClick={onExport} />}
        </span>
      </header>
      {children}
    </section>
  );
}

function Tile({ label, value, unit, sub, accent }: { label: string; value: string; unit?: string; sub?: string; accent?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-[#14151a] px-3 py-2">
      <div className="text-[11px] text-zinc-400">
        <Term>{label}</Term>
      </div>
      <div className="mt-0.5 flex items-baseline gap-1">
        <span className="text-2xl font-semibold tabular-nums" style={accent ? { color: accent } : undefined}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-zinc-500">{unit}</span>}
      </div>
      {sub && <div className="text-[10px] text-zinc-500">{sub}</div>}
    </div>
  );
}

/** 가로 막대 (값 라벨은 글자색, 막대만 색) */
function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, (value / max) * 100) : 0;
  return (
    <div className="h-2 w-full rounded-sm bg-white/5">
      <div className="h-full rounded-r-[4px]" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-zinc-300">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1">
          <span className="inline-block h-2 w-2.5 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** 방향별 비교표: 숫자 + 셀 안 막대 */
function DirTable({ k, rows }: { k: KPIResult; rows: { label: string; unit: string; get: (s: DirStats) => number; digits?: number; tip?: string }[] }) {
  return (
    <table className="w-full table-fixed text-[11px]">
      <thead>
        <tr className="text-zinc-400">
          <th className="w-[30%] py-1 text-left font-normal">항목</th>
          {DIRS.map((d) => (
            <th key={d} className="px-1 text-left font-normal">
              <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: DIR_COLOR[d] }} />
              {DIR_LABEL[d]}쪽
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((r) => {
          const vals = DIRS.map((d) => r.get(k.byDir[d]));
          const max = Math.max(...vals);
          return (
            <tr key={r.label} className="border-t border-zinc-800/70">
              <td className="py-1.5 text-zinc-300">
                <Term tip={r.tip}>{r.label}</Term> <span className="text-[10px] text-zinc-500">({r.unit})</span>
              </td>
              {DIRS.map((d, i) => (
                <td key={d} className="px-1 py-1.5">
                  <div className="text-zinc-100">{fmt(vals[i], r.digits ?? 0)}</div>
                  <Bar value={vals[i]} max={max} color={DIR_COLOR[d]} />
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function AnalysisPage({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const k = sim.kpi();
  const cfg = c.applied;
  const warm = sim.t < cfg.run.warmup;
  const grade = serviceGrade(k.avgWaitTime);
  const preset = matchDemandPreset(cfg);
  const series = sim.series;
  const riskEntries = Object.entries(k.riskCounts).sort((a, b) => b[1] - a[1]);
  const riskMax = Math.max(1, ...riskEntries.map(([, v]) => v));
  const itsOn = [cfg.its.pedExtension.enabled && "보행신호 자동연장", cfg.its.smart.enabled && "스마트교차로", cfg.its.aiCrosswalk.enabled && "AI 횡단보도"].filter(Boolean) as string[];

  const exportResult = () => downloadJSON(`분석결과-${stamp()}.json`, { kpiVersion: KPI_VERSION, simTime: sim.t, config: cfg, kpi: k, series, liveChanges: sim.liveChanges });
  const xl = (...keys: string[]) => () => exportSheets(sim, keys, keys.length === 1 ? SHEETS[keys[0]].title : "통계분석");
  const [tab, setTab] = useState<AnalysisTab>("all");
  const [cmp, setCmp] = useState<WeatherCmp>(null);

  return (
    <div className="h-full overflow-y-auto bg-[#0c0d10] p-4">
      <div className="mx-auto flex max-w-[1500px] flex-col gap-3">
        {/* 실행 조건 요약 */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-zinc-300">
          <h2 className="text-base font-semibold text-zinc-50">통계·분석</h2>
          <span>
            경과 {fmtTime(sim.t)} / {fmtTime(cfg.run.duration)} · 집계 {fmt(k.measuredTime, 0)}초
          </span>
          <span>교통량: {preset ? DEMAND_PRESETS[preset].label : "직접 입력"}</span>
          <span>시스템: {itsOn.length ? itsOn.join(" · ") : "모두 꺼짐"}</span>
          <span>
            날씨: {WEATHER[cfg.weather]?.icon} {WEATHER[cfg.weather]?.label}
          </span>
          <span className="text-zinc-500">시나리오 #{cfg.run.seed} · 계산 버전 {KPI_VERSION}</span>
          <span className="ml-auto flex gap-1.5">
            <Button onClick={xl(...Object.keys(SHEETS))} variant="primary" className="whitespace-nowrap">
              전체 엑셀 다운로드
            </Button>
            <Button onClick={exportResult} className="whitespace-nowrap">
              JSON
            </Button>
          </span>
        </div>
        {warm && (
          <p className="rounded border border-zinc-700 bg-zinc-900 px-3 py-2 text-[12px] text-zinc-300">
            <Term>워밍업</Term> 중 · 집계 전 ({fmt(cfg.run.warmup - sim.t, 0)}초 남음)
          </p>
        )}
        {sim.liveChanges.length > 0 && (
          <p className="rounded border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
            실행 중 설정 변경 {sim.liveChanges.length}회 (마지막 {fmtTime(sim.liveChanges[sim.liveChanges.length - 1])}) · 변경 전·후 결과 혼합
          </p>
        )}

        {/* 분석 탭: 총괄 + 시스템별 */}
        <div className="flex gap-1 border-b border-zinc-800" role="tablist" aria-label="분석 화면">
          {ANALYSIS_TABS.map((t) => {
            const on = t.its ? cfg.its[t.its].enabled : null;
            return (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-[12px] ${tab === t.id ? "border-sky-500 font-semibold text-sky-200" : "border-transparent text-zinc-400 hover:text-zinc-100"}`}>
                {t.label}
                {on !== null && <span className={`rounded px-1 text-[9px] ${on ? "bg-sky-900/70 text-sky-200" : "bg-zinc-800 text-zinc-500"}`}>{on ? "켜짐" : "꺼짐"}</span>}
              </button>
            );
          })}
        </div>
        {tab === "pedExt" && <PedExtTab c={c} xl={xl} />}
        {tab === "ai" && <AiTab c={c} xl={xl} />}
        {tab === "smart" && <SmartTab c={c} xl={xl} />}
        {tab === "weather" && <WeatherTab c={c} xl={xl} cmp={cmp} setCmp={setCmp} />}
        {tab === "all" && (
        <>
        {/* 핵심 지표 */}
        <div className="grid grid-cols-4 gap-2 xl:grid-cols-8">
          <Tile label="서비스 수준(LOS)" value={warm ? "-" : grade.grade} sub={warm ? "집계 전" : grade.label} accent={warm ? undefined : grade.color} />
          <Tile label="처리교통량" value={fmt(k.throughput, 0)} unit="대/시" />
          <Tile label="평균 정지지체" value={fmt(k.avgWaitTime, 1)} unit="초/대" />
          <Tile label="평균 통행속도" value={fmt(k.avgSpeed, 1)} unit="km/h" />
          <Tile label="보행 대기시간" value={fmt(k.pedAvgWait, 1)} unit="초" />
          <Tile label="횡단 완료율" value={fmt(k.pedCompletion, 1)} unit="%" />
          <Tile label="가상 위험도" value={fmt(k.riskScore, 1)} unit="점" sub="실제 사고 확률 아님" />
          <Tile label="시스템 작동" value={fmt(k.pedExtCount + k.smartAdjustCount + k.aiWarnCount, 0)} unit="회" sub={`연장 ${k.pedExtCount} · 조정 ${k.smartAdjustCount} · 경고 ${k.aiWarnCount}`} />
        </div>

        {/* 시간 흐름 */}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Card title={<Term>방향별 대기행렬</Term>} sub="1초 간격" onExport={xl("series")}>
            <LineChart title="대기행렬" unit="대" height={130} xLabel={fmtTime} series={DIRS.map((d) => ({ name: `${DIR_LABEL[d]}쪽`, color: DIR_COLOR[d], values: series.map((p) => ({ x: p.t, y: p.queueByDir[d] })) }))} />
          </Card>
          <Card title={<Term>평균 통행속도</Term>} onExport={xl("series")}>
            <LineChart title="평균 통행속도" unit="km/h" height={130} xLabel={fmtTime} yDigits={1} series={[{ name: "평균 통행속도", values: series.map((p) => ({ x: p.t, y: p.avgSpeed })) }]} />
          </Card>
          <Card title={<Term>보행 대기시간</Term>} onExport={xl("series")}>
            <LineChart title="보행 대기시간" unit="초" height={130} xLabel={fmtTime} yDigits={1} series={[{ name: "보행 대기시간", color: SERIES_COLORS[2], values: series.map((p) => ({ x: p.t, y: p.pedWait })) }]} />
          </Card>
          <Card title={<Term>가상 위험도</Term>} sub="누적" onExport={xl("series")}>
            <LineChart title="가상 위험도" unit="점" height={130} xLabel={fmtTime} yDigits={1} series={[{ name: "가상 위험도", color: SERIES_COLORS[1], values: series.map((p) => ({ x: p.t, y: p.risk })) }]} />
          </Card>
        </div>

        {/* 방향별 */}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card title="방향별 차량" sub="진입 방향 기준" onExport={xl("vehDir")}>
            <DirTable
              k={k}
              rows={[
                { label: "유입교통량", unit: "대/시", get: (s) => s.inflow },
                { label: "처리교통량", unit: "대/시", get: (s) => s.throughput },
                { label: "평균 정지지체", unit: "초/대", get: (s) => s.avgWait, digits: 1 },
                { label: "최대 대기행렬", unit: "대", get: (s) => s.maxQueue },
              ]}
            />
          </Card>
          <Card title="방향별 보행자" sub="횡단보도 방향 기준 (교통섬 횡단 포함)" onExport={xl("pedDir")}>
            <DirTable
              k={k}
              rows={[
                { label: "도착 보행자", unit: "명", get: (s) => s.pedArrived, tip: "해당 방향 횡단보도에 도착한 보행자 수" },
                { label: "횡단 완료", unit: "명", get: (s) => s.pedCompleted, tip: "반대편까지 건넌 보행자 수" },
                { label: "보행 대기시간", unit: "초", get: (s) => s.pedAvgWait, digits: 1 },
                { label: "잔류 보행자", unit: "명", get: (s) => s.pedStranded },
              ]}
            />
          </Card>
        </div>

        {/* 시스템 방향별 */}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card title={<Term>AI 횡단보도</Term>} sub={cfg.its.aiCrosswalk.enabled ? `방향별 경고 · 전체 ${k.aiWarnCount}회 · 도류화 접근속도 ${fmt(k.slipApproachSpeed, 1)}km/h` : "꺼짐"} onExport={xl("aiWarn")}>
            <AiWarnTable c={c} />
          </Card>
          <Card title={<Term>보행신호 자동연장</Term>} sub={cfg.its.pedExtension.enabled ? `방향별 · 전체 ${k.pedExtCount}회 · 총 연장시간 ${fmt(k.pedExtTotal, 0)}초` : "꺼짐"} onExport={xl("pedExt")}>
            <PedExtTable c={c} />
          </Card>
        </div>

        {/* 위험 상황 */}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card title="위험 상황 종류별 (가상)" sub="가상 위험도 = 횟수 × 가중치" onExport={xl("risk", "events")}>
            {riskEntries.length === 0 ? (
              <p className="text-[12px] text-zinc-400">기록 없음</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-[11px]">
                {riskEntries.map(([key, v]) => (
                  <li key={key} className="grid grid-cols-[180px_1fr_60px] items-center gap-2">
                    <span className="text-zinc-300">{RISK_LABEL[key] ?? key}</span>
                    <Bar value={v} max={riskMax} color={SERIES_COLORS[1]} />
                    <span className="text-right tabular-nums text-zinc-100">
                      {v}회 <span className="text-zinc-500">×{RISK_WEIGHTS[key] ?? 1}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="전체 지표 · 정의" onExport={xl("kpi")}>
            <KpiTable c={c} />
          </Card>
        </div>
        </>
        )}
      </div>
    </div>
  );
}

/** 전체 지표와 계산 방법 */
export function KpiTable({ c }: { c: SimController }) {
  useController(c);
  const k = c.sim.kpi();
  const groups = [
    ["traffic", "차량 소통"],
    ["ped", "보행"],
    ["safety", "안전 (가상)"],
    ["its", "시스템 작동"],
    ["weather", "날씨"],
  ] as const;
  return (
    <div className="max-h-[420px] overflow-y-auto">
      {groups.map(([g, title]) => (
        <table key={g} className="mb-3 w-full text-[11px]">
          <caption className="mb-1 text-left text-xs font-semibold text-zinc-200">{title}</caption>
          <tbody>
            {KPI_DEFS.filter((d) => d.group === g).map((d) => (
              <tr key={d.key} className="border-t border-zinc-800">
                <td className="w-40 py-1 text-zinc-200">{d.label}</td>
                <td className="w-24 whitespace-nowrap text-right tabular-nums text-zinc-50">
                  {fmt(k[d.key] as number, d.digits)} <span className="text-zinc-500">{d.unit}</span>
                </td>
                <td className="pl-4 text-zinc-400">{d.formula}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      <p className="text-[11px] text-zinc-500">
        가상 위험도 가중치:{" "}
        {Object.entries(RISK_WEIGHTS)
          .map(([kk, w]) => `${RISK_LABEL[kk] ?? kk} ×${w}`)
          .join(" · ")}
      </p>
    </div>
  );
}

// ───────── 시스템별 분석 탭 ─────────

type AnalysisTab = "all" | "pedExt" | "ai" | "smart" | "weather";
const ANALYSIS_TABS: { id: AnalysisTab; label: string; its?: keyof ScenarioConfig["its"] }[] = [
  { id: "all", label: "총괄" },
  { id: "pedExt", label: "보행신호 자동연장", its: "pedExtension" },
  { id: "ai", label: "AI 횡단보도", its: "aiCrosswalk" },
  { id: "smart", label: "스마트교차로", its: "smart" },
  { id: "weather", label: "날씨" },
];
type Xl = (...keys: string[]) => () => void;

/** AI 횡단보도 방향별 경고 표 (경고 종류 누적 막대) */
function AiWarnTable({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const k = sim.kpi();
  const slipDirs = DIRS.filter((d) => sim.net.crosswalks.some((x) => x.kind === "slip" && x.arm === d));
  const warnMax = Math.max(1, ...DIRS.map((d) => k.byDir[d].aiWarn.total));
  return (
    <>
      {!slipDirs.length ? (
        <p className="text-[12px] text-zinc-400">미설치 (도류화 우회전 차로 없음)</p>
      ) : (
        <>
          <Legend items={WARN_KINDS.map((w) => ({ label: w.label, color: w.color }))} />
          <table className="w-full table-fixed text-[11px]">
            <thead>
              <tr className="text-zinc-400">
                <th className="w-16 py-1 text-left font-normal">방향</th>
                <th className="text-left font-normal">경고 구성</th>
                {WARN_KINDS.map((w) => (
                  <th key={w.key} className="w-14 text-right font-normal">
                    {w.short}
                  </th>
                ))}
                <th className="w-12 text-right font-normal">합계</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {DIRS.map((d) => {
                const w = k.byDir[d].aiWarn;
                const has = slipDirs.includes(d);
                return (
                  <tr key={d} className="border-t border-zinc-800/70">
                    <td className="py-1.5 text-zinc-200">{DIR_LABEL[d]}쪽</td>
                    <td className="pr-2">
                      {has ? (
                        <div className="flex h-3 w-full gap-[2px] overflow-hidden" style={{ width: `${(w.total / warnMax) * 100}%`, minWidth: w.total ? 4 : 0 }} title={`${DIR_LABEL[d]}쪽 경고 ${w.total}회`}>
                          {WARN_KINDS.map((kind) => (w[kind.key] > 0 ? <div key={kind.key} style={{ flex: w[kind.key], background: kind.color }} className="h-full first:rounded-l-sm last:rounded-r-[4px]" /> : null))}
                        </div>
                      ) : (
                        <span className="text-zinc-600">미설치</span>
                      )}
                    </td>
                    {WARN_KINDS.map((kind) => (
                      <td key={kind.key} className="text-right text-zinc-200">
                        {has ? w[kind.key] : "-"}
                      </td>
                    ))}
                    <td className="text-right font-semibold text-zinc-50">{has ? w.total : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

/** 보행신호 자동연장 방향별 표 */
function PedExtTable({ c }: { c: SimController }) {
  useController(c);
  const k = c.sim.kpi();
  const cfg = c.applied;
  const extMax = Math.max(1, ...DIRS.map((d) => k.byDir[d].pedExtTotal));
  return (
      <table className="w-full table-fixed text-[11px]">
        <thead>
          <tr className="text-zinc-400">
            <th className="w-16 py-1 text-left font-normal">횡단보도</th>
            <th className="w-16 text-right font-normal">설정</th>
            <th className="w-14 text-right font-normal">연장 횟수</th>
            <th className="w-16 text-right font-normal">연장시간</th>
            <th className="pl-3 text-left font-normal">연장시간 비교</th>
            <th className="w-20 text-right font-normal">
              <span className="inline-flex justify-end">
                <Term>잔류 보행자</Term>
              </span>
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {DIRS.map((d) => {
            const s = k.byDir[d];
            return (
              <tr key={d} className="border-t border-zinc-800/70">
                <td className="py-1.5 text-zinc-200">{DIR_LABEL[d]}쪽</td>
                <td className="text-right text-zinc-400">{cfg.its.pedExtension.extendSec[d] ? `+${cfg.its.pedExtension.extendSec[d]}초` : "미적용"}</td>
                <td className="text-right text-zinc-100">{s.pedExtCount}</td>
                <td className="text-right text-zinc-100">{fmt(s.pedExtTotal, 0)}초</td>
                <td className="pl-3">
                  <Bar value={s.pedExtTotal} max={extMax} color="#22d3ee" />
                </td>
                <td className="text-right text-zinc-100">{s.pedStranded}명</td>
              </tr>
            );
          })}
        </tbody>
      </table>
  );
}

function OffNotice({ on, name }: { on: boolean; name: string }) {
  if (on) return null;
  return <p className="rounded border border-zinc-700 bg-zinc-900 px-3 py-2 text-[12px] text-zinc-400">{name} 꺼짐 · 간편 조정 › 시스템에서 켜면 집계</p>;
}

/** 시스템 작동 기록 (최근 순, 최대 60건) */
function LogList({ c, kinds, empty }: { c: SimController; kinds: EventKind[]; empty: string }) {
  useController(c);
  const list = c.sim.events.filter((e) => kinds.includes(e.kind)).slice(-60).reverse();
  if (!list.length) return <p className="text-[12px] text-zinc-400">{empty}</p>;
  return (
    <ul className="max-h-[260px] overflow-y-auto text-[11px]">
      {list.map((e, i) => (
        <li key={i} className="flex gap-3 border-t border-zinc-800/70 py-1">
          <span className="w-12 shrink-0 tabular-nums text-zinc-500">{fmtTime(e.t)}</span>
          <span className="text-zinc-200">{e.msg}</span>
        </li>
      ))}
    </ul>
  );
}

function PedExtTab({ c, xl }: { c: SimController; xl: Xl }) {
  useController(c);
  const sim = c.sim;
  const k = sim.kpi();
  const cfg = c.applied.its.pedExtension;
  const series = sim.series;
  return (
    <>
      <OffNotice on={cfg.enabled} name="보행신호 자동연장" />
      <div className="grid grid-cols-3 gap-2 xl:grid-cols-6">
        <Tile label="연장 횟수" value={fmt(k.pedExtCount, 0)} unit="회" />
        <Tile label="총 연장시간" value={fmt(k.pedExtTotal, 0)} unit="초" />
        <Tile label="평균 연장시간" value={k.pedExtCount ? fmt(k.pedExtTotal / k.pedExtCount, 1) : "-"} unit="초/회" />
        <Tile label="잔류 보행자" value={fmt(k.pedStranded, 0)} unit="명" />
        <Tile label="횡단 완료율" value={fmt(k.pedCompletion, 1)} unit="%" />
        <Tile label="보행 대기시간" value={fmt(k.pedAvgWait, 1)} unit="초" />
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="누적 연장 횟수" sub="집계 구간" onExport={xl("pedExtSeries")}>
          <LineChart title="누적 연장 횟수" unit="회" height={150} xLabel={fmtTime} series={[{ name: "누적 연장 횟수", color: "#22d3ee", values: series.map((p) => ({ x: p.t, y: p.pedExtCount })) }]} />
        </Card>
        <Card title={<Term>보행 대기시간</Term>} onExport={xl("pedExtSeries")}>
          <LineChart title="보행 대기시간" unit="초" height={150} xLabel={fmtTime} yDigits={1} series={[{ name: "보행 대기시간", color: SERIES_COLORS[2], values: series.map((p) => ({ x: p.t, y: p.pedWait })) }]} />
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="방향별 연장" sub={`설정 연장시간 기준`} onExport={xl("pedExt")}>
          <PedExtTable c={c} />
        </Card>
        <Card title="방향별 보행자" sub="횡단보도 방향 기준" onExport={xl("pedDir")}>
          <DirTable
            k={k}
            rows={[
              { label: "도착 보행자", unit: "명", get: (s) => s.pedArrived, tip: "해당 방향 횡단보도에 도착한 보행자 수" },
              { label: "횡단 완료", unit: "명", get: (s) => s.pedCompleted, tip: "반대편까지 건넌 보행자 수" },
              { label: "보행 대기시간", unit: "초", get: (s) => s.pedAvgWait, digits: 1 },
              { label: "잔류 보행자", unit: "명", get: (s) => s.pedStranded },
            ]}
          />
        </Card>
      </div>
      <Card title="작동 기록" sub="최근 60건" onExport={xl("pedExtLog")}>
        <LogList c={c} kinds={["ped_ext_start", "ped_ext_end", "ped_ext_fail"]} empty="작동 기록 없음" />
      </Card>
    </>
  );
}

function AiTab({ c, xl }: { c: SimController; xl: Xl }) {
  useController(c);
  const sim = c.sim;
  const k = sim.kpi();
  const cfg = c.applied.its.aiCrosswalk;
  const series = sim.series;
  const sum = (key: (typeof WARN_KINDS)[number]["key"]) => DIRS.reduce((a, d) => a + k.byDir[d].aiWarn[key], 0);
  return (
    <>
      <OffNotice on={cfg.enabled} name="AI 횡단보도" />
      <div className="grid grid-cols-3 gap-2 xl:grid-cols-9">
        <Tile label="경고 합계" value={fmt(k.aiWarnCount, 0)} unit="회" />
        {WARN_KINDS.map((w) => (
          <Tile key={w.key} label={w.short} value={fmt(sum(w.key), 0)} unit="회" accent={w.color} />
        ))}
        <Tile label="AI 차량 검지" value={fmt(k.aiVehDetect, 0)} unit="대" />
        <Tile label="AI 보행자 검지" value={fmt(k.aiPedDetect, 0)} unit="명" />
        <Tile label="도류화 접근속도" value={fmt(k.slipApproachSpeed, 1)} unit="km/h" sub={`과속 기준 ${cfg.speedLimit}km/h`} />
        <Tile label="도류화 구역 위험도" value={fmt(k.slipZoneRisk, 1)} unit="점" />
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="누적 경고 횟수" sub="집계 구간" onExport={xl("aiSeries")}>
          <LineChart title="누적 경고 횟수" unit="회" height={150} xLabel={fmtTime} series={[{ name: "누적 경고", color: "#f97316", values: series.map((p) => ({ x: p.t, y: p.aiWarn })) }]} />
        </Card>
        <Card title={<Term>가상 위험도</Term>} sub="누적" onExport={xl("aiSeries")}>
          <LineChart title="가상 위험도" unit="점" height={150} xLabel={fmtTime} yDigits={1} series={[{ name: "가상 위험도", color: SERIES_COLORS[1], values: series.map((p) => ({ x: p.t, y: p.risk })) }]} />
        </Card>
      </div>
      <Card title="방향별 경고" sub="교통섬 횡단보도 기준" onExport={xl("aiWarn")}>
        <AiWarnTable c={c} />
      </Card>
      <Card title="경고 기록" sub="최근 60건" onExport={xl("aiLog")}>
        <LogList c={c} kinds={["ai_warn"]} empty="경고 기록 없음" />
      </Card>
    </>
  );
}

function SmartTab({ c, xl }: { c: SimController; xl: Xl }) {
  useController(c);
  const sim = c.sim;
  const k = sim.kpi();
  const cfg = c.applied.its.smart;
  const warm = sim.t < c.applied.run.warmup;
  const grade = serviceGrade(k.avgWaitTime);
  const series = sim.series;
  return (
    <>
      <OffNotice on={cfg.enabled} name="스마트교차로" />
      <p className="text-[11px] text-zinc-500">
        설정: 대기행렬 기준 {cfg.queueThreshold}대 · 연장 단위 {cfg.stepSec}초 · 녹색시간 {cfg.minGreen}~{cfg.maxGreen}초 · 조기 종료 {cfg.gapOut ? "사용" : "미사용"}
      </p>
      <div className="grid grid-cols-4 gap-2 xl:grid-cols-8">
        <Tile label="녹색시간 조정" value={fmt(k.smartAdjustCount, 0)} unit="회" />
        <Tile label="녹색 연장" value={fmt(k.smartExtendCount, 0)} unit="회" />
        <Tile label="조기 종료" value={fmt(k.smartGapOutCount, 0)} unit="회" />
        <Tile label="서비스 수준(LOS)" value={warm ? "-" : grade.grade} sub={warm ? "집계 전" : grade.label} accent={warm ? undefined : grade.color} />
        <Tile label="평균 정지지체" value={fmt(k.avgWaitTime, 1)} unit="초/대" />
        <Tile label="평균 대기행렬" value={fmt(k.avgQueue, 1)} unit="대" />
        <Tile label="최대 대기행렬" value={fmt(k.maxQueue, 0)} unit="대" />
        <Tile label="처리교통량" value={fmt(k.throughput, 0)} unit="대/시" />
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="누적 녹색시간 조정" sub="집계 구간" onExport={xl("smartSeries")}>
          <LineChart
            title="누적 녹색시간 조정"
            unit="회"
            height={150}
            xLabel={fmtTime}
            series={[
              { name: "녹색 연장", color: SERIES_COLORS[0], values: series.map((p) => ({ x: p.t, y: p.smartExtend })) },
              { name: "조기 종료", color: SERIES_COLORS[1], values: series.map((p) => ({ x: p.t, y: p.smartGapOut })) },
            ]}
          />
        </Card>
        <Card title={<Term>방향별 대기행렬</Term>} sub="1초 간격" onExport={xl("smartSeries")}>
          <LineChart title="대기행렬" unit="대" height={150} xLabel={fmtTime} series={DIRS.map((d) => ({ name: `${DIR_LABEL[d]}쪽`, color: DIR_COLOR[d], values: series.map((p) => ({ x: p.t, y: p.queueByDir[d] })) }))} />
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="방향별 차량" sub="진입 방향 기준" onExport={xl("vehDir")}>
          <DirTable
            k={k}
            rows={[
              { label: "유입교통량", unit: "대/시", get: (s) => s.inflow },
              { label: "처리교통량", unit: "대/시", get: (s) => s.throughput },
              { label: "평균 정지지체", unit: "초/대", get: (s) => s.avgWait, digits: 1 },
              { label: "최대 대기행렬", unit: "대", get: (s) => s.maxQueue },
            ]}
          />
        </Card>
        <Card title="조정 기록" sub="최근 60건" onExport={xl("smartLog")}>
          <LogList c={c} kinds={["smart_adjust"]} empty="조정 기록 없음" />
        </Card>
      </div>
    </>
  );
}

// ───────── 날씨 탭 ─────────

const WEATHERS: Weather[] = ["clear", "rain", "snow"];
type WeatherCmp = null | { running: true; progress: number } | { running: false; seed: number; duration: number; results: Record<Weather, KPIResult> };

/** 날씨 비교 지표 (lower = 낮을수록 좋음) */
const CMP_ROWS: { label: string; unit: string; get: (k: KPIResult) => number; digits: number; lower: boolean }[] = [
  { label: "날씨 적용 목표속도", unit: "km/h", get: (k) => k.targetSpeed, digits: 1, lower: false },
  { label: "평균 통행속도", unit: "km/h", get: (k) => k.avgSpeed, digits: 1, lower: false },
  { label: "처리교통량", unit: "대/시", get: (k) => k.throughput, digits: 0, lower: false },
  { label: "평균 정지지체", unit: "초/대", get: (k) => k.avgWaitTime, digits: 1, lower: true },
  { label: "혼잡 비율", unit: "%", get: (k) => k.congestionRate, digits: 1, lower: true },
  { label: "평균 제동거리", unit: "m", get: (k) => k.avgBrakeDist, digits: 1, lower: true },
  { label: "안전거리 위반", unit: "회", get: (k) => k.gapViolations, digits: 0, lower: true },
  { label: "급감속", unit: "회", get: (k) => k.hardBrakes, digits: 0, lower: true },
  { label: "평균 보행속도", unit: "m/s", get: (k) => k.pedAvgSpeed, digits: 2, lower: false },
  { label: "보행 대기시간", unit: "초", get: (k) => k.pedAvgWait, digits: 1, lower: true },
  { label: "가상 위험도", unit: "점", get: (k) => k.riskScore, digits: 1, lower: true },
];

function WeatherTab({ c, xl, cmp, setCmp }: { c: SimController; xl: Xl; cmp: WeatherCmp; setCmp: (v: WeatherCmp) => void }) {
  useController(c);
  const sim = c.sim;
  const k = sim.kpi();
  const cfg = c.applied;
  const w = WEATHER[cfg.weather] ?? WEATHER.clear;
  const series = sim.series;
  const riskBase = k.riskScore / (k.riskWeatherFactor || 1);

  const runCompare = async () => {
    setCmp({ running: true, progress: 0 });
    const results = {} as Record<Weather, KPIResult>;
    for (let i = 0; i < WEATHERS.length; i++) {
      const x = cloneConfig(cfg);
      x.weather = WEATHERS[i];
      results[WEATHERS[i]] = (await runHeadless(x, (r) => setCmp({ running: true, progress: (i + r) / WEATHERS.length }))).kpi;
    }
    setCmp({ running: false, seed: cfg.run.seed, duration: cfg.run.duration, results });
  };
  const exportCmp = () => {
    if (!cmp || cmp.running) return;
    const rows: Cell[][] = [
      ["지표", "단위", ...WEATHERS.map((x) => WEATHER[x].label), ...WEATHERS.slice(1).map((x) => `${WEATHER[x].label} 변화(%)`)],
      ...CMP_ROWS.map((r) => {
        const base = r.get(cmp.results.clear);
        return [r.label, r.unit, ...WEATHERS.map((x) => r1(r.get(cmp.results[x]), r.digits)), ...WEATHERS.slice(1).map((x) => (base ? r1(((r.get(cmp.results[x]) - base) / base) * 100) : null))] as Cell[];
      }),
      [],
      ["비교 조건", `시나리오 #${cmp.seed} · 실행시간 ${cmp.duration}초 · 날씨 외 모든 설정 동일`],
    ];
    downloadXlsx(`날씨비교-${stamp()}.xlsx`, [{ name: "날씨 비교", rows }, SHEETS.weather.build(sim)]);
  };

  return (
    <>
      <p className="text-[11px] text-zinc-500">
        현재 계수: 목표속도 ×{w.speed} · 가속 ×{w.accel} · 감속 ×{w.decel} · 안전거리 ×{w.gap} · 보행속도 ×{w.ped} · 가시거리 {w.visibility} · 위험도 가중치 ×{w.risk} (시뮬레이션용 기본값)
      </p>
      <div className="grid grid-cols-4 gap-2 xl:grid-cols-8">
        <Tile label="현재 날씨" value={`${w.icon} ${w.label}`} sub={`가시거리 ${w.visibility}`} />
        <Tile label="날씨 적용 목표속도" value={fmt(k.targetSpeed, 1)} unit="km/h" sub={`감소율 ${fmt(k.targetSpeedDrop, 1)}%`} />
        <Tile label="평균 통행속도" value={fmt(k.avgSpeed, 1)} unit="km/h" />
        <Tile label="평균 제동거리" value={fmt(k.avgBrakeDist, 1)} unit="m" />
        <Tile label="안전거리 위반" value={fmt(k.gapViolations, 0)} unit="회" />
        <Tile label="급감속" value={fmt(k.hardBrakes, 0)} unit="회" sub={cfg.weather === "snow" ? `미끄러짐 위험 ${k.riskCounts.risk_skid ?? 0}회` : undefined} />
        <Tile label="평균 보행속도" value={fmt(k.pedAvgSpeed, 2)} unit="m/s" />
        <Tile label="가상 위험도" value={fmt(k.riskScore, 1)} unit="점" sub={`날씨 가중치 전 ${fmt(riskBase, 1)} → ×${k.riskWeatherFactor}`} />
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="평균 통행속도" sub="1초 간격" onExport={xl("series")}>
          <LineChart title="평균 통행속도" unit="km/h" height={150} xLabel={fmtTime} yDigits={1} series={[{ name: "평균 통행속도", values: series.map((p) => ({ x: p.t, y: p.avgSpeed })) }]} />
        </Card>
        <Card title="가상 위험도" sub="누적 · 날씨 가중치 적용" onExport={xl("series")}>
          <LineChart title="가상 위험도" unit="점" height={150} xLabel={fmtTime} yDigits={1} series={[{ name: "가상 위험도", color: SERIES_COLORS[1], values: series.map((p) => ({ x: p.t, y: p.risk })) }]} />
        </Card>
      </div>
      <Card title="날씨 비교 (맑음 · 비 · 눈)" sub="날씨만 바꾸고 나머지 조건 동일" onExport={cmp && !cmp.running ? exportCmp : undefined}>
        <div className="mb-2 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
          <Button onClick={runCompare} variant="primary" disabled={!!cmp?.running}>
            {cmp?.running ? `실행 중 ${Math.round(cmp.progress * 100)}%` : cmp ? "다시 비교" : "비교 실행"}
          </Button>
          <span>교차로 형태 · 교통량 · 차종 구성 · 보행자 수 · 신호체계 · 시스템 설정 · 실행시간({cfg.run.duration}초) · 시나리오 #{cfg.run.seed} 고정, 날씨만 변경</span>
        </div>
        {cmp && !cmp.running && (
          <>
            {(cmp.seed !== cfg.run.seed || cmp.duration !== cfg.run.duration) && <p className="mb-2 text-[11px] text-amber-300">비교 실행 이후 설정이 바뀜 · 다시 비교 권장</p>}
            <table className="w-full table-fixed text-[11px]">
              <thead>
                <tr className="text-zinc-400">
                  <th className="w-40 py-1 text-left font-normal">지표</th>
                  {WEATHERS.map((x) => (
                    <th key={x} className={`text-right font-normal ${x === cfg.weather ? "text-sky-200" : ""}`}>
                      {WEATHER[x].icon} {WEATHER[x].label}
                    </th>
                  ))}
                  {WEATHERS.slice(1).map((x) => (
                    <th key={x} className="text-right font-normal">
                      {WEATHER[x].label} 변화
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {CMP_ROWS.map((r) => {
                  const base = r.get(cmp.results.clear);
                  return (
                    <tr key={r.label} className="border-t border-zinc-800/70">
                      <td className="py-1.5 text-zinc-200">
                        {r.label} <span className="text-[10px] text-zinc-500">({r.unit})</span>
                      </td>
                      {WEATHERS.map((x) => (
                        <td key={x} className="text-right text-zinc-100">
                          {fmt(r.get(cmp.results[x]), r.digits)}
                        </td>
                      ))}
                      {WEATHERS.slice(1).map((x) => {
                        const v = r.get(cmp.results[x]);
                        const imp = improvement(base, v, r.lower);
                        const pct = base ? ((v - base) / base) * 100 : null;
                        return (
                          <td key={x} className={`text-right ${imp === null || Math.abs(imp) < 0.05 ? "text-zinc-500" : imp > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {pct === null ? "-" : `${pct > 0 ? "+" : ""}${fmt(pct, 1)}%`}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-1 text-[10px] text-zinc-500">변화율은 맑음 대비 · 초록 = 개선, 빨강 = 악화 · 가상 위험도는 실제 사고 확률 아님</p>
          </>
        )}
      </Card>
    </>
  );
}
