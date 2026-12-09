"use client";

import { useEffect, useRef } from "react";
import type { BoardState } from "@/sim/types";

// AI 횡단보도 전광판 표출 화면: data/최종본 GIF 원본 프레임을 그대로 사용
// (public/boards/*.png = GIF 프레임을 가로로 이어 붙인 시트)
//  차량용 CASE 1~6 / 보행자용 TYPE 1(정사각형)·TYPE 2(세로형) CASE 1~4

export type PedBoardType = 1 | 2;

interface Sheet {
  w: number;
  h: number;
  frames: number;
  durations: number[];
}

const SHEETS: Record<string, Sheet> = {
  "case-01-1": { w: 256, h: 320, frames: 4, durations: [1000, 1000, 1000, 1000] },
  "case-02-1": { w: 256, h: 320, frames: 2, durations: [1000, 1000] },
  "case-03-1": { w: 256, h: 512, frames: 4, durations: [1000, 1000, 1000, 1000] },
  "case-04-1": { w: 256, h: 512, frames: 2, durations: [1000, 1000] },
  "case-05-1": { w: 256, h: 512, frames: 4, durations: [1000, 1000, 1000, 1000] },
  "case-06": { w: 256, h: 512, frames: 6, durations: [200, 200, 200, 200, 200, 5000] },
  "case-07-1": { w: 128, h: 128, frames: 2, durations: [1000, 1000] },
  "case-07-2": { w: 128, h: 128, frames: 2, durations: [1000, 1000] },
  "case-08-1": { w: 128, h: 256, frames: 2, durations: [1000, 1000] },
  "case-08-2": { w: 128, h: 256, frames: 4, durations: [1000, 1000, 1000, 1000] },
};

const VEHICLE_SHEET: Record<number, string> = { 1: "case-01-1", 2: "case-02-1", 3: "case-03-1", 4: "case-04-1", 5: "case-05-1", 6: "case-06" };

/** 표출 내용 설명 (시나리오 문서 기준) */
export const BOARD_CASE_INFO: Record<string, { label: string; level: string }> = {
  "1": { label: "CASE 1 과속 + 보행자 있음", level: "최고 위험" },
  "2": { label: "CASE 2 과속 + 보행자 없음", level: "과속 경고" },
  "3": { label: "CASE 3 정속 + 보행자 있음", level: "보행자 주의" },
  "4": { label: "CASE 4 정속 + 보행자 없음", level: "안전 상태" },
  "5": { label: "CASE 5 보행자 있음 + 차량 없음", level: "보행자 안내" },
  "6": { label: "CASE 6 차량·보행자 없음", level: "시설 안내" },
  VEH_APPROACH: { label: "차량 접근중", level: "경고" },
  LOOK: { label: "평상시 (주변 확인)", level: "안내" },
  OFF: { label: "미작동", level: "시스템 꺼짐" },
};

/** 캔버스 픽셀 크기와 실제 설치 크기 [m] (차량용 750×1400mm, 보행자용 400×400 / 400×720mm) */
export function boardSize(facing: BoardState["facing"], pedType: PedBoardType) {
  if (facing === "vehicle") return { px: [256, 512] as const, m: [0.75, 1.4] as const };
  return pedType === 1 ? { px: [128, 128] as const, m: [0.4, 0.4] as const } : { px: [128, 256] as const, m: [0.4, 0.72] as const };
}

function sheetName(state: BoardState, pedType: PedBoardType): string | null {
  if (state.case === "OFF") return null;
  if (state.facing === "vehicle") return typeof state.case === "number" ? VEHICLE_SHEET[state.case] : null;
  const t = pedType === 1 ? "07" : "08";
  return state.case === "VEH_APPROACH" ? `case-${t}-1` : `case-${t}-2`;
}

const images = new Map<string, HTMLImageElement>();
function sheetImage(name: string) {
  let img = images.get(name);
  if (!img) {
    img = new Image();
    img.src = `/boards/${name}.png`;
    images.set(name, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** 모든 시트 미리 불러오기 */
export function preloadBoards() {
  for (const k of Object.keys(SHEETS)) sheetImage(k);
}

function frameAt(s: Sheet, ms: number) {
  const total = s.durations.reduce((a, b) => a + b, 0);
  let t = ms % total;
  for (let i = 0; i < s.frames; i++) {
    if (t < s.durations[i]) return i;
    t -= s.durations[i];
  }
  return 0;
}

/**
 * 전광판 한 장면을 그린다. 바뀐 게 없으면 다시 그리지 않도록 서명 문자열을 돌려준다.
 * 이전 서명(prev)과 같으면 그리지 않고 그대로 반환.
 */
export function drawBoard(g: CanvasRenderingContext2D, state: BoardState, pedType: PedBoardType, ms: number, prev = ""): string {
  const { px } = boardSize(state.facing, pedType);
  const [W, H] = px;
  const name = sheetName(state, pedType);
  const img = name ? sheetImage(name) : null;
  const speed = state.case === 1 || state.case === 2 ? Math.round(state.speedKmh) : 0;
  const frame = name ? frameAt(SHEETS[name], ms) : 0;
  const sig = `${name}|${img ? 1 : 0}|${frame}|${speed}|${W}x${H}`;
  if (sig === prev) return sig;
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  if (!name) {
    // 꺼진 화면: 어두운 LED 도트
    g.fillStyle = "#151515";
    for (let y = 3; y < H; y += 6) for (let x = 3; x < W; x += 6) g.fillRect(x, y, 2, 2);
    return sig;
  }
  const s = SHEETS[name];
  if (img) g.drawImage(img, frame * s.w, 0, s.w, s.h, 0, 0, s.w, s.h);
  if (state.facing === "vehicle" && s.h < H) {
    // CASE 1·2: 하단 속도 표시부 (접근 차량 속도, 빨강)
    const top = s.h;
    const ph = H - top;
    g.strokeStyle = "#e01010";
    g.lineWidth = 2;
    roundRect(g, 2, top + 3, W - 4, ph - 6, 10);
    g.stroke();
    g.fillStyle = "#ff1a1a";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 128px 'Pretendard', 'Malgun Gothic', sans-serif";
    g.fillText(String(speed), W / 2 - 10, top + ph / 2 + 4, W - 70);
    g.font = "bold 22px 'Malgun Gothic', sans-serif";
    g.textAlign = "right";
    g.fillText("km/h", W - 12, top + ph - 26);
  }
  return sig;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** 화면(2D UI)용 전광판: 원본 프레임 애니메이션 그대로 재생 */
export function LedBoard({ state, pedType, height = 96 }: { state: BoardState; pedType: PedBoardType; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { px } = boardSize(state.facing, pedType);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext("2d")!;
    let sig = "";
    let raf = 0;
    const loop = () => {
      sig = drawBoard(g, state, pedType, performance.now(), sig);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [state, pedType]);
  const info = BOARD_CASE_INFO[String(state.case)];
  return (
    <canvas
      ref={ref}
      width={px[0]}
      height={px[1]}
      role="img"
      aria-label={`${state.facing === "vehicle" ? "차량용" : "보행자용"} 전광판: ${info?.label ?? ""}`}
      title={info ? `${info.label} · ${info.level}` : undefined}
      className="rounded-sm bg-black ring-1 ring-zinc-700"
      style={{ height, width: (height * px[0]) / px[1] }}
    />
  );
}
