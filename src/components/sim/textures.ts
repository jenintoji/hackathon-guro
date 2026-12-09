"use client";

import * as THREE from "three";
import { Rng } from "@/sim/rng";

// 캔버스로 만드는 절차적 텍스처 + Poly Haven(CC0) 실사 PBR 재질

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

// ───────── 노면 ─────────

function noise(g: CanvasRenderingContext2D, W: number, H: number, seed: number, n: number, colors: string[], size: [number, number]) {
  const rng = new Rng(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(rng.next() * colors.length)];
    const s = rng.range(size[0], size[1]);
    g.fillRect(rng.next() * W, rng.next() * H, s, s);
  }
}

function repeatTex(t: THREE.Texture, metersPerTile: number) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metersPerTile, 1 / metersPerTile);
  return t;
}

/** 아스팔트 (한 장 = 8m, 지오메트리 UV가 미터 단위일 때): 골재 입자 + 옅은 얼룩 (균열 없음) */
export function asphaltTexture() {
  return canvasTex("asphalt", 512, 512, (g) => {
    g.fillStyle = "#5b5d60";
    g.fillRect(0, 0, 512, 512);
    noise(g, 512, 512, 3, 60000, ["#4c4e52", "#65676b", "#55575b", "#717377", "#46484c", "#7c7d80"], [0.8, 2]);
    const rng = new Rng(8);
    g.globalAlpha = 0.08;
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rng.next() < 0.6 ? "#2a2b2e" : "#86888b";
      g.beginPath();
      g.ellipse(rng.next() * 512, rng.next() * 512, rng.range(20, 90), rng.range(10, 40), rng.next() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  });
}

/** 잔디 (한 장 = 4m) */
export function grassTexture() {
  return canvasTex("grass", 256, 256, (g) => {
    g.fillStyle = "#5f7f3d";
    g.fillRect(0, 0, 256, 256);
    noise(g, 256, 256, 31, 14000, ["#55743a", "#6a8b45", "#4d6a33", "#7a964f", "#8a9a5a"], [1, 2.5]);
  });
}

/** 나뭇잎 덩어리 (잎 사이 그늘 포함) */
export function leafTexture() {
  return canvasTex("leaf", 256, 256, (g) => {
    g.fillStyle = "#3f5f2a";
    g.fillRect(0, 0, 256, 256);
    const rng = new Rng(44);
    const cols = ["#2f4a1f", "#4c7032", "#5c843a", "#6f9946", "#3a5726", "#83a853"];
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = cols[Math.floor(rng.next() * cols.length)];
      g.beginPath();
      g.ellipse(rng.next() * 256, rng.next() * 256, rng.range(2, 5), rng.range(1, 2.5), rng.next() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** 노면 표시 마모 (흰 도료가 군데군데 벗겨짐) */
export function wornPaintTexture() {
  return canvasTex("worn", 128, 128, (g) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 128, 128);
    noise(g, 128, 128, 51, 1800, ["#b9b9b9", "#d7d7d7", "#9a9a9a"], [1, 3]);
  });
}

/** 나무껍질 */
export function barkTexture() {
  return canvasTex("bark", 64, 128, (g) => {
    g.fillStyle = "#5a4636";
    g.fillRect(0, 0, 64, 128);
    const rng = new Rng(61);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = rng.next() < 0.5 ? "#3f3025" : "#6e5a48";
      g.fillRect(rng.next() * 64, rng.next() * 128, rng.range(1, 3), rng.range(10, 40));
    }
  });
}

/** 보도블록 (한 장 = 4m) */
export function paverTexture() {
  return canvasTex("paver", 256, 256, (g) => {
    g.fillStyle = "#b9b4aa";
    g.fillRect(0, 0, 256, 256);
    const rng = new Rng(5);
    const bw = 32;
    const bh = 16;
    for (let r = 0; r < 256 / bh; r++)
      for (let c = -1; c < 256 / bw + 1; c++) {
        const x = c * bw + (r % 2 ? bw / 2 : 0);
        const v = rng.range(-12, 10);
        g.fillStyle = `rgb(${196 + v},${190 + v},${180 + v})`;
        g.fillRect(x + 1, r * bh + 1, bw - 2, bh - 2);
      }
    noise(g, 256, 256, 6, 2500, ["rgba(0,0,0,0.06)", "rgba(255,255,255,0.08)"], [1, 2]);
  });
}

export function repeatedAsphalt() {
  return repeatTex(asphaltTexture(), 8);
}
export function repeatedGrass() {
  return repeatTex(grassTexture(), 4);
}
export function repeatedPaver() {
  return repeatTex(paverTexture(), 4);
}

// ───────── 실사 PBR 재질 (Poly Haven, CC0) ─────────
// public/assets/polyhaven/{id}_{diff|rough|nor_gl}_1k.jpg 를 불러온다.
// 파일을 못 불러오면 색상 맵만 절차적 텍스처로 대체한다.

export interface PbrSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture | null;
  normalMap: THREE.Texture | null;
}
const pbrCache = new Map<string, PbrSet>();
const loader = typeof window !== "undefined" ? new THREE.TextureLoader() : null;

function loadTex(url: string, srgb: boolean, metersPerTile: number, fallback?: () => THREE.Texture) {
  const t = new THREE.Texture();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metersPerTile, 1 / metersPerTile);
  t.anisotropy = 8;
  loader?.load(
    url,
    (img) => {
      t.image = img.image;
      t.needsUpdate = true;
    },
    undefined,
    () => {
      if (fallback) {
        t.image = fallback().image;
        t.needsUpdate = true;
      }
    },
  );
  return t;
}

function pbr(id: string, metersPerTile: number, fallback: () => THREE.Texture): PbrSet {
  const key = `${id}@${metersPerTile}`;
  const hit = pbrCache.get(key);
  if (hit) return hit;
  const base = `/assets/polyhaven/${id}`;
  const set = {
    map: loadTex(`${base}_diff_1k.jpg`, true, metersPerTile, fallback),
    roughnessMap: loadTex(`${base}_rough_1k.jpg`, false, metersPerTile),
    normalMap: loadTex(`${base}_nor_gl_1k.jpg`, false, metersPerTile),
  };
  pbrCache.set(key, set);
  return set;
}

/** 실사 아스팔트 (한 장 = 4m, 균열 없는 깨끗한 포장면) */
export const asphaltPbr = () => pbr("clean_asphalt", 4, asphaltTexture);
/** 실사 보도블록 (한 장 = 2.4m) */
export const paverPbr = () => pbr("concrete_pavers_02", 2.4, paverTexture);

/** 주변광 HDRI (Poly Haven "Museumplein", CC0) */
export const ENV_HDRI = "/assets/polyhaven/museumplein_1k.hdr";

// ───────── 주간 건물 외벽 ─────────

export type FacadeKind = "office" | "glass" | "resi";

/**
 * 외벽 한 장 = 가로 약 13m · 세로 48m (15층).
 * map(색) + roughness(유리는 매끈해서 하늘·건물이 비치고, 벽은 거칠게) 한 쌍을 같은 배치로 그린다.
 */
export function facadeMaps(kind: FacadeKind, variant = 0) {
  const W = 256;
  const H = 768;
  const rows = 15;
  const ch = H / rows;
  type Draw = (g: CanvasRenderingContext2D, rough: boolean) => void;
  const draw: Draw = (g, rough) => {
    const rng = new Rng(17 + variant * 7 + kind.length);
    const R = (v: number) => `rgb(0,${Math.round(v * 255)},0)`; // roughness는 G 채널
    if (kind === "glass") {
      const tint = [
        ["#3c4f60", "#26343f"],
        ["#3d5455", "#24393a"],
        ["#4a5361", "#2c3440"],
      ][variant % 3];
      const cols = 8;
      const cw = W / cols;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const v = rng.range(-0.06, 0.06);
          if (rough) g.fillStyle = R(0.04 + Math.abs(v) * 0.4);
          else {
            const grd = g.createLinearGradient(0, r * ch, 0, (r + 1) * ch);
            grd.addColorStop(0, tint[0]);
            grd.addColorStop(1, tint[1]);
            g.fillStyle = grd;
          }
          g.fillRect(c * cw, r * ch, cw, ch);
          if (!rough && rng.next() < 0.25) {
            // 내부 블라인드·조명 일부
            g.fillStyle = "rgba(220,220,210,0.18)";
            g.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch * rng.range(0.15, 0.5));
          }
        }
      g.fillStyle = rough ? R(0.45) : "#59626b";
      for (let c = 0; c <= cols; c++) g.fillRect(c * cw - 1.5, 0, 3, H);
      for (let r = 0; r <= rows; r++) g.fillRect(0, r * ch - 3, W, 5);
      return;
    }
    const walls = kind === "office" ? ["#c4beb2", "#aeb3b6", "#cfc6b6"] : ["#ebe6da", "#e2dbcd", "#eee7dc"];
    g.fillStyle = rough ? R(0.88) : walls[variant % walls.length];
    g.fillRect(0, 0, W, H);
    if (!rough) {
      noise(g, W, H, 20 + variant, 9000, ["rgba(0,0,0,0.05)", "rgba(255,255,255,0.05)", "rgba(80,70,60,0.05)"], [1, 3]);
      // 빗물 얼룩
      g.globalAlpha = 0.06;
      for (let i = 0; i < 40; i++) {
        g.fillStyle = "#3a3630";
        g.fillRect(rng.next() * W, rng.next() * H, rng.range(2, 6), rng.range(20, 80));
      }
      g.globalAlpha = 1;
    }
    const cols = kind === "resi" ? 4 : 6;
    const cw = W / cols;
    for (let r = 0; r < rows - 1; r++) {
      const y = r * ch;
      if (kind === "office") {
        const gy = y + ch * 0.22;
        const gh = ch * 0.55;
        if (rough) {
          g.fillStyle = R(0.06);
          g.fillRect(0, gy, W, gh);
        } else {
          const grd = g.createLinearGradient(0, gy, 0, gy + gh);
          grd.addColorStop(0, "#334552");
          grd.addColorStop(1, "#4e6170");
          g.fillStyle = grd;
          g.fillRect(0, gy, W, gh);
          for (let c = 0; c < cols; c++)
            if (rng.next() < 0.4) {
              g.fillStyle = "rgba(225,222,210,0.22)";
              g.fillRect(c * cw + 2, gy, cw - 4, gh * rng.range(0.2, 0.7));
            }
          g.fillStyle = "rgba(0,0,0,0.25)";
          g.fillRect(0, gy + gh, W, 2.5); // 창턱 그림자
        }
        g.fillStyle = rough ? R(0.35) : "#5c636b";
        for (let c = 0; c <= cols; c++) g.fillRect(c * cw - 1.5, gy, 3, gh);
      } else {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          if (rough) {
            g.fillStyle = R(0.06);
            g.fillRect(x + cw * 0.1, y + ch * 0.16, cw * 0.8, ch * 0.58);
          } else {
            g.fillStyle = rng.next() < 0.3 ? "#55687a" : "#3d4f60";
            g.fillRect(x + cw * 0.1, y + ch * 0.16, cw * 0.8, ch * 0.58);
            if (rng.next() < 0.35) {
              g.fillStyle = "rgba(240,236,225,0.35)"; // 커튼
              g.fillRect(x + cw * 0.1, y + ch * 0.16, cw * rng.range(0.15, 0.4), ch * 0.58);
            }
            g.fillStyle = "#f4f2ee";
            g.fillRect(x + cw * 0.5 - 1, y + ch * 0.16, 2, ch * 0.58); // 새시
            g.fillStyle = "rgba(0,0,0,0.18)";
            g.fillRect(x + cw * 0.06, y + ch * 0.74, cw * 0.88, 2);
          }
          // 발코니 난간 벽
          g.fillStyle = rough ? R(0.8) : "#d8d1c3";
          g.fillRect(x + cw * 0.06, y + ch * 0.6, cw * 0.88, ch * 0.22);
        }
      }
    }
    // 1층 상가 (유리 진열창 + 간판 띠)
    const y0 = H - ch;
    g.fillStyle = rough ? R(0.6) : "#30353c";
    g.fillRect(0, y0, W, ch);
    g.fillStyle = rough ? R(0.05) : "#516676";
    for (let c = 0; c < 4; c++) g.fillRect(c * (W / 4) + 4, y0 + ch * 0.3, W / 4 - 8, ch * 0.66);
    if (!rough) {
      const signs = ["#c23b2f", "#1f5aa6", "#2f7d4a", "#e0a526", "#ffffff"];
      g.fillStyle = signs[(variant + kind.length) % signs.length];
      g.fillRect(6, y0 + 3, W - 12, ch * 0.22);
    }
  };
  const map = canvasTex(`facade-${kind}-${variant}`, W, H, (g) => draw(g, false));
  const roughnessMap = canvasTex(`facade-r-${kind}-${variant}`, W, H, (g) => draw(g, true), false);
  return { map, roughnessMap };
}

// ───────── 옥외 광고판 (가상 문구) ─────────

const BILLBOARDS: { bg: [string, string]; text: string; sub: string; fg: string }[] = [
  { bg: ["#1d4ed8", "#0ea5e9"], text: "SMART CITY", sub: "미래 교통 체험관", fg: "#ffffff" },
  { bg: ["#0f766e", "#22c55e"], text: "보행자 우선", sub: "횡단보도 앞 일시정지", fg: "#ffffff" },
  { bg: ["#f59e0b", "#f97316"], text: "안전운전", sub: "보행자를 먼저 생각해요", fg: "#1a0d00" },
  { bg: ["#f8fafc", "#e2e8f0"], text: "AI TRAFFIC", sub: "똑똑한 교차로", fg: "#0f172a" },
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
    g.fillStyle = b.fg;
    g.textAlign = "center";
    g.font = "bold 40px sans-serif";
    g.fillText(b.text, 128, 82);
    g.font = "bold 18px sans-serif";
    g.fillText(b.sub, 128, 116);
  });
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

// ───────── 야간 ─────────

/** 야간 창문 불빛 (발광 맵): facadeMaps와 같은 창 배치, 일부 창만 켜짐 */
export function facadeEmissive(kind: FacadeKind, variant = 0) {
  const W = 256;
  const H = 768;
  const rows = 15;
  const ch = H / rows;
  return canvasTex(`facade-e-${kind}-${variant}`, W, H, (g) => {
    const rng = new Rng(91 + variant * 13 + kind.length);
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    const warm = ["#ffd8a0", "#ffe7c2", "#fff3dc", "#cfe0ff"];
    const lit = () => warm[Math.floor(rng.next() * warm.length)];
    const p = kind === "glass" ? 0.42 : kind === "office" ? 0.5 : 0.38;
    if (kind === "glass") {
      const cols = 8;
      const cw = W / cols;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
          if (rng.next() < p) {
            g.globalAlpha = rng.range(0.45, 0.9);
            g.fillStyle = lit();
            g.fillRect(c * cw + 2, r * ch + 3, cw - 4, ch - 6);
          }
    } else {
      const cols = kind === "resi" ? 4 : 6;
      const cw = W / cols;
      for (let r = 0; r < rows - 1; r++) {
        const y = r * ch;
        for (let c = 0; c < cols; c++) {
          if (rng.next() >= p) continue;
          g.globalAlpha = rng.range(0.5, 0.95);
          g.fillStyle = lit();
          if (kind === "office") g.fillRect(c * cw + 2, y + ch * 0.22, cw - 4, ch * 0.55);
          else g.fillRect(c * cw + cw * 0.1, y + ch * 0.16, cw * 0.8, ch * 0.44);
        }
      }
    }
    // 1층 상가 진열창 + 간판
    g.globalAlpha = 0.95;
    const y0 = H - ch;
    g.fillStyle = "#ffe2b0";
    for (let c = 0; c < 4; c++) g.fillRect(c * (W / 4) + 4, y0 + ch * 0.3, W / 4 - 8, ch * 0.66);
    g.fillStyle = ["#ff6b5a", "#5aa0ff", "#5ee08a", "#ffd25a", "#ffffff"][(variant + kind.length) % 5];
    g.fillRect(6, y0 + 3, W - 12, ch * 0.22);
    g.globalAlpha = 1;
  });
}

/** 바닥에 퍼지는 빛 (가로등 불빛·전조등): 가운데 밝고 가장자리로 사라지는 원형 */
export function glowTexture() {
  return canvasTex("glow", 128, 128, (g) => {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.35, "rgba(255,255,255,0.55)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  });
}
