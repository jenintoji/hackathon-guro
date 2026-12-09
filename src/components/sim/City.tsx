"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { add, armInfo, bezier, CROSSWALK_WIDTH, dist, IN_DIR, mul, OUT_DIR, rightOf, turnTarget } from "@/sim/geometry";
import { Rng } from "@/sim/rng";
import { DIRS, type Dir, type Vec2 } from "@/sim/types";
import type { SimController } from "./controller";
import { glowMat, nightOnly } from "./night";
import { groundSurfaceRef } from "./weather";
import { barkTexture, BILLBOARD_COUNT, billboardTexture, facadeEmissive, facadeMaps, glowTexture, leafTexture, paverPbr, type FacadeKind } from "./textures";

/** 보도 높이 (차도보다 15cm 높음, 연석으로 구분) */
export const SIDEWALK_Y = 0.15;

// 주간 도심 배경: 보도블록·연석·가로수·가로등·가드레일·건물(사무동/커튼월/아파트)·원경 빌딩

// ───────── 재질 ─────────

const roofMat = new THREE.MeshStandardMaterial({ color: "#9a9c9f", roughness: 0.95 });
const roofUnitMat = new THREE.MeshStandardMaterial({ color: "#c9cbcd", roughness: 0.7, metalness: 0.2 });
const curbMat = new THREE.MeshStandardMaterial({ color: "#cfccc4", roughness: 0.78 });
const metalMat = new THREE.MeshStandardMaterial({ color: "#8c939b", metalness: 0.6, roughness: 0.45 });
const lampHeadMat = glowMat(new THREE.MeshStandardMaterial({ color: "#e9eef2", emissive: "#ffe2b0", roughness: 0.4 }), 0, 4);
let trunkMat: THREE.MeshStandardMaterial | null = null;
let leafMats: THREE.MeshStandardMaterial[] | null = null;
function treeMats() {
  if (!trunkMat) trunkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1 });
  if (!leafMats) leafMats = ["#ffffff", "#e8f0d8", "#d4e0c0", "#f2f5e6"].map((c) => new THREE.MeshStandardMaterial({ color: c, map: leafTexture(), roughness: 0.95 }));
  return { trunk: trunkMat, leaves: leafMats };
}
/** 잎 덩어리: 구를 노이즈로 울퉁불퉁하게 */
const leafGeos = [0, 1, 2].map((k) => {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.16 * Math.sin(v.x * 5.1 + k) * Math.sin(v.y * 4.3 + k * 2) + 0.1 * Math.sin(v.z * 7.7 + k * 3) + 0.05 * Math.sin((v.x + v.y) * 13);
    v.multiplyScalar(n);
    p.setXYZ(i, v.x, v.y * 0.85, v.z);
  }
  g.computeVertexNormals();
  return g;
});
const branchGeo = new THREE.CylinderGeometry(0.04, 0.08, 1, 6).translate(0, 0.5, 0);
const planterMat = new THREE.MeshStandardMaterial({ color: "#7a6a58", roughness: 1 });

const facadeCache = new Map<string, THREE.MeshStandardMaterial>();
function facadeMaterial(kind: FacadeKind, variant: number, rx: number, ry: number) {
  const key = `${kind}-${variant}-${rx.toFixed(1)}-${ry.toFixed(1)}`;
  let m = facadeCache.get(key);
  if (!m) {
    const base = facadeMaps(kind, variant);
    const [map, roughnessMap, emissiveMap] = [base.map, base.roughnessMap, facadeEmissive(kind, variant)].map((t) => {
      const c = t.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(rx, ry);
      c.needsUpdate = true;
      return c;
    });
    m = glowMat(new THREE.MeshStandardMaterial({ map, roughnessMap, emissiveMap, emissive: "#ffffff", roughness: 1, metalness: kind === "glass" ? 0.35 : 0.08, envMapIntensity: 1.3 }), 0, 1.15);
    facadeCache.set(key, m);
  }
  return m;
}

interface Bld {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: FacadeKind;
  variant: number;
  units: { x: number; z: number; s: number }[];
  billboard: { idx: number; nx: number; nz: number; y: number } | null;
}

function Building({ b }: { b: Bld }) {
  const mats = useMemo(() => {
    const ry = b.h / 48;
    const sx = facadeMaterial(b.kind, b.variant, Math.max(1, Math.round(b.d / 13)), ry);
    const sz = facadeMaterial(b.kind, b.variant, Math.max(1, Math.round(b.w / 13)), ry);
    // BoxGeometry 면 순서: +x, -x, +y, -y, +z, -z
    return [sx, sx, roofMat, roofMat, sz, sz];
  }, [b]);
  const bb = b.billboard;
  const bbMat = useMemo(() => {
    if (!bb) return null;
    const t = billboardTexture(bb.idx);
    return glowMat(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: "#ffffff", roughness: 0.6 }), 0, 0.9);
  }, [bb]);
  return (
    <group>
      <mesh position={[b.x, b.h / 2, b.z]} material={mats} castShadow receiveShadow>
        <boxGeometry args={[b.w, b.h, b.d]} />
      </mesh>
      {/* 옥상 파라펫 + 설비 */}
      <mesh position={[b.x, b.h + 0.5, b.z]} material={roofMat}>
        <boxGeometry args={[b.w + 0.3, 1, b.d + 0.3]} />
      </mesh>
      {b.units.map((u, i) => (
        <mesh key={i} position={[b.x + u.x, b.h + 1 + u.s / 2, b.z + u.z]} material={roofUnitMat} castShadow>
          <boxGeometry args={[u.s * 1.6, u.s, u.s]} />
        </mesh>
      ))}
      {bb && bbMat && (
        <mesh position={[b.x + bb.nx * (b.w / 2 + 0.1), bb.y, b.z + bb.nz * (b.d / 2 + 0.1)]} rotation={[0, Math.atan2(bb.nx, bb.nz), 0]} material={bbMat}>
          <planeGeometry args={[Math.min(10, (bb.nx ? b.d : b.w) * 0.7), 5.5]} />
        </mesh>
      )}
    </group>
  );
}

/** 원경 빌딩 (인스턴스, 색만 다르게) */
function Skyline() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => {
    const rng = new Rng(21);
    const out: { x: number; z: number; w: number; d: number; h: number; c: THREE.Color }[] = [];
    const tones = ["#c9ccd0", "#b8c3cc", "#d6d0c4", "#a9b7c4", "#e2ddd3", "#9fb0bf"];
    for (let i = 0; i < 300; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = rng.range(230, 560);
      const far = (r - 230) / 330;
      out.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, w: rng.range(14, 34), d: rng.range(14, 34), h: rng.range(25, 70) + far * rng.range(30, 140), c: new THREE.Color(tones[Math.floor(rng.next() * tones.length)]) });
    }
    return out;
  }, []);
  const mat = useMemo(() => {
    const [map, emissiveMap] = [facadeMaps("office", 1).map, facadeEmissive("office", 1)].map((t) => {
      const c = t.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(2, 3);
      c.needsUpdate = true;
      return c;
    });
    return glowMat(new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: "#ffffff", roughness: 0.6, metalness: 0.1 }), 0, 0.7);
  }, []);
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    items.forEach((b, i) => {
      m.compose(new THREE.Vector3(b.x, b.h / 2, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.h, b.d));
      im.setMatrixAt(i, m);
      im.setColorAt(i, b.c);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }, [items]);
  return (
    <instancedMesh ref={ref} args={[undefined, mat, items.length]}>
      <boxGeometry args={[1, 1, 1]} />
    </instancedMesh>
  );
}

/** 가로수(느티나무·은행나무 느낌): 줄기 + 가지 + 울퉁불퉁한 잎 덩어리 여러 개 + 보호틀 */
function Tree({ p, s, seed }: { p: Vec2; s: number; seed: number }) {
  const { trunk, leaves } = treeMats();
  const parts = useMemo(() => {
    const rng = new Rng(seed);
    const n = 7 + Math.floor(rng.next() * 4);
    const blobs = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const r = i === 0 ? 0 : rng.range(0.7, 1.5);
      return {
        x: Math.cos(a) * r,
        y: i === 0 ? 6.2 : rng.range(4.6, 6.6),
        z: Math.sin(a) * r,
        r: i === 0 ? 1.7 : rng.range(0.9, 1.4),
        m: leaves[Math.floor(rng.next() * leaves.length)],
        g: leafGeos[i % 3],
        ry: rng.next() * Math.PI,
      };
    });
    const branches = blobs.slice(1, 5).map((b) => {
      const len = Math.hypot(b.x, b.y - 3.4, b.z);
      return { b, len, rot: new THREE.Euler(Math.atan2(Math.hypot(b.x, b.z), b.y - 3.4) * Math.sign(b.z || 1), 0, 0), yaw: Math.atan2(b.x, b.z) };
    });
    return { blobs, branches };
  }, [seed, leaves]);
  return (
    <group position={[p.x, 0, p.y]} scale={s}>
      <mesh position={[0, 0.1, 0]} material={planterMat} receiveShadow>
        <boxGeometry args={[1.3, 0.2, 1.3]} />
      </mesh>
      <mesh position={[0, 1.8, 0]} material={trunk} castShadow>
        <cylinderGeometry args={[0.12, 0.2, 3.6, 8]} />
      </mesh>
      {parts.branches.map(({ b, len, yaw }, i) => (
        <group key={i} position={[0, 3.4, 0]} rotation={[0, yaw, 0]}>
          <mesh geometry={branchGeo} material={trunk} scale={[1, len * 0.85, 1]} rotation={[Math.atan2(Math.hypot(b.x, b.z), b.y - 3.4), 0, 0]} />
        </group>
      ))}
      {parts.blobs.map((b, i) => (
        <mesh key={i} geometry={b.g} material={b.m} position={[b.x, b.y, b.z]} scale={b.r} rotation={[0, b.ry, 0]} castShadow receiveShadow />
      ))}
    </group>
  );
}

function Lamp({ p, dir }: { p: Vec2; dir: Vec2 }) {
  const rot = Math.atan2(dir.x, dir.y);
  return (
    <group position={[p.x, 0, p.y]} rotation={[0, rot, 0]}>
      <mesh position={[0, 4.5, 0]} material={metalMat} castShadow>
        <cylinderGeometry args={[0.08, 0.13, 9, 10]} />
      </mesh>
      <mesh position={[0, 8.9, 1.1]} rotation={[0.12, 0, 0]} material={metalMat}>
        <boxGeometry args={[0.1, 0.1, 2.2]} />
      </mesh>
      <mesh position={[0, 8.95, 2.15]} material={lampHeadMat}>
        <boxGeometry args={[0.4, 0.14, 0.8]} />
      </mesh>
    </group>
  );
}

/** 보도 가드레일 (기둥 인스턴스 + 난간) */
function Railings({ rails }: { rails: { a: Vec2; b: Vec2 }[] }) {
  const postRef = useRef<THREE.InstancedMesh>(null);
  const posts = useMemo(() => {
    const out: Vec2[] = [];
    for (const r of rails) {
      const L = dist(r.a, r.b);
      const n = Math.max(1, Math.round(L / 2));
      for (let i = 0; i <= n; i++) out.push({ x: r.a.x + ((r.b.x - r.a.x) * i) / n, y: r.a.y + ((r.b.y - r.a.y) * i) / n });
    }
    return out;
  }, [rails]);
  useLayoutEffect(() => {
    const im = postRef.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    posts.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p.x, 0.55, p.y)));
    im.instanceMatrix.needsUpdate = true;
  }, [posts]);
  return (
    <group>
      <instancedMesh key={posts.length} ref={postRef} args={[undefined, metalMat, posts.length]}>
        <cylinderGeometry args={[0.04, 0.04, 1.1, 6]} />
      </instancedMesh>
      {rails.map((r, i) => {
        const L = dist(r.a, r.b);
        const ang = Math.atan2(r.b.y - r.a.y, r.b.x - r.a.x);
        return [1.05, 0.55].map((y) => (
          <mesh key={`${i}-${y}`} position={[(r.a.x + r.b.x) / 2, y, (r.a.y + r.b.y) / 2]} rotation={[0, -ang, 0]} material={metalMat}>
            <boxGeometry args={[L, 0.06, 0.06]} />
          </mesh>
        ));
      })}
    </group>
  );
}

/** 보도 (차도보다 높은 판, UV = 미터 → 보도블록 반복) */
function Pavement({ pts }: { pts: Vec2[] }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    pts.forEach((q, i) => (i ? s.lineTo(q.x, -q.y) : s.moveTo(q.x, -q.y)));
    s.closePath();
    return new THREE.ShapeGeometry(s);
  }, [pts]);
  const tex = useMemo(() => paverPbr(), []);
  return (
    <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, SIDEWALK_Y, 0]} receiveShadow>
      <meshStandardMaterial ref={groundSurfaceRef} map={tex.map} roughnessMap={tex.roughnessMap} normalMap={tex.normalMap} color="#d8d2c8" roughness={1} side={THREE.DoubleSide} />
    </mesh>
  );
}

function inside(p: Vec2, poly: Vec2[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** 연석: 화강석 경계석(폭 25cm, 높이 20cm)을 1m 단위로 이어 붙임. 보도·교통섬·분리대 쪽으로 붙여 차도 면을 드러냄 */
function CurbStones({ lines }: { lines: { pts: Vec2[]; poly: Vec2[] }[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const stones = useMemo(() => {
    const out: { x: number; z: number; ang: number; len: number }[] = [];
    for (const { pts, poly } of lines)
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const L = dist(a, b);
        if (L < 0.05) continue;
        const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
        let n = { x: -u.y, y: u.x };
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (!inside({ x: mid.x + n.x * 0.4, y: mid.y + n.y * 0.4 }, poly)) n = { x: -n.x, y: -n.y };
        const k = Math.max(1, Math.ceil(L / 1.0));
        const seg = L / k;
        for (let j = 0; j < k; j++) {
          const s = (j + 0.5) * seg;
          out.push({ x: a.x + u.x * s + n.x * 0.12, z: a.y + u.y * s + n.y * 0.12, ang: Math.atan2(u.y, u.x), len: Math.max(0.1, seg - 0.015) });
        }
      }
    return out;
  }, [lines]);
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    stones.forEach((st, i) => {
      q.setFromAxisAngle(up, -st.ang);
      m.compose(new THREE.Vector3(st.x, SIDEWALK_Y + 0.03 - 0.1, st.z), q, new THREE.Vector3(st.len, 1, 1));
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
  }, [stones]);
  const geo = useMemo(() => {
    // 위 모서리를 둥글게 깎은 단면을 길이 방향(x)으로 뽑음
    const sh = new THREE.Shape();
    const w = 0.25;
    const h = 0.2;
    const r = 0.035;
    sh.moveTo(-w / 2, -h / 2);
    sh.lineTo(w / 2, -h / 2);
    sh.lineTo(w / 2, h / 2 - r);
    sh.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    sh.lineTo(-w / 2 + r, h / 2);
    sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 3 });
    g.translate(0, 0, -0.5);
    g.rotateY(Math.PI / 2); // 뽑은 방향(z) → x
    return g;
  }, []);
  return <instancedMesh key={stones.length} ref={ref} args={[geo, curbMat, stones.length]} castShadow receiveShadow />;
}

/** 야간 가로등 불빛이 바닥에 퍼지는 모습 (밤에만 보임) */
let poolMat: THREE.MeshBasicMaterial | null = null;
function lampPoolMat() {
  if (!poolMat) poolMat = nightOnly(new THREE.MeshBasicMaterial({ color: "#ffcf8f", map: glowTexture(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  return poolMat;
}
function LampPools({ lamps }: { lamps: { p: Vec2; dir: Vec2 }[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => lampPoolMat(), []);
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    lamps.forEach((l, i) => {
      const L = Math.hypot(l.dir.x, l.dir.y) || 1;
      m.compose(new THREE.Vector3(l.p.x + (l.dir.x / L) * 2.4, SIDEWALK_Y + 0.05, l.p.y + (l.dir.y / L) * 2.4), q, new THREE.Vector3(18, 18, 1));
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
  }, [lamps]);
  return (
    <instancedMesh key={lamps.length} ref={ref} args={[undefined, mat, lamps.length]} renderOrder={4} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </instancedMesh>
  );
}

/** 보도·연석·가로수·가로등·가드레일·빌딩 */
export function City({ c }: { c: SimController }) {
  const cfg = c.applied.intersection;
  const net = c.sim.net;
  const decor = useMemo(() => {
    const at = (d: Dir, s: number, q: number): Vec2 => ({ x: OUT_DIR[d].x * s + rightOf(IN_DIR[d]).x * q, y: OUT_DIR[d].y * s + rightOf(IN_DIR[d]).y * q });
    const slipPts = net.paths.filter((p) => p.channelized).flatMap((p) => p.points.slice(2, -2));
    const nearSlip = (p: Vec2, r: number) => slipPts.some((q) => dist(p, q) < r) || net.polygons.some((pl) => pl.kind === "island" && pl.pts.some((q) => dist(p, q) < r * 0.8));
    const cwFar = net.half + 0.6 + CROSSWALK_WIDTH + 2;
    // 보도: 사분면마다 두 도로 가장자리 사이. 모서리는 둥글게(반경 5m), 교통섬 우회전로가 있으면 그 바깥 곡선을 따름
    const FAR = net.armLength + 20;
    const sidewalks: Vec2[][] = [];
    const curbLines: { pts: Vec2[]; poly: Vec2[] }[] = [];
    for (const d of DIRS) {
      const t = turnTarget(d, "R");
      const wi = armInfo(cfg, d).win;
      const wo = armInfo(cfg, t).wout;
      const K0 = add(mul(rightOf(IN_DIR[d]), wi), mul(rightOf(IN_DIR[t]), -wo));
      const corner = net.slipOuter[d] ?? bezier(add(K0, mul(OUT_DIR[d], 5)), K0, add(K0, mul(OUT_DIR[t], 5)), 10);
      const edge = [at(d, FAR, wi), ...corner, add(mul(OUT_DIR[t], FAR), mul(rightOf(IN_DIR[t]), -wo))];
      const poly = [...edge, add(mul(OUT_DIR[d], FAR), mul(OUT_DIR[t], FAR))];
      sidewalks.push(poly);
      curbLines.push({ pts: edge, poly });
    }
    for (const pl of net.polygons)
      if (pl.kind === "island" || pl.kind === "median") curbLines.push({ pts: [...pl.pts, pl.pts[0]], poly: pl.pts });
    const rails: { a: Vec2; b: Vec2 }[] = [];
    const trees: { p: Vec2; s: number; seed: number }[] = [];
    const lamps: { p: Vec2; dir: Vec2 }[] = [];
    const rng = new Rng(11);
    for (const d of DIRS) {
      const info = armInfo(cfg, d);
      for (const [q, side] of [
        [info.win, 1],
        [-info.wout, -1],
      ] as const) {
        // 교차로 인근 보도 가드레일 (횡단보도 구간 제외)
        const ra = at(d, cwFar + 1.5, q + side * 0.5);
        const rb = at(d, cwFar + 24, q + side * 0.5);
        if (!nearSlip(ra, 6) && !nearSlip(rb, 6)) rails.push({ a: ra, b: rb });
        let k = 0;
        for (let s = cwFar + 6; s < net.armLength - 4; s += 11, k++) {
          const p = at(d, s, q + side * 2.3);
          if (nearSlip(p, 8)) continue;
          if (k % 3 !== 1) trees.push({ p, s: rng.range(0.85, 1.15), seed: Math.floor(rng.next() * 1e6) });
          else lamps.push({ p, dir: { x: rightOf(IN_DIR[d]).x * -side, y: rightOf(IN_DIR[d]).y * -side } });
        }
      }
    }

    // 블록 (사분면) + 빌딩
    const blocks: { x0: number; x1: number; z0: number; z1: number }[] = [];
    const halfNS = Math.max(...(["N", "S"] as Dir[]).flatMap((d) => [armInfo(cfg, d).win, armInfo(cfg, d).wout])) + 4.5;
    const halfEW = Math.max(...(["E", "W"] as Dir[]).flatMap((d) => [armInfo(cfg, d).win, armInfo(cfg, d).wout])) + 4.5;
    const buildings: Bld[] = [];
    const brng = new Rng(7);
    const kinds: FacadeKind[] = ["office", "glass", "resi"];
    let bbIdx = 0;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        blocks.push({ x0: sx * halfNS, x1: sx * (net.armLength + 20), z0: sz * halfEW, z1: sz * (net.armLength + 20) });
        for (let gx = 0; gx < 4; gx++)
          for (let gz = 0; gz < 4; gz++) {
            const w = brng.range(13, 22);
            const dd = brng.range(13, 22);
            const x = sx * (halfNS + 6 + w / 2 + gx * 28);
            const z = sz * (halfEW + 6 + dd / 2 + gz * 28);
            const skip = brng.next() < 0.1;
            if (skip || nearSlip({ x, y: z }, 22)) continue;
            const ring = Math.max(gx, gz);
            const h = brng.range(16, 30) + ring * brng.range(10, 26) + (brng.next() < 0.18 ? 40 : 0);
            const kind = kinds[Math.floor(brng.next() * 3)];
            const units = Array.from({ length: 1 + Math.floor(brng.next() * 3) }, () => ({ x: brng.range(-w / 4, w / 4), z: brng.range(-dd / 4, dd / 4), s: brng.range(1.2, 2.4) }));
            let billboard: Bld["billboard"] = null;
            if ((gx === 0 || gz === 0) && kind !== "glass" && brng.next() < 0.35) {
              const facingNS = gx === 0;
              billboard = { idx: bbIdx++ % BILLBOARD_COUNT, nx: facingNS ? -sx : 0, nz: facingNS ? 0 : -sz, y: Math.min(h - 4, brng.range(9, 14)) };
            }
            buildings.push({ x, z, w, d: dd, h, kind, variant: Math.floor(brng.next() * 3), units, billboard });
          }
      }
    return { sidewalks, curbLines, rails, trees, lamps, blocks, buildings };
  }, [cfg, net]);

  const ext = net.armLength + 40;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]} receiveShadow>
        <planeGeometry args={[1400, 1400]} />
        <meshStandardMaterial ref={groundSurfaceRef} color="#9c9a92" roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[ext * 2, ext * 2]} />
        <meshStandardMaterial ref={groundSurfaceRef} color="#5a5c60" roughness={0.95} />
      </mesh>
      {decor.sidewalks.map((pts, i) => (
        <Pavement key={i} pts={pts} />
      ))}
      <CurbStones lines={decor.curbLines} />
      <group position={[0, SIDEWALK_Y, 0]}>
        <Railings rails={decor.rails} />
        {decor.trees.map((t, i) => (
          <Tree key={i} p={t.p} s={t.s} seed={t.seed} />
        ))}
        {decor.lamps.map((l, i) => (
          <Lamp key={i} p={l.p} dir={l.dir} />
        ))}
      </group>
      <LampPools lamps={decor.lamps} />
      {decor.buildings.map((b, i) => (
        <Building key={i} b={b} />
      ))}
      <Skyline />
    </group>
  );
}
