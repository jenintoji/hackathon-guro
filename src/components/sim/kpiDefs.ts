import type { KPIResult } from "@/sim/engine";
import { THRESHOLDS } from "@/sim/engine";

export interface KpiDef {
  key: keyof KPIResult;
  label: string; // 전문 용어 (설명은 물음표 말풍선)
  unit: string;
  formula: string; // 정의·계산 방법
  digits: number;
  group: "traffic" | "ped" | "safety" | "its" | "weather";
}

export const KPI_DEFS: KpiDef[] = [
  { key: "inflow", label: "유입교통량", unit: "대/시", formula: "교차로로 들어온 차량 수, 1시간 환산", digits: 0, group: "traffic" },
  { key: "throughput", label: "처리교통량", unit: "대/시", formula: "교차로를 빠져나간 차량 수, 1시간 환산", digits: 0, group: "traffic" },
  { key: "avgTravelTime", label: "평균 통행시간", unit: "초", formula: "도착부터 교차로 통과까지 걸린 시간의 평균", digits: 1, group: "traffic" },
  { key: "avgWaitTime", label: "평균 정지지체", unit: "초/대", formula: `속도 ${THRESHOLDS.stopSpeedKmh}km/h 이하로 정지한 시간의 차량당 평균`, digits: 1, group: "traffic" },
  { key: "avgQueue", label: "평균 대기행렬", unit: "대", formula: `정지선 뒤 ${THRESHOLDS.queueZone}m 이내, ${THRESHOLDS.queueSpeedKmh}km/h 이하 차량 수의 평균 (1초 간격 측정)`, digits: 1, group: "traffic" },
  { key: "maxQueue", label: "최대 대기행렬", unit: "대", formula: "실행 중 대기행렬의 최댓값", digits: 0, group: "traffic" },
  { key: "avgSpeed", label: "평균 통행속도", unit: "km/h", formula: "전체 주행거리 합 ÷ 주행시간 합", digits: 1, group: "traffic" },
  { key: "slowVehicleRatio", label: "저속 차량 비율", unit: "%", formula: `${THRESHOLDS.lowSpeedKmh}km/h 이하 차량 ÷ 도로 위 전체 차량`, digits: 1, group: "traffic" },
  { key: "congestionRate", label: "정체율", unit: "%", formula: `전체 주행시간 중 ${THRESHOLDS.lowSpeedKmh}km/h 이하 주행 시간 비율`, digits: 1, group: "traffic" },
  { key: "occupancy", label: "점유율", unit: "%", formula: "정지선 앞 10m에 차량이 있었던 시간 비율 (4방향 평균)", digits: 1, group: "traffic" },
  { key: "pedAvgWait", label: "보행 대기시간", unit: "초", formula: "횡단보도 도착부터 횡단 시작까지의 평균", digits: 1, group: "ped" },
  { key: "pedAvgCross", label: "평균 횡단시간", unit: "초", formula: "횡단 시작부터 반대편 도착까지의 평균", digits: 1, group: "ped" },
  { key: "pedCompletion", label: "횡단 완료율", unit: "%", formula: "횡단 완료 보행자 ÷ 도착 보행자", digits: 1, group: "ped" },
  { key: "pedStranded", label: "잔류 보행자", unit: "명", formula: "보행신호가 적색으로 바뀔 때 횡단보도 위에 남아 있던 보행자 수", digits: 0, group: "ped" },
  { key: "pedMaxWaiting", label: "최대 보행 대기인원", unit: "명", formula: "한 횡단보도에서 동시에 대기한 보행자 수의 최댓값", digits: 0, group: "ped" },
  { key: "riskScore", label: "가상 위험도", unit: "점", formula: "위험 상황 횟수 × 가중치 × 심각도의 합. 실제 사고 확률 아님", digits: 1, group: "safety" },
  { key: "slipZoneRisk", label: "도류화 구역 위험도", unit: "점", formula: "교통섬 우회전로와 그 횡단보도에서 발생한 가상 위험도", digits: 1, group: "safety" },
  { key: "hardBrakes", label: "급감속", unit: "회", formula: `${THRESHOLDS.hardBrake}m/s² 이상 감속한 횟수`, digits: 0, group: "safety" },
  { key: "slipApproachSpeed", label: "도류화 접근속도", unit: "km/h", formula: "교통섬 횡단보도 5m 앞 통과 시점의 평균 속도", digits: 1, group: "safety" },
  { key: "pedExtCount", label: "보행신호 연장 횟수", unit: "회", formula: "보행신호 자동연장 작동 횟수", digits: 0, group: "its" },
  { key: "pedExtTotal", label: "총 연장시간", unit: "초", formula: "자동연장으로 늘어난 보행 녹색시간의 합", digits: 0, group: "its" },
  { key: "smartAdjustCount", label: "신호시간 조정 횟수", unit: "회", formula: "스마트교차로가 녹색시간을 연장하거나 조기 종료한 횟수", digits: 0, group: "its" },
  { key: "aiWarnCount", label: "AI 경고 횟수", unit: "회", formula: "전광판이 경고(과속·보행자 주의·차량 접근)로 바뀐 횟수", digits: 0, group: "its" },
  { key: "targetSpeed", label: "날씨 적용 목표속도", unit: "km/h", formula: "진입 차량의 목표속도 평균 (차종 기본 목표속도 × 날씨 계수: 맑음 1.0 · 비 0.85 · 눈 0.7)", digits: 1, group: "weather" },
  { key: "targetSpeedDrop", label: "목표속도 감소율", unit: "%", formula: "맑음 기준 목표속도 대비 날씨로 줄어든 비율", digits: 1, group: "weather" },
  { key: "avgBrakeDist", label: "평균 제동거리", unit: "m", formula: "차종 기준 목표속도에서 정지까지 거리 v²/(2×감속도)의 평균. 같은 속도에서 노면 상태만 비교 (감속 성능: 맑음 1.0 · 비 0.8 · 눈 0.6배 → 제동거리 1.0 · 1.25 · 1.67배)", digits: 1, group: "weather" },
  { key: "gapViolations", label: "안전거리 위반", unit: "회", formula: "차간 간격이 최소 안전거리(1m × 날씨 안전거리 계수: 맑음 1.0 · 비 1.3 · 눈 1.6) 미만인 횟수", digits: 0, group: "weather" },
  { key: "pedAvgSpeed", label: "평균 보행속도", unit: "m/s", formula: "보행자 보행속도 평균 (날씨 계수: 맑음 1.0 · 비 0.9 · 눈 0.8)", digits: 2, group: "weather" },
  { key: "riskWeatherFactor", label: "위험도 날씨 가중치", unit: "배", formula: "가상 위험도 이벤트에 곱하는 날씨 가중치 (맑음 1.0 · 비 1.2 · 눈 1.5)", digits: 1, group: "weather" },
];

export const RISK_LABEL: Record<string, string> = {
  risk_ttc: "충돌 임박 (TTC 1.5초 이내)",
  risk_min_dist: "차량-보행자 2m 이내 근접",
  risk_hard_brake: "급감속",
  risk_stranded: "잔류 보행자",
  risk_red_violation: "적색 신호 위반",
  risk_min_gap: "안전거리 위반 (차간거리)",
  risk_skid: "미끄러짐 위험 (눈길)",
};

/** 전문 용어 설명 (물음표 말풍선) */
export const GLOSSARY: Record<string, string> = {
  ...Object.fromEntries(KPI_DEFS.map((d) => [d.label, d.formula])),
  대기행렬: `정지선 뒤 ${THRESHOLDS.queueZone}m 이내에서 ${THRESHOLDS.queueSpeedKmh}km/h 이하로 멈춰 줄지어 선 차량 수`,
  "방향별 대기행렬": "진입 방향별 대기행렬 (정지선 뒤 멈춰 선 차량 수)",
  "서비스 수준": "평균 정지지체로 판정한 교차로 소통 등급. A(매우 원활) ~ F(매우 혼잡), HCM 신호교차로 기준 준용 간이 판정",
  "서비스 수준(LOS)": "평균 정지지체로 판정한 교차로 소통 등급. A(매우 원활) ~ F(매우 혼잡), HCM 신호교차로 기준 준용 간이 판정",
  "보행신호 자동연장": "보행 녹색이 끝날 때 횡단보도에 보행자가 남아 있으면 방향별 설정 시간만큼 녹색을 연장",
  스마트교차로: "방향별 대기행렬을 검지해 녹색시간을 연장하거나, 수요가 없으면 조기 종료하는 감응 신호",
  "AI 횡단보도": "교통섬 우회전로 횡단보도에서 접근 차량 속도와 보행자를 검지해 전광판으로 경고 (가상 검지)",
  도류화: "교통섬으로 우회전 차량을 분리한 별도 우회전 차로 (교통섬 우회전로)",
  "도류화 우회전 차로": "교통섬으로 분리된 별도 우회전 차로. 신호 없이 진행하며 횡단보도 보행자에게 양보",
  교통섬: "도류화 차로와 교차로 사이의 섬 모양 보행 대기 공간",
  "중앙분리대": "대향 차로 사이의 분리 시설",
  현시: "같은 시간에 함께 진행하는 교통류 묶음 (예: ① 남북 직진)",
  신호주기: "모든 현시가 한 번씩 돌아오는 데 걸리는 시간",
  황색시간: "녹색 종료 후 정지를 준비하는 황색 신호 시간",
  전적색시간: "현시 전환 시 모든 방향이 적색인 안전 여유 시간",
  "보행 녹색시간": "보행 신호등 녹색(점등) 시간",
  "보행 점멸시간": "보행 녹색 점멸 시간. 새로 건너기 시작하지 않음",
  "녹색시간 연장 기준": "이 대수 이상 대기행렬이 생기면 녹색시간 연장",
  "조기 종료(Gap-out)": "진행 방향에 차량이 없고 다른 방향에 대기 차량이 있으면 녹색을 일찍 끝냄",
  "최소 녹색시간": "조기 종료해도 보장하는 녹색시간 (보행 녹색+점멸 이상)",
  "최대 녹색시간": "연장해도 넘지 않는 녹색시간 상한",
  "연장 단위": "한 번에 늘리는 녹색시간",
  "검지 주기": "대기행렬을 확인하는 간격",
  "검지 거리": "AI 카메라가 접근 차량을 감지하는 거리",
  "경고 준수율": "경고를 보고 감속하는 운전자 비율",
  "과속 기준": "이 속도를 넘으면 과속 경고",
  "공격적 운전자 비율": "교통섬 우회전로를 빠르게 지나고 보행자에게 양보하지 않는 운전자 비율",
  "교통약자 비율": "어르신·휠체어·유모차 등 약 0.75m/s로 걷는 보행자 비율",
  "보행속도 표준편차": "보행자마다 다른 걷는 속도의 흩어진 정도",
  "난수 시드": "같은 값이면 같은 차량·보행자 발생 순서가 재현됨",
  워밍업: "초기 빈 도로 상태를 결과 집계에서 제외하는 시간",
  "차종 구성비": "승용차·버스·화물차 비율 (합계 100%)",
  "회전 비율": "진입 방향별 좌회전·직진·우회전 비율 (합계 100%)",
  TTC: "Time To Collision. 현재 속도를 유지할 때 충돌까지 남은 시간",
};

/** 서비스 등급 (정지 지체 기준 간이 판정, HCM 신호교차로 지체 구간 준용) */
export function serviceGrade(waitSec: number): { grade: string; label: string; score: number; color: string } {
  const bands: [number, string, string, string][] = [
    [10, "A", "매우 원활", "#22c55e"],
    [20, "B", "원활", "#84cc16"],
    [35, "C", "보통", "#eab308"],
    [55, "D", "다소 혼잡", "#f97316"],
    [80, "E", "혼잡", "#ef4444"],
    [Infinity, "F", "매우 혼잡", "#b91c1c"],
  ];
  const b = bands.find(([max]) => waitSec <= max)!;
  return { grade: b[1], label: b[2], score: Math.max(0, Math.min(100, 100 - (waitSec / 80) * 100)), color: b[3] };
}
