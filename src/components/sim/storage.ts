"use client";

import type { KPIResult } from "@/sim/engine";
import { ENGINE_VERSION, KPI_VERSION, type ScenarioConfig, type TimeSample } from "@/sim/types";

// DB 연동 전까지 브라우저 localStorage 에 저장 (스키마는 spec 12장 구조를 따름)

export interface SavedScenario {
  id: string;
  name: string;
  description: string;
  config: ScenarioConfig; // 불변 스냅샷
  seed: number;
  engineVersion: string;
  kpiVersion: string;
  createdAt: string;
}

export interface SavedRun {
  id: string;
  scenarioName: string;
  label: string; // 기준 / ITS 적용
  startedAt: string;
  finishedAt: string;
  status: "completed" | "cancelled" | "failed";
  duration: number;
  config: ScenarioConfig;
  engineVersion: string;
  kpiVersion: string;
  kpi: KPIResult;
  series: TimeSample[];
}

export interface SavedComparison {
  id: string;
  name: string;
  createdAt: string;
  base: SavedRun;
  applied: SavedRun;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  current: ScenarioConfig;
  scenarios: SavedScenario[];
  comparisons: SavedComparison[];
}

const KEY = "its-sim.projects.v1";

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const now = () => new Date().toISOString();

export function listProjects(): Project[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Project[]) : [];
  } catch {
    return [];
  }
}

function writeAll(ps: Project[]) {
  localStorage.setItem(KEY, JSON.stringify(ps));
}

export function newProject(name: string, current: ScenarioConfig): Project {
  return { id: uid(), name, description: "", createdAt: now(), updatedAt: now(), current, scenarios: [], comparisons: [] };
}

/** 저장: 성공 여부 반환 (용량 초과 등 실패 처리) */
export function saveProject(p: Project): { ok: true } | { ok: false; error: string } {
  try {
    const all = listProjects();
    const next = { ...p, updatedAt: now() };
    const i = all.findIndex((x) => x.id === p.id);
    if (i >= 0) all[i] = next;
    else all.unshift(next);
    writeAll(all);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "저장 실패" };
  }
}

export function deleteProject(id: string) {
  writeAll(listProjects().filter((p) => p.id !== id));
}

export function snapshotScenario(name: string, description: string, cfg: ScenarioConfig): SavedScenario {
  return {
    id: uid(),
    name,
    description,
    config: JSON.parse(JSON.stringify(cfg)),
    seed: cfg.run.seed,
    engineVersion: ENGINE_VERSION,
    kpiVersion: KPI_VERSION,
    createdAt: now(),
  };
}

export function downloadJSON(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
