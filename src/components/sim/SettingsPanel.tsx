"use client";

import { applyDemandPreset, DEMAND_PRESETS, matchDemandPreset, type DemandPresetId } from "@/sim/config";
import { DIRS, DIR_LABEL, type Dir, type ScenarioConfig } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { Advanced, Help, NumberField, Section, Segmented, Toggle } from "./ui";

// 일반 사용자용 용어로 표시하고, 전문 파라미터는 '고급 설정'에 접어 둔다.

function useDraft(c: SimController) {
  useController(c);
  const up = (f: (x: ScenarioConfig) => void) => c.updateDraft(f);
  const err = (prefix: string) => c.errors.some((e) => e.field.startsWith(prefix));
  return { d: c.draft, up, err };
}

// ───────── 도로 ─────────

export function RoadSettings({ c }: { c: SimController }) {
  const { d, up, err } = useDraft(c);
  return (
    <>
      <Section title="교차로 모양">
        <Help>일반적인 네거리(사거리) 교차로입니다. 방향마다 차로와 횡단보도를 정할 수 있어요.</Help>
        <Toggle label="도로 가운데 분리대" checked={d.intersection.median} onChange={(v) => up((x) => void (x.intersection.median = v))} />
        <Advanced>
          <NumberField label="차로 폭" unit="m" step={0.05} min={3} max={3.5} value={d.intersection.laneWidth} error={err("intersection.laneWidth")} onChange={(v) => up((x) => void (x.intersection.laneWidth = v))} />
        </Advanced>
      </Section>
      {DIRS.map((dir) => {
        const a = d.intersection.approaches[dir];
        const set = (f: (x: ScenarioConfig["intersection"]["approaches"][Dir]) => void) => up((x) => f(x.intersection.approaches[dir]));
        return (
          <Section key={dir} title={`${DIR_LABEL[dir]}쪽에서 들어오는 도로`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">직진 차로 수</span>
              <div className="w-32">
                <Segmented label={`${DIR_LABEL[dir]}쪽 직진 차로 수`} options={[{ id: "1", label: "1" }, { id: "2", label: "2" }, { id: "3", label: "3" }]} value={String(a.lanes) as "1" | "2" | "3"} onChange={(v) => set((x) => void (x.lanes = Number(v)))} />
              </div>
            </div>
            <Toggle label="좌회전 전용 차로" checked={a.leftLane} onChange={(v) => set((x) => void (x.leftLane = v))} />
            <Toggle label="우회전 전용 차로" checked={a.rightLane} onChange={(v) => set((x) => void (x.rightLane = v))} />
            <Toggle label="교통섬 우회전 차로" hint="교차로에 들어가기 전에 교통섬을 돌아 우회전하는 별도 차로 (도류화)" checked={a.channelized} onChange={(v) => set((x) => void (x.channelized = v))} />
            <Toggle label="횡단보도" checked={a.crosswalk} onChange={(v) => set((x) => void (x.crosswalk = v))} />
            {a.channelized && a.rightLane && <p className="text-[11px] text-red-400">교통섬 우회전 차로와 우회전 전용 차로는 함께 둘 수 없어요.</p>}
          </Section>
        );
      })}
      <Section title="교통섬 우회전 차로">
        <Help>신호 없이 우회전하는 차로예요. 차는 이곳 횡단보도의 보행자에게 양보해야 하며, AI 횡단보도가 설치되는 곳입니다.</Help>
        <Toggle label="교통섬 만들기" checked={d.intersection.channelIsland} onChange={(v) => up((x) => void (x.intersection.channelIsland = v))} />
        <Toggle label="교통섬 횡단보도" checked={d.intersection.slipCrosswalk} onChange={(v) => up((x) => void (x.intersection.slipCrosswalk = v))} />
        <Advanced>
          <NumberField label="우회전 곡선 크기 (반경)" unit="m" min={8} max={25} value={d.intersection.channelRadius} error={err("intersection.channelRadius")} onChange={(v) => up((x) => void (x.intersection.channelRadius = v))} />
        </Advanced>
      </Section>
    </>
  );
}

// ───────── 교통량 ─────────

const PRESET_IDS = Object.keys(DEMAND_PRESETS) as DemandPresetId[];
const presetTotal = (k: DemandPresetId) => DIRS.reduce((s, d) => s + DEMAND_PRESETS[k].veh[d], 0);

export function TrafficSettings({ c }: { c: SimController }) {
  const { d, up, err } = useDraft(c);
  const current = matchDemandPreset(d);
  const max = Math.max(...PRESET_IDS.map(presetTotal));
  return (
    <>
      <Section title="시간대 고르기">
        <Segmented label="시간대별 교통량" options={PRESET_IDS.map((k) => ({ id: k, label: DEMAND_PRESETS[k].label }))} value={current} onChange={(k) => up((x) => applyDemandPreset(x, k))} />
        <div className="flex flex-col gap-1.5">
          {PRESET_IDS.map((k) => {
            const total = presetTotal(k);
            return (
              <div key={k} className={`text-[11px] ${current === k ? "text-zinc-100" : "text-zinc-500"}`}>
                <div className="flex justify-between">
                  <span>
                    {DEMAND_PRESETS[k].label} · {DEMAND_PRESETS[k].desc}
                  </span>
                  <span className="tabular-nums">{total.toLocaleString()}대/시</span>
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-zinc-800" aria-hidden>
                  <div className={`h-full rounded ${current === k ? "bg-sky-500" : "bg-zinc-600"}`} style={{ width: `${(total / max) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        <Help>누르는 즉시 화면의 차량·보행자 수가 바뀌어요. 아래에서 방향별로 직접 바꿀 수도 있어요.</Help>
      </Section>
      <Section title="1시간에 들어오는 차량 수">
        {DIRS.map((dir) => (
          <NumberField key={dir} label={`${DIR_LABEL[dir]}쪽에서`} unit="대" step={50} min={0} max={2000} value={d.demand.vehiclesPerHour[dir]} error={err(`demand.vehiclesPerHour.${dir}`)} onChange={(v) => up((x) => void (x.demand.vehiclesPerHour[dir] = v))} />
        ))}
        <div className="text-right text-[11px] text-zinc-500">합계 {DIRS.reduce((s, k) => s + (d.demand.vehiclesPerHour[k] || 0), 0).toLocaleString()}대</div>
      </Section>
      <Section title="차들이 가는 방향 (합계 100%)">
        <div className="grid grid-cols-[48px_1fr_1fr_1fr] items-center gap-1 text-[11px]">
          <span />
          <span className="text-center text-zinc-500">좌회전</span>
          <span className="text-center text-zinc-500">직진</span>
          <span className="text-center text-zinc-500">우회전</span>
          {DIRS.map((dir) => {
            const tr = d.demand.turnRatio[dir];
            const bad = err(`demand.turnRatio.${dir}`);
            return (
              <Row key={dir} label={`${DIR_LABEL[dir]}쪽`} bad={bad}>
                {(["L", "T", "R"] as const).map((t) => (
                  <input
                    key={t}
                    type="number"
                    min={0}
                    max={100}
                    aria-label={`${DIR_LABEL[dir]}쪽 ${t === "L" ? "좌회전" : t === "T" ? "직진" : "우회전"} 비율`}
                    value={Number.isFinite(tr[t]) ? tr[t] : ""}
                    onChange={(e) => up((x) => void (x.demand.turnRatio[dir][t] = e.target.value === "" ? NaN : Number(e.target.value)))}
                    className={`w-full rounded border bg-zinc-900 px-1 py-1 text-center text-xs tabular-nums ${bad ? "border-red-500" : "border-zinc-700"}`}
                  />
                ))}
              </Row>
            );
          })}
        </div>
      </Section>
      <Section title="차량 종류 (합계 100%)">
        <NumberField label="승용차" unit="%" min={0} max={100} value={d.demand.vehicleMix.car} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix.car = v))} />
        <NumberField label="버스" unit="%" min={0} max={100} value={d.demand.vehicleMix.bus} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix.bus = v))} />
        <NumberField label="화물차" unit="%" min={0} max={100} value={d.demand.vehicleMix.truck} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix.truck = v))} />
        <NumberField label="과속하는 운전자" unit="%" min={0} max={100} value={d.demand.aggressiveRatio} error={err("demand.aggressiveRatio")} hint="교통섬 우회전 차로를 빠르게 지나가고 기다리는 보행자에게 양보하지 않는 운전자 비율" onChange={(v) => up((x) => void (x.demand.aggressiveRatio = v))} />
      </Section>
      <Section title="보행자 (1시간 기준)">
        {DIRS.map((dir) => (
          <NumberField key={dir} label={`${DIR_LABEL[dir]}쪽 횡단보도`} unit="명" step={10} min={0} max={1500} value={d.demand.pedsPerHour[dir]} error={err(`demand.pedsPerHour.${dir}`)} onChange={(v) => up((x) => void (x.demand.pedsPerHour[dir] = v))} />
        ))}
        <NumberField label="교통섬 횡단보도" unit="명" step={10} min={0} max={1000} value={d.demand.slipPedsPerHour} error={err("demand.slipPedsPerHour")} onChange={(v) => up((x) => void (x.demand.slipPedsPerHour = v))} />
        <NumberField label="천천히 걷는 보행자" unit="%" min={0} max={100} value={d.demand.slowPedRatio} error={err("demand.slowPedRatio")} hint="어르신·휠체어·유모차 등 초당 약 0.75m로 걷는 보행자 비율" onChange={(v) => up((x) => void (x.demand.slowPedRatio = v))} />
        <Advanced>
          <NumberField label="평균 걷는 속도" unit="m/s" step={0.05} min={0.5} max={2} value={d.demand.pedSpeed} error={err("demand.pedSpeed")} onChange={(v) => up((x) => void (x.demand.pedSpeed = v))} />
          <NumberField label="걷는 속도 차이 (표준편차)" unit="m/s" step={0.05} min={0} max={0.6} value={d.demand.pedSpeedStd} error={err("demand.pedSpeedStd")} onChange={(v) => up((x) => void (x.demand.pedSpeedStd = v))} />
          <Help>보행자와 차량은 무작위(포아송 분포)로 도착합니다.</Help>
        </Advanced>
      </Section>
    </>
  );
}

function Row({ label, bad, children }: { label: string; bad: boolean; children: React.ReactNode }) {
  return (
    <>
      <span className={`text-zinc-300 ${bad ? "text-red-400" : ""}`}>{label}</span>
      {children}
    </>
  );
}

// ───────── 신호 ─────────

export function SignalSettings({ c }: { c: SimController }) {
  const { d, up, err } = useDraft(c);
  const s = d.signal;
  const cycle = s.nsGreen + s.nsLeftGreen + s.ewGreen + s.ewLeftGreen + 4 * (s.yellow + s.allRed);
  const steps = [
    { k: "nsGreen", label: "① 남북 직진", color: "bg-green-600", v: s.nsGreen },
    { k: "nsLeftGreen", label: "② 남북 좌회전", color: "bg-emerald-800", v: s.nsLeftGreen },
    { k: "ewGreen", label: "③ 동서 직진", color: "bg-sky-600", v: s.ewGreen },
    { k: "ewLeftGreen", label: "④ 동서 좌회전", color: "bg-sky-900", v: s.ewLeftGreen },
  ] as const;
  return (
    <>
      <Section title="신호 순서와 초록불 시간">
        <Help>신호는 ①→②→③→④ 순서로 반복됩니다. 한 바퀴 도는 데 {cycle.toFixed(0)}초 걸려요.</Help>
        <div className="flex h-3 overflow-hidden rounded" aria-hidden>
          {steps.map((st) => (
            <div key={st.k} className={st.color} style={{ width: `${(st.v / cycle) * 100}%` }} />
          ))}
          <div className="bg-yellow-500" style={{ width: `${((4 * (s.yellow + s.allRed)) / cycle) * 100}%` }} />
        </div>
        {steps.map((st) => (
          <NumberField key={st.k} label={`${st.label} 초록불`} unit="초" min={5} max={120} value={st.v} error={err(`signal.${st.k}`)} onChange={(v) => up((x) => void (x.signal[st.k] = v))} />
        ))}
        <Advanced>
          <NumberField label="노란불" unit="초" min={2} max={6} value={s.yellow} error={err("signal.yellow")} onChange={(v) => up((x) => void (x.signal.yellow = v))} />
          <NumberField label="모든 방향 빨간불 (안전 여유)" unit="초" min={0} max={5} value={s.allRed} error={err("signal.allRed")} onChange={(v) => up((x) => void (x.signal.allRed = v))} />
          <Help>우회전 차는 같은 방향 직진 신호를 따르고 횡단보도 보행자에게 양보해요. 좌회전은 전용 신호(②, ④)에서만 갑니다.</Help>
        </Advanced>
      </Section>
      <Section title="보행자 신호">
        <NumberField label="보행자 초록불" unit="초" min={5} max={60} value={s.pedGreen} error={err("signal.pedGreen")} onChange={(v) => up((x) => void (x.signal.pedGreen = v))} />
        <NumberField label="초록불 깜빡임" unit="초" min={3} max={30} value={s.pedFlash} error={err("signal.pedFlash")} onChange={(v) => up((x) => void (x.signal.pedFlash = v))} />
        <Help>보행자 신호는 나란한 방향의 직진 초록불(①이면 동·서쪽 횡단보도, ③이면 남·북쪽) 동안에만 켜집니다. 그래서 보행자 초록불+깜빡임은 직진 초록불보다 길 수 없어요.</Help>
      </Section>
    </>
  );
}

// ───────── 실행 조건 ─────────

export function RunSettings({ c }: { c: SimController }) {
  const { d, up, err } = useDraft(c);
  return (
    <Section title="실행 조건">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <NumberField label="시나리오 번호" value={d.run.seed} error={err("run.seed")} hint="같은 번호면 차와 보행자가 똑같이 나타나 결과를 그대로 다시 볼 수 있어요 (난수 시드)" onChange={(v) => up((x) => void (x.run.seed = Math.trunc(v)))} />
        </div>
        <button className="mb-0.5 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800" onClick={() => up((x) => void (x.run.seed = Math.floor(Math.random() * 1e9)))}>
          새 번호
        </button>
      </div>
      <Help>같은 번호면 차와 보행자가 똑같이 나타나서 결과를 그대로 다시 볼 수 있어요.</Help>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-zinc-400">실행 시간</span>
        <div className="w-40">
          <Segmented
            label="실행 시간"
            options={[
              { id: "600", label: "10분" },
              { id: "900", label: "15분" },
              { id: "1800", label: "30분" },
            ]}
            value={["600", "900", "1800"].includes(String(d.run.duration)) ? (String(d.run.duration) as "600") : null}
            onChange={(v) => up((x) => void (x.run.duration = Number(v)))}
          />
        </div>
      </div>
      <Advanced>
        <NumberField label="실행 시간 직접 입력" unit="초" step={60} min={60} max={7200} value={d.run.duration} error={err("run.duration")} onChange={(v) => up((x) => void (x.run.duration = v))} />
        <NumberField label="준비 시간 (결과 집계 제외)" unit="초" step={30} min={0} value={d.run.warmup} error={err("run.warmup")} hint="처음엔 도로가 비어 있으므로 차가 찰 때까지 결과에서 뺍니다 (워밍업)" onChange={(v) => up((x) => void (x.run.warmup = v))} />
        <NumberField label="최대 차량 수" unit="대" step={10} min={10} max={500} value={d.run.maxVehicles} onChange={(v) => up((x) => void (x.run.maxVehicles = v))} />
        <NumberField label="최대 보행자 수" unit="명" step={10} min={10} max={400} value={d.run.maxPeds} onChange={(v) => up((x) => void (x.run.maxPeds = v))} />
        <Help>0.1초 간격으로 계산합니다. 재생 속도(0.5~4배)를 바꿔도 결과는 같아요.</Help>
      </Advanced>
    </Section>
  );
}

// ───────── ITS 상세 ─────────

export function ITSSettings({ c }: { c: SimController }) {
  const { d, up, err } = useDraft(c);
  const its = d.its;
  const hasSlip = Object.values(d.intersection.approaches).some((a) => a.channelized);
  return (
    <>
      <Section title="🚶 보행신호 자동연장">
        <Help>보행자 초록불이 끝날 때 아직 건너는 사람이 있으면, 정해진 한도 안에서 초록불을 자동으로 늘려 줍니다.</Help>
        <Toggle label="사용" checked={its.pedExtension.enabled} onChange={(v) => up((x) => void (x.its.pedExtension.enabled = v))} />
        <NumberField label="한 번에 늘리는 시간" unit="초" min={1} max={10} value={its.pedExtension.stepSec} onChange={(v) => up((x) => void (x.its.pedExtension.stepSec = v))} />
        <NumberField label="최대로 늘릴 수 있는 시간" unit="초" min={1} max={30} value={its.pedExtension.maxTotalSec} onChange={(v) => up((x) => void (x.its.pedExtension.maxTotalSec = v))} />
        <Advanced>
          <NumberField label="끝나기 몇 초 전에 확인할지" unit="초" min={1} max={10} value={its.pedExtension.checkBefore} onChange={(v) => up((x) => void (x.its.pedExtension.checkBefore = v))} />
          <NumberField label="몇 명 이상 남으면 늘릴지" unit="명" min={1} max={20} value={its.pedExtension.minPeds} onChange={(v) => up((x) => void (x.its.pedExtension.minPeds = v))} />
          <NumberField label="최대 연장 횟수" unit="회" min={1} max={10} value={its.pedExtension.maxCount} onChange={(v) => up((x) => void (x.its.pedExtension.maxCount = v))} />
        </Advanced>
      </Section>
      <Section title="🚦 스마트교차로">
        <Help>방향별로 줄 선 차량을 감지해서, 많이 밀린 방향은 초록불을 늘리고 차가 없는 방향은 일찍 끝냅니다. 보행자 신호 시간은 항상 지켜져요.</Help>
        <Toggle label="사용" checked={its.smart.enabled} onChange={(v) => up((x) => void (x.its.smart.enabled = v))} />
        <NumberField label="이만큼 밀리면 초록불 늘리기" unit="대" min={1} max={40} value={its.smart.queueThreshold} onChange={(v) => up((x) => void (x.its.smart.queueThreshold = v))} />
        <NumberField label="초록불 최대" unit="초" min={10} max={120} value={its.smart.maxGreen} error={err("its.smart")} onChange={(v) => up((x) => void (x.its.smart.maxGreen = v))} />
        <Toggle label="차가 없으면 초록불 일찍 끝내기" checked={its.smart.gapOut} onChange={(v) => up((x) => void (x.its.smart.gapOut = v))} />
        <Advanced>
          <NumberField label="초록불 최소" unit="초" min={5} max={60} value={its.smart.minGreen} error={err("its.smart")} onChange={(v) => up((x) => void (x.its.smart.minGreen = v))} />
          <NumberField label="한 번에 늘리는 시간" unit="초" min={1} max={10} value={its.smart.stepSec} onChange={(v) => up((x) => void (x.its.smart.stepSec = v))} />
          <NumberField label="확인 주기" unit="초" min={1} max={10} value={its.smart.interval} onChange={(v) => up((x) => void (x.its.smart.interval = v))} />
        </Advanced>
      </Section>
      <Section title="📷 AI 횡단보도">
        <Help>교통섬 우회전 차로의 횡단보도에서 다가오는 차와 보행자를 감지해 전광판으로 경고합니다. {!hasSlip && <span className="text-amber-400">먼저 도로 설정에서 교통섬 우회전 차로를 만들어 주세요.</span>}</Help>
        <Toggle label="사용" checked={its.aiCrosswalk.enabled} onChange={(v) => up((x) => void (x.its.aiCrosswalk.enabled = v))} />
        <NumberField label="과속으로 보는 속도" unit="km/h" min={10} max={60} value={its.aiCrosswalk.speedLimit} onChange={(v) => up((x) => void (x.its.aiCrosswalk.speedLimit = v))} />
        <NumberField label="경고를 따르는 운전자" unit="%" min={0} max={100} value={its.aiCrosswalk.compliance} onChange={(v) => up((x) => void (x.its.aiCrosswalk.compliance = v))} />
        <Advanced>
          <NumberField label="차량 감지 거리" unit="m" min={10} max={100} value={its.aiCrosswalk.detectRange} onChange={(v) => up((x) => void (x.its.aiCrosswalk.detectRange = v))} />
          <Toggle label="차에 속도 줄이라고 안내" checked={its.aiCrosswalk.slowCommand} onChange={(v) => up((x) => void (x.its.aiCrosswalk.slowCommand = v))} />
        </Advanced>
        <div className="rounded border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] text-amber-300">실제 영상 AI가 아니라, 시뮬레이션 속 차와 보행자의 위치·속도로 판단한 가상 감지 결과입니다.</div>
      </Section>
    </>
  );
}
