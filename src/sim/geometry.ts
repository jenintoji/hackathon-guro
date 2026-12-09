import {
  DIRS,
  type Crosswalk,
  type Dir,
  type IntersectionConfig,
  type LaneMark,
  type Network,
  type Path,
  type Polygon,
  type SignalPole,
  type Turn,
  type Vec2,
} from "./types";

// ───────── 벡터 유틸 ─────────
export const v2 = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
export const len = (a: Vec2) => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: Vec2): Vec2 => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
/** 진행방향 h 기준 운전자 오른쪽 (x=동, y=남) */
export const rightOf = (h: Vec2): Vec2 => ({ x: -h.y, y: h.x });

/** 접근로 d에서 교차로로 들어오는 차량의 진행 방향 */
export const IN_DIR: Record<Dir, Vec2> = { N: v2(0, 1), S: v2(0, -1), E: v2(-1, 0), W: v2(1, 0) };
/** 중심에서 접근로 d 바깥 방향 */
export const OUT_DIR: Record<Dir, Vec2> = { N: v2(0, -1), S: v2(0, 1), E: v2(1, 0), W: v2(-1, 0) };

export function turnTarget(from: Dir, turn: Turn): Dir {
  const h = IN_DIR[from];
  const target = turn === "T" ? h : turn === "R" ? rightOf(h) : mul(rightOf(h), -1);
  return DIRS.find((d) => Math.abs(OUT_DIR[d].x - target.x) < 1e-9 && Math.abs(OUT_DIR[d].y - target.y) < 1e-9)!;
}

/** 두 직선 p1 + t*d1, p2 + u*d2 교점 */
function lineIntersect(p1: Vec2, d1: Vec2, p2: Vec2, d2: Vec2): Vec2 | null {
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den;
  return add(p1, mul(d1, t));
}

function bezier(a: Vec2, c: Vec2, b: Vec2, n = 14): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push(v2(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y));
  }
  return out;
}

/** 선분 교차 → 선분1 상의 비율 t */
function segIntersect(p: Vec2, p2: Vec2, q: Vec2, q2: Vec2): number | null {
  const r = sub(p2, p);
  const s = sub(q2, q);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const qp = sub(q, p);
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export function cumulative(points: Vec2[]): number[] {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + dist(points[i - 1], points[i]));
  return cum;
}

/** 경로 위 거리 s 의 위치와 진행각 */
export function pointAt(path: Pick<Path, "points" | "cum">, s: number): { pos: Vec2; heading: number } {
  const { points, cum } = path;
  const total = cum[cum.length - 1];
  const ss = Math.max(0, Math.min(total, s));
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= ss) lo = mid;
    else hi = mid;
  }
  const segLen = cum[hi] - cum[lo] || 1;
  const t = (ss - cum[lo]) / segLen;
  const a = points[lo];
  const b = points[hi];
  return { pos: v2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), heading: Math.atan2(b.y - a.y, b.x - a.x) };
}

/** 점 p를 경로에 투영했을 때의 s (가장 가까운 지점) */
function projectS(points: Vec2[], cum: number[], p: Vec2): number {
  let best = Infinity;
  let bestS = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const ab = sub(points[i], a);
    const l2 = dot(ab, ab) || 1;
    const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
    const q = add(a, mul(ab, t));
    const d = dist(p, q);
    if (d < best) {
      best = d;
      bestS = cum[i - 1] + t * Math.sqrt(l2);
    }
  }
  return bestS;
}

export const ARM_LENGTH = 130;
export const CROSSWALK_WIDTH = 4;
export const SIDEWALK = 3.5;

export interface ArmInfo {
  inLanes: { turns: Turn[] }[]; // 안쪽(0) → 바깥쪽
  outLanes: number;
  win: number; // 진입측 폭 (중앙선 기준)
  wout: number; // 진출측 폭
}

export function armInfo(cfg: IntersectionConfig, d: Dir): ArmInfo {
  const a = cfg.approaches[d];
  const w = cfg.laneWidth;
  const m = cfg.median ? 2 : 0.3;
  const inLanes: { turns: Turn[] }[] = [];
  if (a.leftLane) inLanes.push({ turns: ["L"] });
  for (let i = 0; i < a.lanes; i++) inLanes.push({ turns: ["T"] });
  if (a.rightLane) inLanes.push({ turns: ["R"] });
  const thru = inLanes.filter((l) => l.turns[0] === "T");
  if (!a.leftLane) thru[0].turns.unshift("L");
  if (!a.rightLane && !a.channelized) thru[thru.length - 1].turns.push("R");
  if (a.channelized) {
    // 도류화 차량은 최외측 차로를 이용하다 분기
    thru[thru.length - 1].turns.push("R");
  }
  return { inLanes, outLanes: a.lanes, win: m / 2 + inLanes.length * w, wout: m / 2 + a.lanes * w };
}

export function buildNetwork(cfg: IntersectionConfig): Network {
  const w = cfg.laneWidth;
  const m = cfg.median ? 2 : 0.3;
  const arms = Object.fromEntries(DIRS.map((d) => [d, armInfo(cfg, d)])) as Record<Dir, ArmInfo>;
  const half = Math.max(...DIRS.map((d) => Math.max(arms[d].win, arms[d].wout))) + 1.5;
  const cwNear = half + 0.6;
  const cwCenter = cwNear + CROSSWALK_WIDTH / 2;
  const stopDist = cwNear + CROSSWALK_WIDTH + 1.2;
  const L = ARM_LENGTH;

  const at = (d: Dir, s: number, q: number) => add(mul(OUT_DIR[d], s), mul(rightOf(IN_DIR[d]), q));
  const inQ = (i: number) => m / 2 + (i + 0.5) * w; // 진입 차로 중심 오프셋 (+r 방향)
  const outQ = (j: number) => -(m / 2 + (j + 0.5) * w); // 진출 차로 중심 오프셋

  const crosswalks: Crosswalk[] = [];
  for (const d of DIRS) {
    if (!cfg.approaches[d].crosswalk) continue;
    crosswalks.push({
      id: `cw-${d}`,
      arm: d,
      kind: "main",
      a: at(d, cwCenter, arms[d].win + 1.2),
      b: at(d, cwCenter, -arms[d].wout - 1.2),
      width: CROSSWALK_WIDTH,
      signalized: true,
    });
  }

  const paths: Path[] = [];
  const polygons: Polygon[] = [];
  const marks: LaneMark[] = [];
  const boards: Network["boards"] = [];
  const aiPoles: Network["aiPoles"] = [];
  const detectZones: Network["detectZones"] = [];

  for (const d of DIRS) {
    const info = arms[d];
    const ac = cfg.approaches[d];
    info.inLanes.forEach((lane, i) => {
      for (const turn of lane.turns) {
        const t = turnTarget(d, turn);
        const channel = turn === "R" && ac.channelized;
        let pts: Vec2[];
        let stopS: number, entryS: number, exitS: number, turnStartS: number, turnEndS: number;
        const tInfo = arms[t];
        const j = turn === "L" ? 0 : turn === "R" ? tInfo.outLanes - 1 : Math.min(Math.max(0, i - (ac.leftLane ? 1 : 0)), tInfo.outLanes - 1);
        if (!channel) {
          const start = at(d, L, inQ(i));
          const stop = at(d, stopDist, inQ(i));
          const entry = at(d, half, inQ(i));
          const exit = at(t, half, outQ(j));
          const end = at(t, L, outQ(j));
          let curve: Vec2[];
          if (turn === "T") curve = [entry, exit];
          else {
            const c = lineIntersect(entry, IN_DIR[d], exit, OUT_DIR[t]) ?? mul(add(entry, exit), 0.5);
            curve = bezier(entry, c, exit);
          }
          pts = [start, stop, ...curve, end];
          const cum = cumulative(pts);
          stopS = cum[1];
          entryS = cum[2];
          exitS = cum[pts.length - 2];
          turnStartS = entryS;
          turnEndS = exitS;
        } else {
          // 우회전 도류화: 진입 최외측 차로 → 테이퍼 → 슬립차로 곡선 → 진출 최외측 차로 합류
          const R = cfg.channelRadius;
          const qA = info.win + 0.6 + w / 2;
          const qB = tInfo.wout + 0.6 + w / 2;
          const K = add(mul(rightOf(IN_DIR[d]), qA), mul(rightOf(IN_DIR[t]), -qB));
          const Ra = Math.max(R, stopDist + 3 - qB);
          const Rb = Math.max(R, cwNear + CROSSWALK_WIDTH + 2 - qA);
          const A = add(K, mul(OUT_DIR[d], Ra));
          const B = add(K, mul(OUT_DIR[t], Rb));
          const sA = qB + Ra;
          const sB = qA + Rb;
          const start = at(d, L, inQ(i));
          const taper = at(d, sA + 18, inQ(i));
          const merge = at(t, sB + 16, outQ(j));
          const end = at(t, L, outQ(j));
          const curve = bezier(A, K, B, 18);
          pts = [start, taper, ...curve, merge, end];
          const cum = cumulative(pts);
          turnStartS = cum[2];
          turnEndS = cum[pts.length - 3];
          stopS = turnStartS; // 신호 정지선 없음 (양보 운영)
          entryS = turnStartS;
          exitS = cum[pts.length - 2];

          // 도류화 횡단보도 (곡선 중간)
          const mid = pointAt({ points: pts, cum }, (turnStartS + turnEndS) / 2);
          const tan = v2(Math.cos(mid.heading), Math.sin(mid.heading));
          const nrm = rightOf(tan); // 바깥(모서리 보도) 방향
          const half2 = w / 2 + 1.3;
          if (cfg.slipCrosswalk) {
            const cw: Crosswalk = {
              id: `slip-${d}`,
              arm: d,
              kind: "slip",
              a: add(mid.pos, mul(nrm, half2)), // 모서리 보도
              b: add(mid.pos, mul(nrm, -half2)), // 분리섬
              width: 3,
              signalized: false,
            };
            crosswalks.push(cw);
            // AI 횡단보도 설치 위치 (실제 설치 사례 기준)
            // - 교통섬 쪽 지주: 차량용 세로형 전광판(접근 차량을 향함) + 검지 카메라 + 보행자용 전광판
            // - 보도 모서리 지주: 보행자용 전광판 + 보행자 검지 카메라
            const islandPole = add(cw.b, add(mul(nrm, -1.0), mul(tan, -2.8)));
            const walkPole = add(cw.a, add(mul(nrm, 1.0), mul(tan, -2.8)));
            const across = norm(sub(cw.b, cw.a));
            aiPoles.push({ crosswalkId: cw.id, pos: islandPole, camFace: mul(tan, -1), height: 6.4 });
            aiPoles.push({ crosswalkId: cw.id, pos: walkPole, camFace: across, height: 4.2 });
            boards.push({ id: `board-veh-${d}`, crosswalkId: cw.id, pos: islandPole, facing: "vehicle", mounts: [{ pos: islandPole, face: mul(tan, -1), height: 4.4 }] });
            boards.push({
              id: `board-ped-${d}`,
              crosswalkId: cw.id,
              pos: walkPole,
              facing: "ped",
              mounts: [
                { pos: walkPole, face: across, height: 2.6 },
                { pos: islandPole, face: mul(across, -1), height: 2.6 },
              ],
            });
          }
          // 슬립차로 노면 & 분리섬
          const curveOuter = curve.map((p, k) => {
            const h = k < curve.length - 1 ? norm(sub(curve[k + 1], p)) : norm(sub(p, curve[k - 1]));
            return add(p, mul(rightOf(h), w / 2 + 0.2));
          });
          const curveInner = curve.map((p, k) => {
            const h = k < curve.length - 1 ? norm(sub(curve[k + 1], p)) : norm(sub(p, curve[k - 1]));
            return add(p, mul(rightOf(h), -(w / 2 + 0.2)));
          });
          const taperOuterA = at(d, sA + 18, info.win);
          const taperOuterB = at(t, sB + 16, -tInfo.wout);
          polygons.push({ kind: "road", pts: [taperOuterA, ...curveOuter, taperOuterB, at(t, sB + 16, -tInfo.wout + 0.1), ...curveInner.slice().reverse(), at(d, sA + 18, info.win - 0.1)] });
          if (cfg.channelIsland) {
            const corner = add(mul(rightOf(IN_DIR[d]), info.win + 0.3), mul(rightOf(IN_DIR[t]), -(tInfo.wout + 0.3)));
            const islandA = add(curveInner[2], mul(OUT_DIR[d], -0.5));
            const islandB = add(curveInner[curveInner.length - 3], mul(OUT_DIR[t], -0.5));
            polygons.push({
              kind: "island",
              pts: [at(d, Math.max(cwNear + CROSSWALK_WIDTH + 0.6, sA - 4), info.win + 0.3), corner, at(t, Math.max(cwNear + CROSSWALK_WIDTH + 0.6, sB - 4), -(tInfo.wout + 0.3)), islandB, ...curveInner.slice(3, -3).reverse(), islandA].reverse(),
            });
          }
        }
        const cum = cumulative(pts);
        paths.push({
          id: `${d}${turn}${i}`,
          from: d,
          to: t,
          turn,
          laneIndex: i,
          channelized: channel,
          points: pts,
          cum,
          length: cum[cum.length - 1],
          stopS,
          entryS,
          exitS,
          turnStartS,
          turnEndS,
          crossings: [],
        });
      }
    });
  }

  // 경로-횡단보도 상충 지점
  for (const p of paths) {
    for (const cw of crosswalks) {
      for (let k = 1; k < p.points.length; k++) {
        const t = segIntersect(p.points[k - 1], p.points[k], cw.a, cw.b);
        if (t !== null) {
          const s = p.cum[k - 1] + t * (p.cum[k] - p.cum[k - 1]);
          if (!p.crossings.some((c) => c.crosswalkId === cw.id)) p.crossings.push({ crosswalkId: cw.id, s });
        }
      }
    }
    p.crossings.sort((a, b) => a.s - b.s);
  }

  // 노면 폴리곤
  polygons.unshift({ kind: "intersection", pts: [v2(-half, -half), v2(half, -half), v2(half, half), v2(-half, half)] });
  for (const d of DIRS) {
    const info = arms[d];
    polygons.unshift({ kind: "road", pts: [at(d, half - 0.01, info.win), at(d, L, info.win), at(d, L, -info.wout), at(d, half - 0.01, -info.wout)] });
    if (cfg.median) polygons.push({ kind: "median", pts: [at(d, stopDist + 1, 0.9), at(d, L, 0.9), at(d, L, -0.9), at(d, stopDist + 1, -0.9)] });

    // 차로 표시
    const laneMarkStart = stopDist;
    if (!cfg.median) marks.push({ a: at(d, laneMarkStart, 0), b: at(d, L, 0), kind: "center" });
    for (let i = 1; i < info.inLanes.length; i++) {
      const q = m / 2 + i * w;
      marks.push({ a: at(d, laneMarkStart, q), b: at(d, L, q), kind: i === 1 && cfg.approaches[d].leftLane ? "solid" : "dashed" });
    }
    for (let j = 1; j < info.outLanes; j++) {
      const q = -(m / 2 + j * w);
      marks.push({ a: at(d, cwNear + CROSSWALK_WIDTH + 0.5, q), b: at(d, L, q), kind: "dashed" });
    }
    marks.push({ a: at(d, stopDist, m / 2), b: at(d, stopDist, info.win), kind: "stop" });
  }

  // 차량 신호: 국내 표준 배치 — 교차로 건너편(정지선 반대쪽) 우측 보도에 지주를 세우고
  // 가로형 암을 차로 위로 뻗어 횡형 4색(적·황·녹색 좌회전 화살표·녹) 신호등을 단다.
  const OPP: Record<Dir, Dir> = { N: "S", S: "N", E: "W", W: "E" };
  const signalPoles: SignalPole[] = DIRS.map((d) => {
    const o = OPP[d];
    const baseQ = arms[o].wout + 1.6; // 운전자 기준 우측 보도 (건너편 진출로 바깥)
    const sFar = cwNear + CROSSWALK_WIDTH + 1.2;
    const base = at(o, sFar, -baseQ);
    const nIn = arms[d].inLanes.length;
    const mainQ = cfg.approaches[d].leftLane ? m / 2 + w : m / 2 + w * 0.5;
    const heads: SignalPole["heads"] = [{ offset: baseQ - mainQ, kind: "4" }];
    if (nIn >= 3) heads.push({ offset: baseQ - (m / 2 + w * (nIn - 0.5)), kind: "3" });
    const armDir = mul(rightOf(IN_DIR[d]), -1);
    return { dir: d, base, armDir, armLength: Math.max(...heads.map((h) => h.offset)) + 0.8, face: OUT_DIR[d], heads };
  });
  const signalHeads = signalPoles.map((p) => ({ dir: p.dir, pos: add(p.base, mul(p.armDir, p.heads[0].offset)) }));
  const pedHeads = crosswalks
    .filter((c) => c.signalized)
    .flatMap((c) => [
      { crosswalkId: c.id, pos: add(c.a, mul(norm(sub(c.a, c.b)), 0.9)), face: norm(sub(c.b, c.a)) },
      { crosswalkId: c.id, pos: add(c.b, mul(norm(sub(c.b, c.a)), 0.9)), face: norm(sub(c.a, c.b)) },
    ]);

  // 검지 영역
  for (const d of DIRS) {
    const info = arms[d];
    detectZones.push({ id: `smart-${d}`, kind: "smart", pts: [at(d, stopDist, m / 2), at(d, stopDist + 60, m / 2), at(d, stopDist + 60, info.win), at(d, stopDist, info.win)] });
  }
  for (const cw of crosswalks) {
    const dir = norm(sub(cw.b, cw.a));
    const n = rightOf(dir);
    const ww = cw.width / 2 + 0.8;
    detectZones.push({
      id: `${cw.kind === "slip" ? "ai" : "ped"}-${cw.id}`,
      kind: cw.kind === "slip" ? "ai" : "ped",
      pts: [add(cw.a, mul(n, ww)), add(cw.b, mul(n, ww)), add(cw.b, mul(n, -ww)), add(cw.a, mul(n, -ww))],
    });
  }

  const inLanes = Object.fromEntries(
    DIRS.map((d) => [d, arms[d].inLanes.map((l, i) => ({ turns: l.turns, center: [at(d, L, inQ(i)), at(d, stopDist, inQ(i))] }))]),
  ) as Network["inLanes"];

  return { half, armLength: L, laneWidth: w, paths, crosswalks, marks, polygons, signalHeads, signalPoles, pedHeads, boards, aiPoles, detectZones, inLanes };
}

export { projectS };
