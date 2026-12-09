"use client";

import { Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { VEHICLE_SPECS } from "@/sim/config";
import { CROSSWALK_WIDTH, OUT_DIR, IN_DIR, rightOf, dist } from "@/sim/geometry";
import { DIRS, type Dir, type Network, type SimEvent, type Vec2 } from "@/sim/types";
import { CityNight, NightSky } from "./CityNight";
import type { SimController } from "./controller";
import { SERIES_COLORS } from "./LineChart";
import { FlowArrows } from "./SceneDecor";
import { AICrosswalkEquipment, CrosswalkFurniture, PedSignals, SignalPoles } from "./Structures";
import { glowTexture } from "./textures";

export interface ViewOptions {
  showPaths: boolean;
  showZones: boolean;
  showBoards: boolean;
  showQueue: boolean;
  showRisk: boolean;
  showFlow: boolean;
  /** 야경 빛 번짐 효과 (저사양 PC에서는 끄기) */
  glow: boolean;
}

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

function Flat({ pts, color, y = Y, opacity = 1 }: { pts: Vec2[]; color: string; y?: number; opacity?: number }) {
  const geo = useMemo(() => new THREE.ShapeGeometry(shapeFrom(pts)), [pts]);
  return (
    <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} receiveShadow>
      <meshStandardMaterial color={color} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} side={THREE.DoubleSide} />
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
      {/* 야간 반사 도료 느낌: 약한 자체발광 */}
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.18} />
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
      } else if (m.kind === "center") out.push({ a: m.a, b: m.b, w: 0.3, c: "#facc15" });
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

  return (
    <group>
      {net.polygons.map((p, i) => (
        <Flat
          key={i}
          pts={p.pts}
          color={p.kind === "island" ? "#3d5a36" : p.kind === "median" ? "#5b5b62" : "#2e2f35"}
          y={p.kind === "island" ? 0.16 : p.kind === "median" ? 0.14 : p.kind === "intersection" ? 0.015 : 0.01}
        />
      ))}
      {marks.map((m, i) => (
        <Strip key={i} a={m.a} b={m.b} width={m.w} color={m.c} />
      ))}
      {stripes.map((s, i) => (
        <Strip key={`s${i}`} a={s.a} b={s.b} width={s.w} color="#f5f5f5" y={Y + 0.015} />
      ))}
    </group>
  );
}

// ───────── 차량 / 보행자 (명령형 풀) ─────────

const vehGeo = new THREE.BoxGeometry(1, 1, 1);
const cabinMat = new THREE.MeshStandardMaterial({ color: "#0e141d", metalness: 0.6, roughness: 0.2 });
// 야간 조명: 전조등(흰색), 미등(어두운 빨강) / 제동등(밝은 빨강)
const headMat = new THREE.MeshBasicMaterial({ color: "#fff6dc", toneMapped: false });
const brakeMat = new THREE.MeshBasicMaterial({ color: "#ff2a1a", toneMapped: false });
const tailMat = new THREE.MeshBasicMaterial({ color: "#8a0d0d", toneMapped: false });
const beamMat = new THREE.MeshBasicMaterial({ map: null, color: "#ffe7b3", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
const busWinMat = new THREE.MeshStandardMaterial({ color: "#1a1a1a", emissive: "#ffe1a0", emissiveIntensity: 0.7 });
const CAR_COLORS = ["#e5e7eb", "#9ca3af", "#111827", "#1e3a8a", "#b91c1c", "#3b82f6", "#f1f5f9", "#4b5563"];
const carMats = CAR_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.45, roughness: 0.35 }));
const bodyMats = {
  bus: new THREE.MeshStandardMaterial({ color: "#2e9d4f", roughness: 0.5 }),
  truck: new THREE.MeshStandardMaterial({ color: "#d7a12a", roughness: 0.6 }),
};
void VEHICLE_SPECS.car.color;
const pedBodyGeo = new THREE.CylinderGeometry(0.22, 0.26, 1.2, 8);
const pedHeadGeo = new THREE.SphereGeometry(0.2, 10, 8);
const pedMats = {
  waiting: new THREE.MeshStandardMaterial({ color: "#e2e8f0", emissive: "#334155", emissiveIntensity: 0.4 }),
  crossing: new THREE.MeshStandardMaterial({ color: "#38bdf8", emissive: "#0c4a6e", emissiveIntensity: 0.6 }),
  slow: new THREE.MeshStandardMaterial({ color: "#c084fc", emissive: "#581c87", emissiveIntensity: 0.6 }),
  stranded: new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#b91c1c", emissiveIntensity: 1 }),
};
const skin = new THREE.MeshStandardMaterial({ color: "#f1c7a3" });

function makeVehicle(type: "car" | "bus" | "truck", id: number) {
  const spec = VEHICLE_SPECS[type];
  const g = new THREE.Group();
  const h = type === "car" ? 0.8 : 2.4;
  const body = new THREE.Mesh(vehGeo, type === "car" ? carMats[id % carMats.length] : bodyMats[type]);
  body.scale.set(spec.length, h, spec.width);
  body.position.set(-spec.length / 2, h / 2 + 0.3, 0);
  g.add(body);
  if (type === "car") {
    const cabin = new THREE.Mesh(vehGeo, cabinMat);
    cabin.scale.set(spec.length * 0.5, 0.6, spec.width * 0.9);
    cabin.position.set(-spec.length * 0.55, 1.35, 0);
    g.add(cabin);
  } else {
    const glass = new THREE.Mesh(vehGeo, cabinMat);
    glass.scale.set(0.1, h * 0.4, spec.width * 0.9);
    glass.position.set(-0.02, h * 0.75 + 0.3, 0);
    g.add(glass);
    if (type === "bus") {
      // 실내등이 켜진 측면 창
      const win = new THREE.Mesh(vehGeo, busWinMat);
      win.scale.set(spec.length * 0.82, h * 0.32, spec.width + 0.04);
      win.position.set(-spec.length * 0.52, h * 0.72 + 0.3, 0);
      g.add(win);
    }
  }
  const tails: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const head = new THREE.Mesh(vehGeo, headMat);
    head.scale.set(0.06, 0.16, 0.34);
    head.position.set(0.01, 0.65, s * spec.width * 0.32);
    g.add(head);
    const tail = new THREE.Mesh(vehGeo, tailMat);
    tail.scale.set(0.06, 0.18, 0.36);
    tail.position.set(-spec.length - 0.01, 0.75, s * spec.width * 0.34);
    g.add(tail);
    tails.push(tail);
  }
  // 전조등이 비추는 노면
  if (!beamMat.map) {
    beamMat.map = glowTexture();
    beamMat.needsUpdate = true;
  }
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(4.2, 0.06, 0);
  beam.scale.set(8, 1, spec.width * 1.5);
  g.add(beam);
  g.userData.tails = tails;
  return g;
}
const beamGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

function makePed() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(pedBodyGeo, pedMats.waiting);
  body.position.y = 0.6;
  body.name = "body";
  g.add(body);
  const head = new THREE.Mesh(pedHeadGeo, skin);
  head.position.y = 1.4;
  g.add(head);
  return g;
}

function Agents({ c, selection }: { c: SimController; selection: Selection }) {
  const vehRoot = useRef<THREE.Group>(null);
  const pedRoot = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const pools = useRef({ veh: new Map<number, THREE.Group>(), ped: new Map<number, THREE.Group>() });
  const lastSim = useRef(c.sim);

  useFrame(() => {
    const sim = c.sim;
    const { veh, ped } = pools.current;
    if (lastSim.current !== sim) {
      for (const g of veh.values()) vehRoot.current?.remove(g);
      for (const g of ped.values()) pedRoot.current?.remove(g);
      veh.clear();
      ped.clear();
      lastSim.current = sim;
    }
    const seen = new Set<number>();
    for (const v of sim.vehicles) {
      seen.add(v.id);
      let g = veh.get(v.id);
      if (!g) {
        g = makeVehicle(v.type, v.id);
        veh.set(v.id, g);
        vehRoot.current?.add(g);
      }
      g.position.set(v.pos.x, 0, v.pos.y);
      g.rotation.y = -v.heading;
      const braking = v.braking || v.v < 0.3;
      for (const t of g.userData.tails as THREE.Mesh[]) t.material = braking ? brakeMat : tailMat;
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
        g = makePed();
        ped.set(p.id, g);
        pedRoot.current?.add(g);
      }
      g.position.set(p.pos.x, 0.12, p.pos.y);
      const body = g.getObjectByName("body") as THREE.Mesh;
      body.material = p.stranded ? pedMats.stranded : p.slow ? pedMats.slow : p.state === "crossing" ? pedMats.crossing : pedMats.waiting;
    }
    for (const [id, g] of ped) if (!seen.has(id)) {
        pedRoot.current?.remove(g);
        ped.delete(id);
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
  return (
    <Canvas camera={{ position: [50, 58, 64], fov: 45, near: 0.5, far: 2500 }} dpr={[1, 2]} gl={{ antialias: true }}>
      {/* 야간 도심 조명: 어두운 남색 하늘 + 은은한 달빛 + 가로등/창문 발광 */}
      <color attach="background" args={["#0b0c14"]} />
      <fog attach="fog" args={["#1a1738", 260, 820]} />
      <NightSky />
      <hemisphereLight args={["#5a6cb0", "#16161c", 0.9]} />
      <ambientLight color="#8d98c8" intensity={0.55} />
      <directionalLight position={[-60, 120, -40]} color="#b9c6ff" intensity={0.9} />
      <directionalLight position={[40, 60, 80]} color="#ffcf9a" intensity={0.35} />
      <CityNight c={c} />
      <RoadNetwork net={net} />
      <CrosswalkFurniture net={net} />
      <SignalPoles c={c} net={net} onSelect={onSelect} />
      <PedSignals c={c} net={net} />
      <AICrosswalkEquipment c={c} net={net} showBoards={view.showBoards} />
      <Agents c={c} selection={selection} />
      {view.showQueue && <QueueOverlay c={c} net={net} />}
      {view.showRisk && <RiskMarkers c={c} />}
      {view.showZones && <Zones c={c} net={net} />}
      {view.showPaths && <PathLines net={net} />}
      {view.showFlow && <FlowArrows c={c} />}
      <Picker c={c} onSelect={onSelect} />
      <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.15} minDistance={10} maxDistance={400} />
      <CameraRig apiRef={cameraApi} net={net} />
      {view.glow && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.75} luminanceThreshold={0.72} luminanceSmoothing={0.2} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

export { CROSSWALK_WIDTH };
