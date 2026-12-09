// 개발용: 기본 시나리오에서 ITS별 KPI를 헤드리스로 비교 (npx tsx scripts/kpi-check.ts)
import { cloneConfig, defaultScenario, withoutITS } from "../src/sim/config";
import { runSync, type KPIResult } from "../src/sim/engine";
import type { ScenarioConfig } from "../src/sim/types";

const base = withoutITS(defaultScenario());
const variants: [string, (c: ScenarioConfig) => void][] = [
  ["base", () => {}],
  ["pedExt", (c) => void (c.its.pedExtension.enabled = true)],
  ["smart", (c) => void (c.its.smart.enabled = true)],
  ["ai", (c) => void (c.its.aiCrosswalk.enabled = true)],
];
const keys: (keyof KPIResult)[] = ["inflow", "throughput", "avgTravelTime", "avgWaitTime", "avgQueue", "maxQueue", "avgSpeed", "congestionRate", "pedAvgWait", "pedCompletion", "pedStranded", "riskScore", "slipApproachSpeed", "slipZoneRisk", "hardBrakes", "pedExtCount", "smartAdjustCount", "aiWarnCount"];
const t0 = Date.now();
const rows: Record<string, Record<string, number | string>> = {};
for (const [n, f] of variants) {
  const c = cloneConfig(base);
  f(c);
  const k = runSync(c).kpi();
  rows[n] = Object.fromEntries(keys.map((x) => [x, +(k[x] as number).toFixed(1)]));
}
console.table(rows);
console.log("ms", Date.now() - t0);
