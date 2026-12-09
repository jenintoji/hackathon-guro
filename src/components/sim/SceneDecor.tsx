"use client";

import { Html, Line } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { pointAt } from "@/sim/geometry";
import { DIRS, type Dir, type Path, type Turn } from "@/sim/types";
import { type SimController, useController } from "./controller";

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
              <Html position={a.mid} center zIndexRange={[5, 0]}>
                <div className="pointer-events-none whitespace-nowrap rounded bg-zinc-950/85 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow">{f.toFixed(0)}대/분</div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}
