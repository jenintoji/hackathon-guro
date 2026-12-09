"use client";

import { applyDemandPreset, DEMAND_PRESETS, matchDemandPreset, type DemandPresetId } from "@/sim/config";
import { DIRS, DIR_LABEL, type Dir, type ScenarioConfig } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { GLOSSARY } from "./kpiDefs";
import { Advanced, Help, NumberField, Section, Segmented, Toggle } from "./ui";

// 전문 용어로 표시하고 물음표 말풍선으로 설명한다. 세부 파라미터는 '고급 설정'에 접어 둔다.
const G = GLOSSARY;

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
        <Help>4지 신호교차로 · 방향별 차로·횡단보도 설정</Help>
        <Toggle label="중앙분리대" hint={G["중앙분리대"]} checked={d.intersection.median} onChange={(v) => up((x) => void (x.intersection.median = v))} />
        <Advanced>
          <NumberField label="차로 폭" unit="m" step={0.05} min={3} max={3.5} value={d.intersection.laneWidth} error={err("intersection.laneWidth")} onChange={(v) => up((x) => void (x.intersection.laneWidth = v))} />
        </Advanced>
      </Section>
      {DIRS.map((dir) => {
        const a = d.intersection.approaches[dir];
        const set = (f: (x: ScenarioConfig["intersection"]["approaches"][Dir]) => void) => up((x) => f(x.intersection.approaches[dir]));
        return (
          <Section key={dir} title={`${DIR_LABEL[dir]}쪽 진입로`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">직진 차로 수</span>
              <div className="w-32">
                <Segmented label={`${DIR_LABEL[dir]}쪽 직진 차로 수`} options={[{ id: "1", label: "1" }, { id: "2", label: "2" }, { id: "3", label: "3" }]} value={String(a.lanes) as "1" | "2" | "3"} onChange={(v) => set((x) => void (x.lanes = Number(v)))} />
              </div>
            </div>
            <Toggle label="좌회전 전용 차로" checked={a.leftLane} onChange={(v) => set((x) => void (x.leftLane = v))} />
            <Toggle label="우회전 전용 차로" checked={a.rightLane} onChange={(v) => set((x) => void (x.rightLane = v))} />
            <Toggle label="도류화 우회전 차로" hint={G["도류화 우회전 차로"]} checked={a.channelized} onChange={(v) => set((x) => void (x.channelized = v))} />
            <Toggle label="횡단보도" checked={a.crosswalk} onChange={(v) => set((x) => void (x.crosswalk = v))} />
            {a.channelized && a.rightLane && <p className="text-[11px] text-red-400">도류화 차로와 우회전 전용 차로 동시 설치 불가</p>}
          </Section>
        );
      })}
      <Section title="도류화 우회전 차로">
        <Help>비신호 우회전 · 횡단보도 보행자 양보 · AI 횡단보도 설치 위치</Help>
        <Toggle label="교통섬" hint={G["교통섬"]} checked={d.intersection.channelIsland} onChange={(v) => up((x) => void (x.intersection.channelIsland = v))} />
        <Toggle label="도류화 횡단보도" checked={d.intersection.slipCrosswalk} onChange={(v) => up((x) => void (x.intersection.slipCrosswalk = v))} />
        <Advanced>
          <NumberField label="회전 반경" unit="m" min={8} max={25} value={d.intersection.channelRadius} error={err("intersection.channelRadius")} onChange={(v) => up((x) => void (x.intersection.channelRadius = v))} />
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
      <Section title="시간대">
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
        <Help>선택 즉시 반영 · 아래에서 방향별 직접 입력 가능</Help>
      </Section>
      <Section title="유입교통량 (대/시)">
        {DIRS.map((dir) => (
          <NumberField key={dir} label={`${DIR_LABEL[dir]}쪽 진입`} unit="대" step={50} min={0} max={2000} value={d.demand.vehiclesPerHour[dir]} error={err(`demand.vehiclesPerHour.${dir}`)} onChange={(v) => up((x) => void (x.demand.vehiclesPerHour[dir] = v))} />
        ))}
        <div className="text-right text-[11px] text-zinc-500">합계 {DIRS.reduce((s, k) => s + (d.demand.vehiclesPerHour[k] || 0), 0).toLocaleString()}대</div>
      </Section>
      <Section title="회전 비율 (합계 100%)">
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
      <Section title="차종 구성비 (합계 100%)">
        <NumberField label="승용차" unit="%" min={0} max={100} value={d.demand.vehicleMix.car} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix.car = v))} />
        <NumberField label="버스" unit="%" min={0} max={100} value={d.demand.vehicleMix.bus} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix.bus = v))} />
        <NumberField label="화물차" unit="%" min={0} max={100} value={d.demand.vehicleMix.truck} error={err("demand.vehicleMix")} onChange={(v) => up((x) => void (x.demand.vehicleMix.truck = v))} />
        <NumberField label="공격적 운전자 비율" unit="%" min={0} max={100} value={d.demand.aggressiveRatio} error={err("demand.aggressiveRatio")} hint={G["공격적 운전자 비율"]} onChange={(v) => up((x) => void (x.demand.aggressiveRatio = v))} />
      </Section>
      <Section title="보행 수요 (명/시)">
        {DIRS.map((dir) => (
          <NumberField key={dir} label={`${DIR_LABEL[dir]}쪽 횡단보도`} unit="명" step={10} min={0} max={1500} value={d.demand.pedsPerHour[dir]} error={err(`demand.pedsPerHour.${dir}`)} onChange={(v) => up((x) => void (x.demand.pedsPerHour[dir] = v))} />
        ))}
        <NumberField label="도류화 횡단보도" unit="명" step={10} min={0} max={1000} value={d.demand.slipPedsPerHour} error={err("demand.slipPedsPerHour")} onChange={(v) => up((x) => void (x.demand.slipPedsPerHour = v))} />
        <NumberField label="교통약자 비율" unit="%" min={0} max={100} value={d.demand.slowPedRatio} error={err("demand.slowPedRatio")} hint={G["교통약자 비율"]} onChange={(v) => up((x) => void (x.demand.slowPedRatio = v))} />
        <Advanced>
          <NumberField label="평균 보행속도" unit="m/s" step={0.05} min={0.5} max={2} value={d.demand.pedSpeed} error={err("demand.pedSpeed")} onChange={(v) => up((x) => void (x.demand.pedSpeed = v))} />
          <NumberField label="보행속도 표준편차" unit="m/s" step={0.05} min={0} max={0.6} value={d.demand.pedSpeedStd} error={err("demand.pedSpeedStd")} hint={G["보행속도 표준편차"]} onChange={(v) => up((x) => void (x.demand.pedSpeedStd = v))} />
          <Help>차량·보행자 도착: 포아송 분포</Help>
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
      <Section title="현시 순서·녹색시간">
        <Help>
          ①→②→③→④ 반복 · 신호주기 {cycle.toFixed(0)}초
        </Help>
        <div className="flex h-3 overflow-hidden rounded" aria-hidden>
          {steps.map((st) => (
            <div key={st.k} className={st.color} style={{ width: `${(st.v / cycle) * 100}%` }} />
          ))}
          <div className="bg-yellow-500" style={{ width: `${((4 * (s.yellow + s.allRed)) / cycle) * 100}%` }} />
        </div>
        {steps.map((st) => (
          <NumberField key={st.k} label={`${st.label} 녹색`} unit="초" min={5} max={120} value={st.v} error={err(`signal.${st.k}`)} onChange={(v) => up((x) => void (x.signal[st.k] = v))} />
        ))}
        <Advanced>
          <NumberField label="황색시간" unit="초" min={2} max={6} value={s.yellow} error={err("signal.yellow")} hint={G["황색시간"]} onChange={(v) => up((x) => void (x.signal.yellow = v))} />
          <NumberField label="전적색시간" unit="초" min={0} max={5} value={s.allRed} error={err("signal.allRed")} hint={G["전적색시간"]} onChange={(v) => up((x) => void (x.signal.allRed = v))} />
          <Help>우회전: 같은 방향 직진 신호 + 보행자 양보 · 좌회전: 전용 현시(②, ④)</Help>
        </Advanced>
      </Section>
      <Section title="보행 신호">
        <NumberField label="보행 녹색시간" unit="초" min={5} max={60} value={s.pedGreen} error={err("signal.pedGreen")} hint={G["보행 녹색시간"]} onChange={(v) => up((x) => void (x.signal.pedGreen = v))} />
        <NumberField label="보행 점멸시간" unit="초" min={3} max={30} value={s.pedFlash} error={err("signal.pedFlash")} hint={G["보행 점멸시간"]} onChange={(v) => up((x) => void (x.signal.pedFlash = v))} />
        <Help>평행 방향 직진 현시 중 점등 (①: 동·서 횡단보도, ③: 남·북) · 보행 녹색+점멸 ≤ 직진 녹색</Help>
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
          <NumberField label="난수 시드" value={d.run.seed} error={err("run.seed")} hint={G["난수 시드"]} onChange={(v) => up((x) => void (x.run.seed = Math.trunc(v)))} />
        </div>
        <button className="mb-0.5 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800" onClick={() => up((x) => void (x.run.seed = Math.floor(Math.random() * 1e9)))}>
          새 시드
        </button>
      </div>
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
        <NumberField label="워밍업" unit="초" step={30} min={0} value={d.run.warmup} error={err("run.warmup")} hint={G["워밍업"]} onChange={(v) => up((x) => void (x.run.warmup = v))} />
        <NumberField label="최대 차량 수" unit="대" step={10} min={10} max={500} value={d.run.maxVehicles} onChange={(v) => up((x) => void (x.run.maxVehicles = v))} />
        <NumberField label="최대 보행자 수" unit="명" step={10} min={10} max={400} value={d.run.maxPeds} onChange={(v) => up((x) => void (x.run.maxPeds = v))} />
        <Help>계산 간격 0.1초 · 재생 속도와 무관하게 동일 결과</Help>
      </Advanced>
    </Section>
  );
}

// ───────── 시스템 상세 ─────────

export function ITSSettings({ c }: { c: SimController }) {
  const { d, up, err } = useDraft(c);
  const its = d.its;
  const hasSlip = Object.values(d.intersection.approaches).some((a) => a.channelized);
  return (
    <>
      <Section title="보행신호 자동연장">
        <Help>보행 녹색 종료 시 잔류 보행자 검지 → 해당 방향 설정 시간만큼 연장 (0초 = 미적용)</Help>
        <Toggle label="사용" checked={its.pedExtension.enabled} onChange={(v) => up((x) => void (x.its.pedExtension.enabled = v))} />
        {DIRS.map((dir) => (
          <NumberField
            key={dir}
            label={`${DIR_LABEL[dir]}쪽 횡단보도 연장시간`}
            unit="초"
            min={0}
            max={20}
            value={its.pedExtension.extendSec[dir]}
            error={err(`its.pedExtension.extendSec.${dir}`)}
            onChange={(v) => up((x) => void (x.its.pedExtension.extendSec[dir] = v))}
          />
        ))}
      </Section>
      <Section title="스마트교차로">
        <Help>방향별 대기행렬 검지 → 녹색시간 연장 / 수요 없으면 조기 종료 · 보행 최소시간 보장</Help>
        <Toggle label="사용" checked={its.smart.enabled} onChange={(v) => up((x) => void (x.its.smart.enabled = v))} />
        <NumberField label="녹색시간 연장 기준" unit="대" min={1} max={40} value={its.smart.queueThreshold} hint={G["녹색시간 연장 기준"]} onChange={(v) => up((x) => void (x.its.smart.queueThreshold = v))} />
        <NumberField label="최대 녹색시간" unit="초" min={10} max={120} value={its.smart.maxGreen} error={err("its.smart")} hint={G["최대 녹색시간"]} onChange={(v) => up((x) => void (x.its.smart.maxGreen = v))} />
        <Toggle label="조기 종료(Gap-out)" hint={G["조기 종료(Gap-out)"]} checked={its.smart.gapOut} onChange={(v) => up((x) => void (x.its.smart.gapOut = v))} />
        <Advanced>
          <NumberField label="최소 녹색시간" unit="초" min={5} max={60} value={its.smart.minGreen} error={err("its.smart")} hint={G["최소 녹색시간"]} onChange={(v) => up((x) => void (x.its.smart.minGreen = v))} />
          <NumberField label="연장 단위" unit="초" min={1} max={10} value={its.smart.stepSec} hint={G["연장 단위"]} onChange={(v) => up((x) => void (x.its.smart.stepSec = v))} />
          <NumberField label="검지 주기" unit="초" min={1} max={10} value={its.smart.interval} hint={G["검지 주기"]} onChange={(v) => up((x) => void (x.its.smart.interval = v))} />
        </Advanced>
      </Section>
      <Section title="AI 횡단보도">
        <Help>도류화 횡단보도 접근 차량·보행자 검지 → 전광판 경고 {!hasSlip && <span className="text-amber-400">· 도류화 우회전 차로 필요 (도로 설정)</span>}</Help>
        <Toggle label="사용" checked={its.aiCrosswalk.enabled} onChange={(v) => up((x) => void (x.its.aiCrosswalk.enabled = v))} />
        <div className="text-[11px] text-zinc-400">보행자용 전광판 형태</div>
        <Segmented
          label="보행자용 전광판 형태"
          options={[
            { id: "1", label: "정사각형 (TYPE 1)" },
            { id: "2", label: "세로형 (TYPE 2)" },
          ]}
          value={String(its.aiCrosswalk.pedBoardType) as "1" | "2"}
          onChange={(v) => up((x) => void (x.its.aiCrosswalk.pedBoardType = v === "2" ? 2 : 1))}
        />
        <NumberField label="과속 기준" unit="km/h" min={10} max={60} value={its.aiCrosswalk.speedLimit} hint={G["과속 기준"]} onChange={(v) => up((x) => void (x.its.aiCrosswalk.speedLimit = v))} />
        <NumberField label="경고 준수율" unit="%" min={0} max={100} value={its.aiCrosswalk.compliance} hint={G["경고 준수율"]} onChange={(v) => up((x) => void (x.its.aiCrosswalk.compliance = v))} />
        <Advanced>
          <NumberField label="검지 거리" unit="m" min={10} max={100} value={its.aiCrosswalk.detectRange} hint={G["검지 거리"]} onChange={(v) => up((x) => void (x.its.aiCrosswalk.detectRange = v))} />
          <Toggle label="감속 안내 표출" checked={its.aiCrosswalk.slowCommand} onChange={(v) => up((x) => void (x.its.aiCrosswalk.slowCommand = v))} />
        </Advanced>
        <div className="rounded border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] text-amber-300">가상 검지: 실제 영상 AI 아님 (시뮬레이션 내 위치·속도 기반)</div>
      </Section>
    </>
  );
}
