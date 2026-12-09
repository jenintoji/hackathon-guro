import type { KPIResult } from "@/sim/engine";
import { THRESHOLDS } from "@/sim/engine";

export interface KpiDef {
  key: keyof KPIResult;
  label: string;
  unit: string;
  formula: string;
  digits: number;
  group: "traffic" | "ped" | "safety" | "its";
}

export const KPI_DEFS: KpiDef[] = [
  { key: "inflow", label: "차량 유입량", unit: "대/시", formula: "진입선에서 생성된 차량 수 ÷ 측정시간", digits: 0, group: "traffic" },
  { key: "throughput", label: "처리량", unit: "대/시", formula: "종료선을 완전히 통과한 차량 수 ÷ 측정시간", digits: 0, group: "traffic" },
  { key: "avgTravelTime", label: "평균 통행시간", unit: "초", formula: "도착(생성 대기 포함)부터 종료선 통과까지 평균", digits: 1, group: "traffic" },
  { key: "avgWaitTime", label: "차량 대기시간", unit: "초/대", formula: `속도 ${THRESHOLDS.stopSpeedKmh}km/h 이하 누적시간 평균`, digits: 1, group: "traffic" },
  { key: "avgQueue", label: "평균 대기열", unit: "대", formula: `정지선 상류 ${THRESHOLDS.queueZone}m 내 ${THRESHOLDS.queueSpeedKmh}km/h 이하 차량 수 (1초 표본 평균)`, digits: 1, group: "traffic" },
  { key: "maxQueue", label: "최대 대기열", unit: "대", formula: "실행 중 관측된 전체 대기열 최댓값", digits: 0, group: "traffic" },
  { key: "avgSpeed", label: "평균속도", unit: "km/h", formula: "차량별 이동거리 합계 ÷ 주행시간 합계", digits: 1, group: "traffic" },
  { key: "slowVehicleRatio", label: "정체 차량 비율", unit: "%", formula: `${THRESHOLDS.lowSpeedKmh}km/h 이하 차량 ÷ 활성 차량 (1초 표본 평균)`, digits: 1, group: "traffic" },
  { key: "congestionRate", label: "정체율", unit: "%", formula: `전체 주행시간 중 ${THRESHOLDS.lowSpeedKmh}km/h 이하 시간 비율`, digits: 1, group: "traffic" },
  { key: "occupancy", label: "도로 점유율", unit: "%", formula: "정지선 상류 10m 검지영역이 점유된 시간 비율 (4개 접근로 평균)", digits: 1, group: "traffic" },
  { key: "pedAvgWait", label: "보행 대기시간", unit: "초/명", formula: "대기 위치 도착부터 횡단 시작까지 평균", digits: 1, group: "ped" },
  { key: "pedAvgCross", label: "평균 횡단시간", unit: "초/명", formula: "횡단 시작부터 반대편 도착까지 평균", digits: 1, group: "ped" },
  { key: "pedCompletion", label: "횡단 완료율", unit: "%", formula: "횡단 완료자 ÷ 측정 중 도착한 보행자", digits: 1, group: "ped" },
  { key: "pedStranded", label: "잔류 발생", unit: "회", formula: "보행 적색 전환 시 횡단보도에 남은 보행자 수", digits: 0, group: "ped" },
  { key: "pedMaxWaiting", label: "최대 대기인원", unit: "명", formula: "횡단보도별 대기인원 최댓값", digits: 0, group: "ped" },
  { key: "riskScore", label: "가상 위험도", unit: "점", formula: "Σ(위험 이벤트 × 가중치 × 심각도). 실제 사고 확률이 아님", digits: 1, group: "safety" },
  { key: "slipZoneRisk", label: "도류화 구역 위험도", unit: "점", formula: "도류화 차량·도류화 횡단보도에서 발생한 가상 위험도", digits: 1, group: "safety" },
  { key: "hardBrakes", label: "급감속", unit: "회", formula: `감속도 ${THRESHOLDS.hardBrake}m/s² 초과 (차량당 5초 1회)`, digits: 0, group: "safety" },
  { key: "slipApproachSpeed", label: "도류화 접근속도", unit: "km/h", formula: "도류화 횡단보도 5m 전 통과 순간 속도 평균", digits: 1, group: "safety" },
  { key: "pedExtCount", label: "보행 연장 횟수", unit: "회", formula: "보행신호 자동연장 작동 횟수", digits: 0, group: "its" },
  { key: "pedExtTotal", label: "총 연장시간", unit: "초", formula: "자동연장으로 늘어난 보행시간 합계", digits: 0, group: "its" },
  { key: "smartAdjustCount", label: "신호 조정 횟수", unit: "회", formula: "스마트교차로 녹색시간 연장·조기종료 횟수", digits: 0, group: "its" },
  { key: "aiWarnCount", label: "AI 경고 횟수", unit: "회", formula: "전광판 경고 단계(CASE1~3, 차량 접근중) 전환 횟수", digits: 0, group: "its" },
];

export const RISK_LABEL: Record<string, string> = {
  risk_ttc: `TTC ${THRESHOLDS.riskTtc}초 이하`,
  risk_min_dist: `차량-보행자 ${THRESHOLDS.riskMinDistPed}m 이내`,
  risk_hard_brake: "급감속",
  risk_stranded: "횡단보도 잔류",
  risk_red_violation: "적색 정지선 위반",
  risk_min_gap: `차량 간 ${THRESHOLDS.riskMinGapVeh}m 이내`,
};
