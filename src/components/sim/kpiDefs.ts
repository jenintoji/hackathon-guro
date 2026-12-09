import type { KPIResult } from "@/sim/engine";
import { THRESHOLDS } from "@/sim/engine";

export interface KpiDef {
  key: keyof KPIResult;
  label: string; // 일반 사용자용 이름
  term: string; // 전문 용어
  unit: string;
  formula: string;
  digits: number;
  group: "traffic" | "ped" | "safety" | "its";
}

export const KPI_DEFS: KpiDef[] = [
  { key: "inflow", label: "들어온 차량", term: "차량 유입량", unit: "대/시", formula: "교차로로 들어온 차량 수를 1시간 기준으로 환산", digits: 0, group: "traffic" },
  { key: "throughput", label: "통과한 차량", term: "처리량", unit: "대/시", formula: "교차로를 완전히 빠져나간 차량 수를 1시간 기준으로 환산", digits: 0, group: "traffic" },
  { key: "avgTravelTime", label: "평균 통과 시간", term: "평균 통행시간", unit: "초", formula: "차량이 도착해서 교차로를 빠져나갈 때까지 걸린 시간의 평균", digits: 1, group: "traffic" },
  { key: "avgWaitTime", label: "차 1대당 멈춰 있던 시간", term: "차량 대기시간", unit: "초", formula: `속도 ${THRESHOLDS.stopSpeedKmh}km/h 이하로 멈춰 있던 시간의 차량당 평균`, digits: 1, group: "traffic" },
  { key: "avgQueue", label: "평균 줄 선 차량", term: "평균 대기열", unit: "대", formula: `정지선 뒤 ${THRESHOLDS.queueZone}m 안에서 ${THRESHOLDS.queueSpeedKmh}km/h 이하로 서 있는 차량 수 (1초마다 측정한 평균)`, digits: 1, group: "traffic" },
  { key: "maxQueue", label: "가장 길었던 줄", term: "최대 대기열", unit: "대", formula: "실행 중 줄 선 차량 수의 최댓값", digits: 0, group: "traffic" },
  { key: "avgSpeed", label: "평균 속도", term: "평균속도", unit: "km/h", formula: "모든 차량이 달린 거리 합 ÷ 달린 시간 합", digits: 1, group: "traffic" },
  { key: "slowVehicleRatio", label: "느리게 가는 차 비율", term: "정체 차량 비율", unit: "%", formula: `${THRESHOLDS.lowSpeedKmh}km/h 이하 차량 ÷ 도로 위 전체 차량`, digits: 1, group: "traffic" },
  { key: "congestionRate", label: "막힘 정도", term: "정체율", unit: "%", formula: `전체 주행시간 중 ${THRESHOLDS.lowSpeedKmh}km/h 이하로 달린 시간의 비율`, digits: 1, group: "traffic" },
  { key: "occupancy", label: "정지선 앞 점유", term: "도로 점유율", unit: "%", formula: "정지선 앞 10m에 차가 있었던 시간의 비율 (4방향 평균)", digits: 1, group: "traffic" },
  { key: "pedAvgWait", label: "보행자 기다린 시간", term: "보행 대기시간", unit: "초", formula: "횡단보도에 도착해서 건너기 시작할 때까지의 평균", digits: 1, group: "ped" },
  { key: "pedAvgCross", label: "건너는 데 걸린 시간", term: "평균 횡단시간", unit: "초", formula: "건너기 시작해서 반대편에 도착할 때까지의 평균", digits: 1, group: "ped" },
  { key: "pedCompletion", label: "다 건넌 보행자 비율", term: "횡단 완료율", unit: "%", formula: "다 건넌 보행자 ÷ 횡단보도에 도착한 보행자", digits: 1, group: "ped" },
  { key: "pedStranded", label: "빨간불에 남은 보행자", term: "잔류 발생", unit: "명", formula: "보행 신호가 빨간불로 바뀔 때 아직 횡단보도 위에 있던 보행자 수", digits: 0, group: "ped" },
  { key: "pedMaxWaiting", label: "가장 많이 기다린 인원", term: "최대 대기인원", unit: "명", formula: "한 횡단보도에서 동시에 기다린 보행자 수의 최댓값", digits: 0, group: "ped" },
  { key: "riskScore", label: "위험 점수 (가상)", term: "가상 위험도", unit: "점", formula: "위험 상황 횟수 × 가중치 × 심각도의 합. 실제 사고 확률이 아닙니다", digits: 1, group: "safety" },
  { key: "slipZoneRisk", label: "교통섬 우회전로 위험 점수", term: "도류화 구역 위험도", unit: "점", formula: "교통섬 우회전 차로·그 횡단보도에서 생긴 위험 점수", digits: 1, group: "safety" },
  { key: "hardBrakes", label: "급브레이크", term: "급감속", unit: "회", formula: `${THRESHOLDS.hardBrake}m/s² 이상 급하게 감속한 횟수`, digits: 0, group: "safety" },
  { key: "slipApproachSpeed", label: "교통섬 횡단보도 앞 속도", term: "도류화 접근속도", unit: "km/h", formula: "교통섬 우회전로 횡단보도 5m 앞을 지나는 순간의 평균 속도", digits: 1, group: "safety" },
  { key: "pedExtCount", label: "보행신호 연장 횟수", term: "자동연장 횟수", unit: "회", formula: "보행신호 자동연장이 작동한 횟수", digits: 0, group: "its" },
  { key: "pedExtTotal", label: "늘어난 보행 시간", term: "총 연장시간", unit: "초", formula: "자동연장으로 늘어난 보행 신호 시간의 합", digits: 0, group: "its" },
  { key: "smartAdjustCount", label: "신호 자동 조정 횟수", term: "신호시간 조정 횟수", unit: "회", formula: "스마트교차로가 초록불을 늘리거나 일찍 끝낸 횟수", digits: 0, group: "its" },
  { key: "aiWarnCount", label: "AI 경고 횟수", term: "경고 발생 횟수", unit: "회", formula: "전광판이 경고(과속·보행자 주의·차량 접근)로 바뀐 횟수", digits: 0, group: "its" },
];

export const RISK_LABEL: Record<string, string> = {
  risk_ttc: "충돌 임박 (1.5초 이내)",
  risk_min_dist: "보행자와 2m 이내 근접",
  risk_hard_brake: "급브레이크",
  risk_stranded: "빨간불에 남은 보행자",
  risk_red_violation: "빨간불 정지선 통과",
  risk_min_gap: "앞차와 1m 이내",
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
