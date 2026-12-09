"use client";

import { useState } from "react";
import { DIRS, DIR_LABEL, TURN_LABEL, VEHICLE_LABEL, type Dir, type ScenarioConfig, type Turn, type VehicleType } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { NumberField, Section, Toggle } from "./ui";

type Tab = "road" | "demand" | "signal" | "run";
const TABS: { id: Tab; label: string }[] = [
  { id: "road", label: "도로" },
  { id: "demand", label: "수요" },
  { id: "signal", label: "신호" },
  { id: "run", label: "실행" },
];

export function SettingsPanel({ c }: { c: SimController }) {
  useController(c);
  const [tab, setTab] = useState<Tab>("road");
  const d = c.draft;
  const up = (f: (x: ScenarioConfig) => void) => c.updateDraft(f);
  const err = (prefix: string) => c.errors.some((e) => e.field.startsWith(prefix));

  return (
    <div className="flex h-full flex-col">
      <div role="tablist" className="flex border-b border-zinc-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
              tab === t.id ? "border-b-2 border-sky-500 text-sky-300" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {t.label}
            {TABS_ERR[t.id].some((p) => err(p)) && <span className="ml-1 text-red-400" aria-label="오류 있음">●</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "road" && (
          <>
            <Section title="교차로 공통">
              <div className="text-[11px] text-zinc-500">형태: 일반 4지 교차로 (MVP)</div>
              <NumberField label="차로 폭" unit="m" step={0.05} min={3} max={3.5} value={d.intersection.laneWidth} error={err("intersection.laneWidth")} onChange={(v) => up((x) => void (x.intersection.laneWidth = v))} />
              <Toggle label="중앙분리대" checked={d.intersection.median} onChange={(v) => up((x) => void (x.intersection.median = v))} />
            </Section>
            {DIRS.map((dir) => {
              const a = d.intersection.approaches[dir];
              const set = (f: (x: ScenarioConfig["intersection"]["approaches"][Dir]) => void) => up((x) => f(x.intersection.approaches[dir]));
              return (
                <Section key={dir} title={`${DIR_LABEL[dir]}측 접근로`}>
                  <NumberField label="편도 차로 수" min={1} max={3} value={a.lanes} error={err(`intersection.approaches.${dir}.lanes`)} onChange={(v) => set((x) => void (x.lanes = v))} />
                  <Toggle label="좌회전 전용차로" checked={a.leftLane} onChange={(v) => set((x) => void (x.leftLane = v))} />
                  <Toggle label="우회전 전용차로" checked={a.rightLane} onChange={(v) => set((x) => void (x.rightLane = v))} />
                  <Toggle label="우회전 도류화" checked={a.channelized} onChange={(v) => set((x) => void (x.channelized = v))} />
                  <Toggle label="횡단보도" checked={a.crosswalk} onChange={(v) => set((x) => void (x.crosswalk = v))} />
                </Section>
              );
            })}
            <Section title="우회전 도류화 구간">
              <NumberField label="회전 곡선 반경" unit="m" min={8} max={25} value={d.intersection.channelRadius} error={err("intersection.channelRadius")} onChange={(v) => up((x) => void (x.intersection.channelRadius = v))} />
              <Toggle label="분리섬" checked={d.intersection.channelIsland} onChange={(v) => up((x) => void (x.intersection.channelIsland = v))} />
              <Toggle label="도류화 횡단보도" checked={d.intersection.slipCrosswalk} onChange={(v) => up((x) => void (x.intersection.slipCrosswalk = v))} />
              <p className="text-[11px] leading-relaxed text-zinc-500">도류화 차로는 신호 없이 양보 운영되며, 도류화 횡단보도에서 보행자에게 양보합니다.</p>
            </Section>
          </>
        )}

        {tab === "demand" && (
          <>
            <Section title="방향별 차량 유입량">
              {DIRS.map((dir) => (
                <NumberField key={dir} label={`${DIR_LABEL[dir]}측`} unit="대/시" step={50} min={0} max={2000} value={d.demand.vehiclesPerHour[dir]} error={err(`demand.vehiclesPerHour.${dir}`)} onChange={(v) => up((x) => void (x.demand.vehiclesPerHour[dir] = v))} />
              ))}
              <div className="text-right text-[11px] text-zinc-500">합계 {DIRS.reduce((s, k) => s + (d.demand.vehiclesPerHour[k] || 0), 0).toLocaleString()} 대/시</div>
            </Section>
            <Section title="회전 비율 (합계 100%)">
              {DIRS.map((dir) => {
                const tr = d.demand.turnRatio[dir];
                const sum = tr.L + tr.T + tr.R;
                const bad = err(`demand.turnRatio.${dir}`);
                return (
                  <div key={dir} className={`rounded border p-2 ${bad ? "border-red-700 bg-red-950/30" : "border-zinc-800"}`}>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-zinc-300">{DIR_LABEL[dir]}측</span>
                      <span className={bad ? "text-red-400" : "text-zinc-500"}>합계 {sum}%</span>
                    </div>
                    {(["L", "T", "R"] as Turn[]).map((t) => (
                      <NumberField key={t} label={TURN_LABEL[t]} unit="%" min={0} max={100} value={tr[t]} error={bad} onChange={(v) => up((x) => void (x.demand.turnRatio[dir][t] = v))} />
                    ))}
                  </div>
                );
              })}
            </Section>
            <Section title="차종 구성 (합계 100%)">
              {(["car", "bus", "truck"] as VehicleType[]).map((k) => (
                <NumberField key={k} label={VEHICLE_LABEL[k]} unit="%" min={0} max={100} value={d.demand.vehicleMix[k]} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix[k] = v))} />
              ))}
              <NumberField label="과속 성향 운전자" unit="%" min={0} max={100} value={d.demand.aggressiveRatio} error={err("demand.aggressiveRatio")} hint="도류화 구간을 과속으로 진입하고 대기 보행자에게 양보하지 않는 운전자 비율" onChange={(v) => up((x) => void (x.demand.aggressiveRatio = v))} />
            </Section>
            <Section title="보행자 수요">
              {DIRS.map((dir) => (
                <NumberField key={dir} label={`${DIR_LABEL[dir]}측 횡단보도`} unit="명/시" step={10} min={0} max={1500} value={d.demand.pedsPerHour[dir]} error={err(`demand.pedsPerHour.${dir}`)} onChange={(v) => up((x) => void (x.demand.pedsPerHour[dir] = v))} />
              ))}
              <NumberField label="도류화 횡단보도" unit="명/시" step={10} min={0} max={1000} value={d.demand.slipPedsPerHour} error={err("demand.slipPedsPerHour")} onChange={(v) => up((x) => void (x.demand.slipPedsPerHour = v))} />
              <NumberField label="평균 보행속도" unit="m/s" step={0.05} min={0.5} max={2} value={d.demand.pedSpeed} error={err("demand.pedSpeed")} onChange={(v) => up((x) => void (x.demand.pedSpeed = v))} />
              <NumberField label="보행속도 표준편차" unit="m/s" step={0.05} min={0} max={0.6} value={d.demand.pedSpeedStd} error={err("demand.pedSpeedStd")} onChange={(v) => up((x) => void (x.demand.pedSpeedStd = v))} />
              <NumberField label="교통약자 비율" unit="%" min={0} max={100} value={d.demand.slowPedRatio} error={err("demand.slowPedRatio")} hint="평균 0.75m/s 로 이동하는 보행자 (휠체어·유모차·고령자 등)" onChange={(v) => up((x) => void (x.demand.slowPedRatio = v))} />
              <p className="text-[11px] text-zinc-500">도착 분포: 포아송(무작위 도착)</p>
            </Section>
          </>
        )}

        {tab === "signal" && (
          <>
            <Section title="차량 신호 현시 (4현시)">
              <NumberField label="P1 남북 직진 녹색" unit="초" min={5} max={120} value={d.signal.nsGreen} error={err("signal.nsGreen")} onChange={(v) => up((x) => void (x.signal.nsGreen = v))} />
              <NumberField label="P2 남북 좌회전 녹색" unit="초" min={5} max={120} value={d.signal.nsLeftGreen} error={err("signal.nsLeftGreen")} onChange={(v) => up((x) => void (x.signal.nsLeftGreen = v))} />
              <NumberField label="P3 동서 직진 녹색" unit="초" min={5} max={120} value={d.signal.ewGreen} error={err("signal.ewGreen")} onChange={(v) => up((x) => void (x.signal.ewGreen = v))} />
              <NumberField label="P4 동서 좌회전 녹색" unit="초" min={5} max={120} value={d.signal.ewLeftGreen} error={err("signal.ewLeftGreen")} onChange={(v) => up((x) => void (x.signal.ewLeftGreen = v))} />
              <NumberField label="황색" unit="초" min={2} max={6} value={d.signal.yellow} error={err("signal.yellow")} onChange={(v) => up((x) => void (x.signal.yellow = v))} />
              <NumberField label="전적색" unit="초" min={0} max={5} value={d.signal.allRed} error={err("signal.allRed")} onChange={(v) => up((x) => void (x.signal.allRed = v))} />
              <div className="text-right text-[11px] text-zinc-500">
                신호주기{" "}
                {(d.signal.nsGreen + d.signal.nsLeftGreen + d.signal.ewGreen + d.signal.ewLeftGreen + 4 * (d.signal.yellow + d.signal.allRed)).toFixed(0)}초
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500">우회전(비도류화)은 동일 방향 직진 신호를 따르며 횡단보도 보행자에게 양보합니다. 좌회전은 보호 좌회전 현시로 운영됩니다.</p>
            </Section>
            <Section title="보행 신호">
              <NumberField label="보행 녹색" unit="초" min={5} max={60} value={d.signal.pedGreen} error={err("signal.pedGreen")} onChange={(v) => up((x) => void (x.signal.pedGreen = v))} />
              <NumberField label="보행 점멸" unit="초" min={3} max={30} value={d.signal.pedFlash} error={err("signal.pedFlash")} onChange={(v) => up((x) => void (x.signal.pedFlash = v))} />
              <p className="text-[11px] leading-relaxed text-zinc-500">
                안전 정책: 보행 신호는 평행 방향 직진 현시(P1→동·서 횡단보도, P3→남·북 횡단보도) 녹색 안에서만 허용되며, 해당 횡단보도를 가로지르는 직진 차량과 동시에 허용되지 않습니다.
              </p>
            </Section>
          </>
        )}

        {tab === "run" && (
          <Section title="실행 조건">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <NumberField label="난수 시드" value={d.run.seed} error={err("run.seed")} onChange={(v) => up((x) => void (x.run.seed = Math.trunc(v)))} />
              </div>
              <button className="mb-0.5 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800" onClick={() => up((x) => void (x.run.seed = Math.floor(Math.random() * 1e9)))}>
                자동 생성
              </button>
            </div>
            <NumberField label="총 실행시간" unit="초" step={60} min={60} max={7200} value={d.run.duration} error={err("run.duration")} onChange={(v) => up((x) => void (x.run.duration = v))} />
            <NumberField label="워밍업 (KPI 제외)" unit="초" step={30} min={0} value={d.run.warmup} error={err("run.warmup")} onChange={(v) => up((x) => void (x.run.warmup = v))} />
            <NumberField label="최대 차량 수" unit="대" step={10} min={10} max={500} value={d.run.maxVehicles} onChange={(v) => up((x) => void (x.run.maxVehicles = v))} />
            <NumberField label="최대 보행자 수" unit="명" step={10} min={10} max={400} value={d.run.maxPeds} onChange={(v) => up((x) => void (x.run.maxPeds = v))} />
            <p className="text-[11px] leading-relaxed text-zinc-500">계산 간격 0.1초 고정. 실행 속도(0.5~4배)는 결과에 영향을 주지 않습니다.</p>
          </Section>
        )}
      </div>
    </div>
  );
}

const TABS_ERR: Record<Tab, string[]> = {
  road: ["intersection"],
  demand: ["demand"],
  signal: ["signal"],
  run: ["run"],
};
