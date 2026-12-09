"use client";

import * as THREE from "three";

// 주간/야간 전환: 공유 재질의 발광 세기·표시 여부를 한 번에 바꾼다.
// 재질을 만들 때 등록해 두면 setNight()로 전환되고, 나중에 만든 재질도 현재 상태를 바로 따른다.

let night = false;
const glow: { m: THREE.MeshStandardMaterial; day: number; night: number }[] = [];
const nightOnlyMats: THREE.Material[] = [];

export const isNight = () => night;

/** 낮/밤 발광 세기를 따로 갖는 재질 */
export function glowMat<T extends THREE.MeshStandardMaterial>(m: T, day: number, nightI: number): T {
  glow.push({ m, day, night: nightI });
  m.emissiveIntensity = night ? nightI : day;
  return m;
}

/** 밤에만 보이는 재질 (가로등 불빛 웅덩이·전조등 빛) */
export function nightOnly<T extends THREE.Material>(m: T): T {
  nightOnlyMats.push(m);
  m.visible = night;
  return m;
}

export function setNight(on: boolean) {
  night = on;
  for (const g of glow) g.m.emissiveIntensity = on ? g.night : g.day;
  for (const m of nightOnlyMats) m.visible = on;
}
