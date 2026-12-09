import {
  DIRS,
  DIR_LABEL,
  type Dir,
  type ScenarioConfig,
  type VehicleSpec,
  type VehicleType,
  type Weather,
} from "./types";

export const VEHICLE_SPECS: Record<VehicleType, VehicleSpec> = {
  car: { length: 4.6, width: 1.85, desiredSpeed: 50, maxAccel: 2.0, comfortDecel: 2.5, minGap: 2.0, turnSpeed: 20, color: "#3b82f6" },
  bus: { length: 11.5, width: 2.5, desiredSpeed: 45, maxAccel: 1.2, comfortDecel: 2.0, minGap: 2.5, turnSpeed: 15, color: "#16a34a" },
  truck: { length: 9.0, width: 2.4, desiredSpeed: 45, maxAccel: 1.0, comfortDecel: 1.8, minGap: 3.0, turnSpeed: 15, color: "#f59e0b" },
};

/**
 * 교통량 프리셋 (대/시, 명/시)
 * - 평상시: 낮 시간대 한산한 흐름 (용량 대비 약 30~40%)
 * - 출근: 북→남(도심 방향) 집중, 전 방향 용량의 80~95% 수준
 * - 퇴근: 남→북·서쪽 집중 (출근의 역방향)
 */
export const DEMAND_PRESETS = {
  normal: {
    label: "평상시",
    desc: "낮 시간대, 차가 막히지 않는 수준",
    veh: { N: 420, E: 300, S: 450, W: 280 },
    ped: { N: 80, E: 180, S: 90, W: 80 },
    slipPed: 80,
  },
  morning: {
    label: "출근 시간",
    desc: "아침 7~9시, 북쪽→도심 방향 차량 집중",
    veh: { N: 1150, E: 760, S: 850, W: 650 },
    ped: { N: 200, E: 480, S: 240, W: 180 },
    slipPed: 220,
  },
  evening: {
    label: "퇴근 시간",
    desc: "저녁 6~8시, 남쪽·서쪽에서 나가는 차량 집중",
    veh: { N: 820, E: 640, S: 1150, W: 780 },
    ped: { N: 220, E: 360, S: 300, W: 320 },
    slipPed: 260,
  },
} as const;
export type DemandPresetId = keyof typeof DEMAND_PRESETS;

export function applyDemandPreset(c: ScenarioConfig, id: DemandPresetId) {
  const p = DEMAND_PRESETS[id];
  c.demand.vehiclesPerHour = { ...p.veh };
  c.demand.pedsPerHour = { ...p.ped };
  c.demand.slipPedsPerHour = p.slipPed;
}

export function matchDemandPreset(c: ScenarioConfig): DemandPresetId | null {
  return (Object.keys(DEMAND_PRESETS) as DemandPresetId[]).find((k) => DIRS.every((d) => DEMAND_PRESETS[k].veh[d] === c.demand.vehiclesPerHour[d])) ?? null;
}

/** 데모 기준 시나리오: 편도 2차로, 남측 우회전 도류화, 횡단보도 4개, 출근 시간 수요 */
/**
 * 날씨별 계수 (시뮬레이션용 기본값 — 실제 도로 물리 기준 아님, 검증 자료에 따라 조정 가능)
 * speed: 목표속도, accel: 가속 성능, decel: 감속 성능, gap: 안전거리(최소 간격·차두시간),
 * ped: 보행속도, risk: 가상 위험도 가중치
 */
export const WEATHER: Record<Weather, { label: string; icon: string; speed: number; accel: number; decel: number; gap: number; ped: number; risk: number; visibility: string }> = {
  clear: { label: "맑음", icon: "☀", speed: 1, accel: 1, decel: 1, gap: 1, ped: 1, risk: 1, visibility: "정상" },
  rain: { label: "비", icon: "☂", speed: 0.85, accel: 0.9, decel: 0.8, gap: 1.3, ped: 0.9, risk: 1.2, visibility: "감소" },
  snow: { label: "눈", icon: "❄", speed: 0.7, accel: 0.7, decel: 0.6, gap: 1.6, ped: 0.8, risk: 1.5, visibility: "크게 감소" },
};

export function defaultScenario(): ScenarioConfig {
  const approach = (channelized = false) => ({
    lanes: 2,
    leftLane: true,
    rightLane: false,
    crosswalk: true,
    channelized,
  });
  const cfg: ScenarioConfig = {
    intersection: {
      laneWidth: 3.25,
      median: true,
      approaches: { N: approach(), E: approach(), S: approach(true), W: approach() },
      channelRadius: 14,
      channelIsland: true,
      slipCrosswalk: true,
    },
    demand: {
      vehiclesPerHour: { N: 700, E: 500, S: 750, W: 500 },
      turnRatio: {
        N: { L: 20, T: 65, R: 15 },
        E: { L: 15, T: 70, R: 15 },
        S: { L: 15, T: 55, R: 30 },
        W: { L: 15, T: 70, R: 15 },
      },
      vehicleMix: { car: 82, bus: 8, truck: 10 },
      aggressiveRatio: 25,
      pedsPerHour: { N: 120, E: 360, S: 150, W: 120 },
      slipPedsPerHour: 150,
      pedSpeed: 1.2,
      pedSpeedStd: 0.2,
      slowPedRatio: 15,
    },
    signal: {
      nsGreen: 35,
      nsLeftGreen: 15,
      ewGreen: 30,
      ewLeftGreen: 12,
      yellow: 3,
      allRed: 2,
      pedGreen: 15,
      pedFlash: 10,
    },
    its: {
      pedExtension: { enabled: false, extendSec: { N: 5, E: 5, S: 5, W: 5 } },
      smart: { enabled: false, interval: 2, queueThreshold: 6, minGreen: 25, maxGreen: 55, stepSec: 3, gapOut: true },
      aiCrosswalk: { enabled: false, detectRange: 60, speedLimit: 30, ttcThreshold: 3, slowCommand: true, compliance: 85, pedBoardType: 1 },
    },
    run: { seed: 20261209, duration: 900, warmup: 120, maxVehicles: 400, maxPeds: 250 },
    weather: "clear",
  };
  applyDemandPreset(cfg, "morning");
  return cfg;
}

/** 실행 중 바꾸면 처음부터 다시 시작해야 하는 설정인지 (도로 모양·시나리오 번호·준비 시간) */
export function needsRebuild(a: ScenarioConfig, b: ScenarioConfig): boolean {
  return structureChanged(a, b) || a.run.seed !== b.run.seed || a.run.warmup !== b.run.warmup;
}

/** 이전 버전으로 저장된 설정을 현재 구조로 보정 (예: 보행 연장 방향별 시간) */
export function normalizeScenario(c: ScenarioConfig): ScenarioConfig {
  const pe = c.its.pedExtension as Partial<ScenarioConfig["its"]["pedExtension"]>;
  if (!pe.extendSec) c.its.pedExtension = { enabled: !!pe.enabled, extendSec: { N: 5, E: 5, S: 5, W: 5 } };
  if (c.its.aiCrosswalk.pedBoardType !== 2) c.its.aiCrosswalk.pedBoardType = 1;
  if (!c.weather || !(c.weather in WEATHER)) c.weather = "clear";
  return c;
}

export function cloneConfig<T>(c: T): T {
  return JSON.parse(JSON.stringify(c)) as T;
}

export interface ValidationError {
  field: string;
  message: string;
}

const inRange = (v: number, lo: number, hi: number) => Number.isFinite(v) && v >= lo && v <= hi;

export function validateScenario(c: ScenarioConfig): ValidationError[] {
  const errs: ValidationError[] = [];
  const push = (field: string, message: string) => errs.push({ field, message });
  const { intersection: it, demand: d, signal: s, run } = c;

  if (!inRange(it.laneWidth, 3.0, 3.5)) push("intersection.laneWidth", "차로 폭은 3.0~3.5m 범위여야 합니다.");
  if (!inRange(it.channelRadius, 8, 25)) push("intersection.channelRadius", "도류화 곡선 반경은 8~25m 범위여야 합니다.");

  for (const dir of DIRS) {
    const a = it.approaches[dir];
    const label = `${DIR_LABEL[dir]}측 접근로`;
    if (!Number.isInteger(a.lanes) || !inRange(a.lanes, 1, 3)) push(`intersection.approaches.${dir}.lanes`, `${label}: 편도 차로 수는 1~3개여야 합니다.`);
    if (a.channelized && a.rightLane) push(`intersection.approaches.${dir}.channelized`, `${label}: 도류화 구간과 우회전 전용차로는 동시에 설치할 수 없습니다.`);

    const tr = d.turnRatio[dir];
    const sum = tr.L + tr.T + tr.R;
    if ([tr.L, tr.T, tr.R].some((v) => !inRange(v, 0, 100))) push(`demand.turnRatio.${dir}`, `${label}: 회전 비율은 0~100% 범위여야 합니다.`);
    else if (Math.abs(sum - 100) > 0.01) push(`demand.turnRatio.${dir}`, `${label}: 회전 비율 합계가 ${sum}%입니다 (100% 필요).`);
    if (!inRange(d.vehiclesPerHour[dir], 0, 2000)) push(`demand.vehiclesPerHour.${dir}`, `${label}: 유입량은 0~2000대/시 범위여야 합니다.`);
    if (!inRange(d.pedsPerHour[dir], 0, 1500)) push(`demand.pedsPerHour.${dir}`, `${label}: 보행자 수요는 0~1500명/시 범위여야 합니다.`);
  }

  const mix = d.vehicleMix;
  const mixSum = mix.car + mix.bus + mix.truck;
  if ([mix.car, mix.bus, mix.truck].some((v) => !inRange(v, 0, 100))) push("demand.vehicleMix", "차종 비율은 0~100% 범위여야 합니다.");
  else if (Math.abs(mixSum - 100) > 0.01) push("demand.vehicleMix", `차종 구성 비율 합계가 ${mixSum}%입니다 (100% 필요).`);
  if (!inRange(d.aggressiveRatio, 0, 100)) push("demand.aggressiveRatio", "과속 성향 비율은 0~100% 범위여야 합니다.");
  if (!inRange(d.slowPedRatio, 0, 100)) push("demand.slowPedRatio", "교통약자 비율은 0~100% 범위여야 합니다.");
  if (!inRange(d.pedSpeed, 0.5, 2.0)) push("demand.pedSpeed", "보행 속도는 0.5~2.0m/s 범위여야 합니다.");
  if (!inRange(d.pedSpeedStd, 0, 0.6)) push("demand.pedSpeedStd", "보행 속도 분산은 0~0.6 범위여야 합니다.");
  if (!inRange(d.slipPedsPerHour, 0, 1000)) push("demand.slipPedsPerHour", "도류화 횡단 수요는 0~1000명/시 범위여야 합니다.");

  for (const [k, label] of [
    ["nsGreen", "남북 직진 녹색"],
    ["ewGreen", "동서 직진 녹색"],
    ["nsLeftGreen", "남북 좌회전 녹색"],
    ["ewLeftGreen", "동서 좌회전 녹색"],
  ] as const) {
    if (!inRange(s[k], 5, 120)) push(`signal.${k}`, `${label} 시간은 5~120초 범위여야 합니다.`);
  }
  if (!inRange(s.yellow, 2, 6)) push("signal.yellow", "황색시간은 2~6초 범위여야 합니다.");
  if (!inRange(s.allRed, 0, 5)) push("signal.allRed", "전적색시간은 0~5초 범위여야 합니다.");
  if (!inRange(s.pedGreen, 5, 60)) push("signal.pedGreen", "보행 녹색시간은 5~60초 범위여야 합니다.");
  if (!inRange(s.pedFlash, 3, 30)) push("signal.pedFlash", "보행 점멸시간은 3~30초 범위여야 합니다.");
  // 안전 검증: 보행 현시는 평행 차량 녹색 안에 포함되어야 함 (상충 차량 이동류와 동시 허용 금지)
  if (s.pedGreen + s.pedFlash > Math.min(s.nsGreen, s.ewGreen)) {
    push("signal.pedGreen", `보행 녹색+점멸(${s.pedGreen + s.pedFlash}초)이 직진 녹색시간(${Math.min(s.nsGreen, s.ewGreen)}초)을 초과합니다.`);
  }

  for (const d of DIRS) {
    const v = c.its.pedExtension.extendSec[d];
    if (!(v >= 0 && v <= 20)) push(`its.pedExtension.extendSec.${d}`, `보행신호 자동연장: ${DIR_LABEL[d]}쪽 연장 시간은 0~20초여야 합니다.`);
  }
  const sm = c.its.smart;
  if (sm.enabled && !(sm.minGreen <= Math.min(s.nsGreen, s.ewGreen) && sm.maxGreen >= Math.max(s.nsGreen, s.ewGreen)))
    push("its.smart", "스마트교차로: 최소 녹색 ≤ 기본 녹색 ≤ 최대 녹색 조건을 만족해야 합니다.");
  if (sm.enabled && sm.minGreen < s.pedGreen + s.pedFlash)
    push("its.smart.minGreen", "스마트교차로: 최소 녹색은 보행 최소시간(녹색+점멸) 이상이어야 합니다.");

  if (!Number.isInteger(run.seed)) push("run.seed", "난수 시드는 정수여야 합니다.");
  if (!inRange(run.duration, 60, 7200)) push("run.duration", "실행시간은 60~7200초 범위여야 합니다.");
  if (!inRange(run.warmup, 0, run.duration - 30)) push("run.warmup", "워밍업은 0초 이상, 실행시간보다 30초 이상 짧아야 합니다.");
  return errs;
}

/** 구조(도로) 파라미터가 다른지: 실행 중 변경 시 재시작 필요 */
export function structureChanged(a: ScenarioConfig, b: ScenarioConfig): boolean {
  return JSON.stringify(a.intersection) !== JSON.stringify(b.intersection);
}

export function withoutITS(c: ScenarioConfig): ScenarioConfig {
  const x = cloneConfig(c);
  x.its.pedExtension.enabled = false;
  x.its.smart.enabled = false;
  x.its.aiCrosswalk.enabled = false;
  return x;
}

export const dirOpposite: Record<Dir, Dir> = { N: "S", S: "N", E: "W", W: "E" };
