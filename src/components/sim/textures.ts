"use client";

import * as THREE from "three";
import { Rng } from "@/sim/rng";
import type { BoardState } from "@/sim/types";
import { boardContent } from "./LedBoard";

// 캔버스로 만드는 절차적 텍스처 모음 (외부 이미지·실제 브랜드 없음)

const cache = new Map<string, THREE.Texture>();

function canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const hit = cache.get(key);
  if (hit) return hit as THREE.CanvasTexture;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

// ───────── 야경 건물 외벽 ─────────

export type FacadeKind = "office" | "glass" | "resi";

/** 창문 격자: map(창틀+창) / emissive(켜진 창만) 한 쌍 */
export function facadeTextures(kind: FacadeKind) {
  const W = 128;
  const H = 256;
  // 한 장 = 가로 약 13m · 세로 48m (15층). 창은 칸의 일부만 차지해 벽·층 구분이 보이게
  const cols = kind === "resi" ? 8 : kind === "glass" ? 12 : 10;
  const rows = 15;
  const rng = new Rng(kind === "office" ? 5 : kind === "glass" ? 9 : 13);
  const lit: { x: number; y: number; w: number; h: number; c: string }[] = [];
  const cw = W / cols;
  const ch = H / rows;
  const ww = kind === "glass" ? cw * 0.8 : cw * 0.55;
  const wh = kind === "glass" ? ch * 0.62 : ch * 0.5;
  const warm = ["#f2b45e", "#e8a24a", "#f7c77d", "#d98f3c"];
  const cool = ["#9fc3ec", "#b9d4f2", "#86acd8"];
  const pLit = kind === "resi" ? 0.38 : kind === "glass" ? 0.5 : 0.45;
  for (let r = 0; r < rows; r++) {
    // 층 단위로 조명 패턴이 비슷하게 (사무실 층 전체가 켜진 느낌)
    const floorBias = rng.next() < 0.25 ? 0.35 : rng.next() < 0.2 ? -0.3 : 0;
    for (let c = 0; c < cols; c++) {
      if (rng.next() > pLit + floorBias) continue;
      const pal = kind === "glass" ? (rng.next() < 0.6 ? cool : warm) : rng.next() < 0.8 ? warm : cool;
      lit.push({ x: c * cw + (cw - ww) / 2, y: r * ch + (ch - wh) / 2, w: ww, h: wh, c: pal[Math.floor(rng.next() * pal.length)] });
    }
  }
  const frame = kind === "glass" ? "#0d1826" : kind === "resi" ? "#1d1c21" : "#14171e";
  const pane = kind === "glass" ? "#162538" : "#191e28";
  const map = canvasTex(`facade-map-${kind}`, W, H, (g) => {
    g.fillStyle = frame;
    g.fillRect(0, 0, W, H);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        g.fillStyle = pane;
        g.fillRect(c * cw + (cw - ww) / 2, r * ch + (ch - wh) / 2, ww, wh);
      }
    for (const l of lit) {
      g.fillStyle = l.c;
      g.fillRect(l.x, l.y, l.w, l.h);
    }
  });
  const emissive = canvasTex(`facade-emi-${kind}`, W, H, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    for (const l of lit) {
      g.fillStyle = l.c;
      g.fillRect(l.x, l.y, l.w, l.h);
    }
  });
  for (const t of [map, emissive]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, emissive };
}

// ───────── 옥외 광고판 (가상 문구) ─────────

const BILLBOARDS: { bg: [string, string]; text: string; sub: string; fg: string }[] = [
  { bg: ["#ff2d95", "#7b2cff"], text: "SMART CITY", sub: "미래 교통 체험관", fg: "#ffffff" },
  { bg: ["#00c2ff", "#0047ff"], text: "AI TRAFFIC", sub: "똑똑한 교차로", fg: "#ffffff" },
  { bg: ["#ffb800", "#ff5e00"], text: "안전운전", sub: "보행자를 먼저 생각해요", fg: "#1a0d00" },
  { bg: ["#00e08a", "#007a6e"], text: "보행자 우선", sub: "횡단보도 앞 일시정지", fg: "#ffffff" },
  { bg: ["#a855f7", "#ec4899"], text: "NIGHT VIEW", sub: "도시의 밤", fg: "#ffffff" },
  { bg: ["#f43f5e", "#fb923c"], text: "MOBILITY", sub: "FUTURE  SHOW", fg: "#ffffff" },
];
export const BILLBOARD_COUNT = BILLBOARDS.length;

export function billboardTexture(i: number) {
  const b = BILLBOARDS[i % BILLBOARDS.length];
  return canvasTex(`bb-${i % BILLBOARDS.length}`, 256, 160, (g) => {
    const grd = g.createLinearGradient(0, 0, 256, 160);
    grd.addColorStop(0, b.bg[0]);
    grd.addColorStop(1, b.bg[1]);
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 160);
    g.globalAlpha = 0.18;
    g.fillStyle = "#fff";
    for (let k = 0; k < 5; k++) {
      g.beginPath();
      g.arc(40 + k * 50, 140 - k * 18, 30 + k * 8, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = b.fg;
    g.textAlign = "center";
    g.font = "bold 40px sans-serif";
    g.fillText(b.text, 128, 82);
    g.font = "bold 18px sans-serif";
    g.fillText(b.sub, 128, 116);
  });
}

// ───────── 하늘·빛 ─────────

export function skyTexture() {
  return canvasTex("sky", 4, 512, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 512);
    grd.addColorStop(0, "#03050f");
    grd.addColorStop(0.35, "#0b1230");
    grd.addColorStop(0.47, "#2a2552");
    grd.addColorStop(0.5, "#6a3a62");
    grd.addColorStop(0.53, "#241f45");
    grd.addColorStop(1, "#0b0c14");
    g.fillStyle = grd;
    g.fillRect(0, 0, 4, 512);
  });
}

/** 가로등 바닥 빛 웅덩이 (가산 혼합용 방사형) */
export function glowTexture() {
  return canvasTex(
    "glow",
    128,
    128,
    (g) => {
      const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.35, "rgba(255,255,255,0.45)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
    },
    false,
  );
}

// ───────── 보행 신호 그림 (서 있는 사람 / 걷는 사람) ─────────

export function pedFigureTexture(kind: "stop" | "walk") {
  return canvasTex(`ped-${kind}`, 96, 96, (g) => {
    g.fillStyle = "#050505";
    g.fillRect(0, 0, 96, 96);
    g.fillStyle = kind === "stop" ? "#ff3a2e" : "#26f07a";
    g.strokeStyle = g.fillStyle;
    g.lineCap = "round";
    g.beginPath();
    g.arc(48, 18, 9, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 11;
    g.beginPath();
    if (kind === "stop") {
      g.moveTo(48, 32);
      g.lineTo(48, 58); // 몸통
      g.moveTo(36, 36);
      g.lineTo(36, 56); // 팔
      g.moveTo(60, 36);
      g.lineTo(60, 56);
      g.moveTo(43, 58);
      g.lineTo(42, 86); // 다리
      g.moveTo(53, 58);
      g.lineTo(54, 86);
    } else {
      g.moveTo(50, 32);
      g.lineTo(46, 58);
      g.moveTo(49, 38);
      g.lineTo(34, 52); // 팔
      g.moveTo(49, 38);
      g.lineTo(64, 50);
      g.moveTo(46, 58);
      g.lineTo(32, 86); // 다리
      g.moveTo(46, 58);
      g.lineTo(62, 84);
    }
    g.stroke();
  });
}

// ───────── 규제 표지 (직진·우회전) ─────────

export function signTexture() {
  return canvasTex("sign-straight-right", 128, 128, (g) => {
    g.fillStyle = "#1d5fd1";
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#fff";
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = "#fff";
    g.lineWidth = 12;
    g.lineCap = "butt";
    g.beginPath();
    g.moveTo(52, 108);
    g.lineTo(52, 40);
    g.stroke();
    g.beginPath();
    g.moveTo(52, 18);
    g.lineTo(34, 42);
    g.lineTo(70, 42);
    g.fill();
    g.beginPath();
    g.moveTo(52, 80);
    g.quadraticCurveTo(52, 64, 78, 64);
    g.stroke();
    g.beginPath();
    g.moveTo(100, 64);
    g.lineTo(76, 46);
    g.lineTo(76, 82);
    g.fill();
  });
}

// ───────── AI 횡단보도 LED 전광판 표출 ─────────

const TONE_HEX = { red: "#ff3030", yellow: "#ffd21f", green: "#2bff7a", white: "#f4f4f5", off: "#3f3f46" } as const;
const ICON_TXT: Record<string, string> = { ped: "🚶", warn: "⚠", car: "🚗", ok: "👍", info: "ℹ", look: "⇆" };

export function ledTexture(state: BoardState) {
  const speed = state.case === 1 || state.case === 2 ? Math.round(state.speedKmh / 2) * 2 : 0;
  const key = `led-${state.facing}-${state.case}-${speed}`;
  const vehicle = state.facing === "vehicle";
  const W = vehicle ? 160 : 140;
  const H = vehicle ? 288 : 200;
  const content = boardContent({ ...state, speedKmh: speed });
  const t = canvasTex(key, W, H, (g) => {
    g.fillStyle = "#020202";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,0.06)";
    for (let y = 2; y < H; y += 5) for (let x = 2; x < W; x += 5) g.fillRect(x, y, 1.5, 1.5);
    const tone = TONE_HEX[content.tone];
    g.strokeStyle = tone;
    g.lineWidth = 6;
    g.strokeRect(5, 5, W - 10, H - 10);
    g.textAlign = "center";
    g.textBaseline = "middle";
    const items: { text: string; color: string; size: number }[] = [];
    if (content.icon) items.push({ text: ICON_TXT[content.icon], color: tone, size: vehicle ? 46 : 38 });
    for (const l of content.lines) items.push({ text: l.text, color: TONE_HEX[l.tone], size: l.big ? (vehicle ? 44 : 34) : vehicle ? 24 : 20 });
    const total = items.reduce((s, i) => s + i.size * 1.15, 0);
    let y = (H - total) / 2;
    for (const it of items) {
      g.fillStyle = it.color;
      g.font = `bold ${it.size}px sans-serif`;
      g.shadowColor = it.color;
      g.shadowBlur = 8;
      g.fillText(it.text, W / 2, y + (it.size * 1.15) / 2, W - 18);
      y += it.size * 1.15;
    }
  });
  return t;
}
