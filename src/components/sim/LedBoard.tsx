"use client";

import type { BoardState } from "@/sim/types";

// 참고자료(data/차량용, data/보행자용) 전광판 표출 시나리오 기반
// 색상 등급: 빨강=위험/과속, 노랑=주의/보행자, 초록=안전, 흰색=정보

type Tone = "red" | "yellow" | "green" | "white" | "off";

const TONE: Record<Tone, { border: string; text: string; glow: string }> = {
  red: { border: "border-red-500", text: "text-red-500", glow: "shadow-[0_0_12px_rgba(239,68,68,0.6)]" },
  yellow: { border: "border-yellow-400", text: "text-yellow-400", glow: "shadow-[0_0_12px_rgba(250,204,21,0.5)]" },
  green: { border: "border-green-500", text: "text-green-400", glow: "shadow-[0_0_12px_rgba(34,197,94,0.5)]" },
  white: { border: "border-zinc-400", text: "text-zinc-100", glow: "" },
  off: { border: "border-zinc-700", text: "text-zinc-600", glow: "" },
};

export interface BoardContent {
  caseLabel: string;
  level: string;
  tone: Tone;
  lines: { text: string; tone: Tone; big?: boolean }[];
  icon?: "ped" | "warn" | "car" | "ok" | "info" | "look";
}

export function boardContent(b: BoardState): BoardContent {
  const speed = Math.round(b.speedKmh);
  if (b.case === "OFF") return { caseLabel: "미작동", level: "ITS 비활성", tone: "off", lines: [{ text: "AI 횡단보도 OFF", tone: "off" }] };
  if (b.facing === "ped") {
    return b.case === "VEH_APPROACH"
      ? { caseLabel: "보행자 CASE 1", level: "경고", tone: "red", icon: "car", lines: [{ text: "차량 접근중", tone: "red", big: true }] }
      : { caseLabel: "보행자 CASE 2", level: "안내", tone: "yellow", icon: "look", lines: [{ text: "좌우", tone: "yellow", big: true }, { text: "확인", tone: "white", big: true }] };
  }
  switch (b.case) {
    case 1:
      return { caseLabel: "CASE 1", level: "최고 위험", tone: "red", icon: "ped", lines: [{ text: "보행자 횡단중", tone: "red" }, { text: "과속 위험", tone: "red" }, { text: String(speed), tone: "red", big: true }] };
    case 2:
      return { caseLabel: "CASE 2", level: "과속 경고", tone: "red", icon: "warn", lines: [{ text: "과속 위험", tone: "white" }, { text: "감속", tone: "yellow" }, { text: String(speed), tone: "red", big: true }] };
    case 3:
      return { caseLabel: "CASE 3", level: "보행자 주의", tone: "yellow", icon: "ped", lines: [{ text: "보행자 횡단중", tone: "yellow" }, { text: "일시정지", tone: "yellow", big: true }] };
    case 4:
      return { caseLabel: "CASE 4", level: "안전 상태", tone: "green", icon: "ok", lines: [{ text: "안전운전", tone: "green", big: true }, { text: "감사합니다", tone: "white" }] };
    case 5:
      return { caseLabel: "CASE 5", level: "보행자 안내", tone: "yellow", icon: "ped", lines: [{ text: "보행자", tone: "yellow", big: true }, { text: "횡단중", tone: "yellow", big: true }] };
    default:
      return { caseLabel: "CASE 6", level: "시설 안내", tone: "green", icon: "info", lines: [{ text: "교통안전", tone: "white" }, { text: "함께 지켜요", tone: "green" }] };
  }
}

const ICON: Record<NonNullable<BoardContent["icon"]>, string> = {
  ped: "🚶",
  warn: "⚠",
  car: "🚗",
  ok: "👍",
  info: "ℹ",
  look: "⇆",
};

/** LED 도트 스타일 전광판 */
export function LedBoard({ state, size = "md" }: { state: BoardState; size?: "sm" | "md" }) {
  const c = boardContent(state);
  const t = TONE[c.tone];
  const small = size === "sm";
  return (
    <div
      className={`flex flex-col items-center justify-center gap-0.5 rounded-md border-2 bg-black font-bold ${t.border} ${t.glow} ${small ? "min-w-[88px] px-1.5 py-1.5" : "w-36 px-2 py-3"}`}
      style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)", backgroundSize: "4px 4px" }}
      role="img"
      aria-label={`${c.caseLabel} ${c.level}: ${c.lines.map((l) => l.text).join(" ")}`}
    >
      {c.icon && <span className={`${small ? "text-base" : "text-2xl"} leading-none ${TONE[c.tone].text}`}>{ICON[c.icon]}</span>}
      {c.lines.map((l, i) => (
        <span
          key={i}
          className={`${TONE[l.tone].text} whitespace-nowrap leading-tight tracking-wider ${l.big ? (small ? "text-base" : "text-2xl") : small ? "text-[10px]" : "text-sm"}`}
          style={{ fontFamily: "ui-monospace, monospace", textShadow: "0 0 6px currentColor" }}
        >
          {l.text}
        </span>
      ))}
    </div>
  );
}

export function BoardLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-zinc-400">
      <span>
        <span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />
        빨강: 위험/과속
      </span>
      <span>
        <span className="mr-1 inline-block h-2 w-2 rounded-full bg-yellow-400" />
        노랑: 주의/보행자
      </span>
      <span>
        <span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500" />
        초록: 안전
      </span>
      <span>
        <span className="mr-1 inline-block h-2 w-2 rounded-full bg-zinc-100" />
        흰색: 정보
      </span>
    </div>
  );
}
