"use client";

import * as THREE from "three";
import { glowMat, nightOnly } from "./night";
import { glowTexture } from "./textures";
import { VEHICLE_SPECS } from "@/sim/config";
import { OUT_DIR } from "@/sim/geometry";
import type { Crosswalk, Pedestrian, VehicleType } from "@/sim/types";

// 실사형 절차 모델: 승용차(세단·SUV·해치백·택시)·시내버스·화물차 / 사람(팔다리 + 걷기 동작)
// 좌표: 그룹 원점 = 차량 앞 범퍼 중앙, 로컬 +x = 진행 방향, 차체는 -x 쪽으로 뻗음

// ───────── 공용 재질 ─────────

const glassMat = new THREE.MeshPhysicalMaterial({ color: "#1e2a35", metalness: 0.1, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6 });
const plateMat = new THREE.MeshStandardMaterial({ color: "#f4f5f2", roughness: 0.4 });
const chromeMat = new THREE.MeshStandardMaterial({ color: "#d6d9dc", metalness: 1, roughness: 0.18 });
const tireMat = new THREE.MeshStandardMaterial({ color: "#161617", roughness: 0.95 });
const rimMat = new THREE.MeshStandardMaterial({ color: "#a9adb2", metalness: 0.9, roughness: 0.28 });
const trimMat = new THREE.MeshStandardMaterial({ color: "#202326", roughness: 0.6 });
const headMat = glowMat(new THREE.MeshStandardMaterial({ color: "#f3f4f1", emissive: "#fffbe8", emissiveIntensity: 0.35, roughness: 0.2 }), 0.35, 4);
export const tailMat = glowMat(new THREE.MeshStandardMaterial({ color: "#7d0f12", emissive: "#a00000", emissiveIntensity: 0.4, roughness: 0.3 }), 0.25, 1.8);
/** 야간 전조등 불빛 (도로에 비치는 빛, 밤에만 보임) */
const beamMat = nightOnly(new THREE.MeshBasicMaterial({ color: "#fff1cf", transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
const beamGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function addBeam(g: THREE.Group, width: number) {
  if (!beamMat.map) beamMat.map = glowTexture();
  const m = new THREE.Mesh(beamGeo, beamMat);
  m.scale.set(13, 1, width * 2.4);
  m.position.set(6.5, 0.06, 0);
  m.userData.keep = true;
  m.renderOrder = 4;
  g.add(m);
}
export const brakeMat = new THREE.MeshStandardMaterial({ color: "#ff2a1a", emissive: "#ff1a0a", emissiveIntensity: 2.2, roughness: 0.3 });

// 국내 차량 색상 분포에 가깝게 (흰·회·검 위주)
const CAR_PAINT = ["#f2f3f4", "#f2f3f4", "#eceeef", "#b8bcc1", "#8d9298", "#2a2d31", "#16181b", "#1f3557", "#6e1d1f", "#5b6670"].map(
  (c) => carPaint(c),
);
// 자동차 도장: 금속 플레이크 + 클리어코트(주변 하늘·건물이 비침)
function carPaint(color: string, metalness = 0.55) {
  return new THREE.MeshPhysicalMaterial({ color, metalness, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.2 });
}
const TAXI_PAINT = carPaint("#f08a24", 0.3);
const BUS_PAINT = [carPaint("#2e6fd1", 0.3), carPaint("#3aa255", 0.3)]; // 간선(파랑)·지선(초록)
const whiteMat = carPaint("#eef0f2", 0.2);
const cargoMat = new THREE.MeshStandardMaterial({ color: "#d9dcdf", metalness: 0.4, roughness: 0.5 });
const cabMats = [carPaint("#1f4fa3", 0.4), whiteMat];

// ───────── 지오메트리 ─────────

type Pt = [number, number];

function extrude(pts: Pt[], width: number, bevel = 0.05) {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return extrudeShape(s, width, bevel);
}

/** 윗선은 매끄러운 곡선(스플라인), 아랫선은 직선인 차체 단면 */
function extrudeSmooth(top: Pt[], bottomY: number, width: number, bevel: number) {
  const s = new THREE.Shape();
  s.moveTo(top[0][0], bottomY);
  s.lineTo(top[0][0], top[0][1]);
  s.splineThru(top.slice(1).map(([x, y]) => new THREE.Vector2(x, y)));
  s.lineTo(top[top.length - 1][0], bottomY);
  s.closePath();
  return extrudeShape(s, width, bevel, 40);
}

function extrudeShape(s: THREE.Shape, width: number, bevel: number, curveSegments = 4) {
  const depth = Math.max(0.01, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 4, curveSegments });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

interface CarShape {
  clear: number;
  hoodH: number;
  belt: number;
  roof: number;
  hoodU: number;
  wsU: number;
  roofEndU: number;
  rearU: number;
}

const CAR_SHAPES: Record<"sedan" | "suv" | "hatch", CarShape> = {
  sedan: { clear: 0.3, hoodH: 0.8, belt: 0.98, roof: 1.43, hoodU: 0.3, wsU: 0.46, roofEndU: 0.73, rearU: 0.86 },
  suv: { clear: 0.38, hoodH: 0.98, belt: 1.14, roof: 1.74, hoodU: 0.24, wsU: 0.37, roofEndU: 0.9, rearU: 0.975 },
  hatch: { clear: 0.3, hoodH: 0.82, belt: 1.02, roof: 1.5, hoodU: 0.27, wsU: 0.43, roofEndU: 0.86, rearU: 0.955 },
};

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const wheelGeo = (r: number, w: number) => cached(`wheel-${r}-${w}`, () => new THREE.CylinderGeometry(r, r, w, 20).rotateX(Math.PI / 2));
const boxGeo = cached("box", () => new THREE.BoxGeometry(1, 1, 1));

function addBox(g: THREE.Group, mat: THREE.Material, size: [number, number, number], pos: [number, number, number], shadow = false) {
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(...size);
  m.position.set(...pos);
  m.castShadow = shadow;
  g.add(m);
  return m;
}

const archGeo = (r: number) => cached(`arch-${r}`, () => new THREE.TorusGeometry(r * 1.18, 0.05, 6, 16, Math.PI));
function addWheels(g: THREE.Group, xs: number[], halfTrack: number, r: number, w: number, arches = true) {
  for (const x of xs)
    for (const s of [-1, 1]) {
      if (arches) {
        // 휠 하우스(검은 펜더 라이닝)
        const arch = new THREE.Mesh(archGeo(r), trimMat);
        arch.position.set(x, r, s * (halfTrack + w / 2 + 0.02));
        g.add(arch);
      }
      const tire = new THREE.Mesh(wheelGeo(r, w), tireMat);
      tire.position.set(x, r, s * halfTrack);
      tire.castShadow = true;
      g.add(tire);
      const rim = new THREE.Mesh(wheelGeo(r * 0.6, w + 0.02), rimMat);
      rim.position.set(x, r, s * halfTrack);
      g.add(rim);
    }
}

function lights(g: THREE.Group, L: number, W: number, headY: number, tailY: number) {
  const tails: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    addBox(g, headMat, [0.08, 0.14, W * 0.22], [0.02, headY, s * W * 0.33]);
    tails.push(addBox(g, tailMat, [0.08, 0.16, W * 0.22], [-L - 0.02, tailY, s * W * 0.34]));
  }
  g.userData.tails = tails;
}

function makeCar(id: number) {
  const { length: L, width: W } = VEHICLE_SPECS.car;
  const variant = (["sedan", "sedan", "suv", "hatch", "suv"] as const)[id % 5];
  const taxi = id % 11 === 3;
  const sh = CAR_SHAPES[variant];
  const paint = taxi ? TAXI_PAINT : CAR_PAINT[(id * 7) % CAR_PAINT.length];
  const g = new THREE.Group();
  const X = (u: number) => -u * L;
  const lower = cached(`car-lower-${variant}`, () =>
    extrudeSmooth(
      [
        [X(0.005), sh.clear + 0.05],
        [X(-0.004), sh.hoodH - 0.22],
        [X(0.012), sh.hoodH - 0.05],
        [X(0.06), sh.hoodH + 0.02],
        [X(sh.hoodU * 0.6), sh.hoodH + (sh.belt - sh.hoodH) * 0.55],
        [X(sh.hoodU), sh.belt],
        [X((sh.hoodU + sh.rearU) / 2), sh.belt + 0.02],
        [X(sh.rearU), sh.belt],
        [X(0.975), sh.belt - 0.05],
        [X(1.004), sh.belt - 0.22],
        [X(0.995), sh.clear + 0.05],
      ],
      sh.clear,
      W,
      0.14,
    ),
  );
  const glass = cached(`car-glass-${variant}`, () =>
    extrudeSmooth(
      [
        [X(sh.hoodU + 0.01), sh.belt - 0.02],
        [X(sh.hoodU + (sh.wsU - sh.hoodU) * 0.55), sh.belt + (sh.roof - sh.belt) * 0.7],
        [X(sh.wsU + 0.02), sh.roof - 0.02],
        [X((sh.wsU + sh.roofEndU) / 2), sh.roof + 0.01],
        [X(sh.roofEndU - 0.02), sh.roof - 0.02],
        [X(sh.roofEndU + (sh.rearU - sh.roofEndU) * 0.5), sh.belt + (sh.roof - sh.belt) * 0.6],
        [X(sh.rearU - 0.01), sh.belt - 0.02],
      ],
      sh.belt - 0.02,
      W * 0.88,
      0.09,
    ),
  );
  const roof = cached(`car-roof-${variant}`, () =>
    extrudeSmooth(
      [
        [X(sh.wsU + 0.03), sh.roof - 0.03],
        [X(sh.wsU + 0.05), sh.roof + 0.025],
        [X((sh.wsU + sh.roofEndU) / 2), sh.roof + 0.045],
        [X(sh.roofEndU - 0.04), sh.roof + 0.025],
        [X(sh.roofEndU - 0.02), sh.roof - 0.03],
      ],
      sh.roof - 0.03,
      W * 0.86,
      0.07,
    ),
  );
  const body = new THREE.Mesh(lower, paint);
  body.castShadow = true;
  g.add(body);
  const gl = new THREE.Mesh(glass, glassMat);
  gl.castShadow = true;
  g.add(gl);
  g.add(new THREE.Mesh(roof, paint));
  // 범퍼 하단·사이드 스커트
  addBox(g, trimMat, [L * 0.98, 0.12, W + 0.02], [-L / 2, sh.clear + 0.05, 0]);
  // 사이드미러
  for (const s of [-1, 1]) addBox(g, paint, [0.12, 0.1, 0.18], [X(sh.hoodU + 0.02), sh.belt + 0.05, s * (W / 2 + 0.06)]);
  // 그릴·번호판·B필러·크롬 몰딩
  addBox(g, trimMat, [0.05, 0.2, W * 0.52], [0.03, sh.hoodH - 0.27, 0]);
  addBox(g, chromeMat, [0.055, 0.025, W * 0.52], [0.035, sh.hoodH - 0.16, 0]);
  addBox(g, plateMat, [0.02, 0.11, 0.52], [0.06, sh.clear + 0.2, 0]);
  addBox(g, plateMat, [0.02, 0.15, 0.34], [-L - 0.06, sh.belt - 0.38, 0]);
  addBox(g, paint, [0.09, sh.roof - sh.belt - 0.04, W * 0.875], [X((sh.wsU + sh.roofEndU) / 2), (sh.belt + sh.roof) / 2, 0]);
  addBox(g, chromeMat, [L * (sh.rearU - sh.hoodU) * 0.92, 0.025, W * 0.885], [X((sh.hoodU + sh.rearU) / 2), sh.belt + 0.01, 0]);
  if (taxi) addBox(g, whiteMat, [0.45, 0.16, 0.22], [X((sh.wsU + sh.roofEndU) / 2), sh.roof + 0.1, 0]);
  addWheels(g, [X(0.18), X(0.8)], W / 2 - 0.14, 0.33, 0.23);
  lights(g, L, W, sh.hoodH - 0.1, sh.belt - 0.12);
  return g;
}

function roundedRect(L: number, H: number, y0: number, r: number): Pt[] {
  const pts: Pt[] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + (i / 4) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  corner(-r, y0 + r, -Math.PI / 2); // 앞 아래
  corner(-r, y0 + H - r, 0); // 앞 위
  corner(-L + r, y0 + H - r, Math.PI / 2); // 뒤 위
  corner(-L + r, y0 + r, Math.PI); // 뒤 아래
  return pts;
}

function makeBus(id: number) {
  const { length: L, width: W } = VEHICLE_SPECS.bus;
  const paint = BUS_PAINT[id % BUS_PAINT.length];
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    cached("bus-body", () => extrude(roundedRect(L, 2.9, 0.35, 0.35), W, 0.08)),
    paint,
  );
  body.castShadow = true;
  g.add(body);
  // 하단 흰색 띠, 측면 창 띠, 앞 유리, 행선지 표시기
  addBox(g, whiteMat, [L - 0.4, 0.5, W + 0.02], [-L / 2, 0.75, 0]);
  addBox(g, glassMat, [L - 1.6, 1.15, W + 0.03], [-L / 2 - 0.5, 2.15, 0]);
  addBox(g, glassMat, [0.06, 1.5, W - 0.25], [0.04, 2.0, 0]);
  addBox(g, new THREE.MeshStandardMaterial({ color: "#1a1a1a", emissive: "#ff9a1f", emissiveIntensity: 0.6 }), [0.06, 0.3, W - 0.6], [0.05, 3.0, 0]);
  addBox(g, trimMat, [0.8, 0.25, 1.4], [-L * 0.5, 3.35, 0]); // 냉방기
  addWheels(g, [-2.3, -L + 2.6], W / 2 - 0.25, 0.5, 0.35);
  lights(g, L, W, 0.85, 1.0);
  return g;
}

function makeTruck(id: number) {
  const { length: L, width: W } = VEHICLE_SPECS.truck;
  const g = new THREE.Group();
  const cabL = 2.2;
  const cabMat = cabMats[id % cabMats.length];
  const cab = new THREE.Mesh(
    cached("truck-cab", () =>
      extrude(
        [
          [0, 0.6],
          [0, 2.2],
          [-0.35, 2.9],
          [-cabL, 2.95],
          [-cabL, 0.6],
        ],
        W,
        0.08,
      ),
    ),
    cabMat,
  );
  cab.castShadow = true;
  g.add(cab);
  addBox(g, glassMat, [0.05, 0.75, W - 0.3], [-0.12, 2.35, 0]).rotation.z = 0.45;
  addBox(g, glassMat, [0.9, 0.6, W + 0.02], [-0.95, 2.4, 0]);
  addBox(g, trimMat, [L - 0.3, 0.35, W - 0.5], [-L / 2, 0.7, 0]); // 섀시
  addBox(g, cargoMat, [L - cabL - 0.3, 2.7, W], [-cabL - 0.15 - (L - cabL - 0.3) / 2, 2.25, 0], true);
  addWheels(g, [-1.2, -L + 2.0, -L + 3.1], W / 2 - 0.22, 0.48, 0.32);
  lights(g, L, W, 0.9, 1.0);
  return g;
}

export function makeVehicle(type: VehicleType, id: number) {
  const g = type === "car" ? makeCar(id) : type === "bus" ? makeBus(id) : makeTruck(id);
  addBeam(g, type === "car" ? 1.8 : 2.5);
  return g;
}

// ───────── 사람 ─────────
// 관절 구조: 골반 → 허벅지 → 정강이 → 신발 / 몸통 → 위팔 → 아래팔 → 손 / 목 → 머리 → 머리카락
// 로컬 +z 방향을 바라봄. 키 약 1.6~1.85m

const std = (c: string, roughness = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness });
const SKIN = ["#e9c2a0", "#dcae88", "#c99a74", "#f0cfb2"];
const HAIR = ["#16120f", "#231a14", "#3b2a1e", "#5a4330"];
const GRAY_HAIR = "#b9b6b1";
const TOPS = ["#2c3e5c", "#ecebe6", "#1c1c1e", "#7c2f33", "#56704f", "#b99a68", "#5d626b", "#c55f43", "#35637f", "#d9cbb5", "#8a8f99", "#3f3a35"];
const COATS = ["#2a2a2c", "#5b4a3a", "#7d7468", "#23324a", "#a08a6c"];
const BOTTOMS = ["#1f232b", "#36404f", "#151515", "#4d463e", "#2b3a55", "#6d6a63", "#c8c2b6"];
const SHOES = ["#141414", "#efefef", "#4a3a2c", "#2b2b2b"];
const BAGS = ["#1d1d1d", "#6b4b33", "#34455e"];

const g4 = (r: number, h: number) => new THREE.CapsuleGeometry(r, h, 4, 10);
const thighGeo = cached("p-thigh", () => g4(0.072, 0.34).translate(0, -0.22, 0));
const shinGeo = cached("p-shin", () => g4(0.056, 0.34).translate(0, -0.21, 0));
const upperArmGeo = cached("p-uarm", () => g4(0.048, 0.22).translate(0, -0.15, 0));
const foreArmGeo = cached("p-farm", () => g4(0.04, 0.2).translate(0, -0.13, 0));
const handGeo = cached("p-hand", () => new THREE.SphereGeometry(0.045, 10, 8).scale(0.8, 1.2, 0.6).translate(0, -0.3, 0));
const shoeGeo = cached("p-shoe", () => {
  const g = new THREE.CapsuleGeometry(0.048, 0.16, 4, 8);
  g.rotateX(Math.PI / 2);
  g.scale(1.1, 0.75, 1);
  g.translate(0, -0.45, 0.05);
  return g;
});
/** 몸통: 회전체 단면(골반→허리→가슴→어깨) */
const torsoGeo = cached("p-torso", () => {
  const prof = [
    [0.0, 0.0],
    [0.15, 0.0],
    [0.165, 0.08],
    [0.14, 0.24],
    [0.16, 0.38],
    [0.175, 0.47],
    [0.12, 0.55],
    [0.05, 0.58],
    [0.0, 0.58],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 18);
  g.scale(1.15, 1, 0.68);
  return g;
});
/** 코트·원피스 자락 */
const coatGeo = cached("p-coat", () => {
  const prof = [
    [0.0, -0.42],
    [0.2, -0.42],
    [0.17, 0.0],
    [0.165, 0.08],
    [0.0, 0.08],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(prof, 18).scale(1.1, 1, 0.75);
});
const neckGeo = cached("p-neck", () => new THREE.CylinderGeometry(0.045, 0.05, 0.09, 10));
const headGeo = cached("p-head", () => new THREE.SphereGeometry(0.1, 18, 14).scale(0.9, 1.15, 1));
const hairShortGeo = cached("p-hair-s", () => new THREE.SphereGeometry(0.106, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.92, 1.15, 1.04));
const hairLongGeo = cached("p-hair-l", () => new THREE.CapsuleGeometry(0.085, 0.16, 4, 10).scale(1.05, 1, 0.6));
const bagGeo = cached("p-bag", () => new THREE.BoxGeometry(0.28, 0.34, 0.13));
const ringGeo = cached("p-ring", () => new THREE.RingGeometry(0.45, 0.62, 28).rotateX(-Math.PI / 2));
const ringMat = new THREE.MeshBasicMaterial({ color: "#ef4444", transparent: true, opacity: 0.85, depthWrite: false });

interface Joints {
  hipL: THREE.Group;
  hipR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  shL: THREE.Group;
  shR: THREE.Group;
  elL: THREE.Group;
  elR: THREE.Group;
  body: THREE.Group;
}

interface PedMotion {
  j: Joints;
  ring: THREE.Mesh;
  mats: THREE.MeshStandardMaterial[];
  cw: Crosswalk;
  dirSign: 1 | -1;
  slow: boolean;
  phase: number;
  pos: THREE.Vector2; // 화면상 위치
  offset: THREE.Vector2; // 엔진 위치까지 남은 보정(도착 연출)
  fade: number; // 0~1
  leave: { pts: THREE.Vector2[]; i: number; dir: THREE.Vector2; t: number } | null;
}

function seg(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  pivot.add(m);
  parent.add(pivot);
  return pivot;
}

const v2 = (x: number, y: number) => new THREE.Vector2(x, y);
const endOf = (cw: Crosswalk, sign: 1 | -1) => (sign === 1 ? cw.b : cw.a);
const startOf = (cw: Crosswalk, sign: 1 | -1) => (sign === 1 ? cw.a : cw.b);
/** 횡단을 마친 뒤 보도를 따라 교차로에서 멀어지는 방향 */
function awayAlong(cw: Crosswalk, end: { x: number; y: number }) {
  if (cw.kind === "main") return v2(OUT_DIR[cw.arm].x, OUT_DIR[cw.arm].y);
  return v2(end.x, end.y).normalize();
}
const isIslandEnd = (cw: Crosswalk, sign: 1 | -1) => cw.kind === "slip" && sign === 1; // 교통섬 쪽 끝

export function makePed(p: Pedestrian) {
  const id = p.id;
  const h = (n: number) => ((id * 2654435761) >>> n) % 997; // 결정적 해시
  const mats: THREE.MeshStandardMaterial[] = [];
  const m = (c: string, r?: number) => {
    const x = std(c, r);
    mats.push(x);
    return x;
  };
  const skin = m(SKIN[h(1) % SKIN.length], 0.7);
  const top = m(TOPS[h(3) % TOPS.length]);
  const bottomColor = BOTTOMS[h(5) % BOTTOMS.length];
  const bottom = m(bottomColor, 0.9);
  const shoe = m(SHOES[h(7) % SHOES.length], 0.6);
  const hair = m(p.slow ? GRAY_HAIR : HAIR[h(9) % HAIR.length], 0.75);
  const coat = h(11) % 4 === 0;
  const longHair = h(13) % 3 === 0;
  const bag = h(15) % 3;

  const g = new THREE.Group();
  const body = new THREE.Group();
  const scale = p.slow ? 0.94 : 0.95 + (h(17) % 12) / 100;
  body.scale.setScalar(scale);
  g.add(body);

  // 다리 (골반 높이 0.9)
  const legs = [-1, 1].map((sx) => {
    const hip = seg(body, thighGeo, bottom, sx * 0.085, 0.9);
    const knee = seg(hip, shinGeo, bottom, 0, -0.44);
    const s = new THREE.Mesh(shoeGeo, shoe);
    s.castShadow = true;
    knee.add(s);
    return { hip, knee };
  });
  // 몸통
  const torso = new THREE.Mesh(torsoGeo, top);
  torso.position.y = 0.86;
  torso.castShadow = true;
  body.add(torso);
  if (coat) {
    const c = new THREE.Mesh(coatGeo, m(COATS[h(19) % COATS.length]));
    c.position.y = 0.98;
    c.castShadow = true;
    body.add(c);
  }
  // 팔 (어깨 높이 1.38)
  const armMat = coat ? (mats[mats.length - 1] as THREE.MeshStandardMaterial) : top;
  const arms = [-1, 1].map((sx) => {
    const sh = seg(body, upperArmGeo, armMat, sx * 0.205, 1.38);
    sh.rotation.z = sx * 0.07;
    const el = seg(sh, foreArmGeo, h(21) % 2 ? skin : armMat, 0, -0.29);
    el.add(new THREE.Mesh(handGeo, skin));
    return { sh, el };
  });
  // 목·머리
  const neck = new THREE.Mesh(neckGeo, skin);
  neck.position.y = 1.48;
  body.add(neck);
  const head = new THREE.Mesh(headGeo, skin);
  head.position.set(0, 1.6, 0.01);
  head.castShadow = true;
  body.add(head);
  const hs = new THREE.Mesh(hairShortGeo, hair);
  hs.position.set(0, 1.615, -0.008);
  hs.rotation.x = -0.3;
  body.add(hs);
  if (longHair && !p.slow) {
    const hl = new THREE.Mesh(hairLongGeo, hair);
    hl.position.set(0, 1.5, -0.07);
    hl.castShadow = true;
    body.add(hl);
  }
  if (bag === 0) {
    const b = new THREE.Mesh(bagGeo, m(BAGS[h(23) % BAGS.length], 0.6));
    b.position.set(0, 1.18, -0.17);
    b.castShadow = true;
    body.add(b); // 백팩
  } else if (bag === 1) {
    const b = new THREE.Mesh(bagGeo, m(BAGS[h(23) % BAGS.length], 0.5));
    b.scale.set(0.9, 0.75, 0.9);
    b.position.set(0.25, 0.92, 0);
    b.castShadow = true;
    body.add(b); // 숄더백
  }
  if (p.slow) body.rotation.x = 0.1; // 노약자: 약간 숙인 자세

  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.03;
  ring.visible = false;
  g.add(ring);

  // 도착 연출: 대기 위치에서 몇 m 떨어진 보도에서 걸어 들어옴 (교통섬에서 출발하면 제자리 등장)
  const start = startOf(p.crosswalk, p.dirSign);
  const offset = v2(0, 0);
  if (!(p.crosswalk.kind === "slip" && p.dirSign === -1) && p.state !== "crossing") {
    const end = endOf(p.crosswalk, p.dirSign);
    const out = v2(start.x - end.x, start.y - end.y).normalize();
    const along = awayAlong(p.crosswalk, start);
    offset.copy(out.multiplyScalar(1.2).add(along.multiplyScalar(7)));
  }
  const motion: PedMotion = {
    j: { hipL: legs[0].hip, hipR: legs[1].hip, kneeL: legs[0].knee, kneeR: legs[1].knee, shL: arms[0].sh, shR: arms[1].sh, elL: arms[0].el, elR: arms[1].el, body },
    ring,
    mats,
    cw: p.crosswalk,
    dirSign: p.dirSign,
    slow: p.slow,
    phase: (id % 10) / 3,
    pos: v2(p.pos.x + offset.x, p.pos.y + offset.y),
    offset,
    fade: 0,
    leave: null,
  };
  g.userData.motion = motion;
  g.position.set(motion.pos.x, 0.16, motion.pos.y);
  applyFade(motion);
  return g;
}

function applyFade(mo: PedMotion) {
  const f = Math.max(0, Math.min(1, mo.fade));
  // 해시 알파(디더링): 투명 정렬 문제 없이 서서히 나타나고 사라짐
  for (const m of mo.mats) {
    const t = f < 0.999;
    if (m.alphaHash !== t) {
      m.alphaHash = t;
      m.needsUpdate = true;
    }
    m.opacity = f;
  }
}

function moveTo(g: THREE.Group, mo: PedMotion, x: number, y: number, dt: number, onRoad: boolean) {
  const dx = x - mo.pos.x;
  const dy = y - mo.pos.y;
  const moved = Math.hypot(dx, dy);
  if (moved > 0.002 && moved < 3) g.rotation.y = Math.atan2(dx, dy);
  mo.pos.set(x, y);
  g.position.set(x, onRoad ? 0.02 : 0.16, y);
  const speed = dt > 0 ? moved / dt : 0;
  const walking = speed > 0.25 && moved < 3;
  if (moved < 3) mo.phase += moved * (mo.slow ? 4.4 : 3.6);
  const amp = walking ? (mo.slow ? 0.32 : 0.48) : 0;
  const s = Math.sin(mo.phase);
  const { j } = mo;
  j.hipL.rotation.x = s * amp;
  j.hipR.rotation.x = -s * amp;
  // 무릎은 다리가 뒤로 갈 때 굽힘
  j.kneeL.rotation.x = -Math.max(0, -s) * amp * 1.4;
  j.kneeR.rotation.x = -Math.max(0, s) * amp * 1.4;
  j.shL.rotation.x = -s * amp * 0.75;
  j.shR.rotation.x = s * amp * 0.75;
  j.elL.rotation.x = j.elR.rotation.x = walking ? -0.35 : -0.08;
  j.body.position.y = walking ? Math.abs(Math.cos(mo.phase)) * 0.025 : 0;
}

/** 엔진에 있는 보행자: 엔진 위치(+도착 보정)를 따라감 */
export function updatePed(g: THREE.Group, p: Pedestrian, dt: number) {
  const mo = g.userData.motion as PedMotion;
  const len = mo.offset.length();
  const rate = (p.state === "crossing" ? 5 : 1.4) * dt;
  if (len <= rate) mo.offset.set(0, 0);
  else mo.offset.multiplyScalar((len - rate) / len);
  mo.fade = Math.min(1, mo.fade + dt / 0.8);
  applyFade(mo);
  moveTo(g, mo, p.pos.x + mo.offset.x, p.pos.y + mo.offset.y, dt, p.state === "crossing");
  mo.ring.visible = p.stranded;
}

/** 엔진에서 사라진 보행자(횡단 완료): 보도로 올라선 뒤 교차로에서 멀어지며 서서히 사라짐. 다 사라지면 false */
export function leavePed(g: THREE.Group, dt: number): boolean {
  const mo = g.userData.motion as PedMotion;
  if (!mo.leave) {
    const end = endOf(mo.cw, mo.dirSign);
    const st = startOf(mo.cw, mo.dirSign);
    const cross = v2(end.x - st.x, end.y - st.y).normalize();
    const curb = mo.pos.clone().add(cross.clone().multiplyScalar(1.3));
    const pts = [curb];
    let dir = cross;
    if (!isIslandEnd(mo.cw, mo.dirSign)) {
      dir = awayAlong(mo.cw, end);
      pts.push(curb.clone().add(dir.clone().multiplyScalar(14)));
    }
    mo.leave = { pts, i: 0, dir, t: 0 };
    mo.ring.visible = false;
  }
  const lv = mo.leave;
  lv.t += dt;
  const speed = (mo.slow ? 0.85 : 1.3) * dt;
  let x = mo.pos.x;
  let y = mo.pos.y;
  if (lv.i < lv.pts.length) {
    const tgt = lv.pts[lv.i];
    const d = Math.hypot(tgt.x - x, tgt.y - y);
    if (d <= speed) {
      x = tgt.x;
      y = tgt.y;
      lv.i++;
    } else {
      x += ((tgt.x - x) / d) * speed;
      y += ((tgt.y - y) / d) * speed;
    }
  } else if (!isIslandEnd(mo.cw, mo.dirSign)) {
    x += lv.dir.x * speed;
    y += lv.dir.y * speed;
  }
  // 경로를 다 걸었거나(보도) 교통섬에 도착해 잠시 선 뒤 서서히 사라짐
  const fading = lv.i >= lv.pts.length && (!isIslandEnd(mo.cw, mo.dirSign) || lv.t > 4);
  if (fading) mo.fade -= dt / 1.5;
  applyFade(mo);
  if (dt > 0) moveTo(g, mo, x, y, dt, false);
  return mo.fade > 0;
}

export function disposePed(g: THREE.Group) {
  const mo = g.userData.motion as PedMotion | undefined;
  mo?.mats.forEach((m) => m.dispose());
}
