"use client";

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { armInfo, CROSSWALK_WIDTH, dist, IN_DIR, OUT_DIR, rightOf } from "@/sim/geometry";
import { Rng } from "@/sim/rng";
import { DIRS, type Dir, type Vec2 } from "@/sim/types";
import type { SimController } from "./controller";
import { BILLBOARD_COUNT, billboardTexture, facadeTextures, glowTexture, skyTexture, type FacadeKind } from "./textures";

// 야간 도심 배경: 고층 빌딩(창문 조명)·옥외 광고판·원경 스카이라인·가로등 빛·가드레일

// ───────── 재질 ─────────

const roofMat = new THREE.MeshStandardMaterial({ color: "#0b0d12", roughness: 0.9 });
const aviationMat = new THREE.MeshBasicMaterial({ color: "#ff2b2b", toneMapped: false });
const crownColors = ["#38bdf8", "#e879f9", "#fbbf24", "#f472b6", "#a78bfa"];
const crownMats = crownColors.map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));

function facadeMaterial(kind: FacadeKind, rx: number, ry: number) {
  const base = facadeTextures(kind);
  const map = base.map.clone();
  const emi = base.emissive.clone();
  for (const t of [map, emi]) {
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({ map, emissiveMap: emi, emissive: "#ffffff", emissiveIntensity: 0.95, roughness: 0.55, metalness: 0.35 });
}

interface Bld {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: FacadeKind;
  crown: number; // -1 없음
  billboard: { idx: number; nx: number; nz: number; y: number } | null;
}

function Building({ b }: { b: Bld }) {
  const mats = useMemo(() => {
    const ry = b.h / 48;
    const sx = facadeMaterial(b.kind, Math.max(1, b.d / 13), ry);
    const sz = facadeMaterial(b.kind, Math.max(1, b.w / 13), ry);
    // BoxGeometry 면 순서: +x, -x, +y, -y, +z, -z
    return [sx, sx, roofMat, roofMat, sz, sz];
  }, [b]);
  const bb = b.billboard;
  const bbTex = useMemo(() => (bb ? billboardTexture(bb.idx) : null), [bb]);
  return (
    <group>
      <mesh position={[b.x, b.h / 2, b.z]} material={mats}>
        <boxGeometry args={[b.w, b.h, b.d]} />
      </mesh>
      {b.crown >= 0 && (
        <mesh position={[b.x, b.h - 1.2, b.z]} material={crownMats[b.crown]}>
          <boxGeometry args={[b.w + 0.3, 0.5, b.d + 0.3]} />
        </mesh>
      )}
      {b.h > 55 &&
        [-1, 1].map((s) => (
          <mesh key={s} position={[b.x + (s * b.w) / 2.4, b.h + 0.6, b.z + (s * b.d) / 2.4]} material={aviationMat}>
            <sphereGeometry args={[0.45, 8, 6]} />
          </mesh>
        ))}
      {bb && bbTex && (
        <mesh position={[b.x + bb.nx * (b.w / 2 + 0.08), bb.y, b.z + bb.nz * (b.d / 2 + 0.08)]} rotation={[0, Math.atan2(bb.nx, bb.nz), 0]}>
          <planeGeometry args={[Math.min(10, (bb.nx ? b.d : b.w) * 0.75), 6]} />
          <meshBasicMaterial map={bbTex} toneMapped={false} color="#d8d8d8" />
        </mesh>
      )}
    </group>
  );
}

/** 원경 스카이라인 (인스턴스) */
function Skyline() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => {
    const rng = new Rng(21);
    const out: { x: number; z: number; w: number; d: number; h: number }[] = [];
    for (let i = 0; i < 320; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = rng.range(230, 560);
      const far = (r - 230) / 330;
      out.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, w: rng.range(14, 34), d: rng.range(14, 34), h: rng.range(25, 70) + far * rng.range(30, 150) });
    }
    return out;
  }, []);
  const mat = useMemo(() => facadeMaterial("glass", 2, 4), []);
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    items.forEach((b, i) => {
      m.compose(new THREE.Vector3(b.x, b.h / 2, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.h, b.d));
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
  }, [items]);
  return (
    <instancedMesh ref={ref} args={[undefined, mat, items.length]}>
      <boxGeometry args={[1, 1, 1]} />
    </instancedMesh>
  );
}

function Tree({ p, s }: { p: Vec2; s: number }) {
  return (
    <group position={[p.x, 0, p.y]} scale={s}>
      <mesh position={[0, 1.3, 0]}>
        <cylinderGeometry args={[0.15, 0.22, 2.6, 6]} />
        <meshStandardMaterial color="#3a2d24" />
      </mesh>
      <mesh position={[0, 3.4, 0]}>
        <icosahedronGeometry args={[1.6, 0]} />
        <meshStandardMaterial color="#1f4a2a" flatShading />
      </mesh>
      <mesh position={[0.5, 4.3, 0.3]}>
        <icosahedronGeometry args={[1.1, 0]} />
        <meshStandardMaterial color="#285a33" flatShading />
      </mesh>
    </group>
  );
}

const lampHeadMat = new THREE.MeshBasicMaterial({ color: "#ffe2a8", toneMapped: false });
const lampPoleMat = new THREE.MeshStandardMaterial({ color: "#3b4048", metalness: 0.5, roughness: 0.5 });

function Lamp({ p, dir }: { p: Vec2; dir: Vec2 }) {
  const rot = Math.atan2(dir.x, dir.y);
  return (
    <group position={[p.x, 0, p.y]} rotation={[0, rot, 0]}>
      <mesh position={[0, 4, 0]} material={lampPoleMat}>
        <cylinderGeometry args={[0.08, 0.12, 8, 8]} />
      </mesh>
      <mesh position={[0, 7.9, 1.0]} material={lampPoleMat}>
        <boxGeometry args={[0.12, 0.12, 2.0]} />
      </mesh>
      <mesh position={[0, 7.8, 1.9]} material={lampHeadMat}>
        <boxGeometry args={[0.38, 0.12, 0.7]} />
      </mesh>
    </group>
  );
}

/** 가로등 아래 바닥 빛 (가산 혼합 데칼, 인스턴스) */
function LightPools({ spots }: { spots: Vec2[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: glowTexture(), color: "#ffb35c", transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    [],
  );
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    spots.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, 0.04, p.y), q, new THREE.Vector3(18, 18, 1));
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
  }, [spots]);
  return (
    <instancedMesh key={spots.length} ref={ref} args={[undefined, mat, spots.length]} renderOrder={2}>
      <planeGeometry args={[1, 1]} />
    </instancedMesh>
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
      <instancedMesh key={posts.length} ref={postRef} args={[undefined, lampPoleMat, posts.length]}>
        <cylinderGeometry args={[0.04, 0.04, 1.1, 6]} />
      </instancedMesh>
      {rails.map((r, i) => {
        const L = dist(r.a, r.b);
        const ang = Math.atan2(r.b.y - r.a.y, r.b.x - r.a.x);
        return [1.05, 0.55].map((y) => (
          <mesh key={`${i}-${y}`} position={[(r.a.x + r.b.x) / 2, y, (r.a.y + r.b.y) / 2]} rotation={[0, -ang, 0]} material={lampPoleMat}>
            <boxGeometry args={[L, 0.06, 0.06]} />
          </mesh>
        ));
      })}
    </group>
  );
}

/** 하늘 돔 */
export function NightSky() {
  const tex = useMemo(() => skyTexture(), []);
  const stars = useRef<THREE.Points>(null);
  const starGeo = useMemo(() => {
    const rng = new Rng(4);
    const pts: number[] = [];
    for (let i = 0; i < 600; i++) {
      const a = rng.next() * Math.PI * 2;
      const e = rng.range(0.25, 1.45);
      pts.push(Math.cos(a) * Math.cos(e) * 900, Math.sin(e) * 900, Math.sin(a) * Math.cos(e) * 900);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  useFrame(({ clock }) => {
    if (stars.current) (stars.current.material as THREE.PointsMaterial).opacity = 0.55 + 0.15 * Math.sin(clock.elapsedTime * 0.7);
    aviationMat.color.set(Math.floor(clock.elapsedTime * 1.2) % 2 ? "#ff2b2b" : "#4a0a0a");
  });
  return (
    <group>
      <mesh>
        <sphereGeometry args={[1000, 32, 16]} />
        <meshBasicMaterial map={tex} side={THREE.BackSide} fog={false} depthWrite={false} toneMapped={false} />
      </mesh>
      <points ref={stars} geometry={starGeo}>
        <pointsMaterial color="#cfd8ff" size={1.6} sizeAttenuation={false} transparent opacity={0.6} fog={false} />
      </points>
    </group>
  );
}

/** 보도·연석·가로수·가로등·가드레일·빌딩 */
export function CityNight({ c }: { c: SimController }) {
  const cfg = c.applied.intersection;
  const net = c.sim.net;
  const decor = useMemo(() => {
    const at = (d: Dir, s: number, q: number): Vec2 => ({ x: OUT_DIR[d].x * s + rightOf(IN_DIR[d]).x * q, y: OUT_DIR[d].y * s + rightOf(IN_DIR[d]).y * q });
    const slipPts = net.paths.filter((p) => p.channelized).flatMap((p) => p.points.slice(2, -2));
    const nearSlip = (p: Vec2, r: number) => slipPts.some((q) => dist(p, q) < r) || net.polygons.some((pl) => pl.kind === "island" && pl.pts.some((q) => dist(p, q) < r * 0.8));
    const cwFar = net.half + 0.6 + CROSSWALK_WIDTH + 2;
    const curbs: { a: Vec2; b: Vec2 }[] = [];
    const rails: { a: Vec2; b: Vec2 }[] = [];
    const trees: { p: Vec2; s: number }[] = [];
    const lamps: { p: Vec2; dir: Vec2 }[] = [];
    const pools: Vec2[] = [];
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
        // 교차로 인근 보도 가드레일 (횡단보도 구간 제외)
        const r0 = cwFar + 1.5;
        const r1 = cwFar + 24;
        const ra = at(d, r0, q + side * 0.5);
        const rb = at(d, r1, q + side * 0.5);
        if (!nearSlip(ra, 6) && !nearSlip(rb, 6)) rails.push({ a: ra, b: rb });
        let k = 0;
        for (let s = cwFar + 6; s < net.armLength - 4; s += 13, k++) {
          const p = at(d, s, q + side * 2.3);
          if (nearSlip(p, 8)) continue;
          if (k % 2 === 0) trees.push({ p, s: rng.range(0.85, 1.15) });
          else {
            const dir = { x: rightOf(IN_DIR[d]).x * -side, y: rightOf(IN_DIR[d]).y * -side };
            lamps.push({ p, dir });
            pools.push({ x: p.x + dir.x * 3, y: p.y + dir.y * 3 });
          }
        }
      }
    }
    // 교차로 중앙 조명
    pools.push({ x: 0, y: 0 }, { x: net.half * 0.6, y: net.half * 0.6 }, { x: -net.half * 0.6, y: -net.half * 0.6 });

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
            const h = brng.range(18, 34) + ring * brng.range(12, 30) + (brng.next() < 0.18 ? 45 : 0);
            const kind = kinds[Math.floor(brng.next() * 3)];
            const crown = h > 50 && brng.next() < 0.5 ? Math.floor(brng.next() * crownMats.length) : -1;
            // 도로를 바라보는 첫 줄 건물: 옥외 광고판
            let billboard: Bld["billboard"] = null;
            if ((gx === 0 || gz === 0) && brng.next() < 0.6) {
              const facingNS = gx === 0;
              billboard = { idx: bbIdx++ % BILLBOARD_COUNT, nx: facingNS ? -sx : 0, nz: facingNS ? 0 : -sz, y: Math.min(h - 4, brng.range(9, 16)) };
            }
            buildings.push({ x, z, w, d: dd, h, kind, crown, billboard });
          }
      }
    return { curbs, rails, trees, lamps, pools, blocks, buildings };
  }, [cfg, net]);

  const ext = net.armLength + 40;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
        <planeGeometry args={[1400, 1400]} />
        <meshStandardMaterial color="#0c0d12" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <planeGeometry args={[ext * 2, ext * 2]} />
        <meshStandardMaterial color="#34353c" roughness={0.9} />
      </mesh>
      {decor.blocks.map((b, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[(b.x0 + b.x1) / 2, 0.005, (b.z0 + b.z1) / 2]}>
          <planeGeometry args={[Math.abs(b.x1 - b.x0), Math.abs(b.z1 - b.z0)]} />
          <meshStandardMaterial color="#25262c" />
        </mesh>
      ))}
      {decor.curbs.map((k, i) => {
        const L = dist(k.a, k.b);
        const ang = Math.atan2(k.b.y - k.a.y, k.b.x - k.a.x);
        return (
          <mesh key={i} position={[(k.a.x + k.b.x) / 2, 0.08, (k.a.y + k.b.y) / 2]} rotation={[0, -ang, 0]}>
            <boxGeometry args={[L, 0.16, 0.25]} />
            <meshStandardMaterial color="#77777d" />
          </mesh>
        );
      })}
      <Railings rails={decor.rails} />
      {decor.trees.map((t, i) => (
        <Tree key={i} p={t.p} s={t.s} />
      ))}
      {decor.lamps.map((l, i) => (
        <Lamp key={i} p={l.p} dir={l.dir} />
      ))}
      <LightPools spots={decor.pools} />
      {decor.buildings.map((b, i) => (
        <Building key={i} b={b} />
      ))}
      <Skyline />
    </group>
  );
}
