"use client";

import { Html, Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { VEHICLE_SPECS } from "@/sim/config";
import { CROSSWALK_WIDTH, OUT_DIR, IN_DIR, rightOf, dist } from "@/sim/geometry";
import { Rng } from "@/sim/rng";
import { DIRS, type Dir, type Network, type SimEvent, type Vec2 } from "@/sim/types";
import type { SimController } from "./controller";
import { LedBoard } from "./LedBoard";
import { SERIES_COLORS } from "./LineChart";

export interface ViewOptions {
  showPaths: boolean;
  showZones: boolean;
  showBoards: boolean;
  showQueue: boolean;
  showRisk: boolean;
}

export type Selection = { kind: "vehicle"; id: number } | { kind: "ped"; id: number } | { kind: "signal"; dir: Dir } | null;

export interface CameraApi {
  preset: (name: "default" | "top" | Dir | "slip") => void;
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
      <meshStandardMaterial color={color} />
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

  const buildings = useMemo(() => {
    const rng = new Rng(7);
    const ns = Math.max(...(["N", "S"] as Dir[]).map((d) => net.inLanes[d].length)) * net.laneWidth + 6;
    const ew = Math.max(...(["E", "W"] as Dir[]).map((d) => net.inLanes[d].length)) * net.laneWidth + 6;
    const out: { x: number; z: number; w: number; d: number; h: number; c: string }[] = [];
    const palette = ["#3f3f46", "#52525b", "#44403c", "#3b4252", "#374151"];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        for (let gx = 0; gx < 4; gx++)
          for (let gz = 0; gz < 4; gz++) {
            const x = sx * (ns + 22 + gx * 26 + rng.range(0, 4));
            const z = sz * (ew + 22 + gz * 26 + rng.range(0, 4));
            const nearSlip = net.crosswalks.some((c) => c.kind === "slip" && Math.hypot(c.a.x - x, c.a.y - z) < 30);
            if (nearSlip || rng.next() < 0.15) continue;
            out.push({ x, z, w: rng.range(10, 18), d: rng.range(10, 18), h: rng.range(5, 10 + gx * 6 + gz * 6), c: palette[Math.floor(rng.next() * palette.length)] });
          }
      }
    return out;
  }, [net]);

  const ext = net.armLength + 20;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[ext * 2.2, ext * 2.2]} />
        <meshStandardMaterial color="#1f2a1f" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[ext * 2, ext * 2]} />
        <meshStandardMaterial color="#6b6b6b" />
      </mesh>
      {net.polygons.map((p, i) => (
        <Flat
          key={i}
          pts={p.pts}
          color={p.kind === "island" ? "#7c8b6b" : p.kind === "median" ? "#8a8a7a" : "#2b2b2e"}
          y={p.kind === "island" ? 0.12 : p.kind === "median" ? 0.1 : p.kind === "intersection" ? 0.015 : 0.01}
        />
      ))}
      {marks.map((m, i) => (
        <Strip key={i} a={m.a} b={m.b} width={m.w} color={m.c} />
      ))}
      {stripes.map((s, i) => (
        <Strip key={`s${i}`} a={s.a} b={s.b} width={s.w} color="#f5f5f5" y={Y + 0.015} />
      ))}
      {buildings.map((b, i) => (
        <mesh key={i} position={[b.x, b.h / 2, b.z]} castShadow receiveShadow>
          <boxGeometry args={[b.w, b.h, b.d]} />
          <meshStandardMaterial color={b.c} />
        </mesh>
      ))}
    </group>
  );
}

// ───────── 신호등 ─────────

const LAMP_ON = { R: "#ff2a2a", Y: "#ffb020", G: "#22e36b" };

function SignalHeads({ c, net, onSelect }: { c: SimController; net: Network; onSelect: (s: Selection) => void }) {
  const lamps = useRef<Record<string, THREE.MeshStandardMaterial[]>>({});
  const pedLamps = useRef<Record<string, THREE.MeshStandardMaterial[][]>>({});

  useFrame(({ clock }) => {
    const sim = c.sim;
    for (const d of DIRS) {
      const m = lamps.current[d];
      if (!m) continue;
      const s = sim.headSignal(d);
      const on = [s.T === "R" && s.L === "R", s.T === "Y" || s.L === "Y", s.L === "G", s.T === "G"];
      const colors = [LAMP_ON.R, LAMP_ON.Y, LAMP_ON.G, LAMP_ON.G];
      m.forEach((mat, i) => {
        mat.emissive.set(on[i] ? colors[i] : "#000000");
        mat.color.set(on[i] ? colors[i] : "#202020");
      });
    }
    const blink = Math.floor(clock.elapsedTime * 2) % 2 === 0;
    for (const cw of net.crosswalks) {
      const heads = pedLamps.current[cw.id];
      if (!heads) continue;
      const sig = sim.pedSignal(cw.id);
      for (const [red, green] of heads) {
        const g = sig === "WALK" || (sig === "FLASH" && blink);
        red.emissive.set(sig === "STOP" ? LAMP_ON.R : "#000");
        red.color.set(sig === "STOP" ? LAMP_ON.R : "#202020");
        green.emissive.set(g ? LAMP_ON.G : "#000");
        green.color.set(g ? LAMP_ON.G : "#202020");
      }
    }
  });

  return (
    <group>
      {net.signalHeads.map(({ dir, pos }) => {
        const out = OUT_DIR[dir];
        const rotY = Math.atan2(out.x, out.y);
        return (
          <group
            key={dir}
            position={[pos.x, 0, pos.y]}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              onSelect({ kind: "signal", dir });
            }}
          >
            <mesh position={[0, 2.8, 0]}>
              <cylinderGeometry args={[0.12, 0.15, 5.6, 8]} />
              <meshStandardMaterial color="#9ca3af" />
            </mesh>
            <group position={[0, 5.4, 0]} rotation={[0, rotY, 0]}>
              <mesh>
                <boxGeometry args={[2.6, 0.75, 0.45]} />
                <meshStandardMaterial color="#111" />
              </mesh>
              {[0, 1, 2, 3].map((i) => (
                <mesh key={i} position={[-0.95 + i * 0.63, 0, 0.24]}>
                  <circleGeometry args={[0.24, 20]} />
                  <meshStandardMaterial
                    ref={(m) => {
                      if (!m) return;
                      lamps.current[dir] ??= [];
                      lamps.current[dir][i] = m;
                    }}
                    color="#202020"
                    emissiveIntensity={2.2}
                  />
                </mesh>
              ))}
              {/* 좌회전 화살표 표시 */}
              <mesh position={[0.31, 0, 0.25]} rotation={[0, 0, Math.PI / 2]}>
                <coneGeometry args={[0.11, 0.18, 3]} />
                <meshBasicMaterial color="#0a0a0a" />
              </mesh>
            </group>
          </group>
        );
      })}
      {net.pedHeads.map(({ crosswalkId, pos }, k) => {
        const cw = net.crosswalks.find((x) => x.id === crosswalkId)!;
        const isA = dist(pos, cw.a) < dist(pos, cw.b);
        const faceTo = isA ? cw.b : cw.a;
        const rotY = Math.atan2(faceTo.x - pos.x, faceTo.y - pos.y);
        return (
          <group key={k} position={[pos.x, 0, pos.y]}>
            <mesh position={[0, 1.4, 0]}>
              <cylinderGeometry args={[0.07, 0.09, 2.8, 6]} />
              <meshStandardMaterial color="#9ca3af" />
            </mesh>
            <group position={[0, 2.7, 0]} rotation={[0, rotY, 0]}>
              <mesh>
                <boxGeometry args={[0.45, 0.9, 0.3]} />
                <meshStandardMaterial color="#111" />
              </mesh>
              {[0.2, -0.2].map((yy, i) => (
                <mesh key={i} position={[0, yy, 0.16]}>
                  <planeGeometry args={[0.32, 0.32]} />
                  <meshStandardMaterial
                    ref={(m) => {
                      if (!m) return;
                      pedLamps.current[crosswalkId] ??= [];
                      const idx = isA ? 0 : 1;
                      pedLamps.current[crosswalkId][idx] ??= [] as unknown as THREE.MeshStandardMaterial[];
                      pedLamps.current[crosswalkId][idx][i] = m;
                    }}
                    color="#202020"
                    emissiveIntensity={2}
                  />
                </mesh>
              ))}
            </group>
          </group>
        );
      })}
    </group>
  );
}

// ───────── 차량 / 보행자 (명령형 풀) ─────────

const vehGeo = new THREE.BoxGeometry(1, 1, 1);
const cabinMat = new THREE.MeshStandardMaterial({ color: "#1f2937", metalness: 0.3, roughness: 0.4 });
const brakeMat = new THREE.MeshStandardMaterial({ color: "#ff3030", emissive: "#ff2020", emissiveIntensity: 2 });
const tailMat = new THREE.MeshStandardMaterial({ color: "#5a1010" });
const bodyMats = {
  car: new THREE.MeshStandardMaterial({ color: VEHICLE_SPECS.car.color, metalness: 0.2, roughness: 0.5 }),
  bus: new THREE.MeshStandardMaterial({ color: VEHICLE_SPECS.bus.color, roughness: 0.6 }),
  truck: new THREE.MeshStandardMaterial({ color: VEHICLE_SPECS.truck.color, roughness: 0.6 }),
};
const pedBodyGeo = new THREE.CylinderGeometry(0.22, 0.26, 1.2, 8);
const pedHeadGeo = new THREE.SphereGeometry(0.2, 10, 8);
const pedMats = {
  waiting: new THREE.MeshStandardMaterial({ color: "#e2e8f0" }),
  crossing: new THREE.MeshStandardMaterial({ color: "#38bdf8" }),
  slow: new THREE.MeshStandardMaterial({ color: "#c084fc" }),
  stranded: new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#7f1d1d" }),
};
const skin = new THREE.MeshStandardMaterial({ color: "#f1c7a3" });

function makeVehicle(type: keyof typeof bodyMats) {
  const spec = VEHICLE_SPECS[type];
  const g = new THREE.Group();
  const h = type === "car" ? 0.8 : 2.4;
  const body = new THREE.Mesh(vehGeo, bodyMats[type]);
  body.scale.set(spec.length, h, spec.width);
  body.position.set(-spec.length / 2, h / 2 + 0.3, 0);
  body.castShadow = true;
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
  }
  const tail = new THREE.Mesh(vehGeo, tailMat);
  tail.scale.set(0.08, 0.2, spec.width * 0.8);
  tail.position.set(-spec.length - 0.02, 0.75, 0);
  tail.name = "tail";
  g.add(tail);
  return g;
}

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
        g = makeVehicle(v.type);
        veh.set(v.id, g);
        vehRoot.current?.add(g);
      }
      g.position.set(v.pos.x, 0, v.pos.y);
      g.rotation.y = -v.heading;
      const tail = g.getObjectByName("tail") as THREE.Mesh;
      tail.material = v.braking || v.v < 0.3 ? brakeMat : tailMat;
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

function Equipment({ c, net, showBoards }: { c: SimController; net: Network; showBoards: boolean }) {
  const its = c.applied.its;
  const v = c.version; // 0.5초 갱신 (전광판 상태)
  void v;
  return (
    <group>
      {its.pedExtension.enabled &&
        net.crosswalks
          .filter((cw) => cw.kind === "main")
          .flatMap((cw) => [cw.a, cw.b].map((p, i) => ({ p, key: `${cw.id}-${i}` })))
          .map(({ p, key }) => (
            <group key={key} position={[p.x, 0, p.y]}>
              <mesh position={[0.6, 1.8, 0.6]}>
                <cylinderGeometry args={[0.06, 0.06, 3.6, 6]} />
                <meshStandardMaterial color="#a1a1aa" />
              </mesh>
              <mesh position={[0.6, 3.6, 0.6]}>
                <boxGeometry args={[0.35, 0.25, 0.35]} />
                <meshStandardMaterial color="#00a888" emissive="#00a888" emissiveIntensity={0.6} />
              </mesh>
            </group>
          ))}
      {net.boards.map((b) => {
        const st = c.sim.boards.get(b.id);
        if (!st) return null;
        return (
          <group key={b.id} position={[b.pos.x, 0, b.pos.y]}>
            <mesh position={[0, 1.6, 0]}>
              <cylinderGeometry args={[0.1, 0.1, 3.2, 6]} />
              <meshStandardMaterial color="#a1a1aa" />
            </mesh>
            <mesh position={[0, 3.6, 0]}>
              <boxGeometry args={[0.9, 1.4, 0.2]} />
              <meshStandardMaterial
                color="#000"
                emissive={st.case === "OFF" ? "#000" : st.case === 1 || st.case === 2 || st.case === "VEH_APPROACH" ? "#ff2020" : st.case === 4 || st.case === 6 ? "#22c55e" : "#facc15"}
                emissiveIntensity={0.8}
              />
            </mesh>
            {b.facing === "vehicle" && its.aiCrosswalk.enabled && (
              <mesh position={[0.8, 4.6, 0]}>
                <boxGeometry args={[0.4, 0.3, 0.6]} />
                <meshStandardMaterial color="#e4e4e7" />
              </mesh>
            )}
            {showBoards && its.aiCrosswalk.enabled && (
              <Html position={[0, 6.4, 0]} center distanceFactor={60} zIndexRange={[10, 0]}>
                <div className="pointer-events-none scale-[0.9]">
                  <LedBoard state={st} size="sm" />
                </div>
              </Html>
            )}
          </group>
        );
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
        let pos: [number, number, number] = [75, 85, 95];
        let tgt: [number, number, number] = [0, 0, 0];
        if (name === "top") pos = [0, 210, 0.01];
        else if (name === "slip") {
          const cw = net.crosswalks.find((c) => c.kind === "slip");
          if (cw) {
            tgt = [cw.a.x, 0, cw.a.y];
            pos = [cw.a.x * 2.4 + 10, 32, cw.a.y * 2.4 + 10];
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
    <Canvas shadows camera={{ position: [75, 85, 95], fov: 45, near: 0.5, far: 2000 }} dpr={[1, 2]} gl={{ antialias: true }}>
      <color attach="background" args={["#0b0d12"]} />
      <fog attach="fog" args={["#0b0d12", 220, 520]} />
      <hemisphereLight args={["#cfe3ff", "#2a2a2a", 0.9]} />
      <directionalLight position={[60, 120, 40]} intensity={1.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-150} shadow-camera-right={150} shadow-camera-top={150} shadow-camera-bottom={-150} />
      <RoadNetwork net={net} />
      <SignalHeads c={c} net={net} onSelect={onSelect} />
      <Agents c={c} selection={selection} />
      {view.showQueue && <QueueOverlay c={c} net={net} />}
      {view.showRisk && <RiskMarkers c={c} />}
      {view.showZones && <Zones c={c} net={net} />}
      {view.showPaths && <PathLines net={net} />}
      <Equipment c={c} net={net} showBoards={view.showBoards} />
      <Picker c={c} onSelect={onSelect} />
      <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.15} minDistance={10} maxDistance={400} />
      <CameraRig apiRef={cameraApi} net={net} />
    </Canvas>
  );
}

export { CROSSWALK_WIDTH };
