"use client";

import { useSyncExternalStore } from "react";
import { cloneConfig, defaultScenario, normalizeScenario, needsRebuild, structureChanged, validateScenario, type ValidationError } from "@/sim/config";
import { Simulation } from "@/sim/engine";
import { SIM_DT, type ScenarioConfig } from "@/sim/types";

export type RunState = "idle" | "running" | "paused" | "finished";
export const SPEEDS = [0.5, 1, 2, 4] as const;

/**
 * 시뮬레이션 실행 컨트롤러
 * - 렌더링 FPS 와 무관하게 고정 간격(0.1s)으로 엔진을 진행
 * - UI 는 0.5초 주기로 갱신 통지
 */
export class SimController {
  draft: ScenarioConfig;
  applied: ScenarioConfig;
  sim: Simulation;
  state: RunState = "idle";
  speed: number = 1;
  errors: ValidationError[] = [];
  version = 0;
  private listeners = new Set<() => void>();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private lastNotify = 0;

  constructor(cfg = defaultScenario()) {
    this.draft = normalizeScenario(cloneConfig(cfg));
    this.applied = cloneConfig(cfg);
    this.sim = new Simulation(this.applied);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = () => this.version;

  notify() {
    this.version++;
    for (const l of this.listeners) l();
  }

  get dirty() {
    return JSON.stringify(this.draft) !== JSON.stringify(this.applied);
  }

  get needsRestartWarning() {
    return (this.state === "running" || this.state === "paused") && structureChanged(this.draft, this.applied);
  }

  /** 마지막 실시간 반영 결과 (UI 안내용) */
  lastChange: { kind: "live" | "rebuild"; at: number } | null = null;

  updateDraft(mut: (d: ScenarioConfig) => void) {
    const next = cloneConfig(this.draft);
    mut(next);
    this.setDraft(next);
  }

  /** 설정 변경 → 오류가 없으면 즉시 화면(시뮬레이션)에 반영 */
  setDraft(cfg: ScenarioConfig) {
    this.draft = cloneConfig(cfg);
    this.errors = validateScenario(this.draft);
    if (!this.errors.length && this.dirty) this.applyLive();
    this.notify();
  }

  private changeTimer: ReturnType<typeof setTimeout> | undefined;
  private markChange(kind: "live" | "rebuild") {
    this.lastChange = { kind, at: performance.now() };
    clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => {
      this.lastChange = null;
      this.notify();
    }, 2500);
  }

  private applyLive() {
    const rebuild = needsRebuild(this.draft, this.applied);
    this.applied = cloneConfig(this.draft);
    if (!rebuild) {
      this.sim.updateConfig(this.applied);
      this.markChange("live");
      return;
    }
    // 도로 모양·시나리오 번호가 바뀌면 새로 만들고, 실행 중이었다면 이어서 실행
    const wasRunning = this.state === "running";
    this.stopLoop();
    this.sim = new Simulation(this.applied);
    this.state = "idle";
    if (wasRunning) {
      this.state = "running";
      this.startLoop();
    }
    this.markChange("rebuild");
  }

  /** 설정 적용 → 도시 재생성 & 실행 상태 초기화 */
  apply(): boolean {
    this.errors = validateScenario(this.draft);
    if (this.errors.length) {
      this.notify();
      return false;
    }
    this.stopLoop();
    this.applied = cloneConfig(this.draft);
    this.sim = new Simulation(this.applied);
    this.state = "idle";
    this.notify();
    return true;
  }

  start() {
    if (this.errors.length) return;
    if (this.state === "finished") this.reset();
    this.state = "running";
    this.startLoop();
    this.notify();
  }

  pause() {
    if (this.state !== "running") return;
    this.state = "paused";
    this.stopLoop();
    this.notify();
  }

  reset() {
    this.stopLoop();
    this.sim = new Simulation(this.applied);
    this.state = "idle";
    this.notify();
  }

  setSpeed(s: number) {
    this.speed = s;
    this.notify();
  }

  /** 단일 스텝 (디버그) */
  stepOnce() {
    if (this.state === "running") return;
    this.sim.step();
    if (this.state === "idle") this.state = "paused";
    this.notify();
  }

  private startLoop() {
    this.stopLoop();
    this.last = performance.now();
    this.acc = 0;
    const loop = (now: number) => {
      const real = Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      this.acc += real * this.speed;
      let n = 0;
      // 고정 간격 진행: 실행 속도는 스텝 수만 바꿀 뿐 결과는 동일
      while (this.acc >= SIM_DT && n < 120) {
        this.sim.step();
        this.acc -= SIM_DT;
        n++;
        if (this.sim.finished) break;
      }
      if (this.sim.finished) {
        this.state = "finished";
        this.stopLoop();
        this.notify();
        return;
      }
      if (now - this.lastNotify > 500) {
        this.lastNotify = now;
        this.notify();
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private stopLoop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  dispose() {
    this.stopLoop();
    clearTimeout(this.changeTimer);
    this.listeners.clear();
  }
}

export function useController(c: SimController) {
  return useSyncExternalStore(c.subscribe, c.getVersion, c.getVersion);
}
