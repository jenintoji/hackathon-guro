"use client";

import { DIRS, DIR_LABEL, type Dir, type SignalColor } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { LedBoard } from "./LedBoard";
import { LineChart } from "./LineChart";
import { fmt, fmtTime } from "./ui";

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

const COLOR_TXT: Record<SignalColor, string> = { G: "초록", Y: "노랑", R: "빨강" };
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
          <div key={d} className="flex flex-col items-center gap-0.5" title={`${DIR_LABEL[d]}쪽 진입: 직진 ${COLOR_TXT[s.T]}, 좌회전 ${COLOR_TXT[s.L]}`}>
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
        <div className="text-[10px] text-zinc-400">남은 시간</div>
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
  const stage = info.stage === "G" ? "초록불" : info.stage === "Y" ? "노란불" : "모두 빨간불";
  return (
    <Glass title="신호 운영 현황" className="w-[370px]" right={c.applied.its.smart.enabled ? <span className="text-[10px] text-sky-300">스마트 제어 중</span> : <span className="text-[10px] text-zinc-500">고정 신호</span>}>
      <div className="grid grid-cols-[0.8fr_1.1fr_1.1fr] gap-1.5">
        <Stat label="신호 한 바퀴" value={`${cycle}초`} />
        <Stat label="지금 신호" value={STEP_NAME[info.phaseId]} sub={`${stage} ${fmt(info.remain, 0)}초`} />
        <Stat label="다음 신호" value={STEP_NAME[next.id]} />
      </div>
      {(info.extending || info.greenEnd !== info.baseGreen) && info.stage === "G" && (
        <div className="mt-1.5 rounded bg-emerald-950/60 px-2 py-1 text-[11px] text-emerald-300">
          {info.extending ? `보행자가 남아 초록불을 ${info.extTotal}초 늘렸어요` : `스마트교차로가 초록불을 ${fmt(info.baseGreen, 0)}→${fmt(info.greenEnd, 0)}초로 조정했어요`}
        </div>
      )}
      <div className="mt-1.5">
        <LineChart title="방향별 줄 선 차량" unit="대" height={78} xLabel={(x) => fmtTime(x)} series={DIRS.map((d) => ({ name: `${DIR_LABEL[d]}쪽`, values: xy(d) }))} />
      </div>
    </Glass>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md bg-white/5 px-2 py-1">
      <div className="text-[10px] text-zinc-400">{label}</div>
      <div className="truncate text-[13px] font-semibold text-zinc-50">{value}</div>
      {sub && <div className="text-[10px] text-zinc-400">{sub}</div>}
    </div>
  );
}

/** 상단 좌측: ITS 시스템 켜기/끄기 */
export function ITSCard({ c, onDetail }: { c: SimController; onDetail: () => void }) {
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
      desc: "남은 보행자가 있으면 초록불 연장",
      status: live.pedExtension.enabled ? (sig.extending ? `지금 연장 중 (+${sig.extTotal}초)` : `연장 ${k.pedExtCount}회`) : "꺼짐",
    },
    { key: "smart" as const, icon: "🚦", name: "스마트교차로", desc: "밀린 방향에 초록불 더 주기", status: live.smart.enabled ? `자동 조정 ${k.smartAdjustCount}회` : "꺼짐" },
    { key: "aiCrosswalk" as const, icon: "📷", name: "AI 횡단보도", desc: "우회전 차·보행자 감지 후 경고", status: live.aiCrosswalk.enabled ? `경고 ${k.aiWarnCount}회` : "꺼짐" },
  ];
  return (
    <Glass
      title="ITS 시스템"
      className="w-[300px]"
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
                <div className="text-[12px] font-medium text-zinc-100">{r.name}</div>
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
      {live.aiCrosswalk.enabled && c.sim.net.boards.length > 0 && (
        <div className="mt-2 flex items-end justify-around gap-2 rounded-md bg-black/40 p-1.5">
          {c.sim.net.boards.map((b) => {
            const st = c.sim.boards.get(b.id);
            return st ? (
              <div key={b.id} className="flex flex-col items-center gap-0.5">
                <span className="text-[9px] text-zinc-400">{b.facing === "vehicle" ? "운전자용 전광판" : "보행자용 전광판"}</span>
                <LedBoard state={st} size="sm" />
              </div>
            ) : null;
          })}
        </div>
      )}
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
      <span className="text-zinc-400">시나리오 #{c.applied.run.seed}</span>
      <span className="rounded bg-amber-500/20 px-1.5 text-amber-300">가상 데이터</span>
    </Glass>
  );
}
