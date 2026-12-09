"use client";

import { Environment, Html, Lightformer, Line, OrbitControls, Sky, Stars } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { VEHICLE_SPECS } from "@/sim/config";
import { CROSSWALK_WIDTH, OUT_DIR, IN_DIR, rightOf, dist, pointAt } from "@/sim/geometry";
import { DIR_LABEL, DIRS, type Dir, type Network, type SimEvent, type Turn, type Vec2 } from "@/sim/types";
import { brakeMat, disposePed, leavePed, makePed, makeVehicle, tailMat, updatePed } from "./agents3d";
import { City } from "./City";
import { type SimController, useController } from "./controller";
import { SERIES_COLORS } from "./LineChart";
import { setNight } from "./night";
import { AICrosswalkEquipment, CrosswalkFurniture, PedSignals, SignalPoles } from "./Structures";
import { asphaltPbr, ENV_HDRI, repeatedGrass, wornPaintTexture, type PbrSet } from "./textures";

export interface ViewOptions {
  showPaths: boolean;
  showZones: boolean;
  showQueue: boolean;
  showRisk: boolean;
  /** 그림자 (저사양 PC에서는 끄기) */
  shadows: boolean;
  /** 사실적 효과: 주변 차폐(접촉 그늘)·필름 톤·가장자리 어둡게 (저사양 PC에서는 끄기) */
  realistic: boolean;
  /** AI 인식 표시: 차량·보행자 감지 박스와 연결선 (관제 화면 느낌) */
  aiHud: boolean;
  /** AI 감지 박스를 표시할 대상 (차종별·보행자) */
  hudTypes: HudTypes;
  /** 야간 모드: 어두운 하늘·가로등·창문 불빛·전조등 */
  night: boolean;
  /** 특정 진입 방향·회전 차량만 강조 (나머지는 반투명). null = 전체 */
  focusDir: Dir | null;
  focusTurn: Turn | null;
}

export type HudTarget = "car" | "bus" | "truck" | "ped";
export type HudTypes = Record<HudTarget, boolean>;
/** 감지 박스 색 (대상별로 구분) */
export const HUD_COLOR: Record<HudTarget, string> = { car: "#4ade80", bus: "#facc15", truck: "#fb923c", ped: "#22d3ee" };

export type Selection = { kind: "vehicle"; id: number } | { kind: "ped"; id: number } | { kind: "signal"; dir: Dir } | null;

export interface CameraApi {
  preset: (name: "default" | "top" | Dir | "slip" | "driver" | "ai") => void;
}

const Y = 0.02;
const toV3 = (p: Vec2, y = Y) => new THREE.Vector3(p.x, y, p.y);

function shapeFrom(pts: Vec2[]) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p.x, -p.y) : s.moveTo(p.x, -p.y)));
  s.closePath();
  return s;
}

function Flat({ pts, color, y = Y, opacity = 1, pbr }: { pts: Vec2[]; color: string; y?: number; opacity?: number; pbr?: PbrSet }) {
  const geo = useMemo(() => new THREE.ShapeGeometry(shapeFrom(pts)), [pts]);
  return (
    <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} receiveShadow>
      <meshStandardMaterial color={color} map={pbr?.map ?? null} roughnessMap={pbr?.roughnessMap ?? null} normalMap={pbr?.normalMap ?? null} roughness={pbr ? 1 : 0.92} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** 선분을 얇은 사각형으로 */
function Strip({ a, b, width, color, y = Y + 0.01 }: { a: Vec2; b: Vec2; width: number; color: string; y?: number }) {
  const len = dist(a, b);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  return (
    <mesh position={[(a.x + b.x) / 2, y, (a.y + b.y) / 2]} rotation={[-Math.PI / 2, 0, -ang]}>
      <planeGeometry args={[len, width]} />
      <meshStandardMaterial color={color} map={wornPaintTexture()} roughness={0.75} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

function RoadNetwork({ net }: { net: Network }) {
  const marks = useMemo(() => {
    const out: { a: Vec2; b: Vec2; w: number; c: string }[] = [];
    for (const m of net.marks) {
      if (m.kind === "dashed") {
        const L = dist(m.a, m.b);
        const ux = (m.b.x - m.a.x) / L;
        const uy = (m.b.y - m.a.y) / L;
        for (let s = 0; s < L - 3; s += 8) out.push({ a: { x: m.a.x + ux * s, y: m.a.y + uy * s }, b: { x: m.a.x + ux * (s + 3), y: m.a.y + uy * (s + 3) }, w: 0.15, c: "#e5e5e5" });
      } else if (m.kind === "center") out.push({ a: m.a, b: m.b, w: 0.3, c: "#f2b705" });
      else if (m.kind === "stop") out.push({ a: m.a, b: m.b, w: 0.45, c: "#ffffff" });
      else out.push({ a: m.a, b: m.b, w: 0.15, c: "#ffffff" });
    }
    return out;
  }, [net]);

  const stripes = useMemo(() => {
    const out: { a: Vec2; b: Vec2; w: number }[] = [];
    for (const cw of net.crosswalks) {
      const L = dist(cw.a, cw.b);
      const ux = (cw.b.x - cw.a.x) / L;
      const uy = (cw.b.y - cw.a.y) / L;
      const nx = -uy;
      const ny = ux;
      const w = cw.width;
      for (let s = 0.4; s < L - 0.3; s += 1.0) {
        const cx = cw.a.x + ux * s;
        const cy = cw.a.y + uy * s;
        out.push({ a: { x: cx - (nx * w) / 2, y: cy - (ny * w) / 2 }, b: { x: cx + (nx * w) / 2, y: cy + (ny * w) / 2 }, w: 0.5 });
      }
    }
    return out;
  }, [net]);

  const asphalt = useMemo(() => asphaltPbr(), []);
  const grass = useMemo<PbrSet>(() => { const map = repeatedGrass(); return { map, roughnessMap: null, normalMap: null }; }, []);
  return (
    <group>
      {net.polygons.map((p, i) => (
        <Flat
          key={i}
          pts={p.pts}
          color={p.kind === "median" ? "#bdbab2" : "#ffffff"}
          pbr={p.kind === "island" ? grass : p.kind === "median" ? undefined : asphalt}
          y={p.kind === "island" ? 0.16 : p.kind === "median" ? 0.14 : p.kind === "intersection" ? 0.015 : 0.01}
        />
      ))}
      {marks.map((m, i) => (
        <Strip key={i} a={m.a} b={m.b} width={m.w} color={m.c} />
      ))}
      {stripes.map((s, i) => (
        <Strip key={`s${i}`} a={s.a} b={s.b} width={s.w} color="#f5f5f5" y={Y + 0.015} />
      ))}
      <LaneArrows net={net} />
      <SlipMarkings net={net} />
    </group>
  );
}

/** 노면 방향 화살표: 차로마다 진행 가능 방향(좌회전·직진·우회전과 조합)을 도색 */
function arrowShapes(turns: Turn[], base: Vec2, f: Vec2) {
  const r = rightOf(f);
  const P = (lx: number, ly: number): Vec2 => ({ x: base.x + r.x * lx + f.x * ly, y: base.y + r.y * lx + f.y * ly });
  const poly = (pts: [number, number][]) => shapeFrom(pts.map(([a, b]) => P(a, b)));
  const hasT = turns.includes("T");
  const top = hasT ? 3.6 : 3.0;
  const out = [poly([[-0.15, 0], [0.15, 0], [0.15, top], [-0.15, top]])];
  if (hasT) out.push(poly([[-0.55, 3.5], [0.55, 3.5], [0, 5.2]]));
  for (const t of turns) {
    if (t === "T") continue;
    const sg = t === "R" ? 1 : -1;
    const y = hasT ? 1.8 : 2.7;
    out.push(poly([[0, y], [sg * 1.0, y], [sg * 1.0, y + 0.3], [0, y + 0.3]]));
    out.push(poly([[sg * 0.95, y - 0.4], [sg * 0.95, y + 0.7], [sg * 1.75, y + 0.15]]));
  }
  return out;
}
const arrowMat = new THREE.MeshStandardMaterial({ color: "#f1f1ec", roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });

/**
 * 우회전 도류화 차로 노면표시: 양측 차로 경계 실선, 우회전 화살표(차로와 일직선),
 * 횡단보도 예고(◇) 표시
 */
function SlipMarkings({ net }: { net: Network }) {
  const geo = useMemo(() => {
    const shapes: THREE.Shape[] = [];
    const half = net.laneWidth / 2 - 0.2;
    const hv = (a: number): Vec2 => ({ x: Math.cos(a), y: Math.sin(a) });
    for (const p of net.paths) {
      if (!p.channelized) continue;
      // 경계 실선 (분기~합류 회전 구간)
      for (const side of [-1, 1]) {
        for (let s = p.turnStartS; s < p.turnEndS - 0.05; s += 0.8) {
          const s2 = Math.min(p.turnEndS, s + 0.85);
          const a = pointAt(p, s);
          const b = pointAt(p, s2);
          const na = rightOf(hv(a.heading));
          const nb = rightOf(hv(b.heading));
          const q = (pt: Vec2, n: Vec2, o: number): Vec2 => ({ x: pt.x + n.x * (side * half + o), y: pt.y + n.y * (side * half + o) });
          shapes.push(shapeFrom([q(a.pos, na, -0.075), q(a.pos, na, 0.075), q(b.pos, nb, 0.075), q(b.pos, nb, -0.075)]));
        }
      }
      // 우회전 화살표: 분기 테이퍼가 끝나 도류화 차로가 진입로와 평행해지는 구간에 진입 방향과 일직선으로 배치
      const a0 = pointAt(p, p.turnStartS).pos;
      const back = OUT_DIR[p.from];
      shapes.push(...arrowShapes(["R"], { x: a0.x + back.x * 5.8, y: a0.y + back.y * 5.8 }, IN_DIR[p.from]));
      const cross = p.crossings.find((c) => c.s > p.turnStartS - 2 && c.s < p.turnEndS + 2);
      if (cross) {
        // 횡단보도 예고 (◇)
        const dm = pointAt(p, Math.max(p.turnStartS - 3, cross.s - CROSSWALK_WIDTH / 2 - 7.5));
        const f = hv(dm.heading);
        const r = rightOf(f);
        const D = (lx: number, ly: number): Vec2 => ({ x: dm.pos.x + r.x * lx + f.x * ly, y: dm.pos.y + r.y * lx + f.y * ly });
        const outer = shapeFrom([D(0, 0), D(1.0, 2.25), D(0, 4.5), D(-1.0, 2.25)]);
        const hole = new THREE.Path();
        [D(0, 0.5), D(-0.75, 2.25), D(0, 4.0), D(0.75, 2.25)].forEach((v, i) => (i ? hole.lineTo(v.x, -v.y) : hole.moveTo(v.x, -v.y)));
        hole.closePath();
        outer.holes.push(hole);
        shapes.push(outer);
      }
    }
    return new THREE.ShapeGeometry(shapes);
  }, [net]);
  return <mesh geometry={geo} material={arrowMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, Y + 0.012, 0]} receiveShadow />;
}
function LaneArrows({ net }: { net: Network }) {
  const geo = useMemo(() => {
    const shapes: THREE.Shape[] = [];
    for (const d of DIRS)
      for (const lane of net.inLanes[d]) {
        const stop = lane.center[1];
        // 우회전 도류화가 있으면 우회전은 도류화 차로로 분리 → 본선 바깥 차로는 직진만 표시
        const turns = net.slipOuter[d] ? lane.turns.filter((t) => t !== "R") : lane.turns;
        if (!turns.length) continue;
        for (const back of [13, 45]) shapes.push(...arrowShapes(turns, { x: stop.x + OUT_DIR[d].x * back, y: stop.y + OUT_DIR[d].y * back }, IN_DIR[d]));
      }
    return new THREE.ShapeGeometry(shapes);
  }, [net]);
  return <mesh geometry={geo} material={arrowMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, Y + 0.012, 0]} receiveShadow />;
}

// ───────── 차량 / 보행자 (명령형 풀) ─────────

// ───────── AI 인식 표시 (감지 박스·연결선) ─────────
const HUD_H = { car: 1.65, bus: 3.5, truck: 3.4 } as const;
const hudLineMat = (c: string) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
const hudVehMats = { car: hudLineMat(HUD_COLOR.car), bus: hudLineMat(HUD_COLOR.bus), truck: hudLineMat(HUD_COLOR.truck) };
const hudPedMat = hudLineMat(HUD_COLOR.ped);
const hudFillMats = Object.fromEntries((["car", "bus", "truck"] as const).map((t) => [t, new THREE.MeshBasicMaterial({ color: HUD_COLOR[t], transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false })])) as Record<"car" | "bus" | "truck", THREE.MeshBasicMaterial>;
const hudGeoCache = new Map<string, THREE.BufferGeometry>();
function hudBox(key: string, w: number, h: number, d: number) {
  let g = hudGeoCache.get(key);
  if (!g) {
    g = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
    hudGeoCache.set(key, g);
  }
  return g;
}
const hudFillGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function addVehicleHud(g: THREE.Group, type: "car" | "bus" | "truck") {
  const { length: L, width: W } = VEHICLE_SPECS[type];
  const h = HUD_H[type];
  const hud = new THREE.Group();
  const box = new THREE.LineSegments(hudBox(`v-${type}`, L + 0.3, h, W + 0.3), hudVehMats[type]);
  box.position.set(-L / 2, h / 2 + 0.02, 0);
  box.renderOrder = 10;
  const fill = new THREE.Mesh(hudFillGeo, hudFillMats[type]);
  fill.scale.set(L + 0.3, 1, W + 0.3);
  fill.position.set(-L / 2, 0.08, 0);
  fill.userData.keep = true;
  hud.add(box, fill);
  g.add(hud);
  g.userData.hud = hud;
}
function addPedHud(g: THREE.Group) {
  const box = new THREE.LineSegments(hudBox("p", 0.8, 1.95, 0.8), hudPedMat);
  box.position.y = 0.98;
  box.renderOrder = 10;
  g.add(box);
  g.userData.hud = box;
}

/** 가까운 차량끼리 잇는 얇은 선 (관제 네트워크 느낌) */
const MAX_LINKS = 900;
function HudLinks({ c, types }: { c: SimController; types: HudTypes }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_LINKS * 6), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  const mat = useMemo(() => new THREE.LineBasicMaterial({ color: "#d1fae5", transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }), []);
  const ref = useRef<THREE.LineSegments>(null);
  useFrame(() => {
    const lg = ref.current?.geometry;
    if (!lg) return;
    const vs = c.sim.vehicles.filter((v) => types[v.type]);
    const arr = (lg.attributes.position as THREE.BufferAttribute).array as Float32Array;
    let n = 0;
    for (let i = 0; i < vs.length && n < MAX_LINKS; i++) {
      const a = vs[i];
      // 각 차량에서 25m 이내 가장 가까운 2대와 연결
      let b1 = -1;
      let b2 = -1;
      let d1 = 625;
      let d2 = 625;
      for (let j = 0; j < vs.length; j++) {
        if (j === i) continue;
        const dx = vs[j].pos.x - a.pos.x;
        const dy = vs[j].pos.y - a.pos.y;
        const dd = dx * dx + dy * dy;
        if (dd < d1) {
          d2 = d1;
          b2 = b1;
          d1 = dd;
          b1 = j;
        } else if (dd < d2) {
          d2 = dd;
          b2 = j;
        }
      }
      for (const j of [b1, b2]) {
        if (j < 0 || j < i || n >= MAX_LINKS) continue;
        const b = vs[j];
        arr.set([a.pos.x, 1.0, a.pos.y, b.pos.x, 1.0, b.pos.y], n * 6);
        n++;
      }
    }
    lg.setDrawRange(0, n * 2);
    lg.attributes.position.needsUpdate = true;
  });
  return <lineSegments ref={ref} geometry={geo} material={mat} renderOrder={9} frustumCulled={false} />;
}

/** 강조 대상이 아닌 차량: 반투명 회색 */
const ghostMat = new THREE.MeshStandardMaterial({ color: "#b4bcc8", transparent: true, opacity: 0.14, depthWrite: false, roughness: 0.6 });
function setGhost(g: THREE.Group, on: boolean) {
  if (!!g.userData.ghost === on) return;
  g.userData.ghost = on;
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.keep) return;
    if (on) {
      o.userData.mat0 = o.material;
      o.userData.shadow0 = o.castShadow;
      o.material = ghostMat;
      o.castShadow = false;
    } else if (o.userData.mat0) {
      o.material = o.userData.mat0;
      o.castShadow = o.userData.shadow0;
    }
  });
}

function Agents({ c, selection, hud, hudTypes, focusDir, focusTurn }: { c: SimController; selection: Selection; hud: boolean; hudTypes: HudTypes; focusDir: Dir | null; focusTurn: Turn | null }) {
  const vehRoot = useRef<THREE.Group>(null);
  const pedRoot = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const pools = useRef({ veh: new Map<number, THREE.Group>(), ped: new Map<number, THREE.Group>(), leaving: [] as THREE.Group[] });
  const lastSim = useRef(c.sim);
  const lastT = useRef(c.sim.t);

  useFrame(() => {
    const sim = c.sim;
    const pool = pools.current;
    const { veh, ped } = pool;
    if (lastSim.current !== sim) {
      for (const g of veh.values()) vehRoot.current?.remove(g);
      for (const g of [...ped.values(), ...pool.leaving]) {
        pedRoot.current?.remove(g);
        disposePed(g);
      }
      veh.clear();
      ped.clear();
      pool.leaving = [];
      lastSim.current = sim;
      lastT.current = sim.t;
    }
    // 시뮬레이션 시간 기준 경과 (일시정지 시 0, 배속 반영)
    const dt = Math.max(0, Math.min(0.5, sim.t - lastT.current));
    lastT.current = sim.t;
    const seen = new Set<number>();
    for (const v of sim.vehicles) {
      seen.add(v.id);
      let g = veh.get(v.id);
      if (!g) {
        g = makeVehicle(v.type, v.id);
        addVehicleHud(g, v.type);
        veh.set(v.id, g);
        vehRoot.current?.add(g);
      }
      g.position.set(v.pos.x, 0.01, v.pos.y);
      g.rotation.y = -v.heading;
      const dim = (focusDir !== null && v.path.from !== focusDir) || (focusTurn !== null && v.path.turn !== focusTurn);
      setGhost(g, dim);
      (g.userData.hud as THREE.Object3D).visible = hud && hudTypes[v.type] && !dim;
      if (!dim) {
        const braking = v.braking || v.v < 0.3;
        for (const t of g.userData.tails as THREE.Mesh[]) t.material = braking ? brakeMat : tailMat;
      }
    }
    for (const [id, g] of veh) if (!seen.has(id)) {
        vehRoot.current?.remove(g);
        veh.delete(id);
      }
    seen.clear();
    for (const p of sim.peds) {
      seen.add(p.id);
      let g = ped.get(p.id);
      if (!g) {
        g = makePed(p);
        addPedHud(g);
        ped.set(p.id, g);
        pedRoot.current?.add(g);
      }
      updatePed(g, p, dt);
      (g.userData.hud as THREE.Object3D).visible = hud && hudTypes.ped && p.state !== "done";
    }
    // 횡단을 마친 보행자는 바로 지우지 않고 보도를 따라 걸어가며 사라지게 함
    for (const [id, g] of ped)
      if (!seen.has(id)) {
        ped.delete(id);
        pool.leaving.push(g);
      }
    pool.leaving = pool.leaving.filter((g) => {
      if (leavePed(g, dt)) return true;
      pedRoot.current?.remove(g);
      disposePed(g);
      return false;
    });
    if (pool.leaving.length > 200) {
      for (const g of pool.leaving.splice(0, pool.leaving.length - 200)) {
        pedRoot.current?.remove(g);
        disposePed(g);
      }
    }

    // 선택 표시
    if (ring.current) {
      let pos: Vec2 | null = null;
      if (selection?.kind === "vehicle") pos = sim.vehicles.find((v) => v.id === selection.id)?.pos ?? null;
      else if (selection?.kind === "ped") pos = sim.peds.find((p) => p.id === selection.id)?.pos ?? null;
      ring.current.visible = !!pos;
      if (pos) ring.current.position.set(pos.x, 0.08, pos.y);
    }
  });

  return (
    <>
      <group ref={vehRoot} />
      <group ref={pedRoot} />
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[2.2, 2.7, 32]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.9} />
      </mesh>
    </>
  );
}

// ───────── 오버레이 ─────────

function QueueOverlay({ c, net }: { c: SimController; net: Network }) {
  const refs = useRef<Partial<Record<Dir, THREE.Mesh>>>({});
  const stopDist = useMemo(() => {
    const p = net.paths.find((x) => !x.channelized)!;
    return dist(p.points[1], { x: 0, y: 0 });
  }, [net]);
  useFrame(() => {
    const q = c.sim.queueByDir;
    for (const d of DIRS) {
      const m = refs.current[d];
      if (!m) continue;
      const lanes = net.inLanes[d].length;
      const L = Math.min(110, (q[d] / Math.max(1, lanes)) * 7.5);
      m.visible = L > 0.5;
      const w = lanes * net.laneWidth;
      const mid = stopDist + L / 2;
      const off = (c.applied.intersection.median ? 1 : 0.15) + w / 2;
      const p = { x: OUT_DIR[d].x * mid + rightOf(IN_DIR[d]).x * off, y: OUT_DIR[d].y * mid + rightOf(IN_DIR[d]).y * off };
      m.position.set(p.x, 0.06, p.y);
      m.scale.set(d === "N" || d === "S" ? w : L, d === "N" || d === "S" ? L : w, 1);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(L > 60 ? "#ef4444" : L > 25 ? "#f97316" : "#eab308");
    }
  });
  return (
    <>
      {DIRS.map((d) => (
        <mesh key={d} ref={(m) => void (m && (refs.current[d] = m))} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial transparent opacity={0.35} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

function RiskMarkers({ c }: { c: SimController }) {
  const group = useRef<THREE.Group>(null);
  const geo = useMemo(() => new THREE.RingGeometry(1.0, 1.6, 24), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ff3b3b", transparent: true, opacity: 0.85, side: THREE.DoubleSide }), []);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const sim = c.sim;
    const recent: SimEvent[] = [];
    for (let i = sim.events.length - 1; i >= 0; i--) {
      const e = sim.events[i];
      if (sim.t - e.t > 8) break;
      if (e.kind.startsWith("risk_") && e.pos) recent.push(e);
      if (recent.length >= 30) break;
    }
    while (g.children.length < recent.length) {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      g.add(m);
    }
    g.children.forEach((m, i) => {
      const e = recent[i];
      m.visible = !!e;
      if (e?.pos) {
        m.position.set(e.pos.x, 0.25, e.pos.y);
        const s = 1 + 0.35 * Math.sin(clock.elapsedTime * 6 + i);
        m.scale.set(s, s, s);
      }
    });
  });
  return <group ref={group} />;
}

/** 보행신호 자동연장 중인 횡단보도: 하늘색으로 깜빡이며 "+N초 연장" 표시 */
const extMat = new THREE.MeshBasicMaterial({ color: "#22d3ee", transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
function ExtendingCrosswalks({ c, net }: { c: SimController; net: Network }) {
  useController(c);
  const active = c.sim.pedExtActive();
  useFrame(({ clock }) => {
    extMat.opacity = 0.38 + 0.22 * Math.sin(clock.elapsedTime * 5);
  });
  if (!c.applied.its.pedExtension.enabled || !active.size) return null;
  return (
    <group>
      {net.crosswalks
        .filter((cw) => cw.kind === "main" && active.has(cw.arm))
        .map((cw) => {
          const L = dist(cw.a, cw.b);
          const ang = Math.atan2(cw.b.y - cw.a.y, cw.b.x - cw.a.x);
          const mid = { x: (cw.a.x + cw.b.x) / 2, y: (cw.a.y + cw.b.y) / 2 };
          return (
            <group key={cw.id}>
              <mesh position={[mid.x, 0.06, mid.y]} rotation={[-Math.PI / 2, 0, -ang]} material={extMat} renderOrder={3}>
                <planeGeometry args={[L + 0.6, cw.width + 0.6]} />
              </mesh>
              <Html position={[mid.x, 2.2, mid.y]} center zIndexRange={[20, 0]}>
                <div className="pointer-events-none whitespace-nowrap rounded-full bg-cyan-400 px-2 py-0.5 text-[11px] font-bold text-black shadow">
                  {DIR_LABEL[cw.arm]}쪽 보행신호 +{active.get(cw.arm)}초 연장
                </div>
              </Html>
            </group>
          );
        })}
    </group>
  );
}

function Zones({ c, net }: { c: SimController; net: Network }) {
  const its = c.applied.its;
  return (
    <group>
      {net.detectZones.map((z) => {
        const on = z.kind === "smart" ? its.smart.enabled : z.kind === "ai" ? its.aiCrosswalk.enabled : its.pedExtension.enabled;
        if (!on) return null;
        const color = z.kind === "smart" ? "#338ced" : z.kind === "ai" ? "#d28e05" : "#00a888";
        return <Flat key={z.id} pts={z.pts} color={color} y={0.05} opacity={0.28} />;
      })}
    </group>
  );
}

function PathLines({ net }: { net: Network }) {
  const color = { L: SERIES_COLORS[1], T: SERIES_COLORS[0], R: SERIES_COLORS[2] };
  return (
    <group>
      {net.paths.map((p) => (
        <Line key={p.id} points={p.points.map((q) => toV3(q, 0.09))} color={p.channelized ? SERIES_COLORS[3] : color[p.turn]} lineWidth={1.5} transparent opacity={0.75} />
      ))}
    </group>
  );
}

function CameraRig({ apiRef, net }: { apiRef: React.MutableRefObject<CameraApi | null>; net: Network }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    apiRef.current = {
      preset: (name) => {
        const ctl = controls as unknown as OrbitControlsImpl | null;
        let pos: [number, number, number] = [50, 58, 64];
        let tgt: [number, number, number] = [0, 0, 0];
        if (name === "top") pos = [0, 210, 0.01];
        else if (name === "slip") {
          // 교차로 안쪽 위에서 교통섬 모서리를 바라봄 (건물에 가리지 않게)
          const cw = net.crosswalks.find((c) => c.kind === "slip");
          if (cw) {
            const m = { x: (cw.a.x + cw.b.x) / 2, y: (cw.a.y + cw.b.y) / 2 };
            const L = Math.hypot(m.x, m.y) || 1;
            tgt = [m.x, 2, m.y];
            pos = [m.x - (m.x / L) * 34, 24, m.y - (m.y / L) * 34];
          }
        } else if (name === "driver") {
          // 남쪽 접근로 직진 차로, 정지선 40m 앞 운전자 눈높이(약간 위)
          const lanes = net.inLanes.S;
          const lane = lanes[Math.min(1, lanes.length - 1)];
          const stop = lane.center[1];
          const back = OUT_DIR.S;
          pos = [stop.x + back.x * 30, 3.0, stop.y + back.y * 30];
          tgt = [stop.x - back.x * 22, 5.0, stop.y - back.y * 22];
        } else if (name === "ai") {
          // 교통섬 우회전로로 다가오는 차량에서 차량용 전광판을 바라봄
          const b = net.boards.find((x) => x.facing === "vehicle");
          if (b) {
            const m = b.mounts[0];
            tgt = [m.pos.x, m.height - 0.6, m.pos.y];
            pos = [m.pos.x + m.face.x * 16 - m.face.y * 3, 3.2, m.pos.y + m.face.y * 16 + m.face.x * 3];
          }
        } else if (name !== "default") {
          const o = OUT_DIR[name];
          tgt = [o.x * 15, 0, o.y * 15];
          pos = [o.x * 75 + rightOf(o).x * 12, 28, o.y * 75 + rightOf(o).y * 12];
        }
        camera.position.set(...pos);
        ctl?.target.set(...tgt);
        ctl?.update();
      },
    };
  }, [camera, controls, apiRef, net]);
  return null;
}

/** 지면 클릭 → 가장 가까운 객체 선택 (엔진 상태 기반) */
function Picker({ c, onSelect }: { c: SimController; onSelect: (s: Selection) => void }) {
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.03, 0]}
      onClick={(e) => {
        const p = { x: e.point.x, y: e.point.z };
        let best: Selection = null;
        let bd = 3.5;
        for (const v of c.sim.vehicles) {
          const mid = { x: v.pos.x - Math.cos(v.heading) * VEHICLE_SPECS[v.type].length * 0.5, y: v.pos.y - Math.sin(v.heading) * VEHICLE_SPECS[v.type].length * 0.5 };
          const d = dist(mid, p);
          if (d < bd) {
            bd = d;
            best = { kind: "vehicle", id: v.id };
          }
        }
        for (const q of c.sim.peds) {
          const d = dist(q.pos, p);
          if (d < Math.min(bd, 2)) {
            bd = d;
            best = { kind: "ped", id: q.id };
          }
        }
        onSelect(best);
      }}
    >
      <planeGeometry args={[400, 400]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

const SUN: [number, number, number] = [120, 190, 80];

/** 태양광: 교차로 주변 300m 범위에 그림자 */
const MOON: [number, number, number] = [-90, 160, -60];
function SunLight({ position = SUN, intensity = 2.6, color = "#fff4e2" }: { position?: [number, number, number]; intensity?: number; color?: string }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = ref.current;
    if (!l) return;
    const cam = l.shadow.camera;
    cam.left = -170;
    cam.right = 170;
    cam.top = 170;
    cam.bottom = -170;
    cam.near = 10;
    cam.far = 700;
    cam.updateProjectionMatrix();
    l.shadow.mapSize.set(2048, 2048);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.05;
    l.target.position.set(0, 0, 0);
    l.target.updateMatrixWorld();
  }, []);
  return <directionalLight ref={ref} position={position} intensity={intensity} color={color} castShadow />;
}


/** 외부 HDRI가 없을 때 쓰는 절차적 주변광 (하늘·지면·태양) */
function ProceduralEnv() {
  return (
    <Environment resolution={256} frames={1} environmentIntensity={0.7}>
      <Sky distance={4500} sunPosition={SUN} turbidity={5} rayleigh={0.9} mieCoefficient={0.004} mieDirectionalG={0.85} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2, 0]} scale={2000}>
        <planeGeometry />
        <meshBasicMaterial color="#7d7b76" />
      </mesh>
      <Lightformer form="circle" intensity={6} color="#fff3df" position={[SUN[0] * 2, SUN[1] * 2, SUN[2] * 2]} scale={60} />
      <Lightformer form="rect" intensity={0.6} color="#d9d4ca" position={[0, 20, -400]} scale={[800, 60, 1]} />
    </Environment>
  );
}

class EnvErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function Scene3D({
  c,
  view,
  selection,
  onSelect,
  cameraApi,
}: {
  c: SimController;
  view: ViewOptions;
  selection: Selection;
  onSelect: (s: Selection) => void;
  cameraApi: React.MutableRefObject<CameraApi | null>;
}) {
  const net = c.sim.net;
  const night = view.night;
  useEffect(() => setNight(night), [night]);
  return (
    <Canvas shadows={view.shadows} camera={{ position: [50, 58, 64], fov: 45, near: 0.5, far: 2500 }} dpr={[1, 2]} gl={{ antialias: true, toneMappingExposure: 1.05 }}>
      {night ? (
        <>
          {/* 야간: 어두운 남색 하늘 + 별 + 약한 달빛, 가로등·창문·전조등이 주 광원 */}
          <color attach="background" args={["#060a14"]} />
          <fog attach="fog" args={["#0a1020", 260, 950]} />
          <Stars radius={700} depth={120} count={2500} factor={5} saturation={0} fade speed={0} />
          <EnvErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <Environment files={ENV_HDRI} environmentIntensity={0.06} />
            </Suspense>
          </EnvErrorBoundary>
          <hemisphereLight args={["#2b3a5c", "#14110d", 0.35]} />
          <SunLight position={MOON} intensity={0.45} color="#9fb6ff" />
        </>
      ) : (
        <>
          {/* 맑은 낮: 물리 기반 하늘 + 태양광(그림자) + 실사 도시 HDRI 반사광 (불러오기 실패·로딩 중엔 절차적 환경) */}
          <color attach="background" args={["#cfe0ee"]} />
          <fog attach="fog" args={["#d6e2ec", 320, 1100]} />
          <Sky distance={4500} sunPosition={SUN} turbidity={5} rayleigh={0.9} mieCoefficient={0.004} mieDirectionalG={0.85} />
          <EnvErrorBoundary fallback={<ProceduralEnv />}>
            <Suspense fallback={<ProceduralEnv />}>
              <Environment files={ENV_HDRI} environmentIntensity={0.85} />
            </Suspense>
          </EnvErrorBoundary>
          <hemisphereLight args={["#dbe9ff", "#8f8574", 0.55]} />
          <SunLight />
        </>
      )}
      <City c={c} />
      <RoadNetwork net={net} />
      <CrosswalkFurniture net={net} />
      <SignalPoles c={c} net={net} onSelect={onSelect} />
      <PedSignals c={c} net={net} />
      <AICrosswalkEquipment c={c} net={net} />
      <Agents c={c} selection={selection} hud={view.aiHud} hudTypes={view.hudTypes} focusDir={view.focusDir} focusTurn={view.focusTurn} />
      {view.aiHud && <HudLinks c={c} types={view.hudTypes} />}
      {view.showQueue && <QueueOverlay c={c} net={net} />}
      {view.showRisk && <RiskMarkers c={c} />}
      {view.showZones && <Zones c={c} net={net} />}
      <ExtendingCrosswalks c={c} net={net} />
      {view.showPaths && <PathLines net={net} />}
      <Picker c={c} onSelect={onSelect} />
      <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.15} minDistance={10} maxDistance={400} />
      <CameraRig apiRef={cameraApi} net={net} />
      {view.realistic ? (
        <EffectComposer multisampling={0}>
          <N8AO aoRadius={2.2} distanceFalloff={0.8} intensity={night ? 1.2 : 2.4} quality="medium" halfRes />
          <Bloom intensity={night ? 0.9 : 0.15} luminanceThreshold={night ? 0.55 : 0.95} luminanceSmoothing={0.2} mipmapBlur />
          <SMAA />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.32} darkness={0.38} />
        </EffectComposer>
      ) : null}
    </Canvas>
  );
}

export { CROSSWALK_WIDTH };
