"use client";

import * as THREE from "three";
import type { Weather } from "@/sim/types";

// 날씨 노면 표현: 등록된 노면 재질의 색·거칠기·발광을 날씨(맑음·비·눈)와 주·야간에 맞춰 한 번에 바꾼다.
// - 비: 젖은 노면 → 어둡고 매끈하게(반사 증가)
// - 눈: 쌓인 눈 → 흰빛을 더함 (차도는 옅게, 보도·교통섬·주변 지면은 진하게)

export type SurfaceKind = "road" | "ground";

interface Base {
  color: THREE.Color;
  roughness: number;
  emissive: THREE.Color;
  emissiveIntensity: number;
  envMapIntensity: number;
}

const surfaces = new Map<THREE.MeshStandardMaterial, SurfaceKind>();
let weather: Weather = "clear";
let night = false;
const SNOW = new THREE.Color("#eef3f8");

function apply(m: THREE.MeshStandardMaterial, kind: SurfaceKind) {
  const b = m.userData.wxBase as Base;
  m.color.copy(b.color);
  m.roughness = b.roughness;
  m.emissive.copy(b.emissive);
  m.emissiveIntensity = b.emissiveIntensity;
  m.envMapIntensity = b.envMapIntensity;
  if (weather === "rain") {
    m.color.multiplyScalar(kind === "road" ? 0.72 : 0.84);
    m.roughness = b.roughness * (kind === "road" ? 0.38 : 0.7);
    m.envMapIntensity = b.envMapIntensity * (kind === "road" ? 2.2 : 1.3);
  } else if (weather === "snow") {
    m.color.lerp(SNOW, kind === "road" ? 0.25 : 0.7);
    m.emissive.copy(SNOW);
    // 발광은 조명과 무관하게 더해지므로 밤에는 약하게
    m.emissiveIntensity = (kind === "road" ? 0.1 : 0.42) * (night ? 0.3 : 1);
    m.roughness = Math.max(b.roughness, 0.9);
  }
}

/** 노면 재질 등록용 ref 콜백 (컴포넌트 밖에서 한 번만 만들어 재사용) */
export function surfaceRef(kind: SurfaceKind) {
  return (m: THREE.MeshStandardMaterial | null) => {
    if (!m) return;
    if (!m.userData.wxBase) {
      m.userData.wxBase = { color: m.color.clone(), roughness: m.roughness, emissive: m.emissive.clone(), emissiveIntensity: m.emissiveIntensity, envMapIntensity: m.envMapIntensity } satisfies Base;
    }
    surfaces.set(m, kind);
    apply(m, kind);
  };
}

export const roadSurfaceRef = surfaceRef("road");
export const groundSurfaceRef = surfaceRef("ground");

export function setWeatherLook(w: Weather, isNight: boolean) {
  weather = w;
  night = isNight;
  for (const [m, kind] of surfaces) apply(m, kind);
}
