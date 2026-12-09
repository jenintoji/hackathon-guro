// 개발용: 교통량 프리셋별 KPI 비교 (npx tsx scripts/preset-check.ts)
import { applyDemandPreset, cloneConfig, DEMAND_PRESETS, defaultScenario, withoutITS, type DemandPresetId } from "../src/sim/config";
import { runSync, type KPIResult } from "../src/sim/engine";

const keys: (keyof KPIResult)[] = ["inflow", "throughput", "avgWaitTime", "avgQueue", "maxQueue", "avgSpeed", "congestionRate", "pedAvgWait", "pedStranded", "riskScore"];
const rows: Record<string, Record<string, number>> = {};
for (const id of Object.keys(DEMAND_PRESETS) as DemandPresetId[]) {
  for (const smart of [false, true]) {
    const c = withoutITS(defaultScenario());
    applyDemandPreset(c, id);
    c.its.smart.enabled = smart;
    const k = runSync(cloneConfig(c)).kpi();
    rows[`${id}${smart ? "+smart" : ""}`] = Object.fromEntries(keys.map((x) => [x, +(k[x] as number).toFixed(1)]));
  }
}
console.table(rows);
