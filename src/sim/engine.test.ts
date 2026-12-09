import { describe, expect, it } from "vitest";
import { applyDemandPreset, cloneConfig, DEMAND_PRESETS, defaultScenario, validateScenario, withoutITS } from "./config";
import { improvement, runSync, Simulation } from "./engine";
import { buildNetwork, turnTarget } from "./geometry";
import { Rng } from "./rng";

const short = (dur = 300) => {
  const c = defaultScenario();
  c.run.duration = dur;
  c.run.warmup = 60;
  return c;
};

describe("rng", () => {
  it("동일 시드 → 동일 수열", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });
});

describe("geometry", () => {
  it("회전 방향 목적지 (우측통행)", () => {
    expect(turnTarget("N", "R")).toBe("W");
    expect(turnTarget("N", "L")).toBe("E");
    expect(turnTarget("N", "T")).toBe("S");
    expect(turnTarget("S", "R")).toBe("E");
  });

  it("모든 접근로에 직진·좌회전·우회전 경로가 존재하고 도류화 경로는 도류화 횡단보도를 지난다", () => {
    const c = defaultScenario();
    const net = buildNetwork(c.intersection);
    for (const d of ["N", "E", "S", "W"] as const)
      for (const t of ["L", "T", "R"] as const) expect(net.paths.some((p) => p.from === d && p.turn === t)).toBe(true);
    const slip = net.paths.find((p) => p.channelized)!;
    expect(slip.from).toBe("S");
    expect(slip.crossings.some((x) => x.crosswalkId === "slip-S")).toBe(true);
  });

  it("차로 수 변경 시 경로 수가 바뀐다", () => {
    const c = defaultScenario();
    const n1 = buildNetwork(c.intersection).paths.length;
    c.intersection.approaches.N.lanes = 3;
    expect(buildNetwork(c.intersection).paths.length).toBe(n1 + 1);
  });
});

describe("validation", () => {
  it("기본 시나리오는 유효", () => {
    expect(validateScenario(defaultScenario())).toEqual([]);
  });
  it("회전 비율 합계 100% 아니면 오류", () => {
    const c = defaultScenario();
    c.demand.turnRatio.N.T = 50;
    expect(validateScenario(c).some((e) => e.field === "demand.turnRatio.N")).toBe(true);
  });
  it("차종 비율 합계 오류", () => {
    const c = defaultScenario();
    c.demand.vehicleMix.bus = 30;
    expect(validateScenario(c).some((e) => e.field === "demand.vehicleMix")).toBe(true);
  });
  it("보행 시간이 녹색보다 길면 차단", () => {
    const c = defaultScenario();
    c.signal.pedGreen = 40;
    expect(validateScenario(c).some((e) => e.field === "signal.pedGreen")).toBe(true);
  });
});

describe("engine", () => {
  it("동일 설정·시드 → 동일 결과 (재현성)", () => {
    const a = runSync(short()).kpi();
    const b = runSync(short()).kpi();
    expect(a).toEqual(b);
  });

  it("다른 시드 → 다른 결과", () => {
    const c = short();
    c.run.seed = 7;
    expect(runSync(c).kpi().throughput).not.toBe(runSync(short()).kpi().throughput);
  });

  it("ITS 설정과 무관하게 차량 수요(생성 순서)는 동일", () => {
    const base = short(200);
    const its = cloneConfig(base);
    its.its.pedExtension.enabled = true;
    its.its.smart.enabled = true;
    its.its.aiCrosswalk.enabled = true;
    // 생성 대기열 포함 도착 수가 같아야 함 → 최대 차량 제한을 크게
    base.run.maxVehicles = its.run.maxVehicles = 2000;
    const a = new Simulation(base);
    const b = new Simulation(its);
    a.runUntil(200);
    b.runUntil(200);
    const arrivals = (s: Simulation) => s.kpi().inflow;
    expect(Math.abs(arrivals(a) - arrivals(b)) / arrivals(a)).toBeLessThan(0.05);
  });

  it("적색 신호 정지선 위반이 없다", () => {
    const sim = runSync(short(600));
    expect(sim.kpi().riskCounts["risk_red_violation"] ?? 0).toBe(0);
  });

  it("차량이 생성되고 처리된다", () => {
    const k = runSync(short()).kpi();
    expect(k.inflow).toBeGreaterThan(500);
    expect(k.throughput).toBeGreaterThan(500);
    expect(k.avgSpeed).toBeGreaterThan(5);
  });

  it("보행 신호 현시가 차량 상충 이동류와 동시에 허용되지 않는다", () => {
    const sim = new Simulation(short());
    for (let i = 0; i < 2000; i++) {
      sim.step();
      for (const cw of sim.net.crosswalks.filter((c) => c.signalized)) {
        if (sim.pedSignal(cw.id) === "STOP") continue;
        // 해당 횡단보도를 가로지르는 접근로의 직진 신호는 적색이어야 함
        expect(sim.vehicleSignal(cw.arm, "T")).toBe("R");
      }
    }
  });

  it("보행신호 자동연장: 비활성 시 연장 0회, 활성 시 조건 충족 시 연장", () => {
    const base = short(600);
    base.demand.slowPedRatio = 60;
    base.demand.pedsPerHour = { N: 600, E: 600, S: 600, W: 600 };
    const off = runSync(base).kpi();
    expect(off.pedExtCount).toBe(0);
    const on = cloneConfig(base);
    on.its.pedExtension.enabled = true;
    const k = runSync(on).kpi();
    expect(k.pedExtCount).toBeGreaterThan(0);
    expect(k.pedStranded).toBeLessThan(off.pedStranded);
  });

  it("보행 연장은 방향별 설정 시간을 넘지 않는다", () => {
    const c = short(400);
    c.demand.slowPedRatio = 100;
    c.demand.pedsPerHour = { N: 900, E: 900, S: 900, W: 900 };
    c.its.pedExtension.enabled = true;
    const sim = new Simulation(c);
    while (!sim.finished) {
      sim.step();
      const info = sim.signalInfo();
      expect(info.extTotal).toBeLessThanOrEqual(Math.max(...Object.values(c.its.pedExtension.extendSec)) + 1e-6);
    }
  });

  it("AI 횡단보도 적용 시 도류화 접근속도가 감소한다", () => {
    const base = withoutITS(short(600));
    const ai = cloneConfig(base);
    ai.its.aiCrosswalk.enabled = true;
    const a = runSync(base).kpi();
    const b = runSync(ai).kpi();
    expect(b.slipApproachSpeed).toBeLessThan(a.slipApproachSpeed);
    expect(b.aiWarnCount).toBeGreaterThan(0);
  });

  it("방향별 집계 합계가 전체 집계와 일치한다 (AI 경고·보행 연장·보행자)", () => {
    const c = short(600);
    c.its.aiCrosswalk.enabled = true;
    c.its.pedExtension.enabled = true;
    c.its.pedExtension.extendSec = { N: 4, E: 6, S: 0, W: 8 };
    c.demand.slowPedRatio = 60;
    const sim = new Simulation(c);
    let sawLive = false;
    while (!sim.finished) {
      sim.step();
      const info = sim.signalInfo();
      for (const x of info.extDirs) {
        sawLive = true;
        expect(x.sec).toBe(c.its.pedExtension.extendSec[x.dir]);
        expect(x.dir).not.toBe("S"); // 0초 방향은 연장 안 함
      }
    }
    const k = sim.kpi();
    const dirs = ["N", "E", "S", "W"] as const;
    const sum = (f: (d: (typeof dirs)[number]) => number) => dirs.reduce((a, d) => a + f(d), 0);
    expect(sum((d) => k.byDir[d].aiWarn.total)).toBe(k.aiWarnCount);
    for (const d of dirs) {
      const w = k.byDir[d].aiWarn;
      expect(w.case1 + w.case2 + w.case3 + w.approach).toBe(w.total);
    }
    expect(sum((d) => k.byDir[d].pedStranded)).toBe(k.pedStranded);
    expect(sum((d) => k.byDir[d].pedExtCount)).toBeGreaterThanOrEqual(k.pedExtCount);
    expect(k.byDir.S.pedExtCount).toBe(0);
    if (k.pedExtCount > 0) expect(sawLive).toBe(true);
    expect(k.byDir.S.aiWarn.total).toBe(k.aiWarnCount); // 기본 시나리오는 남쪽만 교통섬
  });
});

describe("실시간 설정 반영", () => {
  it("실행 중 신호 시간을 줄여도 보행 신호와 상충 차량 녹색이 겹치지 않는다", () => {
    const sim = new Simulation(short(600));
    let k = 0;
    while (!sim.finished) {
      sim.step();
      // 몇 초마다 신호 시간을 바꿔 가며 진행 중 단계에도 반영되게 함
      if (++k % 73 === 0) {
        const c = cloneConfig(sim.cfg);
        const g = 25 + (k % 4) * 5;
        c.signal.nsGreen = g;
        c.signal.ewGreen = g;
        c.signal.pedGreen = 10 + (k % 3) * 2;
        expect(validateScenario(c)).toEqual([]);
        sim.updateConfig(c);
      }
      for (const cw of sim.net.crosswalks.filter((x) => x.signalized)) {
        if (sim.pedSignal(cw.id) === "STOP") continue;
        expect(sim.vehicleSignal(cw.arm, "T")).toBe("R");
      }
      const info = sim.signalInfo();
      if (info.stage === "G") expect(info.greenEnd).toBeGreaterThanOrEqual(info.pedFlashEnd - 1e-9);
    }
    expect(sim.liveChanges.length).toBeGreaterThan(0);
  });

  it("실행 중 교통량을 늘리면 그 이후 유입이 늘어난다", () => {
    const c = short(600);
    applyDemandPreset(c, "normal");
    const a = new Simulation(c);
    const b = new Simulation(cloneConfig(c));
    a.runUntil(300);
    b.runUntil(300);
    const peak = cloneConfig(c);
    applyDemandPreset(peak, "morning");
    b.updateConfig(peak);
    a.runUntil(600);
    b.runUntil(600);
    expect(b.kpi().inflow).toBeGreaterThan(a.kpi().inflow * 1.3);
  });

  it("출근 시간 프리셋은 평상시보다 교통량이 확연히 많다", () => {
    const total = (id: "normal" | "morning" | "evening") => Object.values(DEMAND_PRESETS[id].veh).reduce((s, v) => s + v, 0);
    expect(total("morning")).toBeGreaterThan(total("normal") * 2);
    expect(total("evening")).toBeGreaterThan(total("normal") * 2);
    const c = defaultScenario();
    applyDemandPreset(c, "evening");
    expect(validateScenario(c)).toEqual([]);
  });
});

describe("improvement", () => {
  it("감소가 개선인 지표", () => expect(improvement(100, 80, true)).toBeCloseTo(20));
  it("증가가 개선인 지표", () => expect(improvement(100, 120, false)).toBeCloseTo(20));
  it("기준값 0 → 계산 불가", () => expect(improvement(0, 5, true)).toBeNull());
});

describe("날씨", () => {
  const run = (w: "clear" | "rain" | "snow") => {
    const c = short(400);
    c.weather = w;
    return runSync(c).kpi();
  };
  const clear = run("clear");
  const rain = run("rain");
  const snow = run("snow");
  it("목표속도·보행속도: 맑음 > 비 > 눈", () => {
    expect(rain.targetSpeed).toBeLessThan(clear.targetSpeed);
    expect(snow.targetSpeed).toBeLessThan(rain.targetSpeed);
    expect(snow.targetSpeedDrop).toBeCloseTo(30, 0);
    expect(snow.pedAvgSpeed).toBeLessThan(clear.pedAvgSpeed);
  });
  it("평균 통행속도 감소, 제동거리 증가", () => {
    expect(snow.avgSpeed).toBeLessThan(clear.avgSpeed);
    expect(snow.avgBrakeDist).toBeGreaterThan(0);
    expect(rain.avgBrakeDist).toBeGreaterThan(clear.avgBrakeDist);
    expect(snow.avgBrakeDist).toBeGreaterThan(rain.avgBrakeDist);
  });
  it("위험도 날씨 가중치", () => {
    expect(clear.riskWeatherFactor).toBe(1);
    expect(snow.riskWeatherFactor).toBe(1.5);
  });
  it("이전 저장본(날씨 없음)은 맑음으로 보정", async () => {
    const { normalizeScenario } = await import("./config");
    const c = defaultScenario() as Partial<ReturnType<typeof defaultScenario>>;
    delete c.weather;
    expect(normalizeScenario(c as ReturnType<typeof defaultScenario>).weather).toBe("clear");
  });
});
