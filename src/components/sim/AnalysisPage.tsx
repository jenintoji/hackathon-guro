"use client";

import { matchDemandPreset, DEMAND_PRESETS } from "@/sim/config";
import { RISK_WEIGHTS, type DirStats, type KPIResult } from "@/sim/engine";
import { DIRS, DIR_LABEL, KPI_VERSION, type Dir } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { KPI_DEFS, RISK_LABEL, serviceGrade } from "./kpiDefs";
import { LineChart, SERIES_COLORS } from "./LineChart";
import { downloadJSON } from "./storage";
import { Button, fmt, fmtTime } from "./ui";

// 통계·분석 탭: 실행 결과 전체를 한 화면에서 자세히 보는 페이지
// 방향 색은 모든 그래프에서 같게 (북·동·남·서 = 팔레트 1~4번)

const DIR_COLOR: Record<Dir, string> = { N: SERIES_COLORS[0], E: SERIES_COLORS[1], S: SERIES_COLORS[2], W: SERIES_COLORS[3] };

/** AI 경고 종류 (전광판 색상 등급과 맞춤) */
const WARN_KINDS = [
  { key: "case1", label: "CASE 1 과속+보행자", color: "#dc2626" },
  { key: "case2", label: "CASE 2 과속 경고", color: "#f97316" },
  { key: "case3", label: "CASE 3 보행자 주의", color: "#eab308" },
  { key: "approach", label: "보행자용 차량 접근중", color: "#38bdf8" },
] as const;

function Card({ title, sub, children, className = "" }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-zinc-800 bg-[#14151a] p-3 ${className}`}>
      <header className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-zinc-100">{title}</h3>
        {sub && <span className="text-[10px] text-zinc-500">{sub}</span>}
      </header>
      {children}
    </section>
  );
}

function Tile({ label, value, unit, sub, accent }: { label: string; value: string; unit?: string; sub?: string; accent?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-[#14151a] px-3 py-2">
      <div className="text-[11px] text-zinc-400">{label}</div>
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
function DirTable({ k, rows }: { k: KPIResult; rows: { label: string; unit: string; get: (s: DirStats) => number; digits?: number }[] }) {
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
                {r.label} <span className="text-[10px] text-zinc-500">({r.unit})</span>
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
  const slipDirs = DIRS.filter((d) => sim.net.crosswalks.some((x) => x.kind === "slip" && x.arm === d));
  const riskEntries = Object.entries(k.riskCounts).sort((a, b) => b[1] - a[1]);
  const riskMax = Math.max(1, ...riskEntries.map(([, v]) => v));
  const warnMax = Math.max(1, ...DIRS.map((d) => k.byDir[d].aiWarn.total));
  const extMax = Math.max(1, ...DIRS.map((d) => k.byDir[d].pedExtTotal));
  const itsOn = [cfg.its.pedExtension.enabled && "보행신호 자동연장", cfg.its.smart.enabled && "스마트교차로", cfg.its.aiCrosswalk.enabled && "AI 횡단보도"].filter(Boolean) as string[];

  const exportResult = () =>
    downloadJSON(`분석결과-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}`, { kpiVersion: KPI_VERSION, simTime: sim.t, config: cfg, kpi: k, series, liveChanges: sim.liveChanges });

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
          <span>ITS: {itsOn.length ? itsOn.join(" · ") : "모두 꺼짐"}</span>
          <span className="text-zinc-500">시나리오 #{cfg.run.seed} · 계산 버전 {KPI_VERSION}</span>
          <Button onClick={exportResult} className="ml-auto whitespace-nowrap">
            결과 내보내기 (JSON)
          </Button>
        </div>
        {warm && (
          <p className="rounded border border-zinc-700 bg-zinc-900 px-3 py-2 text-[12px] text-zinc-300">
            아직 준비 시간이라 집계 전이에요 ({fmt(cfg.run.warmup - sim.t, 0)}초 남음). 실시간 현황 탭에서 ▶ 시작을 누르면 결과가 쌓여요.
          </p>
        )}
        {sim.liveChanges.length > 0 && (
          <p className="rounded border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
            실행 도중 설정을 {sim.liveChanges.length}번 바꿨어요 (마지막 {fmtTime(sim.liveChanges[sim.liveChanges.length - 1])}). 아래 결과에는 바뀌기 전·후가 섞여 있어요.
          </p>
        )}

        {/* 핵심 지표 */}
        <div className="grid grid-cols-4 gap-2 xl:grid-cols-8">
          <Tile label="교차로 소통 등급" value={warm ? "-" : grade.grade} sub={warm ? "집계 전" : grade.label} accent={warm ? undefined : grade.color} />
          <Tile label="통과한 차량" value={fmt(k.throughput, 0)} unit="대/시" />
          <Tile label="차 1대당 멈춘 시간" value={fmt(k.avgWaitTime, 1)} unit="초" />
          <Tile label="평균 속도" value={fmt(k.avgSpeed, 1)} unit="km/h" />
          <Tile label="보행자 기다린 시간" value={fmt(k.pedAvgWait, 1)} unit="초" />
          <Tile label="다 건넌 보행자" value={fmt(k.pedCompletion, 1)} unit="%" />
          <Tile label="위험 점수 (가상)" value={fmt(k.riskScore, 1)} unit="점" sub="실제 사고 확률 아님" />
          <Tile label="ITS 작동" value={fmt(k.pedExtCount + k.smartAdjustCount + k.aiWarnCount, 0)} unit="회" sub={`연장 ${k.pedExtCount} · 조정 ${k.smartAdjustCount} · 경고 ${k.aiWarnCount}`} />
        </div>

        {/* 시간 흐름 */}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Card title="방향별 줄 선 차량" sub="1초마다 측정">
            <LineChart title="줄 선 차량" unit="대" height={130} xLabel={fmtTime} series={DIRS.map((d) => ({ name: `${DIR_LABEL[d]}쪽`, color: DIR_COLOR[d], values: series.map((p) => ({ x: p.t, y: p.queueByDir[d] })) }))} />
          </Card>
          <Card title="평균 속도">
            <LineChart title="평균 속도" unit="km/h" height={130} xLabel={fmtTime} yDigits={1} series={[{ name: "평균 속도", values: series.map((p) => ({ x: p.t, y: p.avgSpeed })) }]} />
          </Card>
          <Card title="보행자 기다린 시간">
            <LineChart title="보행자 대기" unit="초" height={130} xLabel={fmtTime} yDigits={1} series={[{ name: "보행자 대기", color: SERIES_COLORS[2], values: series.map((p) => ({ x: p.t, y: p.pedWait })) }]} />
          </Card>
          <Card title="위험 점수 누적 (가상)">
            <LineChart title="위험 점수" unit="점" height={130} xLabel={fmtTime} yDigits={1} series={[{ name: "위험 점수", color: SERIES_COLORS[1], values: series.map((p) => ({ x: p.t, y: p.risk })) }]} />
          </Card>
        </div>

        {/* 방향별 */}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card title="방향별 차량" sub="들어오는 접근로 기준">
            <DirTable
              k={k}
              rows={[
                { label: "들어온 차량", unit: "대/시", get: (s) => s.inflow },
                { label: "통과한 차량", unit: "대/시", get: (s) => s.throughput },
                { label: "차 1대당 멈춘 시간", unit: "초", get: (s) => s.avgWait, digits: 1 },
                { label: "가장 길었던 줄", unit: "대", get: (s) => s.maxQueue },
              ]}
            />
          </Card>
          <Card title="방향별 보행자" sub="횡단보도가 있는 도로 기준 (교통섬 횡단 포함)">
            <DirTable
              k={k}
              rows={[
                { label: "도착한 보행자", unit: "명", get: (s) => s.pedArrived },
                { label: "다 건넌 보행자", unit: "명", get: (s) => s.pedCompleted },
                { label: "기다린 시간", unit: "초", get: (s) => s.pedAvgWait, digits: 1 },
                { label: "빨간불에 남은 보행자", unit: "명", get: (s) => s.pedStranded },
              ]}
            />
          </Card>
        </div>

        {/* ITS 방향별 */}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card title="AI 횡단보도 · 방향별 경고" sub={cfg.its.aiCrosswalk.enabled ? `전체 ${k.aiWarnCount}회 · 교통섬 횡단보도 앞 평균 속도 ${fmt(k.slipApproachSpeed, 1)}km/h` : "꺼짐"}>
            {!slipDirs.length ? (
              <p className="text-[12px] text-zinc-400">교통섬 우회전 차로가 없어 AI 횡단보도가 설치되지 않았어요.</p>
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
                          {w.key === "approach" ? "접근중" : w.label.slice(0, 6)}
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
                              <span className="text-zinc-600">교통섬 없음</span>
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
          </Card>
          <Card title="보행신호 자동연장 · 방향별" sub={cfg.its.pedExtension.enabled ? `전체 ${k.pedExtCount}회 · 늘어난 시간 ${fmt(k.pedExtTotal, 0)}초` : "꺼짐"}>
            <table className="w-full table-fixed text-[11px]">
              <thead>
                <tr className="text-zinc-400">
                  <th className="w-16 py-1 text-left font-normal">횡단보도</th>
                  <th className="w-16 text-right font-normal">설정</th>
                  <th className="w-14 text-right font-normal">연장 횟수</th>
                  <th className="w-16 text-right font-normal">늘린 시간</th>
                  <th className="pl-3 text-left font-normal">늘린 시간 비교</th>
                  <th className="w-20 text-right font-normal">남은 보행자</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {DIRS.map((d) => {
                  const s = k.byDir[d];
                  return (
                    <tr key={d} className="border-t border-zinc-800/70">
                      <td className="py-1.5 text-zinc-200">{DIR_LABEL[d]}쪽</td>
                      <td className="text-right text-zinc-400">{cfg.its.pedExtension.extendSec[d] ? `+${cfg.its.pedExtension.extendSec[d]}초` : "안 함"}</td>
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
            <p className="mt-2 text-[10px] text-zinc-500">남은 보행자 = 보행 신호가 빨간불로 바뀔 때 아직 건너는 중이던 보행자 수</p>
          </Card>
        </div>

        {/* 위험 상황 */}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card title="위험 상황 종류별 (가상)" sub="위험 점수 = 횟수 × 가중치">
            {riskEntries.length === 0 ? (
              <p className="text-[12px] text-zinc-400">아직 기록된 위험 상황이 없어요.</p>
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
          <Card title="지표 계산 방법">
            <KpiTable c={c} />
          </Card>
        </div>
      </div>
    </div>
  );
}

/** 전체 지표와 계산 방법 */
export function KpiTable({ c }: { c: SimController }) {
  useController(c);
  const k = c.sim.kpi();
  const groups = [
    ["traffic", "차량 흐름"],
    ["ped", "보행자"],
    ["safety", "안전 (가상)"],
    ["its", "ITS 작동"],
  ] as const;
  return (
    <div className="max-h-[420px] overflow-y-auto">
      {groups.map(([g, title]) => (
        <table key={g} className="mb-3 w-full text-[11px]">
          <caption className="mb-1 text-left text-xs font-semibold text-zinc-200">{title}</caption>
          <tbody>
            {KPI_DEFS.filter((d) => d.group === g).map((d) => (
              <tr key={d.key} className="border-t border-zinc-800">
                <td className="w-48 py-1 text-zinc-200">
                  {d.label} <span className="text-[10px] text-zinc-500">({d.term})</span>
                </td>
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
        위험 점수 가중치:{" "}
        {Object.entries(RISK_WEIGHTS)
          .map(([kk, w]) => `${RISK_LABEL[kk] ?? kk} ×${w}`)
          .join(" · ")}
      </p>
    </div>
  );
}
