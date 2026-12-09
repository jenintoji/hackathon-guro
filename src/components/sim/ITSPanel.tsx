"use client";

import type { ScenarioConfig } from "@/sim/types";
import { type SimController, useController } from "./controller";
import { BoardLegend, LedBoard } from "./LedBoard";
import { Badge, NumberField, Section, Toggle, fmt } from "./ui";

export function ITSPanel({ c }: { c: SimController }) {
  useController(c);
  const d = c.draft.its;
  const up = (f: (x: ScenarioConfig) => void) => c.updateDraft(f);
  const err = (p: string) => c.errors.some((e) => e.field.startsWith(p));
  const sim = c.sim;
  const k = sim.kpi();
  const live = c.applied.its;
  const sig = sim.signalInfo();
  const recent = sim.events.filter((e) => e.kind.startsWith("ped_ext") || e.kind === "smart_adjust" || e.kind === "ai_warn").slice(-8).reverse();
  const hasSlip = sim.net.boards.length > 0;

  const status = (on: boolean) => (on ? <Badge tone="green">적용 중</Badge> : <Badge>미적용</Badge>);

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <Section title="보행신호 자동연장" right={status(live.pedExtension.enabled)}>
        <Toggle label="시스템 활성화" checked={d.pedExtension.enabled} onChange={(v) => up((x) => void (x.its.pedExtension.enabled = v))} />
        <div className="text-[11px] text-zinc-500">적용 위치: 신호 횡단보도 전체 · 검지영역: 횡단보도 ±0.8m</div>
        <NumberField label="연장 판단 시점 (종료 전)" unit="초" min={1} max={10} value={d.pedExtension.checkBefore} onChange={(v) => up((x) => void (x.its.pedExtension.checkBefore = v))} />
        <NumberField label="잔류 보행자 기준" unit="명" min={1} max={20} value={d.pedExtension.minPeds} onChange={(v) => up((x) => void (x.its.pedExtension.minPeds = v))} />
        <NumberField label="1회 연장시간" unit="초" min={1} max={10} value={d.pedExtension.stepSec} onChange={(v) => up((x) => void (x.its.pedExtension.stepSec = v))} />
        <NumberField label="최대 연장시간" unit="초" min={1} max={30} value={d.pedExtension.maxTotalSec} onChange={(v) => up((x) => void (x.its.pedExtension.maxTotalSec = v))} />
        <NumberField label="최대 연장 횟수" unit="회" min={1} max={10} value={d.pedExtension.maxCount} onChange={(v) => up((x) => void (x.its.pedExtension.maxCount = v))} />
        {live.pedExtension.enabled && (
          <div className="rounded bg-zinc-900 p-2 text-[11px] text-zinc-300">
            현재 {sig.extending ? <span className="text-emerald-400">연장 중 (+{sig.extTotal}초)</span> : "대기"} · 누적 연장 {k.pedExtCount}회 / {k.pedExtTotal}초
          </div>
        )}
      </Section>

      <Section title="스마트교차로" right={status(live.smart.enabled)}>
        <Toggle label="시스템 활성화" checked={d.smart.enabled} onChange={(v) => up((x) => void (x.its.smart.enabled = v))} />
        <div className="text-[11px] text-zinc-500">검지영역: 각 접근로 정지선 상류 60m</div>
        <NumberField label="검지 갱신 주기" unit="초" min={1} max={10} value={d.smart.interval} onChange={(v) => up((x) => void (x.its.smart.interval = v))} />
        <NumberField label="대기열 혼잡 기준" unit="대" min={1} max={40} value={d.smart.queueThreshold} onChange={(v) => up((x) => void (x.its.smart.queueThreshold = v))} />
        <NumberField label="최소 녹색" unit="초" min={5} max={60} value={d.smart.minGreen} error={err("its.smart")} onChange={(v) => up((x) => void (x.its.smart.minGreen = v))} />
        <NumberField label="최대 녹색" unit="초" min={10} max={120} value={d.smart.maxGreen} error={err("its.smart")} onChange={(v) => up((x) => void (x.its.smart.maxGreen = v))} />
        <NumberField label="1회 조정 단위" unit="초" min={1} max={10} value={d.smart.stepSec} onChange={(v) => up((x) => void (x.its.smart.stepSec = v))} />
        <Toggle label="수요 없을 때 조기 종료" checked={d.smart.gapOut} onChange={(v) => up((x) => void (x.its.smart.gapOut = v))} />
        <div className="text-[11px] text-zinc-500">보행 최소시간(녹색+점멸)은 항상 보장됩니다.</div>
        {live.smart.enabled && (
          <div className="rounded bg-zinc-900 p-2 text-[11px] text-zinc-300">
            현재 {sig.phaseName} 녹색 {fmt(sig.greenEnd, 0)}초 (기본 {sig.baseGreen}초) · 조정 {k.smartAdjustCount}회
          </div>
        )}
      </Section>

      <Section title="AI 횡단보도" right={status(live.aiCrosswalk.enabled)}>
        <Toggle label="시스템 활성화" checked={d.aiCrosswalk.enabled} onChange={(v) => up((x) => void (x.its.aiCrosswalk.enabled = v))} />
        <div className="text-[11px] text-zinc-500">적용 위치: 우회전 도류화 횡단보도 {hasSlip ? "" : "(도류화 구간 없음 — 도로 탭에서 설치)"}</div>
        <NumberField label="차량 검지 거리" unit="m" min={10} max={100} value={d.aiCrosswalk.detectRange} onChange={(v) => up((x) => void (x.its.aiCrosswalk.detectRange = v))} />
        <NumberField label="과속 기준" unit="km/h" min={10} max={60} value={d.aiCrosswalk.speedLimit} onChange={(v) => up((x) => void (x.its.aiCrosswalk.speedLimit = v))} />
        <NumberField label="운전자 경고 준수율" unit="%" min={0} max={100} value={d.aiCrosswalk.compliance} onChange={(v) => up((x) => void (x.its.aiCrosswalk.compliance = v))} />
        <Toggle label="차량 감속 명령" checked={d.aiCrosswalk.slowCommand} onChange={(v) => up((x) => void (x.its.aiCrosswalk.slowCommand = v))} />
        <div className="rounded border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] text-amber-300">실제 영상 AI가 아닌 규칙 기반 가상 검지 결과입니다.</div>
        {live.aiCrosswalk.enabled && hasSlip && (
          <>
            <div className="flex justify-around gap-2 pt-1">
              {sim.net.boards.map((b) => {
                const st = sim.boards.get(b.id);
                return st ? (
                  <div key={b.id} className="flex flex-col items-center gap-1">
                    <span className="text-[10px] text-zinc-500">{b.facing === "vehicle" ? "차량용 (1400×750)" : "보행자용 (400×400)"}</span>
                    <LedBoard state={st} />
                  </div>
                ) : null;
              })}
            </div>
            <BoardLegend />
            <div className="text-[11px] text-zinc-400">
              차량 검지 {k.aiVehDetect}대 · 경고 {k.aiWarnCount}회 · 접근속도 {fmt(k.slipApproachSpeed)}km/h
            </div>
          </>
        )}
      </Section>

      <Section title="최근 ITS 작동 이벤트">
        {recent.length === 0 ? (
          <p className="text-[11px] text-zinc-600">아직 작동 이벤트가 없습니다.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {recent.map((e, i) => (
              <li key={i} className="text-[11px] leading-snug text-zinc-300">
                <span className="mr-1 tabular-nums text-zinc-500">{fmt(e.t, 0)}s</span>
                {e.msg}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
