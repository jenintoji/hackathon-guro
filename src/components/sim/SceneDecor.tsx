"use client";

import { Html, Line } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { armInfo, CROSSWALK_WIDTH, dist, IN_DIR, OUT_DIR, pointAt, rightOf } from "@/sim/geometry";
import { Rng } from "@/sim/rng";
import { DIRS, type Dir, type Path, type Turn, type Vec2 } from "@/sim/types";
import { type SimController, useController } from "./controller";

// ───────── 건물 창문 텍스처 ─────────

let facadeTex: THREE.CanvasTexture | null = null;
function facadeTexture() {
  if (facadeTex) return facadeTex;
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 64;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#e7e2d8";
  g.fillRect(0, 0, 64, 64);
  const rng = new Rng(3);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      g.fillStyle = rng.next() < 0.18 ? "#c9d6e3" : "#4b5a6b";
      g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
    }
  facadeTex = new THREE.CanvasTexture(cv);
  facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping;
  facadeTex.colorSpace = THREE.SRGBColorSpace;
  return facadeTex;
}

function Building({ x, z, w, d, h, color }: { x: number; z: number; w: number; d: number; h: number; color: string }) {
  const mats = useMemo(() => {
    const base = facadeTexture();
    const side = (u: number) => {
      const t = base.clone();
      t.needsUpdate = true;
      t.repeat.set(Math.max(1, Math.round(u / 4)), Math.max(1, Math.round(h / 3.5)));
      return new THREE.MeshStandardMaterial({ color, map: t, roughness: 0.85 });
    };
    const roof = new THREE.MeshStandardMaterial({ color: "#6b6b6b", roughness: 0.9 });
    // BoxGeometry 면 순서: +x, -x, +y, -y, +z, -z
    return [side(d), side(d), roof, roof, side(w), side(w)];
  }, [w, d, h, color]);
  return (
    <mesh position={[x, h / 2, z]} material={mats} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

function Tree({ p, s }: { p: Vec2; s: number }) {
  return (
    <group position={[p.x, 0, p.y]} scale={s}>
      <mesh position={[0, 1.3, 0]} castShadow>
        <cylinderGeometry args={[0.15, 0.22, 2.6, 6]} />
        <meshStandardMaterial color="#5b4636" />
      </mesh>
      <mesh position={[0, 3.4, 0]} castShadow>
        <icosahedronGeometry args={[1.6, 0]} />
        <meshStandardMaterial color="#3f7d3a" flatShading />
      </mesh>
      <mesh position={[0.5, 4.3, 0.3]} castShadow>
        <icosahedronGeometry args={[1.1, 0]} />
        <meshStandardMaterial color="#4a8f43" flatShading />
      </mesh>
    </group>
  );
}

function Lamp({ p, dir }: { p: Vec2; dir: Vec2 }) {
  const rot = Math.atan2(dir.x, dir.y);
  return (
    <group position={[p.x, 0, p.y]} rotation={[0, rot, 0]}>
      <mesh position={[0, 3.5, 0]}>
        <cylinderGeometry args={[0.07, 0.1, 7, 6]} />
        <meshStandardMaterial color="#52525b" />
      </mesh>
      <mesh position={[0, 6.9, 0.9]}>
        <boxGeometry args={[0.12, 0.12, 1.8]} />
        <meshStandardMaterial color="#52525b" />
      </mesh>
      <mesh position={[0, 6.8, 1.7]}>
        <boxGeometry args={[0.35, 0.12, 0.6]} />
        <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={0.5} />
      </mesh>
    </group>
  );
}

/** 보도·연석·가로수·가로등·건물 */
export function CityDecor({ c }: { c: SimController }) {
  const cfg = c.applied.intersection;
  const net = c.sim.net;
  const decor = useMemo(() => {
    const at = (d: Dir, s: number, q: number): Vec2 => ({ x: OUT_DIR[d].x * s + rightOf(IN_DIR[d]).x * q, y: OUT_DIR[d].y * s + rightOf(IN_DIR[d]).y * q });
    const slipPts = net.paths.filter((p) => p.channelized).flatMap((p) => p.points.slice(2, -2));
    const nearSlip = (p: Vec2, r: number) => slipPts.some((q) => dist(p, q) < r) || net.polygons.some((pl) => pl.kind === "island" && pl.pts.some((q) => dist(p, q) < r * 0.8));
    const cwFar = net.half + 0.6 + CROSSWALK_WIDTH + 2;
    const curbs: { a: Vec2; b: Vec2 }[] = [];
    const trees: { p: Vec2; s: number }[] = [];
    const lamps: { p: Vec2; dir: Vec2 }[] = [];
    const rng = new Rng(11);
    for (const d of DIRS) {
      const info = armInfo(cfg, d);
      for (const [q, side] of [
        [info.win, 1],
        [-info.wout, -1],
      ] as const) {
        for (let s = net.half; s < net.armLength; s += 6) {
          const a = at(d, s, q);
          const b = at(d, Math.min(net.armLength, s + 6), q);
          if (!nearSlip(a, 4) && !nearSlip(b, 4)) curbs.push({ a, b });
        }
        let k = 0;
        for (let s = cwFar + 6; s < net.armLength - 4; s += 13, k++) {
          const p = at(d, s, q + side * 2.3);
          if (nearSlip(p, 8)) continue;
          if (k % 2 === 0) trees.push({ p, s: rng.range(0.85, 1.15) });
          else lamps.push({ p, dir: { x: rightOf(IN_DIR[d]).x * -side, y: rightOf(IN_DIR[d]).y * -side } });
        }
      }
    }
    // 블록 (사분면)
    const blocks: { x0: number; x1: number; z0: number; z1: number }[] = [];
    const halfNS = Math.max(...(["N", "S"] as Dir[]).flatMap((d) => [armInfo(cfg, d).win, armInfo(cfg, d).wout])) + 4.5;
    const halfEW = Math.max(...(["E", "W"] as Dir[]).flatMap((d) => [armInfo(cfg, d).win, armInfo(cfg, d).wout])) + 4.5;
    const buildings: { x: number; z: number; w: number; d: number; h: number; color: string }[] = [];
    const palette = ["#d6cfc2", "#bfc5cc", "#c9b9a3", "#a9b4bf", "#d9d4cc", "#b7a99a"];
    const brng = new Rng(7);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x0 = halfNS;
        const z0 = halfEW;
        blocks.push({ x0: sx * x0, x1: sx * (net.armLength + 20), z0: sz * z0, z1: sz * (net.armLength + 20) });
        for (let gx = 0; gx < 4; gx++)
          for (let gz = 0; gz < 4; gz++) {
            const w = brng.range(12, 20);
            const dd = brng.range(12, 20);
            const x = sx * (x0 + 6 + w / 2 + gx * 27);
            const z = sz * (z0 + 6 + dd / 2 + gz * 27);
            const skip = brng.next() < 0.12;
            if (skip || nearSlip({ x, y: z }, 22)) continue;
            const tall = gx + gz;
            buildings.push({ x, z, w, d: dd, h: brng.range(8, 14 + tall * 7), color: palette[Math.floor(brng.next() * palette.length)] });
          }
      }
    return { curbs, trees, lamps, blocks, buildings };
  }, [cfg, net]);

  const ext = net.armLength + 40;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[ext * 2.4, ext * 2.4]} />
        <meshStandardMaterial color="#6f7a5f" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[ext * 2, ext * 2]} />
        <meshStandardMaterial color="#a39d94" />
      </mesh>
      {decor.blocks.map((b, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[(b.x0 + b.x1) / 2, 0.005, (b.z0 + b.z1) / 2]} receiveShadow>
          <planeGeometry args={[Math.abs(b.x1 - b.x0), Math.abs(b.z1 - b.z0)]} />
          <meshStandardMaterial color="#8e8a82" />
        </mesh>
      ))}
      {decor.curbs.map((k, i) => {
        const L = dist(k.a, k.b);
        const ang = Math.atan2(k.b.y - k.a.y, k.b.x - k.a.x);
        return (
          <mesh key={i} position={[(k.a.x + k.b.x) / 2, 0.08, (k.a.y + k.b.y) / 2]} rotation={[0, -ang, 0]}>
            <boxGeometry args={[L, 0.16, 0.25]} />
            <meshStandardMaterial color="#d6d3cd" />
          </mesh>
        );
      })}
      {decor.trees.map((t, i) => (
        <Tree key={i} p={t.p} s={t.s} />
      ))}
      {decor.lamps.map((l, i) => (
        <Lamp key={i} p={l.p} dir={l.dir} />
      ))}
      {decor.buildings.map((b, i) => (
        <Building key={i} {...b} />
      ))}
    </group>
  );
}

// ───────── 교통 흐름 화살표 ─────────

const FLOW_COLOR = (q: number) => (q <= 4 ? "#22c55e" : q <= 10 ? "#eab308" : "#ef4444");

export function FlowArrows({ c }: { c: SimController }) {
  useController(c);
  const net = c.sim.net;
  const arrows = useMemo(() => {
    const out: { key: string; from: Dir; turn: Turn; pts: THREE.Vector3[]; end: THREE.Vector3; dir: THREE.Vector3; mid: THREE.Vector3 }[] = [];
    for (const d of DIRS)
      for (const t of ["L", "T", "R"] as Turn[]) {
        const cands = net.paths.filter((p) => p.from === d && p.turn === t);
        if (!cands.length) continue;
        const p: Path = cands[Math.floor((cands.length - 1) / 2)];
        const s0 = Math.max(0, p.turnStartS - (t === "T" ? 4 : 10));
        const s1 = Math.min(p.length, p.turnEndS + (t === "T" ? 4 : 8));
        const pts: THREE.Vector3[] = [];
        for (let s = s0; s <= s1; s += 1.5) {
          const q = pointAt(p, s).pos;
          pts.push(new THREE.Vector3(q.x, 0.45, q.y));
        }
        if (pts.length < 2) continue;
        const end = pts[pts.length - 1];
        const dir = end.clone().sub(pts[pts.length - 2]).normalize();
        out.push({ key: `${d}${t}`, from: d, turn: t, pts: pts.slice(0, -1), end, dir, mid: pts[Math.floor(pts.length * 0.45)] });
      }
    return out;
  }, [net]);
  const flow = c.sim.moveFlow();
  const q = c.sim.queueByDir;
  return (
    <group>
      {arrows.map((a) => {
        const color = FLOW_COLOR(q[a.from]);
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.dir);
        const f = flow[a.key] ?? 0;
        return (
          <group key={a.key}>
            <Line points={a.pts} color={color} lineWidth={5} transparent opacity={0.8} />
            <mesh position={a.end} quaternion={quat}>
              <coneGeometry args={[0.9, 2.2, 12]} />
              <meshBasicMaterial color={color} transparent opacity={0.9} />
            </mesh>
            {f > 0 && (
              <Html position={a.mid} center distanceFactor={90} zIndexRange={[5, 0]}>
                <div className="pointer-events-none whitespace-nowrap rounded bg-zinc-950/85 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow">{f.toFixed(0)}대/분</div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}
