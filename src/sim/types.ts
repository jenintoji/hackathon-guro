// 시뮬레이션 공통 타입 정의
// 좌표계: x = 동(+), y = 남(+) [m], 3D에서는 (x, 0, y)로 매핑. 우측통행.

export const ENGINE_VERSION = "engine-0.1.0";
export const KPI_VERSION = "kpi-0.1.0";
export const SIM_DT = 0.1; // 고정 계산 간격 [s]

export type Dir = "N" | "E" | "S" | "W";
export const DIRS: Dir[] = ["N", "E", "S", "W"];
export const DIR_LABEL: Record<Dir, string> = { N: "북", E: "동", S: "남", W: "서" };

export type Turn = "L" | "T" | "R";
export const TURN_LABEL: Record<Turn, string> = { L: "좌회전", T: "직진", R: "우회전" };

export type VehicleType = "car" | "bus" | "truck";
export const VEHICLE_LABEL: Record<VehicleType, string> = {
  car: "승용차",
  bus: "버스",
  truck: "화물차",
};

export interface Vec2 {
  x: number;
  y: number;
}

// ───────────────────────── 설정 ─────────────────────────

export interface ApproachConfig {
  lanes: number; // 편도 직진 차로 수 1~3
  leftLane: boolean; // 좌회전 전용차로
  rightLane: boolean; // 우회전 전용차로
  crosswalk: boolean; // 해당 접근로 횡단보도
  channelized: boolean; // 우회전 도류화
}

export interface IntersectionConfig {
  laneWidth: number; // 3.0~3.5
  median: boolean;
  approaches: Record<Dir, ApproachConfig>;
  channelRadius: number; // 도류화 곡선 반경 [m] 8~25
  channelIsland: boolean; // 분리섬
  slipCrosswalk: boolean; // 도류화 구간 횡단보도
}

export interface VehicleSpec {
  length: number;
  width: number;
  desiredSpeed: number; // km/h
  maxAccel: number; // m/s²
  comfortDecel: number; // m/s²
  minGap: number; // m
  turnSpeed: number; // km/h
  color: string;
}

export interface DemandConfig {
  vehiclesPerHour: Record<Dir, number>;
  turnRatio: Record<Dir, Record<Turn, number>>; // %
  vehicleMix: Record<VehicleType, number>; // %
  aggressiveRatio: number; // 과속 성향 운전자 비율 %
  pedsPerHour: Record<Dir, number>; // 접근로 횡단보도별
  slipPedsPerHour: number; // 도류화 횡단보도 (각)
  pedSpeed: number; // m/s 평균
  pedSpeedStd: number;
  slowPedRatio: number; // 교통약자 비율 %
}

export interface SignalConfig {
  // 4현시: 남북 직진, 남북 좌회전, 동서 직진, 동서 좌회전
  nsGreen: number;
  nsLeftGreen: number;
  ewGreen: number;
  ewLeftGreen: number;
  yellow: number;
  allRed: number;
  pedGreen: number; // 보행 녹색 [s]
  pedFlash: number; // 보행 점멸 [s]
}

export interface PedExtensionConfig {
  enabled: boolean;
  /** 횡단보도 방향별 연장 시간 [s] (0 = 해당 방향 연장 안 함) */
  extendSec: Record<Dir, number>;
}

export interface SmartIntersectionConfig {
  enabled: boolean;
  interval: number; // 검지 갱신 주기 [s]
  queueThreshold: number; // 대기열 혼잡 기준 [대]
  minGreen: number;
  maxGreen: number;
  stepSec: number;
  gapOut: boolean; // 수요 없으면 조기 종료
}

export interface AICrosswalkConfig {
  enabled: boolean;
  detectRange: number; // 차량 검지 거리 [m]
  speedLimit: number; // 과속 기준 km/h
  ttcThreshold: number; // TTC 위험 기준 [s]
  slowCommand: boolean; // 차량 감속 명령
  compliance: number; // 경고 준수율 %
  /** 보행자용 전광판 형태: 1 = 정사각형(400×400), 2 = 세로형(400×720) */
  pedBoardType: 1 | 2;
}

export interface ITSConfig {
  pedExtension: PedExtensionConfig;
  smart: SmartIntersectionConfig;
  aiCrosswalk: AICrosswalkConfig;
}

export interface RunConfig {
  seed: number;
  duration: number; // 총 실행시간 [s]
  warmup: number; // 워밍업 [s] (KPI 제외)
  maxVehicles: number;
  maxPeds: number;
}

/** 날씨 프리셋 */
export type Weather = "clear" | "rain" | "snow";

export interface ScenarioConfig {
  intersection: IntersectionConfig;
  demand: DemandConfig;
  signal: SignalConfig;
  its: ITSConfig;
  run: RunConfig;
  /** 날씨 (주·야간과 독립, 실행 중 즉시 반영) */
  weather: Weather;
}

// ───────────────────────── 기하 ─────────────────────────

export interface Path {
  id: string;
  from: Dir;
  to: Dir;
  turn: Turn;
  laneIndex: number; // 진입 차로 인덱스 (안쪽=0)
  channelized: boolean;
  points: Vec2[];
  cum: number[]; // 누적 거리
  length: number;
  stopS: number; // 정지선 위치 (s)
  entryS: number; // 교차로 진입선
  exitS: number; // 교차로 종료선
  turnStartS: number;
  turnEndS: number;
  crossings: { crosswalkId: string; s: number }[]; // 경로가 가로지르는 횡단보도
}

export interface Crosswalk {
  id: string;
  arm: Dir;
  kind: "main" | "slip";
  a: Vec2; // 한쪽 끝 (대기 위치)
  b: Vec2; // 반대쪽 끝
  width: number;
  signalized: boolean;
}

export interface LaneMark {
  a: Vec2;
  b: Vec2;
  kind: "solid" | "dashed" | "center" | "stop";
}

export interface Polygon {
  pts: Vec2[];
  kind: "road" | "intersection" | "median" | "island" | "sidewalk";
}

export interface SignalPole {
  dir: Dir; // 이 지주의 신호를 보는 진입 방향
  base: Vec2; // 지주 위치 (보도)
  armDir: Vec2; // 암이 뻗는 방향 (차로 위)
  armLength: number;
  face: Vec2; // 신호등이 바라보는 방향 (접근 차량 쪽)
  heads: { offset: number; kind: "4" | "3" }[]; // 암 위 신호등 위치(지주로부터 거리)와 종류
}

export interface Network {
  half: number; // 교차로 반폭
  armLength: number;
  laneWidth: number;
  paths: Path[];
  crosswalks: Crosswalk[];
  marks: LaneMark[];
  polygons: Polygon[];
  /** 차량 신호등 위치(지면 투영, 선택·지도 표시용) */
  signalHeads: { dir: Dir; pos: Vec2 }[];
  /** 차량 신호 지주(가로형 암): 진입 방향 기준 교차로 건너편 우측 모서리에 설치 */
  signalPoles: SignalPole[];
  /** 보행 신호등: 횡단보도 양 끝, 건너편 보행자를 향함 */
  pedHeads: { crosswalkId: string; pos: Vec2; face: Vec2 }[];
  /** AI 횡단보도 전광판 (엔진 상태 1개 ↔ 설치 위치 여러 곳) */
  boards: { id: string; crosswalkId: string; pos: Vec2; facing: "vehicle" | "ped"; mounts: { pos: Vec2; face: Vec2; height: number }[] }[];
  /** AI 횡단보도 설치 지주 (교통섬·보도 모서리) */
  aiPoles: { crosswalkId: string; pos: Vec2; camFace: Vec2; height: number }[];
  detectZones: { id: string; kind: "smart" | "ai" | "ped"; pts: Vec2[] }[];
  inLanes: Record<Dir, { turns: Turn[]; center: Vec2[] }[]>;
  /** 교통섬 우회전로 바깥 경계 (진입 도로 가장자리 → 곡선 → 진출 도로 가장자리). 보도 모서리를 이 선으로 자른다 */
  slipOuter: Partial<Record<Dir, Vec2[]>>;
}

// ───────────────────────── 런타임 상태 ─────────────────────────

export type SignalColor = "G" | "Y" | "R";
export type PedSignal = "WALK" | "FLASH" | "STOP";

export interface Vehicle {
  id: number;
  type: VehicleType;
  path: Path;
  s: number;
  v: number; // m/s
  a: number;
  pos: Vec2;
  heading: number; // rad
  spawnT: number;
  waitTime: number;
  distance: number;
  aggressive: boolean;
  complied: boolean; // AI 경고 준수 여부(검지 시 결정)
  braking: boolean;
  passedStop: boolean;
  warned: boolean;
  maxApproachSpeed: number; // 도류화 횡단보도 접근 시 최대 속도
}

export type PedState = "approach" | "waiting" | "crossing" | "done";

export interface Pedestrian {
  id: number;
  crosswalk: Crosswalk;
  dirSign: 1 | -1; // a→b(1) 또는 b→a(-1)
  t: number; // 0~1 횡단 진행
  speed: number;
  slow: boolean;
  state: PedState;
  pos: Vec2;
  arriveT: number;
  startT: number;
  stranded: boolean; // 보행 적색 후 잔류
}

export type EventKind =
  | "signal"
  | "ped_ext_start"
  | "ped_ext_end"
  | "ped_ext_fail"
  | "smart_adjust"
  | "ai_warn"
  | "risk_ttc"
  | "risk_min_dist"
  | "risk_hard_brake"
  | "risk_stranded"
  | "risk_red_violation"
  | "risk_min_gap"
  | "risk_skid";

export interface SimEvent {
  t: number;
  kind: EventKind;
  msg: string;
  pos?: Vec2;
  severity?: number;
}

export type BoardCase = 1 | 2 | 3 | 4 | 5 | 6;

export interface BoardState {
  id: string;
  facing: "vehicle" | "ped";
  case: BoardCase | "VEH_APPROACH" | "LOOK" | "OFF";
  speedKmh: number;
}

export interface TimeSample {
  t: number;
  inflow: number; // 대/시
  throughput: number; // 대/시
  avgSpeed: number; // km/h
  queue: number; // 대
  queueByDir: Record<Dir, number>;
  pedWait: number; // 초
  risk: number; // 누적 가상 위험도
  activeVehicles: number;
  activePeds: number;
  // ITS 누적 작동 (집계 구간 기준)
  pedExtCount: number;
  pedExtTotal: number; // 초
  smartExtend: number;
  smartGapOut: number;
  aiWarn: number;
}
