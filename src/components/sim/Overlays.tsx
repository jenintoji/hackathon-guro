"use client";

import { useState } from "react";
import { DIRS, DIR_LABEL, type Dir, type SignalColor } from "@/sim/types";
import { WEATHER } from "@/sim/config";
import { type SimController, useController } from "./controller";
import { BOARD_CASE_INFO, LedBoard } from "./LedBoard";
import { LineChart } from "./LineChart";
import { fmt, fmtTime, HelpTip, Term } from "./ui";
import { GLOSSARY } from "./kpiDefs";

/** 반투명 떠 있는 카드 */
export function Glass({ title, children, className = "", right }: { title?: string; children: React.ReactNode; className?: string; right?: React.ReactNode }) {
  return (
    <div className={`pointer-events-auto rounded-lg border border-white/10 bg-zinc-950/75 p-2.5 shadow-xl backdrop-blur-md ${className}`}>
      {title && (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold text-zinc-100">{title}</h3>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

const COLOR_TXT: Record<SignalColor, string> = { G: "녹색", Y: "황색", R: "적색" };
const COLOR_BG: Record<SignalColor, string> = { G: "bg-green-500", Y: "bg-yellow-400", R: "bg-red-500" };
const ARROW: Record<Dir, string> = { N: "↓", E: "←", S: "↑", W: "→" };

/** 상단 중앙: 방향별 신호 상태 */
export function SignalStrip({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const info = sim.signalInfo();
  return (
    <Glass className="flex items-center gap-3 px-3 py-2">
      {DIRS.map((d) => {
        const s = sim.headSignal(d);
        const main: SignalColor = s.T === "G" || s.L === "G" ? "G" : s.T === "Y" || s.L === "Y" ? "Y" : "R";
        return (
          <div key={d} className="flex flex-col items-center gap-0.5" title={`${DIR_LABEL[d]}쪽 진입: 직진 ${COLOR_TXT[s.T]}, 좌회전 ${COLOR_TXT[s.L]}`} aria-label={`${DIR_LABEL[d]}쪽 진입 직진 ${COLOR_TXT[s.T]} 좌회전 ${COLOR_TXT[s.L]}`}>
            <span className="text-[10px] text-zinc-400">
              {DIR_LABEL[d]}쪽 {ARROW[d]}
            </span>
            <span className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${main === "Y" ? "text-black" : "text-white"} ${COLOR_BG[main]}`}>
              {s.L === "G" ? "좌회전" : s.T !== "R" ? "직진" : "정지"}
            </span>
          </div>
        );
      })}
      <div className="ml-1 border-l border-white/10 pl-3 text-center">
        <div className="text-[10px] text-zinc-400">잔여 시간</div>
        <div className="font-mono text-lg font-bold tabular-nums leading-none">{fmt(info.remain, 0)}초</div>
      </div>
    </Glass>
  );
}

const STEP_NAME: Record<string, string> = { P1: "① 남북 직진", P2: "② 남북 좌회전", P3: "③ 동서 직진", P4: "④ 동서 좌회전" };

/** 상단 우측: 신호 운영 현황 */
export function SignalOpsCard({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const info = sim.signalInfo();
  const s = c.applied.signal;
  const cycle = s.nsGreen + s.nsLeftGreen + s.ewGreen + s.ewLeftGreen + 4 * (s.yellow + s.allRed);
  const next = sim.phases[(sim.phaseIdx + 1) % sim.phases.length];
  const xy = (d: Dir) => sim.series.slice(-30).map((p) => ({ x: p.t, y: p.queueByDir[d] }));
  const stage = info.stage === "G" ? "녹색" : info.stage === "Y" ? "황색" : "전적색";
  return (
    <Glass title="신호 운영 현황" className="w-[370px]" right={c.applied.its.smart.enabled ? <span className="text-[10px] text-sky-300">감응 제어 중</span> : <span className="text-[10px] text-zinc-500">정주기 신호</span>}>
      <div className="grid grid-cols-[0.8fr_1.1fr_1.1fr] gap-1.5">
        <Stat label="신호주기" value={`${cycle}초`} />
        <Stat label="현재 현시" value={STEP_NAME[info.phaseId]} sub={`${stage} ${fmt(info.remain, 0)}초`} />
        <Stat label="다음 현시" value={STEP_NAME[next.id]} />
      </div>
      {(info.extending || info.greenEnd !== info.baseGreen) && info.stage === "G" && (
        <div className="mt-1.5 rounded bg-emerald-950/60 px-2 py-1 text-[11px] text-emerald-300">
          {info.extending
            ? `보행신호 연장: ${info.extDirs.map((x) => `${DIR_LABEL[x.dir]}쪽 +${x.sec}초`).join(", ")}`
            : `녹색시간 조정: ${fmt(info.baseGreen, 0)}→${fmt(info.greenEnd, 0)}초 (스마트교차로)`}
        </div>
      )}
      <div className="mt-1.5">
        <LineChart title="방향별 대기행렬" unit="대" height={78} xLabel={(x) => fmtTime(x)} series={DIRS.map((d) => ({ name: `${DIR_LABEL[d]}쪽`, values: xy(d) }))} />
      </div>
    </Glass>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md bg-white/5 px-2 py-1">
      <div className="text-[10px] text-zinc-400">
        <Term>{label}</Term>
      </div>
      <div className="truncate text-[13px] font-semibold text-zinc-50">{value}</div>
      {sub && <div className="text-[10px] text-zinc-400">{sub}</div>}
    </div>
  );
}

/** 시스템 켜기/끄기 카드 */
export function ITSCard({ c, onDetail, className = "w-[300px]" }: { c: SimController; onDetail: () => void; className?: string }) {
  useController(c);
  const d = c.draft.its;
  const live = c.applied.its;
  const k = c.sim.kpi();
  const sig = c.sim.signalInfo();
  const rows = [
    {
      key: "pedExtension" as const,
      icon: "🚶",
      name: "보행신호 자동연장",
      desc: "잔류 보행자 검지 시 보행 녹색 연장",
      status: live.pedExtension.enabled
        ? sig.extDirs.length
          ? `연장 중: ${sig.extDirs.map((x) => `${DIR_LABEL[x.dir]}쪽 +${x.sec}초`).join(", ")}`
          : `연장 ${k.pedExtCount}회`
        : "꺼짐",
    },
    { key: "smart" as const, icon: "🚦", name: "스마트교차로", desc: "대기행렬 기반 녹색시간 조정", status: live.smart.enabled ? `녹색시간 조정 ${k.smartAdjustCount}회` : "꺼짐" },
    { key: "aiCrosswalk" as const, icon: "📷", name: "AI 횡단보도", desc: "도류화 우회전 차량·보행자 검지 경고", status: live.aiCrosswalk.enabled ? `경고 ${k.aiWarnCount}회` : "꺼짐" },
  ];
  return (
    <Glass
      title="시스템"
      className={className}
      right={
        <button onClick={onDetail} className="text-[10px] text-sky-300 hover:underline">
          세부 설정
        </button>
      }
    >
      <ul className="flex flex-col gap-1">
        {rows.map((r) => {
          const on = d[r.key].enabled;
          return (
            <li key={r.key} className="flex items-center gap-2 rounded-md bg-white/5 px-2 py-1.5">
              <span className="text-lg" aria-hidden>
                {r.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 text-[12px] font-medium text-zinc-100">
                  {r.name}
                  <HelpTip text={GLOSSARY[r.name]} label={`${r.name} 설명`} />
                </div>
                <div className="truncate text-[10px] text-zinc-400">{live[r.key].enabled ? r.status : r.desc}</div>
              </div>
              <button
                role="switch"
                aria-checked={on}
                aria-label={`${r.name} 사용`}
                onClick={() => c.updateDraft((x) => void (x.its[r.key].enabled = !on))}
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-sky-500" : "bg-zinc-600"}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </li>
          );
        })}
      </ul>
      {(live.pedExtension.enabled || live.aiCrosswalk.enabled) && <DirCounts c={c} />}
      {live.aiCrosswalk.enabled && c.sim.net.boards.length > 0 && <BoardPreview c={c} />}
    </Glass>
  );
}

/** 3D 좌하단: 디지털 트윈 상태 */
export function StatusPill({ c }: { c: SimController }) {
  useController(c);
  const sim = c.sim;
  const state = c.state === "running" ? "실행 중" : c.state === "paused" ? "일시정지" : c.state === "finished" ? "완료" : "대기";
  return (
    <Glass className="flex items-center gap-3 px-3 py-1.5 text-[11px]">
      <span className="flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${c.state === "running" ? "animate-pulse bg-green-400" : "bg-zinc-500"}`} aria-hidden />
        {state}
      </span>
      <span className="text-zinc-400">
        차량 <b className="text-zinc-100">{sim.vehicles.length}</b>대
      </span>
      <span className="text-zinc-400">
        보행자 <b className="text-zinc-100">{sim.peds.length}</b>명
      </span>
      <span className="text-zinc-400">
        {WEATHER[c.applied.weather ?? "clear"].icon} {WEATHER[c.applied.weather ?? "clear"].label}
      </span>
      <span className="text-zinc-400">시나리오 #{c.applied.run.seed}</span>
      <span className="rounded bg-amber-500/20 px-1.5 text-amber-300">가상 데이터</span>
    </Glass>
  );
}

/** AI 횡단보도 전광판 미리보기: 교통섬 횡단보도를 하나씩 골라 차량용·보행자용 전광판을 나란히 표시 */
function BoardPreview({ c }: { c: SimController }) {
  const [pick, setPick] = useState(0);
  const net = c.sim.net;
  const groups = net.crosswalks
    .map((cw) => ({ cw, boards: net.boards.filter((b) => b.crosswalkId === cw.id) }))
    .filter((g) => g.boards.length > 0);
  if (!groups.length) return null;
  const g = groups[Math.min(pick, groups.length - 1)];
  const pedType = c.applied.its.aiCrosswalk.pedBoardType;
  return (
    <div className="mt-2 rounded-md bg-black/40 p-1.5">
      {groups.length > 1 && (
        <div className="mb-1.5 flex gap-1" role="tablist" aria-label="전광판 위치">
          {groups.map((x, i) => (
            <button
              key={x.cw.id}
              role="tab"
              aria-selected={x === g}
              onClick={() => setPick(i)}
              className={`flex-1 rounded px-1 py-0.5 text-[10px] ${x === g ? "bg-sky-700 text-white" : "bg-white/5 text-zinc-300 hover:bg-white/10"}`}
            >
              {DIR_LABEL[x.cw.arm]}쪽
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end justify-center gap-4">
        {g.boards.map((b) => {
          const st = c.sim.boards.get(b.id);
          if (!st) return null;
          const vehicle = b.facing === "vehicle";
          return (
            <div key={b.id} className="flex w-20 flex-col items-center gap-0.5">
              <span className="whitespace-nowrap text-[9px] text-zinc-400">{vehicle ? "차량용" : "보행자용"}</span>
              <LedBoard state={st} pedType={pedType} height={vehicle ? 112 : pedType === 1 ? 56 : 100} />
              <span className="whitespace-nowrap text-[9px] text-zinc-300">{BOARD_CASE_INFO[String(st.case)]?.level}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 방향별 현황: 보행신호 연장(지금 연장 중이면 하늘색) · AI 횡단보도 경고 횟수 */
function DirCounts({ c }: { c: SimController }) {
  const live = c.applied.its;
  const k = c.sim.kpi();
  const active = c.sim.pedExtActive();
  const slipDirs = new Set(c.sim.net.crosswalks.filter((x) => x.kind === "slip").map((x) => x.arm));
  return (
    <table className="mt-2 w-full table-fixed border-separate border-spacing-y-0.5 text-[10px]">
      <thead>
        <tr className="text-zinc-400">
          <th className="w-[38%] text-left font-normal">방향</th>
          {DIRS.map((d) => (
            <th key={d} className="font-normal">
              {DIR_LABEL[d]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {live.pedExtension.enabled && (
          <tr>
            <td className="text-zinc-300">보행신호 연장 (회)</td>
            {DIRS.map((d) => {
              const on = active.get(d);
              return (
                <td key={d} className="text-center">
                  <span
                    className={`inline-block min-w-7 rounded px-1 py-0.5 ${on ? "bg-cyan-400 font-semibold text-black" : "bg-white/5 text-zinc-200"}`}
                    title={on ? `${DIR_LABEL[d]}쪽 횡단보도 +${on}초 연장 중` : `${DIR_LABEL[d]}쪽 연장 ${live.pedExtension.extendSec[d]}초 설정`}
                  >
                    {on ? `+${on}초` : k.byDir[d].pedExtCount}
                  </span>
                </td>
              );
            })}
          </tr>
        )}
        {live.aiCrosswalk.enabled && (
          <tr>
            <td className="text-zinc-300">AI 경고 (회)</td>
            {DIRS.map((d) => (
              <td key={d} className="text-center">
                <span className={`inline-block min-w-7 rounded px-1 py-0.5 ${slipDirs.has(d) ? "bg-white/5 text-zinc-200" : "text-zinc-600"}`} title={slipDirs.has(d) ? undefined : "미설치 (도류화 차로 없음)"}>
                  {slipDirs.has(d) ? k.byDir[d].aiWarn.total : "-"}
                </span>
              </td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  );
}
