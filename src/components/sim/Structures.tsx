"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { add, mul, norm, pointInPolygon, sub } from "@/sim/geometry";
import type { BoardState, Network, SignalColor, SignalPole, Vec2 } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { boardSize, drawBoard, preloadBoards, type PedBoardType } from "./LedBoard";
import type { Selection } from "./Scene3D";
import { pedFigureTexture, signTexture } from "./textures";

// 국내 교차로 시설물 형태를 단순화한 모델
// - 차량 신호: 건너편 우측 보도의 지주 + 가로형 암 + 횡형 4색(적·황·녹색 좌회전 화살표·녹) 신호등
// - 보행 신호: 횡단보도 양 끝 지주의 세로형 2색(서 있는 사람/걷는 사람) + 잔여시간 표시기 + 음향신호기
// - AI 횡단보도: 교통섬 지주에 차량용 세로형 전광판·검지 카메라, 보도·교통섬 지주에 보행자용 전광판

const POLE = "#3b4048";
const HOUSING = "#0d0f12";
const LAMP = { R: "#ff2a1f", Y: "#ffb31a", G: "#1fff8a" } as const;

const rotOf = (f: Vec2) => Math.atan2(f.x, f.y);

// 공용 지오메트리
const lensGeo = new THREE.CircleGeometry(0.135, 24);
const visorGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.24, 16, 1, true, Math.PI / 2, Math.PI);
visorGeo.rotateX(Math.PI / 2);
const arrowGeo = (() => {
  const s = new THREE.Shape();
  const P: [number, number][] = [
    [-0.11, 0],
    [-0.02, 0.085],
    [-0.02, 0.035],
    [0.1, 0.035],
    [0.1, -0.035],
    [-0.02, -0.035],
    [-0.02, -0.085],
  ];
  P.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();
const visorMat = new THREE.MeshStandardMaterial({ color: HOUSING, side: THREE.DoubleSide, roughness: 0.6 });
const housingMat = new THREE.MeshStandardMaterial({ color: HOUSING, roughness: 0.5, metalness: 0.2 });
const poleMat = new THREE.MeshStandardMaterial({ color: POLE, roughness: 0.55, metalness: 0.5 });
const camMat = new THREE.MeshStandardMaterial({ color: "#d9dde3", roughness: 0.4 });
const lensMat = new THREE.MeshStandardMaterial({ color: "#0b1220", emissive: "#2563eb", emissiveIntensity: 0.8, roughness: 0.2 });

function lampMat() {
  return new THREE.MeshStandardMaterial({ color: "#151515", emissive: "#000000", emissiveIntensity: 3, roughness: 0.3, toneMapped: false });
}
function setLamp(m: THREE.MeshStandardMaterial | undefined, on: boolean, color: string) {
  if (!m) return;
  m.emissive.set(on ? color : "#000000");
  m.color.set(on ? color : "#161616");
}

/** 가로형 지주 1개 (기둥 + 암 + 신호등 + 표지) */
function SignalPoleModel({
  pole,
  mats,
  smart,
  onSelect,
}: {
  pole: SignalPole;
  mats: React.MutableRefObject<Record<string, THREE.MeshStandardMaterial[]>>;
  smart: boolean;
  onSelect: (s: Selection) => void;
}) {
  const H = 7.6;
  const ARM_Y = 6.5;
  const armAng = Math.atan2(pole.armDir.y, pole.armDir.x);
  const rot = rotOf(pole.face);
  const at = (d: number): Vec2 => add(pole.base, mul(pole.armDir, d));
  const end = at(pole.armLength);
  const sign = useMemo(() => signTexture(), []);
  return (
    <group
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelect({ kind: "signal", dir: pole.dir });
      }}
    >
      {/* 기둥 (아래가 굵은 테이퍼) */}
      <mesh position={[pole.base.x, H / 2, pole.base.y]} material={poleMat}>
        <cylinderGeometry args={[0.13, 0.19, H, 12]} />
      </mesh>
      <mesh position={[pole.base.x, 0.25, pole.base.y]} material={poleMat}>
        <cylinderGeometry args={[0.32, 0.36, 0.5, 12]} />
      </mesh>
      {/* 가로형 암 */}
      <mesh position={[(pole.base.x + end.x) / 2, ARM_Y, (pole.base.y + end.y) / 2]} rotation={[0, -armAng, Math.PI / 2]} material={poleMat}>
        <cylinderGeometry args={[0.07, 0.1, pole.armLength, 10]} />
      </mesh>
      {/* 신호등 */}
      {pole.heads.map((h, hi) => {
        const p = at(h.offset);
        const n = h.kind === "4" ? 4 : 3;
        const width = n * 0.34 + 0.12;
        return (
          <group key={hi} position={[p.x, ARM_Y - 0.42, p.y]} rotation={[0, rot, 0]}>
            <mesh position={[0, 0.27, 0]} material={poleMat}>
              <boxGeometry args={[0.08, 0.2, 0.08]} />
            </mesh>
            <mesh material={housingMat}>
              <boxGeometry args={[width, 0.4, 0.24]} />
            </mesh>
            {Array.from({ length: n }, (_, i) => {
              const x = -((n - 1) * 0.34) / 2 + i * 0.34;
              const isArrow = h.kind === "4" && i === 2;
              return (
                <group key={i} position={[x, 0, 0.125]}>
                  <mesh geometry={visorGeo} material={visorMat} position={[0, 0, 0.12]} />
                  <mesh
                    geometry={lensGeo}
                    position={[0, 0, 0.002]}
                    material={(() => {
                      const k = `${pole.dir}-${hi}`;
                      mats.current[k] ??= [];
                      mats.current[k][i] ??= isArrow ? new THREE.MeshStandardMaterial({ color: "#121212", roughness: 0.3 }) : lampMat();
                      return mats.current[k][i];
                    })()}
                  />
                  {isArrow && (
                    <mesh
                      geometry={arrowGeo}
                      position={[0, 0, 0.006]}
                      material={(() => {
                        const k = `${pole.dir}-${hi}-arrow`;
                        mats.current[k] ??= [lampMat()];
                        return mats.current[k][0];
                      })()}
                    />
                  )}
                </group>
              );
            })}
          </group>
        );
      })}
      {/* 규제 표지 (직진·우회전) — 지주 아래쪽, 접근 차량을 향함 */}
      <group position={[pole.base.x, 3.3, pole.base.y]} rotation={[0, rot, 0]}>
        <mesh position={[0, 0, 0.22]}>
          <circleGeometry args={[0.38, 32]} />
          <meshStandardMaterial map={sign} emissive="#ffffff" emissiveMap={sign} emissiveIntensity={0.35} />
        </mesh>
      </group>
      {/* 스마트교차로 검지 카메라 (암 끝) */}
      {smart && (
        <group position={[end.x, ARM_Y + 0.25, end.y]} rotation={[0, rot, 0]}>
          <mesh material={camMat}>
            <boxGeometry args={[0.24, 0.22, 0.5]} />
          </mesh>
          <mesh position={[0, -0.02, 0.27]} rotation={[Math.PI / 2, 0, 0]} material={lensMat}>
            <cylinderGeometry args={[0.07, 0.07, 0.06, 12]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** 차량 신호등 (지주·암·4색 신호) */
export function SignalPoles({ c, net, onSelect }: { c: SimController; net: Network; onSelect: (s: Selection) => void }) {
  useController(c);
  const mats = useRef<Record<string, THREE.MeshStandardMaterial[]>>({});
  useFrame(() => {
    const sim = c.sim;
    for (const p of net.signalPoles) {
      const s = sim.headSignal(p.dir);
      p.heads.forEach((h, hi) => {
        const m = mats.current[`${p.dir}-${hi}`];
        if (!m) return;
        const lit = (x: SignalColor) => x === "G" || x === "Y";
        if (h.kind === "4") {
          setLamp(m[0], !lit(s.T) && !lit(s.L), LAMP.R);
          setLamp(m[1], s.T === "Y" || s.L === "Y", LAMP.Y);
          setLamp(mats.current[`${p.dir}-${hi}-arrow`]?.[0], s.L === "G", LAMP.G);
          setLamp(m[3], s.T === "G", LAMP.G);
        } else {
          setLamp(m[0], s.T === "R", LAMP.R);
          setLamp(m[1], s.T === "Y", LAMP.Y);
          setLamp(m[2], s.T === "G", LAMP.G);
        }
      });
    }
  });
  const smart = c.applied.its.smart.enabled;
  return (
    <group>
      {net.signalPoles.map((p) => (
        <SignalPoleModel key={p.dir} pole={p} mats={mats} smart={smart} onSelect={onSelect} />
      ))}
    </group>
  );
}

/** 보행 신호등 (세로형 2색 + 잔여시간 표시기). 횡단보도 가장자리에 설치 */
export function PedSignals({ c, net }: { c: SimController; net: Network }) {
  useController(c);
  const refs = useRef<Record<string, { stop: THREE.MeshStandardMaterial; walk: THREE.MeshStandardMaterial; bar: THREE.Mesh }[]>>({});
  const tex = useMemo(() => ({ stop: pedFigureTexture("stop"), walk: pedFigureTexture("walk") }), []);
  useFrame(({ clock }) => {
    const sim = c.sim;
    const blink = Math.floor(clock.elapsedTime * 2) % 2 === 0;
    for (const cw of net.crosswalks) {
      const list = refs.current[cw.id];
      if (!list) continue;
      const sig = sim.pedSignal(cw.id);
      const green = sig === "WALK" || (sig === "FLASH" && blink);
      const remain = sig === "STOP" ? 0 : Math.max(0, sim.pedFlashEnd - sim.stageT) / Math.max(1, sim.pedFlashEnd);
      for (const r of list) {
        r.stop.emissiveIntensity = sig === "STOP" ? 2.4 : 0;
        r.stop.color.set(sig === "STOP" ? "#ffffff" : "#3a3a3a");
        r.walk.emissiveIntensity = green ? 2.4 : 0;
        r.walk.color.set(green ? "#ffffff" : "#3a3a3a");
        r.bar.visible = remain > 0;
        r.bar.scale.y = Math.max(0.001, remain);
        r.bar.position.y = -0.32 + 0.32 * remain;
      }
    }
  });
  const pedExt = c.applied.its.pedExtension.enabled;
  return (
    <group>
      {net.pedHeads.map((h, k) => {
        const rot = rotOf(h.face);
        return (
          <group key={k} position={[h.pos.x, 0, h.pos.y]}>
            <mesh position={[0, 1.8, 0]} material={poleMat}>
              <cylinderGeometry args={[0.07, 0.09, 3.6, 8]} />
            </mesh>
            <group rotation={[0, rot, 0]}>

              {/* 신호등 본체 */}
              <group position={[0, 2.75, 0.12]}>
                <mesh material={housingMat}>
                  <boxGeometry args={[0.44, 0.92, 0.24]} />
                </mesh>
                {(["stop", "walk"] as const).map((kind, i) => (
                  <mesh key={kind} position={[0, i === 0 ? 0.22 : -0.22, 0.125]}>
                    <planeGeometry args={[0.34, 0.34]} />
                    <meshStandardMaterial
                      ref={(m) => {
                        if (!m) return;
                        refs.current[h.crosswalkId] ??= [];
                        const idx = k % 2;
                        refs.current[h.crosswalkId][idx] ??= {} as never;
                        refs.current[h.crosswalkId][idx][kind] = m;
                      }}
                      map={tex[kind]}
                      emissiveMap={tex[kind]}
                      emissive="#ffffff"
                      emissiveIntensity={0}
                      toneMapped={false}
                    />
                  </mesh>
                ))}
                {/* 잔여시간 표시기 (막대형) */}
                <group position={[0.32, -0.05, 0]}>
                  <mesh material={housingMat}>
                    <boxGeometry args={[0.16, 0.8, 0.2]} />
                  </mesh>
                  <mesh
                    position={[0, 0, 0.105]}
                    ref={(m) => {
                      if (!m) return;
                      const idx = k % 2;
                      refs.current[h.crosswalkId] ??= [];
                      refs.current[h.crosswalkId][idx] ??= {} as never;
                      refs.current[h.crosswalkId][idx].bar = m;
                    }}
                  >
                    <planeGeometry args={[0.08, 0.64]} />
                    <meshBasicMaterial color="#3dff8e" toneMapped={false} />
                  </mesh>
                </group>
              </group>
              {/* 보행신호 자동연장: 보행자 검지 카메라 */}
              {pedExt && (
                <group position={[0, 3.75, 0.1]} rotation={[0.45, 0, 0]}>
                  <mesh material={camMat}>
                    <boxGeometry args={[0.18, 0.16, 0.36]} />
                  </mesh>
                  <mesh position={[0, 0, 0.2]} rotation={[Math.PI / 2, 0, 0]} material={lensMat}>
                    <cylinderGeometry args={[0.05, 0.05, 0.05, 10]} />
                  </mesh>
                </group>
              )}
            </group>
          </group>
        );
      })}
    </group>
  );
}

/** AI 횡단보도 설치물: 설치(활성화)했을 때만 나타남 */
export function AICrosswalkEquipment({ c, net }: { c: SimController; net: Network }) {
  useController(c); // 0.5초마다 전광판 표출 갱신
  if (!c.applied.its.aiCrosswalk.enabled) return null;
  return (
    <group>
      {net.aiPoles.map((p, i) => {
        const rot = rotOf(p.camFace);
        return (
          <group key={i} position={[p.pos.x, 0, p.pos.y]}>
            <mesh position={[0, p.height / 2, 0]} material={poleMat}>
              <cylinderGeometry args={[0.1, 0.14, p.height, 10]} />
            </mesh>
            <mesh position={[0, 0.2, 0]} material={poleMat}>
              <cylinderGeometry args={[0.26, 0.3, 0.4, 10]} />
            </mesh>
            {/* AI 검지 카메라 (내려다보는 각도) */}
            <group position={[0, p.height + 0.15, 0]} rotation={[0, rot, 0]}>
              <mesh position={[0, 0, 0.18]} rotation={[0.35, 0, 0]} material={camMat}>
                <boxGeometry args={[0.26, 0.24, 0.6]} />
              </mesh>
              <mesh position={[0, -0.1, 0.5]} rotation={[Math.PI / 2 + 0.35, 0, 0]} material={lensMat}>
                <cylinderGeometry args={[0.08, 0.08, 0.06, 12]} />
              </mesh>
              {/* 제어함 */}
              <mesh position={[0, -2.3, -0.2]} material={camMat}>
                <boxGeometry args={[0.4, 0.55, 0.25]} />
              </mesh>
            </group>
          </group>
        );
      })}
      {net.boards.map((b) => {
        const st = c.sim.boards.get(b.id);
        return st ? <BoardScreens key={b.id} board={b} state={st} pedType={c.applied.its.aiCrosswalk.pedBoardType} /> : null;
      })}
    </group>
  );
}

/** 전광판 한 개(같은 내용을 여러 면에 부착): 원본 GIF 프레임을 캔버스 텍스처로 재생 */
function BoardScreens({ board, state, pedType }: { board: Network["boards"][number]; state: BoardState; pedType: PedBoardType }) {
  const { px, m } = boardSize(board.facing, pedType);
  const [pw, ph] = px;
  const tex = useMemo(() => {
    preloadBoards();
    const cv = document.createElement("canvas");
    cv.width = pw;
    cv.height = ph;
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [pw, ph]);
  useEffect(() => () => tex.dispose(), [tex]);
  const sig = useRef("");
  const screen = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const map = (screen.current?.material as THREE.MeshBasicMaterial | undefined)?.map;
    if (!map) return;
    const next = drawBoard((map.image as HTMLCanvasElement).getContext("2d")!, state, pedType, performance.now(), sig.current);
    if (next !== sig.current) {
      sig.current = next;
      map.needsUpdate = true;
    }
  });
  const [W, H] = m;
  return (
    <>
      {board.mounts.map((mt, mi) => {
        const pos = add(mt.pos, mul(norm(mt.face), 0.16)); // 지주 앞면에 부착
        return (
          <group key={mi} position={[pos.x, mt.height, pos.y]} rotation={[0, rotOf(mt.face), 0]}>
            <mesh material={housingMat} castShadow>
              <boxGeometry args={[W + 0.08, H + 0.08, 0.14]} />
            </mesh>
            <mesh ref={mi === 0 ? screen : undefined} position={[0, 0, 0.075]}>
              <planeGeometry args={[W, H]} />
              <meshBasicMaterial map={tex} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

/** 횡단보도 주변 시설: 점자블록(보도 안에만)·볼라드 */
export function CrosswalkFurniture({ net }: { net: Network }) {
  const data = useMemo(() => {
    const tiles: { p: Vec2; ang: number; w: number }[] = [];
    const bollards: Vec2[] = [];
    for (const cw of net.crosswalks) {
      const along = norm(sub(cw.b, cw.a));
      const ang = Math.atan2(along.y, along.x);
      for (const [end, out] of [
        [cw.a, mul(along, -1)],
        [cw.b, along],
      ] as const) {
        // 점자블록은 보도에만: 차도·교차로·교통섬·분리대 면에 걸치면 생략
        const p = add(end, mul(out, 0.6));
        const side = { x: -along.y, y: along.x };
        const probes = [p, add(p, mul(side, cw.width * 0.45)), add(p, mul(side, -cw.width * 0.45)), add(p, mul(out, 0.3))];
        if (!probes.some((q) => net.polygons.some((pg) => pointInPolygon(q, pg.pts)))) tiles.push({ p, ang, w: cw.width * 0.9 });
        if (cw.kind === "main") {
          // 차량 진입 방지 볼라드: 횡단보도 진입부 양쪽
          const side = { x: -along.y, y: along.x };
          for (const k of [-1, 1]) bollards.push(add(add(end, mul(out, 0.3)), mul(side, (k * cw.width) / 2)));
        }
      }
    }
    return { tiles, bollards };
  }, [net]);
  const bollardRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const im = bollardRef.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    data.bollards.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p.x, 0.6, p.y)));
    im.instanceMatrix.needsUpdate = true;
  }, [data]);
  return (
    <group>
      {data.tiles.map((t, i) => (
        <mesh key={i} position={[t.p.x, 0.17, t.p.y]} rotation={[-Math.PI / 2, 0, -t.ang]}>
          <planeGeometry args={[0.6, t.w]} />
          <meshStandardMaterial color="#d6a514" emissive="#5a4300" emissiveIntensity={0.3} />
        </mesh>
      ))}
      <instancedMesh key={data.bollards.length} ref={bollardRef} args={[undefined, undefined, data.bollards.length]}>
        <cylinderGeometry args={[0.1, 0.12, 0.9, 10]} />
        <meshStandardMaterial color="#2f3338" />
      </instancedMesh>
    </group>
  );
}
