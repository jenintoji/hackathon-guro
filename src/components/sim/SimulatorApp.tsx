"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cloneConfig, defaultScenario } from "@/sim/config";
import { DIR_LABEL, ENGINE_VERSION, TURN_LABEL, VEHICLE_LABEL } from "@/sim/types";
import { ComparePanel } from "./ComparePanel";
import { SimController, SPEEDS, useController } from "./controller";
import { Dashboard } from "./Dashboard";
import { ITSPanel } from "./ITSPanel";
import Scene3D, { type CameraApi, type Selection, type ViewOptions } from "./Scene3D";
import { SettingsPanel } from "./SettingsPanel";
import { deleteProject, downloadJSON, listProjects, newProject, saveProject, snapshotScenario, type Project, type SavedComparison } from "./storage";
import { Badge, Button, fmt, fmtTime } from "./ui";

const LAST_KEY = "its-sim.lastProject";

export default function SimulatorApp() {
  const [project, setProject] = useState<Project>(() => {
    const last = typeof window !== "undefined" ? localStorage.getItem(LAST_KEY) : null;
    const found = listProjects().find((p) => p.id === last);
    return found ?? newProject("새 프로젝트", defaultScenario());
  });
  const controller = useMemo(() => new SimController(project.current), []); // eslint-disable-line react-hooks/exhaustive-deps
  const c = controller;
  useController(c);
  const [selection, setSelection] = useState<Selection>(null);
  const [bottomTab, setBottomTab] = useState<"dash" | "compare">("dash");
  const [view, setView] = useState<ViewOptions>({ showPaths: false, showZones: true, showBoards: true, showQueue: true, showRisk: true });
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saved" | "error" | "dirty"; msg?: string; snapshot?: string }>({ kind: "idle" });
  const [openList, setOpenList] = useState(false);
  const [help, setHelp] = useState(false);
  const camera = useRef<CameraApi | null>(null);

  useEffect(() => () => c.dispose(), [c]);

  const sim = c.sim;
  const sig = sim.signalInfo();

  const persist = (p: Project) => {
    const res = saveProject(p);
    if (res.ok) {
      localStorage.setItem(LAST_KEY, p.id);
      setSaveState({ kind: "saved", msg: new Date().toLocaleTimeString("ko-KR"), snapshot: JSON.stringify(p.current) });
    } else setSaveState({ kind: "error", msg: res.error });
  };

  const save = () => {
    const p = { ...project, current: cloneConfig(c.draft) };
    setProject(p);
    persist(p);
  };

  const saveScenario = () => {
    const name = window.prompt("시나리오 이름", `시나리오 ${project.scenarios.length + 1}`);
    if (!name) return;
    const p = { ...project, current: cloneConfig(c.draft), scenarios: [snapshotScenario(name, "", c.draft), ...project.scenarios] };
    setProject(p);
    persist(p);
  };

  const saveComparison = (cmp: SavedComparison) => {
    const p = { ...project, comparisons: [cmp, ...project.comparisons].slice(0, 20) };
    setProject(p);
    persist(p);
  };

  const loadProject = (p: Project) => {
    setProject(p);
    localStorage.setItem(LAST_KEY, p.id);
    c.setDraft(p.current);
    c.apply();
    setSelection(null);
    setOpenList(false);
    setSaveState({ kind: "idle" });
  };

  const apply = () => {
    if ((c.state === "running" || c.state === "paused") && !window.confirm(c.needsRestartWarning ? "도로 구조가 변경되었습니다. 적용하면 실행 상태와 기존 결과가 초기화됩니다. 계속할까요?" : "적용하면 현재 실행이 초기화됩니다. 계속할까요?")) return;
    if (c.apply()) setSelection(null);
  };

  const running = c.state === "running";

  return (
    <div className="flex h-screen min-h-[760px] min-w-[1280px] flex-col bg-zinc-950 text-zinc-100">
      {/* 상단 제어 영역 */}
      <header className="flex items-center gap-3 border-b border-zinc-800 bg-zinc-900/80 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold tracking-tight">AI 스마트교차로 3D 시뮬레이터</span>
          <Badge tone="amber">가상 시뮬레이션</Badge>
        </div>
        <div className="flex items-center gap-1">
          <label htmlFor="pname" className="sr-only">
            프로젝트명
          </label>
          <input
            id="pname"
            value={project.name}
            onChange={(e) => {
              setProject({ ...project, name: e.target.value });
              setSaveState({ kind: "dirty" });
            }}
            className="w-40 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          />
          <span className="w-24 text-[10px] text-zinc-500" aria-live="polite">
            {saveState.kind === "saved" && saveState.snapshot !== JSON.stringify(c.draft) ? "변경됨" : saveState.kind === "saved" ? `저장됨 ${saveState.msg}` : saveState.kind === "error" ? <span className="text-red-400">저장 실패</span> : saveState.kind === "dirty" ? "변경됨" : ""}
          </span>
          <Button onClick={save}>저장</Button>
          <Button onClick={saveScenario} title="현재 설정을 불변 스냅샷으로 저장">
            시나리오 저장
          </Button>
          <Button onClick={() => setOpenList(true)}>불러오기</Button>
          <Button onClick={() => downloadJSON(`${project.name}.json`, { ...project, current: c.draft, exportedAt: new Date().toISOString(), engineVersion: ENGINE_VERSION })} title="프로젝트·시나리오·결과 JSON 내보내기">
            JSON
          </Button>
        </div>

        <div className="mx-auto flex items-center gap-1.5">
          {running ? (
            <Button onClick={() => c.pause()} variant="primary" className="w-24 whitespace-nowrap">
              ⏸ 일시정지
            </Button>
          ) : (
            <Button onClick={() => c.start()} variant="primary" className="w-24 whitespace-nowrap" disabled={c.errors.length > 0} title={c.errors.length ? "설정 오류를 먼저 해결하세요" : undefined}>
              ▶ {c.state === "paused" ? "재개" : "시작"}
            </Button>
          )}
          <Button onClick={() => c.reset()}>⟲ 초기화</Button>
          <div className="ml-1 flex overflow-hidden rounded border border-zinc-700" role="group" aria-label="실행 속도">
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={c.speed === s} onClick={() => c.setSpeed(s)} className={`px-2 py-1 text-[11px] ${c.speed === s ? "bg-sky-700 text-white" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
                {s}×
              </button>
            ))}
          </div>
          <div className="ml-2 font-mono text-sm tabular-nums" aria-label="시뮬레이션 시간">
            {fmtTime(sim.t)} <span className="text-zinc-500">/ {fmtTime(c.applied.run.duration)}</span>
          </div>
          <div className="h-1.5 w-28 overflow-hidden rounded bg-zinc-800">
            <div className="h-full bg-sky-500" style={{ width: `${(sim.t / c.applied.run.duration) * 100}%` }} />
          </div>
          <span className="text-[11px] text-zinc-400">
            {c.state === "finished" ? "완료" : c.state === "running" ? "실행 중" : c.state === "paused" ? "일시정지" : "대기"}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          <span>시드 {c.applied.run.seed}</span>
          <span>
            차량 {sim.vehicles.length} · 보행자 {sim.peds.length}
          </span>
          <Button variant="ghost" onClick={() => setHelp(true)}>
            도움말
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 좌측 설정 영역 */}
        <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/40" aria-label="설정">
          <div className="min-h-0 flex-1">
            <SettingsPanel c={c} />
          </div>
          <div className="border-t border-zinc-800 p-2">
            {c.errors.length > 0 && (
              <ul className="mb-2 max-h-28 overflow-y-auto rounded border border-red-800 bg-red-950/40 p-2 text-[11px] text-red-300" role="alert">
                {c.errors.map((e, i) => (
                  <li key={i}>• {e.message}</li>
                ))}
              </ul>
            )}
            {c.needsRestartWarning && <div className="mb-2 text-[11px] text-amber-400">실행 중 구조 변경: 적용 시 재시작이 필요합니다.</div>}
            <div className="flex gap-2">
              <Button variant="primary" className="flex-1 py-1.5" onClick={apply} disabled={!c.dirty || c.errors.length > 0}>
                {c.dirty ? "적용 (3D 재생성)" : "적용됨"}
              </Button>
              <Button onClick={() => c.setDraft(c.applied)} disabled={!c.dirty}>
                되돌리기
              </Button>
            </div>
            <Button className="mt-2 w-full" variant="ghost" onClick={() => c.setDraft(defaultScenario())}>
              기본 데모 시나리오 불러오기
            </Button>
          </div>
        </aside>

        {/* 중앙 3D */}
        <main className="relative min-w-0 flex-1">
          <Scene3D c={c} view={view} selection={selection} onSelect={setSelection} cameraApi={camera} />
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-2">
            <div className="flex items-start justify-between gap-2">
              <div className="pointer-events-auto flex flex-wrap gap-1 rounded bg-zinc-950/70 p-1">
                {(
                  [
                    ["default", "기본 시점"],
                    ["top", "전체(평면)"],
                    ["N", "북측"],
                    ["E", "동측"],
                    ["S", "남측"],
                    ["W", "서측"],
                    ["slip", "도류화"],
                  ] as const
                ).map(([k, l]) => (
                  <Button key={k} variant="ghost" onClick={() => camera.current?.preset(k)}>
                    {l}
                  </Button>
                ))}
              </div>
              <div className="pointer-events-auto rounded bg-zinc-950/80 px-3 py-1.5 text-xs" aria-live="off">
                <span className="text-zinc-400">현시 </span>
                <span className="font-semibold">
                  {sig.phaseId} {sig.phaseName}
                </span>
                <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold ${sig.stage === "G" ? "bg-green-700" : sig.stage === "Y" ? "bg-yellow-600 text-black" : "bg-red-700"}`}>
                  {sig.stage === "G" ? "녹색" : sig.stage === "Y" ? "황색" : "전적색"} {fmt(sig.remain, 0)}초
                </span>
                {sig.extending && <span className="ml-2 text-emerald-400">보행 연장 +{sig.extTotal}초</span>}
              </div>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="pointer-events-auto flex flex-col gap-1 rounded bg-zinc-950/75 p-2 text-[11px]">
                {(
                  [
                    ["showQueue", "정체 구간"],
                    ["showRisk", "위험 이벤트 마커"],
                    ["showZones", "ITS 검지영역"],
                    ["showBoards", "전광판 표출"],
                    ["showPaths", "차량 이동 경로"],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k} className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
                    <input type="checkbox" checked={view[k]} onChange={(e) => setView({ ...view, [k]: e.target.checked })} className="accent-sky-500" />
                    {l}
                  </label>
                ))}
                <div className="mt-1 border-t border-zinc-800 pt-1 text-[10px] leading-relaxed text-zinc-400">
                  차량: <span className="text-[#3b82f6]">■</span>승용 <span className="text-[#16a34a]">■</span>버스 <span className="text-[#f59e0b]">■</span>화물
                  <br />
                  보행자: <span className="text-zinc-200">●</span>대기 <span className="text-sky-400">●</span>횡단 <span className="text-purple-400">●</span>교통약자 <span className="text-red-400">●</span>잔류
                </div>
              </div>
              {selection && <SelectionInfo c={c} selection={selection} onClose={() => setSelection(null)} />}
            </div>
          </div>
        </main>

        {/* 우측 ITS */}
        <aside className="w-80 shrink-0 border-l border-zinc-800 bg-zinc-900/40" aria-label="ITS 시스템">
          <ITSPanel c={c} />
        </aside>
      </div>

      {/* 하단 분석 */}
      <section className="flex h-[300px] shrink-0 flex-col border-t border-zinc-800 bg-zinc-950" aria-label="분석">
        <div role="tablist" className="flex gap-1 border-b border-zinc-800 px-3">
          {(
            [
              ["dash", "실시간 대시보드"],
              ["compare", "시나리오 전후 비교"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={bottomTab === k} onClick={() => setBottomTab(k)} className={`px-3 py-1.5 text-xs ${bottomTab === k ? "border-b-2 border-sky-500 text-sky-300" : "text-zinc-400 hover:text-zinc-200"}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1">{bottomTab === "dash" ? <Dashboard c={c} /> : <ComparePanel c={c} onSave={saveComparison} saved={project.comparisons} />}</div>
      </section>

      {openList && <ProjectList onClose={() => setOpenList(false)} onOpen={loadProject} onNew={() => loadProject(newProject("새 프로젝트", defaultScenario()))} onLoadScenario={(cfg) => (c.setDraft(cfg), setOpenList(false))} current={project} />}
      {help && <Help onClose={() => setHelp(false)} />}
    </div>
  );
}

function SelectionInfo({ c, selection, onClose }: { c: SimController; selection: NonNullable<Selection>; onClose: () => void }) {
  const sim = c.sim;
  let rows: [string, string][] = [];
  let title = "";
  if (selection.kind === "vehicle") {
    const v = sim.vehicles.find((x) => x.id === selection.id);
    if (!v) rows = [["상태", "교차로를 통과하여 제거됨"]];
    else {
      title = `차량 #${v.id} ${VEHICLE_LABEL[v.type]}`;
      rows = [
        ["경로", `${DIR_LABEL[v.path.from]}→${DIR_LABEL[v.path.to]} ${TURN_LABEL[v.path.turn]}${v.path.channelized ? " (도류화)" : ""}`],
        ["진입 차로", `${v.path.laneIndex + 1}차로 (안쪽부터)`],
        ["속도", `${fmt(v.v * 3.6)} km/h`],
        ["가속도", `${fmt(v.a)} m/s²`],
        ["대기시간", `${fmt(v.waitTime)} 초`],
        ["운전 성향", v.aggressive ? "과속 성향" : "일반"],
        ["AI 경고", v.warned ? (v.complied ? "수신·준수" : "수신·미준수") : "-"],
      ];
    }
  } else if (selection.kind === "ped") {
    const p = sim.peds.find((x) => x.id === selection.id);
    if (!p) rows = [["상태", "횡단 완료"]];
    else {
      title = `보행자 #${p.id}`;
      rows = [
        ["횡단보도", `${DIR_LABEL[p.crosswalk.arm]}측 ${p.crosswalk.kind === "slip" ? "도류화" : "신호"} 횡단보도`],
        ["상태", p.state === "waiting" ? "대기" : p.stranded ? "횡단 중 (적색 잔류)" : "횡단 중"],
        ["보행속도", `${fmt(p.speed, 2)} m/s${p.slow ? " (교통약자)" : ""}`],
        ["진행률", `${fmt(p.t * 100, 0)}%`],
        ["대기시간", `${fmt((p.state === "waiting" ? sim.t : p.startT) - p.arriveT)} 초`],
      ];
    }
  } else {
    const s = sim.headSignal(selection.dir);
    const info = sim.signalInfo();
    title = `${DIR_LABEL[selection.dir]}측 차량 신호등`;
    const L = (x: string) => (x === "G" ? "녹색" : x === "Y" ? "황색" : "적색");
    rows = [
      ["직진", L(s.T)],
      ["좌회전", L(s.L)],
      ["현재 현시", `${info.phaseId} ${info.phaseName}`],
      ["남은 시간", `${fmt(info.remain, 0)} 초`],
      ["대기열", `${sim.queueByDir[selection.dir]} 대`],
    ];
  }
  return (
    <div className="pointer-events-auto w-60 rounded border border-zinc-700 bg-zinc-950/90 p-2 text-[11px]">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-semibold text-sky-300">{title || "선택 객체"}</span>
        <button onClick={onClose} className="text-zinc-500 hover:text-zinc-200" aria-label="닫기">
          ✕
        </button>
      </div>
      <dl className="grid grid-cols-[72px_1fr] gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-zinc-500">{k}</dt>
            <dd className="text-zinc-200">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[80vh] w-[560px] overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="닫기" className="text-zinc-400 hover:text-zinc-100">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ProjectList({
  onClose,
  onOpen,
  onNew,
  onLoadScenario,
  current,
}: {
  onClose: () => void;
  onOpen: (p: Project) => void;
  onNew: () => void;
  onLoadScenario: (cfg: Project["current"]) => void;
  current: Project;
}) {
  const [list, setList] = useState(listProjects);
  return (
    <Modal title="프로젝트 불러오기" onClose={onClose}>
      <div className="mb-3 flex justify-between">
        <span className="text-[11px] text-zinc-500">브라우저(localStorage)에 저장된 프로젝트</span>
        <Button variant="primary" onClick={onNew}>
          새 프로젝트
        </Button>
      </div>
      <ul className="flex flex-col gap-1">
        {list.map((p) => (
          <li key={p.id} className="flex items-center justify-between rounded border border-zinc-800 px-2 py-1.5">
            <div>
              <div className="text-xs text-zinc-100">
                {p.name} {p.id === current.id && <Badge tone="sky">현재</Badge>}
              </div>
              <div className="text-[10px] text-zinc-500">
                시나리오 {p.scenarios.length} · 비교 결과 {p.comparisons.length} · 수정 {new Date(p.updatedAt).toLocaleString("ko-KR")}
              </div>
            </div>
            <div className="flex gap-1">
              <Button onClick={() => onOpen(p)}>열기</Button>
              <Button
                variant="ghost"
                onClick={() => {
                  if (!window.confirm(`'${p.name}' 프로젝트를 삭제할까요? 되돌릴 수 없습니다.`)) return;
                  deleteProject(p.id);
                  setList(listProjects());
                }}
              >
                삭제
              </Button>
            </div>
          </li>
        ))}
        {!list.length && <li className="text-xs text-zinc-500">저장된 프로젝트가 없습니다. 상단 &apos;저장&apos;을 누르면 저장됩니다.</li>}
      </ul>
      {current.scenarios.length > 0 && (
        <>
          <h3 className="mb-1 mt-4 text-xs font-semibold text-zinc-300">현재 프로젝트의 시나리오 스냅샷</h3>
          <ul className="flex flex-col gap-1">
            {current.scenarios.map((s) => (
              <li key={s.id} className="flex items-center justify-between rounded border border-zinc-800 px-2 py-1.5">
                <div className="text-[11px] text-zinc-300">
                  {s.name} <span className="text-zinc-500">· 시드 {s.seed} · {s.engineVersion} · {new Date(s.createdAt).toLocaleString("ko-KR")}</span>
                </div>
                <Button onClick={() => onLoadScenario(s.config)}>설정 불러오기</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="사용 방법" onClose={onClose}>
      <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
        <li>좌측 탭에서 도로(차로 수·전용차로·도류화)·수요·신호·실행 조건을 설정하고 &apos;적용&apos;을 누르면 3D 교차로가 다시 생성됩니다.</li>
        <li>우측에서 보행신호 자동연장·스마트교차로·AI 횡단보도를 켜고 운영 파라미터를 조정한 뒤 &apos;적용&apos;합니다.</li>
        <li>상단 ▶ 시작으로 실행합니다. 0.5~4배속을 지원하며 배속은 결과에 영향을 주지 않습니다.</li>
        <li>3D 화면은 드래그(회전)·우클릭 드래그(이동)·휠(확대)로 조작하고, 차량·보행자·신호등을 클릭하면 상태가 표시됩니다.</li>
        <li>하단 &apos;시나리오 전후 비교&apos;에서 동일 시드로 ITS 미적용/적용 결과를 비교하고 저장합니다.</li>
      </ol>
      <div className="mt-3 rounded border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] leading-relaxed text-amber-300">
        모든 결과는 가상 시뮬레이션 결과입니다. 가상 위험도는 실제 사고 확률이 아니며, AI 횡단보도는 실제 영상 AI가 아닌 규칙 기반 가상 검지입니다.
      </div>
    </Modal>
  );
}
