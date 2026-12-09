import { VEHICLE_SPECS, WEATHER } from "./config";
import { buildNetwork, dist, dot, OUT_DIR, pointAt, rightOf, IN_DIR, sub } from "./geometry";
import { deriveSeed, Rng } from "./rng";
import {
  DIRS,
  DIR_LABEL,
  SIM_DT,
  TURN_LABEL,
  type BoardState,
  type Crosswalk,
  type Dir,
  type EventKind,
  type Network,
  type Path,
  type PedSignal,
  type Pedestrian,
  type ScenarioConfig,
  type SignalColor,
  type SimEvent,
  type TimeSample,
  type Turn,
  type Vehicle,
  type VehicleType,
} from "./types";

// KPI 판정 임계값 (비교 시 동일값 사용)
export const THRESHOLDS = {
  stopSpeedKmh: 1, // 대기 판정
  queueSpeedKmh: 5, // 대기열 판정
  lowSpeedKmh: 10, // 정체 판정
  queueZone: 80, // 정지선 상류 대기열 구간 [m]
  riskTtc: 1.5, // 위험 TTC [s]
  riskMinDistPed: 2.0, // 차량-보행자 최소거리 [m]
  riskMinGapVeh: 1.0, // 차량 간 최소 간격 [m]
  hardBrake: 4.0, // 급감속 [m/s²]
};

export const RISK_WEIGHTS: Record<string, number> = {
  risk_ttc: 3,
  risk_min_dist: 5,
  risk_hard_brake: 2,
  risk_stranded: 1,
  risk_red_violation: 5,
  risk_min_gap: 2,
  risk_skid: 3,
};

const KMH = 1 / 3.6;
const PED_EXT_CHECK = 2; // 보행 점멸 종료 n초 전에 남은 보행자 확인
const PED_GAP_NORMAL = 4.0; // 보행자 수락 간격 [s]
const PED_GAP_RISKY = 1.6;

interface Phase {
  id: string;
  name: string;
  moves: Set<string>; // `${dir}${turn}`
  peds: Dir[]; // 허용 보행 횡단보도 (접근로)
  green: number;
  through: boolean;
  served: Dir[];
}

interface Segment {
  key: string;
  s0: number;
  s1: number;
  c0: number; // 해당 키 좌표계 시작값
}

interface PendingVehicle {
  type: VehicleType;
  path: Path;
  arriveT: number;
  aggressive: boolean;
  complyRoll: number;
}

interface VehicleExt extends Vehicle {
  segs: Segment[];
  yellow: "go" | "stop" | null;
  lastHardBrake: number;
  inWarmupSpawn: boolean;
  spec: (typeof VEHICLE_SPECS)[VehicleType];
}

interface PedExt extends Pedestrian {
  riskTaker: boolean;
  complyRoll: number;
  lateral: number;
  inWarmup: boolean;
}

/** AI 횡단보도 경고 종류별 횟수 */
export interface AIWarnCounts {
  case1: number; // 과속 + 보행자 (최고 위험)
  case2: number; // 과속 경고
  case3: number; // 보행자 주의 · 일시정지
  approach: number; // 보행자용: 차량 접근중
  total: number;
}

/** 방향(접근로·횡단보도)별 집계 */
export interface DirStats {
  inflow: number; // 대/시
  throughput: number; // 대/시
  avgWait: number; // 초/대
  maxQueue: number; // 대
  pedArrived: number; // 명
  pedCompleted: number; // 명
  pedAvgWait: number; // 초/명
  pedStranded: number; // 회
  pedExtCount: number; // 회
  pedExtTotal: number; // 초
  aiWarn: AIWarnCounts;
}

const emptyWarn = (): AIWarnCounts => ({ case1: 0, case2: 0, case3: 0, approach: 0, total: 0 });
const perDir = <T>(make: () => T) => ({ N: make(), E: make(), S: make(), W: make() }) as Record<Dir, T>;

export interface KPIResult {
  simTime: number;
  measuredTime: number;
  inflow: number; // 대/시
  throughput: number; // 대/시
  avgTravelTime: number; // s
  avgWaitTime: number; // s/대
  avgQueue: number; // 대
  maxQueue: number;
  avgSpeed: number; // km/h
  slowVehicleRatio: number; // %
  congestionRate: number; // %
  occupancy: number; // %
  pedAvgWait: number;
  pedAvgCross: number;
  pedCompletion: number; // %
  pedStranded: number; // 회
  pedMaxWaiting: number;
  riskScore: number;
  riskCounts: Record<string, number>;
  pedExtCount: number;
  pedExtTotal: number;
  smartAdjustCount: number;
  smartExtendCount: number; // 녹색 연장
  smartGapOutCount: number; // 조기 종료
  aiWarnCount: number;
  aiVehDetect: number;
  aiPedDetect: number;
  // 날씨
  weather: ScenarioConfig["weather"];
  targetSpeed: number; // 날씨 적용 평균 목표속도 km/h
  targetSpeedDrop: number; // 목표속도 감소율 % (맑음 기준)
  avgBrakeDist: number; // 목표속도에서 정지까지 평균 제동거리 m
  gapViolations: number; // 안전거리 위반 횟수
  pedAvgSpeed: number; // 평균 보행속도 m/s
  riskWeatherFactor: number; // 위험도 날씨 가중치
  slipApproachSpeed: number; // 도류화 횡단보도 접근 평균속도 km/h
  slipZoneRisk: number; // 도류화 횡단보도 30m 이내 가상 위험도
  hardBrakes: number;
  throughputByDir: Record<Dir, number>;
  maxQueueByDir: Record<Dir, number>;
  byDir: Record<Dir, DirStats>;
  activeVehicles: number;
  activePeds: number;
}

export class Simulation {
  cfg: ScenarioConfig;
  readonly net: Network;
  /** 실행 도중 설정이 바뀐 시각 (결과 해석용) */
  liveChanges: number[] = [];
  t = 0;
  vehicles: VehicleExt[] = [];
  peds: PedExt[] = [];
  events: SimEvent[] = [];
  series: TimeSample[] = [];
  boards = new Map<string, BoardState>();

  private nextId = 1;
  private vehRng: Record<Dir, Rng>;
  private pedRng = new Map<string, Rng>();
  private pending = new Map<string, PendingVehicle[]>();
  private pathsBy = new Map<string, Path[]>();
  private segCache = new Map<string, Segment[]>();
  private crosswalkById = new Map<string, Crosswalk>();
  private pathsByCrosswalk = new Map<string, { path: Path; s: number }[]>();
  private laneIndex = new Map<string, VehicleExt[]>();
  private riskPairs = new Map<string, number>();
  private exitLog: { t: number; key: string }[] = [];

  // 신호
  phases: Phase[];
  phaseIdx = 0;
  stage: "G" | "Y" | "AR" = "G";
  stageT = 0;
  greenEnd = 0;
  pedWalkEnd = 0;
  pedFlashEnd = 0;
  private phaseExt = { count: 0, total: 0, base: 0, done: new Set<Dir>(), active: false };
  private smartNextCheck = 0;
  private prevPedSignal = new Map<string, PedSignal>();

  // KPI 누적 (워밍업 이후)
  private acc = {
    spawned: 0,
    exited: 0,
    travelSum: 0,
    waitSum: 0,
    waitCount: 0,
    distSum: 0,
    timeSum: 0,
    lowTime: 0,
    queueSum: 0,
    queueSamples: 0,
    maxQueue: 0,
    slowRatioSum: 0,
    occSum: 0,
    occSamples: 0,
    pedArrived: 0,
    pedCompleted: 0,
    pedWaitSum: 0,
    pedStarted: 0,
    pedCrossSum: 0,
    pedStranded: 0,
    pedMaxWaiting: 0,
    risk: 0,
    riskCounts: {} as Record<string, number>,
    pedExtCount: 0,
    pedExtTotal: 0,
    smartAdjust: 0,
    smartExtend: 0,
    smartGapOut: 0,
    aiWarn: 0,
    aiVehDetect: 0,
    aiPedDetect: 0,
    targetSpeedSum: 0,
    baseSpeedSum: 0,
    brakeDistSum: 0,
    vehSpawned: 0,
    pedSpeedSum: 0,
    pedSpawned: 0,
    slipSpeedSum: 0,
    slipSpeedN: 0,
    slipZoneRisk: 0,
    throughputByDir: { N: 0, E: 0, S: 0, W: 0 } as Record<Dir, number>,
    maxQueueByDir: { N: 0, E: 0, S: 0, W: 0 } as Record<Dir, number>,
    dir: perDir(() => ({ spawned: 0, waitSum: 0, waitCount: 0, pedArrived: 0, pedCompleted: 0, pedWaitSum: 0, pedStarted: 0, pedStranded: 0, pedExtCount: 0, pedExtTotal: 0, aiWarn: emptyWarn() })),
  };
  /** 지금 신호에서 보행 연장 중인 횡단보도 방향과 연장 시간 [s] */
  pedExtLive = new Map<Dir, number>();
  private win = { spawned: 0, exited: 0, distSum: 0, timeSum: 0, pedWaitSum: 0, pedStarted: 0, start: 0 };
  queueByDir: Record<Dir, number> = { N: 0, E: 0, S: 0, W: 0 };

  constructor(cfg: ScenarioConfig) {
    this.cfg = cfg;
    this.net = buildNetwork(cfg.intersection);
    const seed = cfg.run.seed;
    this.vehRng = Object.fromEntries(DIRS.map((d) => [d, new Rng(deriveSeed(seed, `veh-${d}`))])) as Record<Dir, Rng>;
    for (const cw of this.net.crosswalks) {
      this.pedRng.set(cw.id, new Rng(deriveSeed(seed, `ped-${cw.id}`)));
      this.crosswalkById.set(cw.id, cw);
      this.pathsByCrosswalk.set(cw.id, []);
    }
    for (const p of this.net.paths) {
      const k = `${p.from}${p.turn}`;
      if (!this.pathsBy.has(k)) this.pathsBy.set(k, []);
      this.pathsBy.get(k)!.push(p);
      this.segCache.set(p.id, this.buildSegments(p));
      for (const c of p.crossings) this.pathsByCrosswalk.get(c.crosswalkId)?.push({ path: p, s: c.s });
    }
    const s = cfg.signal;
    this.phases = [
      { id: "P1", name: "남북 직진", moves: new Set(["NT", "NR", "ST", "SR"]), peds: ["E", "W"], green: s.nsGreen, through: true, served: ["N", "S"] },
      { id: "P2", name: "남북 좌회전", moves: new Set(["NL", "SL"]), peds: [], green: s.nsLeftGreen, through: false, served: ["N", "S"] },
      { id: "P3", name: "동서 직진", moves: new Set(["ET", "ER", "WT", "WR"]), peds: ["N", "S"], green: s.ewGreen, through: true, served: ["E", "W"] },
      { id: "P4", name: "동서 좌회전", moves: new Set(["EL", "WL"]), peds: [], green: s.ewLeftGreen, through: false, served: ["E", "W"] },
    ];
    this.startPhase(0);
    for (const b of this.net.boards) this.boards.set(b.id, { id: b.id, facing: b.facing, case: "OFF", speedKmh: 0 });
  }

  // ───────────────────────── 공개 API ─────────────────────────

  /**
   * 실행 중 설정 반영 (도로 구조·시드·준비 시간이 같을 때만 호출).
   * 교통량·회전 비율·차종·ITS 는 다음 스텝부터, 신호 시간은 진행 중인 단계에 즉시 반영한다.
   */
  updateConfig(cfg: ScenarioConfig) {
    const s = cfg.signal;
    const greens = [s.nsGreen, s.nsLeftGreen, s.ewGreen, s.ewLeftGreen];
    const cur = this.phase;
    const oldGreen = cur.green;
    this.phases.forEach((p, i) => (p.green = greens[i]));
    this.cfg = cfg;
    if (this.stage === "G") {
      // 진행 중 녹색: 기본 녹색 변경분만큼 종료 시점 이동 (최소 0.5초는 유지)
      this.greenEnd = Math.max(this.stageT + 0.5, this.greenEnd + (cur.green - oldGreen));
      if (cur.peds.length && !this.phaseExt.active && this.stageT < this.pedFlashEnd) {
        this.pedWalkEnd = s.pedGreen;
        this.pedFlashEnd = s.pedGreen + s.pedFlash;
        this.phaseExt.base = this.pedFlashEnd;
      }
      // 안전: 보행 신호는 평행 차량 녹색 안에서 끝나야 함
      this.greenEnd = Math.max(this.greenEnd, this.pedFlashEnd);
    }
    if (this.t > 0) this.liveChanges.push(this.t);
  }

  get finished() {
    return this.t >= this.cfg.run.duration - 1e-9;
  }

  get phase() {
    return this.phases[this.phaseIdx];
  }

  runUntil(t: number) {
    while (this.t < t - 1e-9 && !this.finished) this.step();
  }

  step() {
    if (this.finished) return;
    const dt = SIM_DT;
    this.updateSignal(dt);
    this.generateDemand(dt);
    this.spawnVehicles();
    this.spawnPeds(dt);
    this.updateAI();
    this.updateVehicles(dt);
    this.updatePeds(dt);
    this.detectRisk();
    this.t = Math.round((this.t + dt) * 1000) / 1000;
    const tick = Math.round(this.t * 10);
    if (tick % 10 === 0) this.sampleSecond();
    if (tick % 100 === 0) this.sampleSeries();
  }

  vehicleSignal(dir: Dir, turn: Turn): SignalColor {
    const ph = this.phase;
    const move = `${dir}${turn}`;
    if (!ph.moves.has(move)) return "R";
    return this.stage === "G" ? "G" : this.stage === "Y" ? "Y" : "R";
  }

  /** 접근로 신호등 표시용 (직진 / 좌회전) */
  headSignal(dir: Dir): { T: SignalColor; L: SignalColor } {
    return { T: this.vehicleSignal(dir, "T"), L: this.vehicleSignal(dir, "L") };
  }

  pedSignal(crosswalkId: string): PedSignal {
    const cw = this.crosswalkById.get(crosswalkId);
    if (!cw || !cw.signalized) return "STOP";
    if (this.stage !== "G" || !this.phase.peds.includes(cw.arm)) return "STOP";
    if (this.stageT < this.pedWalkEnd) return "WALK";
    if (this.stageT < this.pedFlashEnd) return "FLASH";
    return "STOP";
  }

  /** 신호 표시용 남은 시간 */
  /** 지금 보행신호가 연장된 상태로 켜져 있는 횡단보도 방향 → 연장 시간 [s] */
  pedExtActive(): Map<Dir, number> {
    if (this.stage !== "G" || this.stageT >= this.pedFlashEnd) return new Map();
    return new Map(this.pedExtLive);
  }

  signalInfo() {
    const ph = this.phase;
    const remain =
      this.stage === "G" ? this.greenEnd - this.stageT : this.stage === "Y" ? this.cfg.signal.yellow - this.stageT : this.cfg.signal.allRed - this.stageT;
    return {
      phaseId: ph.id,
      phaseName: ph.name,
      stage: this.stage,
      remain: Math.max(0, remain),
      greenEnd: this.greenEnd,
      baseGreen: ph.green,
      pedFlashEnd: this.pedFlashEnd,
      extending: this.phaseExt.active,
      extDirs: [...this.pedExtLive.entries()].map(([dir, sec]) => ({ dir, sec })),
      extTotal: this.phaseExt.total,
    };
  }

  kpi(): KPIResult {
    const a = this.acc;
    const measured = Math.max(1e-9, this.t - this.cfg.run.warmup);
    const hours = measured / 3600;
    const ok = this.t > this.cfg.run.warmup;
    const div = (x: number, y: number) => (y > 0 ? x / y : 0);
    return {
      simTime: this.t,
      measuredTime: ok ? measured : 0,
      inflow: ok ? a.spawned / hours : 0,
      throughput: ok ? a.exited / hours : 0,
      avgTravelTime: div(a.travelSum, a.exited),
      avgWaitTime: div(a.waitSum, a.waitCount),
      avgQueue: div(a.queueSum, a.queueSamples),
      maxQueue: a.maxQueue,
      avgSpeed: div(a.distSum, a.timeSum) * 3.6,
      slowVehicleRatio: div(a.slowRatioSum, a.queueSamples) * 100,
      congestionRate: div(a.lowTime, a.timeSum) * 100,
      occupancy: div(a.occSum, a.occSamples) * 100,
      pedAvgWait: div(a.pedWaitSum, a.pedStarted),
      pedAvgCross: div(a.pedCrossSum, a.pedCompleted),
      pedCompletion: div(a.pedCompleted, a.pedArrived) * 100,
      pedStranded: a.pedStranded,
      pedMaxWaiting: a.pedMaxWaiting,
      riskScore: a.risk,
      riskCounts: { ...a.riskCounts },
      pedExtCount: a.pedExtCount,
      pedExtTotal: a.pedExtTotal,
      smartAdjustCount: a.smartAdjust,
      smartExtendCount: a.smartExtend,
      smartGapOutCount: a.smartGapOut,
      aiWarnCount: a.aiWarn,
      aiVehDetect: a.aiVehDetect,
      aiPedDetect: a.aiPedDetect,
      weather: this.cfg.weather,
      targetSpeed: a.vehSpawned ? a.targetSpeedSum / a.vehSpawned : 0,
      targetSpeedDrop: a.baseSpeedSum > 0 ? (1 - a.targetSpeedSum / a.baseSpeedSum) * 100 : 0,
      avgBrakeDist: a.vehSpawned ? a.brakeDistSum / a.vehSpawned : 0,
      gapViolations: a.riskCounts.risk_min_gap ?? 0,
      pedAvgSpeed: a.pedSpawned ? a.pedSpeedSum / a.pedSpawned : 0,
      riskWeatherFactor: WEATHER[this.cfg.weather]?.risk ?? 1,
      slipApproachSpeed: div(a.slipSpeedSum, a.slipSpeedN),
      slipZoneRisk: a.slipZoneRisk,
      hardBrakes: a.riskCounts["risk_hard_brake"] ?? 0,
      throughputByDir: Object.fromEntries(DIRS.map((d) => [d, ok ? a.throughputByDir[d] / hours : 0])) as Record<Dir, number>,
      maxQueueByDir: { ...a.maxQueueByDir },
      byDir: Object.fromEntries(
        DIRS.map((d) => {
          const x = a.dir[d];
          const st: DirStats = {
            inflow: ok ? x.spawned / hours : 0,
            throughput: ok ? a.throughputByDir[d] / hours : 0,
            avgWait: div(x.waitSum, x.waitCount),
            maxQueue: a.maxQueueByDir[d],
            pedArrived: x.pedArrived,
            pedCompleted: x.pedCompleted,
            pedAvgWait: div(x.pedWaitSum, x.pedStarted),
            pedStranded: x.pedStranded,
            pedExtCount: x.pedExtCount,
            pedExtTotal: x.pedExtTotal,
            aiWarn: { ...x.aiWarn },
          };
          return [d, st];
        }),
      ) as Record<Dir, DirStats>,
      activeVehicles: this.vehicles.length,
      activePeds: this.peds.length,
    };
  }

  // ───────────────────────── 신호 ─────────────────────────

  private startPhase(idx: number) {
    this.phaseIdx = idx;
    this.stage = "G";
    this.stageT = 0;
    const ph = this.phases[idx];
    this.greenEnd = ph.green;
    if (ph.peds.length) {
      this.pedWalkEnd = this.cfg.signal.pedGreen;
      this.pedFlashEnd = this.cfg.signal.pedGreen + this.cfg.signal.pedFlash;
    } else {
      this.pedWalkEnd = 0;
      this.pedFlashEnd = 0;
    }
    this.phaseExt = { count: 0, total: 0, base: this.pedFlashEnd, done: new Set<Dir>(), active: false };
    this.pedExtLive.clear();
    this.smartNextCheck = this.cfg.its.smart.interval;
    for (const v of this.vehicles) v.yellow = null;
    this.log("signal", `${ph.id} ${ph.name} 녹색 시작 (${ph.green}초)`);
  }

  private updateSignal(dt: number) {
    this.stageT += dt;
    const ph = this.phase;
    const sc = this.cfg.signal;
    if (this.stage === "G") {
      if (ph.peds.length) this.pedExtension();
      this.smartControl();
      // 보행 신호 전환 감지 (잔류)
      for (const cw of this.net.crosswalks) {
        if (!cw.signalized) continue;
        const sig = this.pedSignal(cw.id);
        const prev = this.prevPedSignal.get(cw.id);
        if (prev === "FLASH" && sig === "STOP") this.onPedStop(cw);
        this.prevPedSignal.set(cw.id, sig);
      }
      if (this.stageT >= this.greenEnd - 1e-9) {
        if (this.phaseExt.active) {
          this.log("ped_ext_end", `${ph.name} 보행신호 연장 종료 (총 ${this.phaseExt.total}초)`);
          this.phaseExt.active = false;
        }
        this.pedExtLive.clear();
        this.stage = "Y";
        this.stageT = 0;
      }
    } else if (this.stage === "Y") {
      if (this.stageT >= sc.yellow - 1e-9) {
        this.stage = "AR";
        this.stageT = 0;
      }
    } else if (this.stageT >= sc.allRed - 1e-9) {
      this.startPhase((this.phaseIdx + 1) % this.phases.length);
    }
    // 녹색 이외 단계 → 보행 STOP 동기화
    if (this.stage !== "G") {
      for (const cw of this.net.crosswalks) {
        if (!cw.signalized) continue;
        const prev = this.prevPedSignal.get(cw.id);
        if (prev === "FLASH") this.onPedStop(cw);
        this.prevPedSignal.set(cw.id, "STOP");
      }
    }
  }

  private onPedStop(cw: Crosswalk) {
    const stranded = this.peds.filter((p) => p.crosswalk.id === cw.id && p.state === "crossing");
    for (const p of stranded) {
      p.stranded = true;
      p.speed *= 1.2;
      this.addRisk("risk_stranded", `${DIR_LABEL[cw.arm]}측 횡단보도 보행 적색 시 잔류 보행자`, p.pos, 1);
      if (this.measuring) {
        this.acc.pedStranded++;
        this.acc.dir[cw.arm].pedStranded++;
      }
    }
  }

  private remainingCrossTime(p: PedExt) {
    const L = dist(p.crosswalk.a, p.crosswalk.b);
    return ((1 - p.t) * L) / p.speed;
  }

  /**
   * 보행신호 자동연장: 점멸 종료 직전(PED_EXT_CHECK초 전)까지 건너지 못한 보행자가 있는 횡단보도는
   * 그 방향에 설정된 시간만큼 한 번 연장한다. 같은 현시의 여러 방향이 연장되면 가장 긴 시간을 따른다.
   */
  private pedExtension() {
    const pe = this.cfg.its.pedExtension;
    if (!pe.enabled) return;
    const ph = this.phase;
    const flashRemain = this.pedFlashEnd - this.stageT;
    if (flashRemain > PED_EXT_CHECK || flashRemain <= 0) return;
    const need = new Map<Dir, number>();
    for (const p of this.peds) {
      const d = p.crosswalk.arm;
      if (p.state !== "crossing" || p.crosswalk.kind !== "main" || !ph.peds.includes(d) || this.phaseExt.done.has(d)) continue;
      if (pe.extendSec[d] > 0 && this.remainingCrossTime(p) > flashRemain) need.set(d, (need.get(d) ?? 0) + 1);
    }
    if (!need.size) return;
    let target = this.pedFlashEnd;
    for (const d of need.keys()) {
      this.phaseExt.done.add(d);
      target = Math.max(target, this.phaseExt.base + pe.extendSec[d]);
      this.pedExtLive.set(d, pe.extendSec[d]);
      if (this.measuring) {
        this.acc.dir[d].pedExtCount++;
        this.acc.dir[d].pedExtTotal += pe.extendSec[d];
      }
    }
    const add = target - this.pedFlashEnd;
    if (add <= 1e-9) return;
    this.pedFlashEnd = target;
    this.greenEnd = Math.max(this.greenEnd, this.pedFlashEnd);
    this.phaseExt.count++;
    this.phaseExt.total += add;
    this.phaseExt.active = true;
    if (this.measuring) {
      this.acc.pedExtCount++;
      this.acc.pedExtTotal += add;
    }
    const where = [...need.entries()].map(([d, n]) => `${DIR_LABEL[d]}쪽 ${n}명`).join(", ");
    this.log("ped_ext_start", `${ph.name} 보행신호 ${Math.round(add * 10) / 10}초 연장 (남은 보행자: ${where})`);
  }

  private smartControl() {
    const sm = this.cfg.its.smart;
    if (!sm.enabled || this.stageT < this.smartNextCheck) return;
    this.smartNextCheck += sm.interval;
    const ph = this.phase;
    const qServed = ph.served.reduce((s, d) => s + this.queueByDir[d], 0);
    const others = DIRS.filter((d) => !ph.served.includes(d));
    const qOther = Math.max(...others.map((d) => this.queueByDir[d]));
    const minG = ph.through ? sm.minGreen : Math.min(5, ph.green);
    const maxG = ph.through ? sm.maxGreen : ph.green + 10;
    const pedEnd = this.pedFlashEnd;
    // 연장: 종료 임박 & 대기열 기준 초과
    const qOtherTotal = others.reduce((s, d) => s + this.queueByDir[d], 0);
    if (
      this.greenEnd - this.stageT <= sm.interval + 1e-9 &&
      qServed >= sm.queueThreshold &&
      qServed > qOtherTotal &&
      this.greenEnd + sm.stepSec <= maxG + 1e-9
    ) {
      const before = this.greenEnd;
      this.greenEnd += sm.stepSec;
      this.countSmart("extend");
      this.log("smart_adjust", `${ph.name} 녹색 ${before.toFixed(0)}→${this.greenEnd.toFixed(0)}초 연장 (대기열 ${qServed}대 ≥ 기준 ${sm.queueThreshold}대)`);
      return;
    }
    // 조기 종료(gap-out): 수요 없음 & 다른 방향 대기
    if (sm.gapOut && this.stageT >= minG && this.stageT >= pedEnd && qServed <= 1 && qOther >= 2 && this.greenEnd > this.stageT + 0.5) {
      const servedApproaching = this.vehicles.some(
        (v) => ph.served.includes(v.path.from) && ph.moves.has(`${v.path.from}${v.path.turn === "R" ? "R" : v.path.turn}`) && !v.passedStop && v.path.stopS - v.s < 35 && !v.path.channelized,
      );
      if (servedApproaching) return;
      const before = this.greenEnd;
      this.greenEnd = this.stageT;
      this.countSmart("gapout");
      this.log("smart_adjust", `${ph.name} 녹색 ${before.toFixed(0)}→${this.greenEnd.toFixed(0)}초 조기 종료 (해당 방향 수요 없음, 타 방향 대기열 ${qOther}대)`);
    }
  }

  /** 현재 날씨 계수 */
  private get wx() {
    return WEATHER[this.cfg.weather] ?? WEATHER.clear;
  }

  private countSmart(kind: "extend" | "gapout") {
    if (!this.measuring) return;
    this.acc.smartAdjust++;
    if (kind === "extend") this.acc.smartExtend++;
    else this.acc.smartGapOut++;
  }

  // ───────────────────────── 수요/생성 ─────────────────────────

  private get measuring() {
    return this.t >= this.cfg.run.warmup;
  }

  private generateDemand(dt: number) {
    const d = this.cfg.demand;
    for (const dir of DIRS) {
      const rng = this.vehRng[dir];
      // 난수 소비 순서 고정: 도착 판정 → 회전 → 차종 → 성향 → 준수 롤
      const arrive = rng.arrival(d.vehiclesPerHour[dir], dt);
      if (!arrive) continue;
      const turn = rng.pick(d.turnRatio[dir]) as Turn | null;
      const type = rng.pick(d.vehicleMix) as VehicleType | null;
      const aggressive = rng.next() < d.aggressiveRatio / 100;
      const complyRoll = rng.next();
      if (!turn || !type) continue;
      const cands = this.pathsBy.get(`${dir}${turn}`);
      if (!cands?.length) continue;
      // 가장 짧은 대기 차로 선택 (결정적)
      let best = cands[0];
      let bestLoad = Infinity;
      for (const p of cands) {
        const key = `in:${dir}:${p.laneIndex}`;
        const load = (this.pending.get(key)?.length ?? 0) * 3 + (this.laneIndex.get(key)?.length ?? 0);
        if (load < bestLoad) {
          bestLoad = load;
          best = p;
        }
      }
      const key = `in:${dir}:${best.laneIndex}`;
      if (!this.pending.has(key)) this.pending.set(key, []);
      this.pending.get(key)!.push({ type, path: best, arriveT: this.t, aggressive, complyRoll });
    }
  }

  private spawnVehicles() {
    for (const [key, q] of this.pending) {
      if (!q.length || this.vehicles.length >= this.cfg.run.maxVehicles) continue;
      const lane = this.laneIndex.get(key) ?? [];
      let lastCoord = Infinity;
      let lastV = 0;
      for (const u of lane) {
        const c = u.s - u.spec.length;
        if (c < lastCoord) {
          lastCoord = c;
          lastV = u.v;
        }
      }
      const pv = q[0];
      const spec = VEHICLE_SPECS[pv.type];
      if (lastCoord < spec.minGap + 3) continue;
      q.shift();
      const W = this.wx;
      const desired = spec.desiredSpeed * KMH * W.speed;
      const v = lastCoord === Infinity ? desired * 0.9 : Math.min(desired * 0.9, lastV + Math.max(0, lastCoord - 8) * 0.3);
      if (this.measuring) {
        // 날씨 지표: 목표속도(날씨 적용/기준), 기준 목표속도에서 정지까지 제동거리 v²/(2b·감속 계수) (같은 속도에서 노면 상태 비교)
        this.acc.targetSpeedSum += desired * 3.6;
        this.acc.baseSpeedSum += spec.desiredSpeed;
        this.acc.brakeDistSum += (spec.desiredSpeed * KMH) ** 2 / (2 * spec.comfortDecel * W.decel);
        this.acc.vehSpawned++;
      }
      const pt = pointAt(pv.path, 0);
      const veh: VehicleExt = {
        id: this.nextId++,
        type: pv.type,
        path: pv.path,
        s: 0,
        v,
        a: 0,
        pos: pt.pos,
        heading: pt.heading,
        spawnT: pv.arriveT,
        waitTime: 0,
        distance: 0,
        aggressive: pv.aggressive,
        complied: false,
        braking: false,
        passedStop: false,
        warned: false,
        maxApproachSpeed: 0,
        segs: this.segCache.get(pv.path.id)!,
        yellow: null,
        lastHardBrake: -99,
        inWarmupSpawn: !this.measuring,
        spec,
      };
      // complyRoll 보관
      (veh as VehicleExt & { complyRoll: number }).complyRoll = pv.complyRoll;
      this.vehicles.push(veh);
      if (!lane.length) this.laneIndex.set(key, [veh]);
      else lane.push(veh);
      this.win.spawned++;
      if (this.measuring) {
        this.acc.spawned++;
        this.acc.dir[veh.path.from].spawned++;
      }
    }
  }

  private spawnPeds(dt: number) {
    const d = this.cfg.demand;
    for (const cw of this.net.crosswalks) {
      const rng = this.pedRng.get(cw.id)!;
      const rate = cw.kind === "main" ? d.pedsPerHour[cw.arm] : d.slipPedsPerHour;
      const arrive = rng.arrival(rate, dt);
      if (!arrive) continue;
      const slow = rng.next() < d.slowPedRatio / 100;
      const speedRaw = slow ? rng.normal(0.75, 0.08) : rng.normal(d.pedSpeed, d.pedSpeedStd);
      const dirSign: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
      const lateral = rng.range(-0.4, 0.4) * cw.width;
      const riskTaker = rng.next() < 0.3;
      const complyRoll = rng.next();
      if (this.peds.length >= this.cfg.run.maxPeds) continue;
      const p: PedExt = {
        id: this.nextId++,
        crosswalk: cw,
        dirSign,
        t: 0,
        speed: Math.min(2.2, Math.max(0.5, speedRaw)) * this.wx.ped,
        slow,
        state: "waiting",
        pos: { x: 0, y: 0 },
        arriveT: this.t,
        startT: 0,
        stranded: false,
        riskTaker,
        complyRoll,
        lateral,
        inWarmup: !this.measuring,
      };
      this.placePed(p);
      this.peds.push(p);
      if (this.measuring) {
        this.acc.pedSpeedSum += p.speed;
        this.acc.pedSpawned++;
        this.acc.pedArrived++;
        this.acc.dir[p.crosswalk.arm].pedArrived++;
      }
    }
  }

  private placePed(p: PedExt) {
    const cw = p.crosswalk;
    const from = p.dirSign === 1 ? cw.a : cw.b;
    const to = p.dirSign === 1 ? cw.b : cw.a;
    const L = dist(from, to);
    const ux = (to.x - from.x) / L;
    const uy = (to.y - from.y) / L;
    const back = p.state === "waiting" ? -0.9 : 0;
    const tt = Math.max(0, Math.min(1, p.t));
    p.pos = {
      x: from.x + ux * (tt * L + back) - uy * p.lateral * 0.5,
      y: from.y + uy * (tt * L + back) + ux * p.lateral * 0.5,
    };
  }

  // ───────────────────────── 차량 ─────────────────────────

  private buildSegments(p: Path): Segment[] {
    const endPt = p.points[p.points.length - 1];
    const outQ = dot(endPt, rightOf(IN_DIR[p.to]));
    const outKey = `out:${p.to}:${outQ.toFixed(1)}`;
    const inKey = `in:${p.from}:${p.laneIndex}`;
    const exitIdx = p.points.length - 2;
    const exitC0 = dot(p.points[exitIdx], OUT_DIR[p.to]);
    if (p.channelized) {
      const taperS = p.cum[1];
      const mergeS = p.cum[exitIdx];
      return [
        { key: inKey, s0: 0, s1: taperS, c0: 0 },
        { key: `slip:${p.from}`, s0: taperS, s1: mergeS, c0: taperS },
        { key: outKey, s0: mergeS, s1: p.length, c0: exitC0 },
      ];
    }
    return [
      { key: inKey, s0: 0, s1: p.entryS, c0: 0 },
      { key: `int:${p.id}`, s0: p.entryS, s1: p.exitS, c0: p.entryS },
      { key: outKey, s0: p.exitS, s1: p.length, c0: exitC0 },
    ];
  }

  private segIndex(v: VehicleExt) {
    const segs = v.segs;
    for (let i = 0; i < segs.length; i++) if (v.s < segs[i].s1 || i === segs.length - 1) return i;
    return segs.length - 1;
  }

  private coordOf(v: VehicleExt, seg: Segment) {
    return seg.c0 + (v.s - seg.s0);
  }

  private rebuildLaneIndex() {
    this.laneIndex.clear();
    for (const v of this.vehicles) {
      const k = v.segs[this.segIndex(v)].key;
      const arr = this.laneIndex.get(k);
      if (arr) arr.push(v);
      else this.laneIndex.set(k, [v]);
    }
  }

  /** 선행 차량 간격과 속도 */
  private leader(v: VehicleExt, lookahead = 80): { gap: number; v: number } | null {
    const idx = this.segIndex(v);
    let offset = 0;
    let best: { gap: number; v: number } | null = null;
    for (let i = idx; i < v.segs.length; i++) {
      const seg = v.segs[i];
      const myC = i === idx ? this.coordOf(v, seg) : seg.c0;
      const lane = this.laneIndex.get(seg.key);
      if (lane) {
        for (const u of lane) {
          if (u === v) continue;
          const uSeg = u.segs[this.segIndex(u)];
          if (uSeg.key !== seg.key) continue;
          const cu = this.coordOf(u, uSeg);
          const d = cu - myC;
          if (i === idx ? d <= 0 || (d === 0 && u.id > v.id) : d < 0) continue;
          const gap = offset + d - u.spec.length;
          if (!best || gap < best.gap) best = { gap, v: u.v };
        }
      }
      if (best) return best;
      offset += i === idx ? seg.s1 - v.s : seg.s1 - seg.s0;
      if (offset > lookahead) break;
    }
    return best;
  }

  private slipCrosswalkOf(p: Path) {
    return p.crossings.find((c) => this.crosswalkById.get(c.crosswalkId)?.kind === "slip");
  }

  private updateVehicles(dt: number) {
    this.rebuildLaneIndex();
    const ai = this.cfg.its.aiCrosswalk;
    const results: { v: VehicleExt; a: number }[] = [];
    for (const v of this.vehicles) {
      const spec = v.spec;
      const p = v.path;
      const behavingAggressive = v.aggressive && !(ai.enabled && v.warned && v.complied);
      const W = this.wx;
      let v0 = spec.desiredSpeed * KMH * (v.aggressive ? 1.12 : 1) * W.speed;
      // 회전 구간 속도
      let vTurn = spec.turnSpeed * KMH * W.speed;
      if (p.channelized && behavingAggressive) vTurn = 45 * KMH * W.speed;
      if (p.channelized && ai.enabled && v.warned && v.complied && ai.slowCommand) vTurn = Math.min(vTurn, ai.speedLimit * KMH * 0.7);
      if (p.turn !== "T") {
        if (v.s >= p.turnStartS && v.s <= p.turnEndS) v0 = Math.min(v0, vTurn);
        else if (v.s < p.turnStartS) {
          const b = (behavingAggressive ? 3.0 : 1.5) * W.decel;
          v0 = Math.min(v0, Math.sqrt(vTurn * vTurn + 2 * b * (p.turnStartS - v.s)));
        }
      }

      // 장애물 후보 (gap, 장애물 속도)
      let gap = Infinity;
      let lv = 0;
      const lead = this.leader(v);
      if (lead) {
        gap = lead.gap;
        lv = lead.v;
        // 안전거리 위반: 날씨로 늘어난 필요 간격 기준
        if (gap < THRESHOLDS.riskMinGapVeh * W.gap && v.v > 3 && this.pairOnce(`g-${v.id}`, 10)) {
          this.addRisk("risk_min_gap", `차량 간 최소거리 위반 (${gap.toFixed(1)}m)`, v.pos, 1);
        }
      }
      let obsGap = Infinity; // 정지선·양보선 등 고정 정지 지점
      const obstacle = (s: number) => {
        obsGap = Math.min(obsGap, s - v.s);
      };

      // 신호
      if (!p.channelized && !v.passedStop) {
        const color = this.vehicleSignal(p.from, p.turn);
        const dStop = p.stopS - v.s;
        if (color === "G") v.yellow = null;
        else if (color === "Y" && v.yellow === null) {
          const need = (v.v * v.v) / (2 * Math.max(dStop, 0.01));
          v.yellow = dStop < 2 || need > 3.5 * W.decel ? "go" : "stop";
        }
        if ((color === "R" && v.yellow !== "go") || (color === "Y" && v.yellow === "stop")) obstacle(p.stopS - 0.3);
      }

      // 횡단보도 양보
      for (const c of p.crossings) {
        const dC = c.s - v.s;
        if (dC < -1 || dC > 45) continue;
        const cw = this.crosswalkById.get(c.crosswalkId)!;
        const perceive = behavingAggressive && cw.kind === "slip" ? 18 : 45;
        if (dC > perceive) continue;
        if (this.mustYield(v, cw, c.s, dC, behavingAggressive)) obstacle(c.s - 2.2);
      }

      // 도류화 합류 양보
      if (p.channelized) {
        const mergeSeg = v.segs[2];
        const dM = mergeSeg.s0 - v.s;
        if (dM > 0 && dM < 25) {
          const lane = this.laneIndex.get(mergeSeg.key) ?? [];
          const blocked = lane.some((u) => {
            const cu = this.coordOf(u, u.segs[this.segIndex(u)]);
            return cu > mergeSeg.c0 - 22 && cu < mergeSeg.c0 + 2 + u.spec.length && (u.v > 0.5 || cu > mergeSeg.c0 - 7);
          });
          // 편안한 감속으로 정지 불가하면 합류 진행 (급정지 방지)
          const need = (v.v * v.v) / (2 * Math.max(dM - 0.5, 0.1));
          if (blocked && need < spec.comfortDecel * W.decel * 1.4) obstacle(mergeSeg.s0 - 0.5);
        }
      }

      // IDM
      // 날씨: 차두시간·최소 간격 증가, 가속·감속 성능 저하
      const T = (behavingAggressive ? 1.0 : 1.5) * W.gap;
      const a0 = spec.maxAccel * W.accel;
      const b = spec.comfortDecel * W.decel;
      const free = 1 - Math.pow(v.v / Math.max(v0, 0.1), 4);
      let acc = a0 * free;
      if (gap < Infinity) {
        const sStar = spec.minGap * W.gap + Math.max(0, v.v * T + (v.v * (v.v - lv)) / (2 * Math.sqrt(a0 * b)));
        acc = a0 * (free - Math.pow(sStar / Math.max(gap, 0.1), 2));
      }
      if (obsGap < Infinity) {
        // 고정 정지 지점: 짧은 차두시간 IDM (정지선 앞 0.5m 정차)
        const sStar = 0.5 + Math.max(0, v.v * 0.6 + (v.v * v.v) / (2 * Math.sqrt(a0 * b)));
        acc = Math.min(acc, a0 * (free - Math.pow(sStar / Math.max(obsGap, 0.1), 2)));
      }
      // 노면 마찰 한계: 젖은·눈 덮인 노면에서는 최대 감속도 감소
      acc = Math.max(-9 * W.decel, Math.min(a0, acc));
      results.push({ v, a: acc });
    }

    // 동시 적용
    const exited: VehicleExt[] = [];
    for (const { v, a } of results) {
      const prevS = v.s;
      v.a = a;
      v.v = Math.max(0, v.v + a * dt);
      v.s += v.v * dt;
      v.braking = a < -1;
      const pt = pointAt(v.path, v.s);
      v.pos = pt.pos;
      v.heading = pt.heading;
      if (!v.passedStop && v.s >= v.path.stopS) {
        v.passedStop = true;
        if (!v.path.channelized) {
          const color = this.vehicleSignal(v.path.from, v.path.turn);
          if (color === "R" && v.yellow !== "go") this.addRisk("risk_red_violation", `${DIR_LABEL[v.path.from]}측 ${TURN_LABEL[v.path.turn]} 차량 적색 정지선 통과`, v.pos, 1);
        }
      }
      // 급감속 기준은 노면 감속 성능 대비 (비·눈에서는 더 약한 감속도 급감속으로 판정)
      const hb = THRESHOLDS.hardBrake * this.wx.decel;
      if (a < -hb && v.v > 2 && this.t - v.lastHardBrake > 5) {
        v.lastHardBrake = this.t;
        const slipZone = v.path.channelized && v.s > v.path.turnStartS - 20 && v.s < v.path.exitS;
        this.addRisk("risk_hard_brake", `급감속 ${a.toFixed(1)}m/s² (${v.type === "car" ? "승용차" : v.type === "bus" ? "버스" : "화물차"}, ${(v.v * 3.6).toFixed(0)}km/h)`, v.pos, Math.min(2, -a / hb), slipZone);
        // 눈: 급감속 시 미끄러짐 위험
        if (this.cfg.weather === "snow" && v.v > 4) this.addRisk("risk_skid", `미끄러짐 위험 (눈길 급감속, ${(v.v * 3.6).toFixed(0)}km/h)`, v.pos, 1, slipZone);
      }
      // 도류화 횡단보도 접근 속도 (횡단보도 5m 전 통과 시점)
      const slip = this.slipCrosswalkOf(v.path);
      if (slip && prevS < slip.s - 5 && v.s >= slip.s - 5 && this.measuring) {
        this.acc.slipSpeedSum += v.v * 3.6;
        this.acc.slipSpeedN++;
      }
      if (this.measuring) {
        this.acc.distSum += v.s - prevS;
        this.acc.timeSum += dt;
        if (v.v * 3.6 < THRESHOLDS.lowSpeedKmh) this.acc.lowTime += dt;
      }
      this.win.distSum += v.s - prevS;
      this.win.timeSum += dt;
      if (v.v * 3.6 <= THRESHOLDS.stopSpeedKmh) v.waitTime += dt;
      v.distance += v.s - prevS;
      if (v.s >= v.path.length - 0.01) exited.push(v);
    }
    if (exited.length) {
      const set = new Set(exited);
      this.vehicles = this.vehicles.filter((v) => !set.has(v));
      for (const v of exited) {
        this.win.exited++;
        this.exitLog.push({ t: this.t, key: `${v.path.from}${v.path.turn}` });
        if (this.measuring) {
          this.acc.exited++;
          this.acc.throughputByDir[v.path.from]++;
          this.acc.travelSum += this.t - v.spawnT;
          this.acc.waitSum += v.waitTime;
          this.acc.waitCount++;
          this.acc.dir[v.path.from].waitSum += v.waitTime;
          this.acc.dir[v.path.from].waitCount++;
        }
      }
    }
  }

  private mustYield(v: VehicleExt, cw: Crosswalk, cs: number, dC: number, aggressive: boolean): boolean {
    const cp = pointAt(v.path, cs).pos;
    const L = dist(cw.a, cw.b);
    const ux = (cw.b.x - cw.a.x) / L;
    const uy = (cw.b.y - cw.a.y) / L;
    const myT = (cp.x - cw.a.x) * ux + (cp.y - cw.a.y) * uy; // 상충점의 횡단보도 상 위치
    for (const p of this.peds) {
      if (p.crosswalk !== cw) continue;
      if (p.state === "crossing") {
        const pt = (p.pos.x - cw.a.x) * ux + (p.pos.y - cw.a.y) * uy;
        const rel = (myT - pt) * p.dirSign; // >0 이면 보행자가 상충점으로 접근 중
        if (rel > -2.2 && rel < 2.5 + p.speed * 4) return true;
      } else if (p.state === "waiting" && cw.kind === "slip" && !aggressive && dC < 14 && dC > 2.4 && v.v < 9) {
        return true; // 대기 보행자 보호 (일시정지). 양보선을 이미 넘은 차량은 횡단보도를 비움
      }
    }
    return false;
  }

  // ───────────────────────── AI 횡단보도 ─────────────────────────

  private updateAI() {
    const ai = this.cfg.its.aiCrosswalk;
    for (const b of this.net.boards) {
      const state = this.boards.get(b.id)!;
      if (!ai.enabled) {
        state.case = "OFF";
        state.speedKmh = 0;
        continue;
      }
      const cw = this.crosswalkById.get(b.crosswalkId)!;
      let maxSpeed = 0;
      let vehPresent = false;
      for (const v of this.vehicles) {
        const c = v.path.crossings.find((x) => x.crosswalkId === cw.id);
        if (!c) continue;
        const d = c.s - v.s;
        if (d < 0 || d > ai.detectRange) continue;
        vehPresent = true;
        maxSpeed = Math.max(maxSpeed, v.v * 3.6);
        if (!v.warned && b.facing === "vehicle") {
          v.warned = true;
          v.complied = (v as VehicleExt & { complyRoll: number }).complyRoll < ai.compliance / 100;
          if (this.measuring) this.acc.aiVehDetect++;
        }
      }
      const pedPresent = this.peds.some((p) => p.crosswalk === cw && (p.state === "waiting" || p.state === "crossing"));
      // 날씨: 감속 성능이 낮으면 같은 거리에서 멈출 수 있는 속도가 낮아짐 → 과속 판정 기준을 √(감속 계수)만큼 낮춤
      const speeding = maxSpeed > ai.speedLimit * Math.sqrt(this.wx.decel);
      let next: BoardState["case"];
      if (b.facing === "vehicle") {
        next = vehPresent ? (speeding ? (pedPresent ? 1 : 2) : pedPresent ? 3 : 4) : pedPresent ? 5 : 6;
      } else {
        next = vehPresent && maxSpeed > 3 ? "VEH_APPROACH" : "LOOK";
      }
      if (next !== state.case && (next === 1 || next === 2 || next === 3 || next === "VEH_APPROACH")) {
        if (this.measuring) {
          this.acc.aiWarn++;
          const w = this.acc.dir[cw.arm].aiWarn;
          w.total++;
          if (next === 1) w.case1++;
          else if (next === 2) w.case2++;
          else if (next === 3) w.case3++;
          else w.approach++;
        }
        const label: Record<string, string> = {
          "1": "CASE1 과속+보행자 (최고 위험)",
          "2": "CASE2 과속 경고",
          "3": "CASE3 보행자 주의 · 일시정지",
          VEH_APPROACH: "보행자 안내: 차량 접근중",
        };
        this.log("ai_warn", `[${DIR_LABEL[cw.arm]}측 도류화] ${label[String(next)]} · 접근속도 ${maxSpeed.toFixed(0)}km/h`, b.pos);
      }
      state.case = next;
      state.speedKmh = maxSpeed;
    }
  }

  // ───────────────────────── 보행자 ─────────────────────────

  private updatePeds(dt: number) {
    const ai = this.cfg.its.aiCrosswalk;
    const done: PedExt[] = [];
    const waitingCount = new Map<string, number>();
    for (const p of this.peds) {
      const cw = p.crosswalk;
      if (p.state === "waiting") {
        let go = false;
        if (cw.signalized) go = this.pedSignal(cw.id) === "WALK";
        else {
          let gapAccept = p.riskTaker ? PED_GAP_RISKY : PED_GAP_NORMAL;
          if (ai.enabled && p.riskTaker && p.complyRoll < ai.compliance / 100) {
            const board = this.net.boards.find((b) => b.crosswalkId === cw.id && b.facing === "ped");
            if (board && this.boards.get(board.id)?.case === "VEH_APPROACH") gapAccept = PED_GAP_NORMAL;
          }
          go = this.slipGapOk(cw, gapAccept);
        }
        if (go) {
          p.state = "crossing";
          p.startT = this.t;
          this.win.pedWaitSum += this.t - p.arriveT;
          this.win.pedStarted++;
          if (!p.inWarmup || this.measuring) {
            if (this.measuring) {
              this.acc.pedWaitSum += this.t - p.arriveT;
              this.acc.pedStarted++;
              this.acc.dir[cw.arm].pedWaitSum += this.t - p.arriveT;
              this.acc.dir[cw.arm].pedStarted++;
            }
          }
        } else waitingCount.set(cw.id, (waitingCount.get(cw.id) ?? 0) + 1);
      } else if (p.state === "crossing") {
        const L = dist(cw.a, cw.b);
        p.t += (p.speed * dt) / L;
        if (p.t >= 1) {
          p.state = "done";
          done.push(p);
          if (this.measuring && !p.inWarmup) {
            this.acc.pedCompleted++;
            this.acc.dir[cw.arm].pedCompleted++;
            this.acc.pedCrossSum += this.t - p.startT;
          }
        }
      }
      this.placePed(p);
    }
    for (const n of waitingCount.values()) if (this.measuring) this.acc.pedMaxWaiting = Math.max(this.acc.pedMaxWaiting, n);
    if (done.length) {
      const set = new Set(done);
      this.peds = this.peds.filter((p) => !set.has(p));
    }
  }

  /** 비신호 횡단보도: 접근 차량 도달시간이 수락 간격보다 큰지 */
  private slipGapOk(cw: Crosswalk, gapAccept: number) {
    for (const { path, s } of this.pathsByCrosswalk.get(cw.id) ?? []) {
      for (const v of this.vehicles) {
        if (v.path !== path) continue;
        const d = s - v.s;
        const halfW = cw.width / 2;
        if (d < -halfW - v.spec.length) continue; // 차체가 완전히 통과
        if (d < halfW + 0.3) return false; // 차체가 횡단보도 위
        if (d > 70) continue;
        if (v.v < 1 && d < 12) continue; // 양보 정지 차량
        if (d / Math.max(v.v, 0.5) < gapAccept) return false;
      }
    }
    return true;
  }

  // ───────────────────────── 위험 이벤트 ─────────────────────────

  private pairOnce(key: string, ttl: number) {
    const last = this.riskPairs.get(key);
    if (last !== undefined && this.t - last < ttl) return false;
    this.riskPairs.set(key, this.t);
    return true;
  }

  private detectRisk() {
    if (Math.round(this.t * 10) % 600 === 0) {
      for (const [k, t] of this.riskPairs) if (this.t - t > 30) this.riskPairs.delete(k);
    }
    const crossingByCw = new Map<string, PedExt[]>();
    for (const p of this.peds) {
      if (p.state !== "crossing") continue;
      const arr = crossingByCw.get(p.crosswalk.id);
      if (arr) arr.push(p);
      else crossingByCw.set(p.crosswalk.id, [p]);
    }
    if (!crossingByCw.size) return;
    for (const v of this.vehicles) {
      if (v.v < 1) continue;
      for (const c of v.path.crossings) {
        const dC = c.s - v.s;
        if (dC < -3 || dC > 30) continue;
        const peds = crossingByCw.get(c.crosswalkId);
        if (!peds) continue;
        const cp = pointAt(v.path, c.s).pos;
        for (const p of peds) {
          const dPedToPath = dist(p.pos, cp);
          if (dPedToPath > 2.8) continue;
          const ttc = Math.max(0, dC - 1) / v.v;
          const needDecel = (v.v * v.v) / (2 * Math.max(dC - 1, 0.1));
          if (dC > 0 && ttc < THRESHOLDS.riskTtc && (v.v > 3 || needDecel > 3) && this.pairOnce(`ttc-${v.id}-${p.id}`, 999)) {
            this.addRisk("risk_ttc", `차량-보행자 TTC ${ttc.toFixed(1)}초 (${(v.v * 3.6).toFixed(0)}km/h)`, p.pos, 1 + (THRESHOLDS.riskTtc - ttc) / THRESHOLDS.riskTtc, p.crosswalk.kind === "slip");
          }
          if (dist(v.pos, p.pos) < THRESHOLDS.riskMinDistPed && this.pairOnce(`md-${v.id}-${p.id}`, 999)) {
            this.addRisk("risk_min_dist", `차량-보행자 최소거리 위반 ${dist(v.pos, p.pos).toFixed(1)}m`, p.pos, 1.5, p.crosswalk.kind === "slip");
          }
        }
      }
    }
  }

  private addRisk(kind: EventKind, msg: string, pos?: { x: number; y: number }, severity = 1, slipZone = false) {
    if (this.measuring) {
      this.acc.riskCounts[kind] = (this.acc.riskCounts[kind] ?? 0) + 1;
      // 날씨 위험도 가중치 (맑음 1.0 · 비 1.2 · 눈 1.5)
      const w = (RISK_WEIGHTS[kind] ?? 1) * severity * this.wx.risk;
      this.acc.risk += w;
      if (slipZone) this.acc.slipZoneRisk += w;
    }
    this.log(kind, msg, pos, severity);
  }

  private log(kind: EventKind, msg: string, pos?: { x: number; y: number }, severity?: number) {
    this.events.push({ t: this.t, kind, msg, pos, severity });
    if (this.events.length > 800) this.events.splice(0, this.events.length - 600);
  }

  // ───────────────────────── 샘플링 ─────────────────────────

  /** 최근 60초 이동류별 통과량 [대/분] (키: 진입방향+회전) */
  moveFlow(): Record<string, number> {
    const span = Math.min(60, Math.max(1, this.t)) / 60;
    const out: Record<string, number> = {};
    for (const e of this.exitLog) if (this.t - e.t <= 60) out[e.key] = (out[e.key] ?? 0) + 1;
    for (const k of Object.keys(out)) out[k] /= span;
    return out;
  }

  private sampleSecond() {
    if (this.exitLog.length && this.t - this.exitLog[0].t > 60) this.exitLog = this.exitLog.filter((e) => this.t - e.t <= 60);
    const q: Record<Dir, number> = { N: 0, E: 0, S: 0, W: 0 };
    let slow = 0;
    const occ: Record<Dir, boolean> = { N: false, E: false, S: false, W: false };
    for (const v of this.vehicles) {
      const kmh = v.v * 3.6;
      if (kmh < THRESHOLDS.lowSpeedKmh) slow++;
      const p = v.path;
      if (v.passedStop || p.channelized) continue;
      const d = p.stopS - v.s;
      if (d >= 0 && d <= THRESHOLDS.queueZone && kmh <= THRESHOLDS.queueSpeedKmh) q[p.from]++;
      if (d >= -v.spec.length && d <= 10) occ[p.from] = true;
    }
    this.queueByDir = q;
    if (!this.measuring) return;
    const total = q.N + q.E + q.S + q.W;
    const a = this.acc;
    a.queueSum += total;
    a.queueSamples++;
    a.maxQueue = Math.max(a.maxQueue, total);
    for (const d of DIRS) a.maxQueueByDir[d] = Math.max(a.maxQueueByDir[d], q[d]);
    a.slowRatioSum += this.vehicles.length ? slow / this.vehicles.length : 0;
    a.occSum += DIRS.filter((d) => occ[d]).length / 4;
    a.occSamples++;
  }

  private sampleSeries() {
    const w = this.win;
    const span = Math.max(1, this.t - w.start);
    const sample: TimeSample = {
      t: this.t,
      inflow: (w.spawned / span) * 3600,
      throughput: (w.exited / span) * 3600,
      avgSpeed: w.timeSum > 0 ? (w.distSum / w.timeSum) * 3.6 : 0,
      queue: this.queueByDir.N + this.queueByDir.E + this.queueByDir.S + this.queueByDir.W,
      queueByDir: { ...this.queueByDir },
      pedWait: w.pedStarted ? w.pedWaitSum / w.pedStarted : 0,
      risk: this.acc.risk,
      activeVehicles: this.vehicles.length,
      activePeds: this.peds.length,
      pedExtCount: this.acc.pedExtCount,
      pedExtTotal: this.acc.pedExtTotal,
      smartExtend: this.acc.smartExtend,
      smartGapOut: this.acc.smartGapOut,
      aiWarn: this.acc.aiWarn,
    };
    this.series.push(sample);
    // 최근 60초 창
    if (span >= 60) this.win = { spawned: 0, exited: 0, distSum: 0, timeSum: 0, pedWaitSum: 0, pedStarted: 0, start: this.t };
  }
}

/** 감소가 개선인 지표 여부 */
export const LOWER_IS_BETTER: Partial<Record<keyof KPIResult, boolean>> = {
  avgTravelTime: true,
  avgWaitTime: true,
  avgQueue: true,
  maxQueue: true,
  slowVehicleRatio: true,
  congestionRate: true,
  occupancy: true,
  pedAvgWait: true,
  pedAvgCross: true,
  pedStranded: true,
  pedMaxWaiting: true,
  riskScore: true,
  slipApproachSpeed: true,
  slipZoneRisk: true,
  hardBrakes: true,
  throughput: false,
  avgSpeed: false,
  pedCompletion: false,
  inflow: false,
};

/** 개선율: 기준값 0 이면 null (계산 불가) */
export function improvement(base: number, applied: number, lowerIsBetter: boolean): number | null {
  if (base === 0) return null;
  return lowerIsBetter ? ((base - applied) / base) * 100 : ((applied - base) / base) * 100;
}

/** 헤드리스 실행 (비교용). 진행 콜백으로 청크 실행 가능 */
export async function runHeadless(cfg: ScenarioConfig, onProgress?: (r: number) => void): Promise<{ kpi: KPIResult; series: TimeSample[]; events: SimEvent[] }> {
  const sim = new Simulation(cfg);
  const chunk = 300; // 30초씩
  while (!sim.finished) {
    for (let i = 0; i < chunk && !sim.finished; i++) sim.step();
    onProgress?.(sim.t / cfg.run.duration);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { kpi: sim.kpi(), series: sim.series, events: sim.events.filter((e) => e.kind !== "signal") };
}

export function runSync(cfg: ScenarioConfig) {
  const sim = new Simulation(cfg);
  while (!sim.finished) sim.step();
  return sim;
}

export { sub };
