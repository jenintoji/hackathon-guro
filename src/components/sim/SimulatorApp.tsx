"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cloneConfig, defaultScenario } from "@/sim/config";
import { RISK_WEIGHTS } from "@/sim/engine";
import { DIR_LABEL, ENGINE_VERSION, KPI_VERSION, TURN_LABEL, VEHICLE_LABEL } from "@/sim/types";
import { AlertsPanel, GradePanel, MiniMap, VolumePanel } from "./BottomPanels";
import { ComparePanel } from "./ComparePanel";
import { SimController, SPEEDS, useController } from "./controller";
import { KPI_DEFS, RISK_LABEL } from "./kpiDefs";
import { Glass, ITSCard, SignalOpsCard, SignalStrip, StatusPill } from "./Overlays";
import Scene3D, { type CameraApi, type Selection, type ViewOptions } from "./Scene3D";
import { ITSSettings, RoadSettings, RunSettings, SignalSettings, TrafficSettings } from "./SettingsPanel";
import { deleteProject, downloadJSON, listProjects, newProject, saveProject, snapshotScenario, type Project, type SavedComparison } from "./storage";
import { Badge, Button, fmt, fmtTime } from "./ui";

const LAST_KEY = "its-sim.lastProject";

type DrawerId = "road" | "traffic" | "signal" | "its" | "run" | "project";
type ModalId = "compare" | "kpi" | "help" | null;
type NavId = DrawerId | "compare" | "kpi";

const NAV: { id: NavId; icon: string; label: string; title: string; errPrefix?: string }[] = [
  { id: "road", icon: "🛣️", label: "도로", title: "도로 모양 설정", errPrefix: "intersection" },
  { id: "traffic", icon: "🚗", label: "교통량", title: "차량·보행자 수", errPrefix: "demand" },
  { id: "signal", icon: "🚦", label: "신호", title: "신호 시간 설정", errPrefix: "signal" },
  { id: "its", icon: "📡", label: "ITS", title: "ITS 시스템 세부 설정", errPrefix: "its" },
  { id: "compare", icon: "⚖️", label: "효과 비교", title: "ITS 적용 전후 비교" },
  { id: "kpi", icon: "📋", label: "전체 지표", title: "전체 지표와 계산 방법" },
  { id: "run", icon: "⏱️", label: "실행 조건", title: "실행 조건", errPrefix: "run" },
  { id: "project", icon: "💾", label: "저장", title: "저장·불러오기" },
];

const VIEW_TOGGLES = [
  ["showFlow", "교통 흐름 화살표"],
  ["showQueue", "막히는 구간 색칠"],
  ["showRisk", "위험 상황 표시"],
  ["showZones", "ITS 감지 영역"],
  ["showBoards", "전광판 내용 크게 보기"],
  ["showPaths", "차량 이동 경로 (상세)"],
  ["glow", "야경 빛 번짐 효과 (느리면 끄기)"],
] as const;

const CAMERAS = [
  ["default", "기본"],
  ["top", "위에서"],
  ["slip", "교통섬"],
  ["driver", "운전자"],
  ["ai", "AI 전광판"],
  ["N", "북쪽"],
  ["E", "동쪽"],
  ["S", "남쪽"],
  ["W", "서쪽"],
] as const;

export default function SimulatorApp() {
  const [project, setProject] = useState<Project>(() => {
    const last = localStorage.getItem(LAST_KEY);
    return listProjects().find((p) => p.id === last) ?? newProject("새 프로젝트", defaultScenario());
  });
  const c = useMemo(() => new SimController(project.current), []); // eslint-disable-line react-hooks/exhaustive-deps
  useController(c);
  const [drawer, setDrawer] = useState<DrawerId | null>(null);
  const [modal, setModal] = useState<ModalId>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [view, setView] = useState<ViewOptions>({ showPaths: false, showZones: true, showBoards: false, showQueue: true, showRisk: true, showFlow: true, glow: true });
  const [viewMenu, setViewMenu] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string; snapshot?: string } | null>(null);
  const camera = useRef<CameraApi | null>(null);

  useEffect(() => () => c.dispose(), [c]);

  const persist = (p: Project) => {
    const res = saveProject(p);
    if (res.ok) {
      localStorage.setItem(LAST_KEY, p.id);
      setSaveMsg({ ok: true, text: `저장됨 ${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`, snapshot: JSON.stringify(p.current) });
    } else setSaveMsg({ ok: false, text: `저장 실패: ${res.error}` });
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
    setSaveMsg(null);
  };

  const sim = c.sim;
  const running = c.state === "running";
  const unsaved = saveMsg?.ok && saveMsg.snapshot !== JSON.stringify(c.draft);
  const navClick = (id: NavId) => {
    if (id === "compare" || id === "kpi") {
      setModal(id);
      setDrawer(null);
    } else setDrawer(drawer === id ? null : id);
  };
  const drawerDef = NAV.find((n) => n.id === drawer);

  return (
    <div className="flex h-screen min-h-[760px] min-w-[1280px] flex-col bg-[#0c0d10] text-zinc-100">
      {/* 상단 바 */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800 bg-[#121317] px-3">
        <span className="whitespace-nowrap text-sm font-bold tracking-tight">AI 스마트교차로 시뮬레이터</span>
        <Badge tone="amber">가상 시뮬레이션</Badge>
        <span className="max-w-40 truncate text-xs text-zinc-400">{project.name}</span>
        <div className="mx-auto flex items-center gap-2">
          {running ? (
            <Button onClick={() => c.pause()} variant="primary" className="w-24 whitespace-nowrap py-1.5">
              ⏸ 일시정지
            </Button>
          ) : (
            <Button onClick={() => c.start()} variant="primary" className="w-24 whitespace-nowrap py-1.5" disabled={c.errors.length > 0} title={c.errors.length ? "설정 오류를 먼저 고쳐 주세요" : undefined}>
              ▶ {c.state === "paused" ? "계속" : c.state === "finished" ? "다시 시작" : "시작"}
            </Button>
          )}
          <Button onClick={() => c.reset()} className="whitespace-nowrap py-1.5">
            ⟲ 처음부터
          </Button>
          <div className="flex overflow-hidden rounded border border-zinc-700" role="group" aria-label="재생 속도">
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={c.speed === s} onClick={() => c.setSpeed(s)} className={`px-2 py-1 text-[11px] ${c.speed === s ? "bg-sky-700 text-white" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
                {s}배
              </button>
            ))}
          </div>
          <div className="ml-1 whitespace-nowrap font-mono text-sm tabular-nums" aria-label="시뮬레이션 시간">
            {fmtTime(sim.t)} <span className="text-zinc-500">/ {fmtTime(c.applied.run.duration)}</span>
          </div>
          <div className="h-1.5 w-28 overflow-hidden rounded bg-zinc-800" aria-hidden>
            <div className="h-full bg-sky-500" style={{ width: `${Math.min(100, (sim.t / c.applied.run.duration) * 100)}%` }} />
          </div>
        </div>
        <span className={`whitespace-nowrap text-[11px] ${saveMsg && !saveMsg.ok ? "text-red-400" : "text-zinc-500"}`} aria-live="polite">
          {unsaved ? "저장 안 된 변경 있음" : saveMsg?.text}
        </span>
        <Button variant="ghost" onClick={save}>
          저장
        </Button>
        <Button variant="ghost" onClick={() => setModal("help")}>
          도움말
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 좌측 아이콘 메뉴 */}
        <nav className="flex w-[68px] shrink-0 flex-col items-center gap-1 border-r border-zinc-800 bg-[#121317] py-2" aria-label="메뉴">
          {NAV.map((n) => {
            const active = drawer === n.id || modal === n.id;
            const hasErr = !!n.errPrefix && c.errors.some((e) => e.field.startsWith(n.errPrefix!));
            return (
              <button
                key={n.id}
                onClick={() => navClick(n.id)}
                aria-pressed={active}
                title={n.title}
                className={`relative flex w-14 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${active ? "bg-sky-900/60 text-sky-200" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"}`}
              >
                <span className="text-lg leading-none" aria-hidden>
                  {n.icon}
                </span>
                {n.label}
                {hasErr && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500" aria-label="오류 있음" />}
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          <main className="relative min-h-0 flex-1 overflow-hidden">
            <Scene3D c={c} view={view} selection={selection} onSelect={setSelection} cameraApi={camera} />

            {/* 설정 서랍 */}
            {drawer && (
              <aside className="absolute inset-y-0 left-0 z-20 flex w-[340px] flex-col border-r border-zinc-800 bg-[#121317]/95 shadow-2xl backdrop-blur" aria-label={drawerDef?.title}>
                <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
                  <h2 className="text-sm font-semibold">{drawerDef?.title}</h2>
                  <button onClick={() => setDrawer(null)} aria-label="닫기" className="text-zinc-400 hover:text-zinc-100">
                    ✕
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {drawer === "road" && <RoadSettings c={c} />}
                  {drawer === "traffic" && <TrafficSettings c={c} />}
                  {drawer === "signal" && <SignalSettings c={c} />}
                  {drawer === "its" && <ITSSettings c={c} />}
                  {drawer === "run" && <RunSettings c={c} />}
                  {drawer === "project" && <ProjectDrawer project={project} setProject={setProject} onSave={save} onSaveScenario={saveScenario} onOpen={loadProject} onLoadScenario={(cfg) => c.setDraft(cfg)} c={c} />}
                </div>
                {drawer !== "project" && (
                  <div className="border-t border-zinc-800 p-2">
                    <Button variant="ghost" className="w-full" onClick={() => c.setDraft(defaultScenario())}>
                      기본 데모 설정으로 되돌리기
                    </Button>
                  </div>
                )}
              </aside>
            )}

            {/* 떠 있는 카드 */}
            <div className={`pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3 ${drawer ? "pl-[352px]" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                {!drawer ? <ITSCard c={c} onDetail={() => setDrawer("its")} /> : <span />}
                <div className="flex flex-col items-center gap-2">
                  <SignalStrip c={c} />
                  {c.errors.length > 0 ? <ErrorBar c={c} /> : c.lastChange && <LiveToast kind={c.lastChange.kind} running={c.state === "running"} />}
                </div>
                <SignalOpsCard c={c} />
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="flex items-end gap-2">
                  <StatusPill c={c} />
                  <div className="pointer-events-auto relative">
                    <Button onClick={() => setViewMenu(!viewMenu)} className="whitespace-nowrap bg-zinc-950/80 py-1.5" aria-expanded={viewMenu}>
                      👁 보기·시점 ▾
                    </Button>
                    {viewMenu && (
                      <Glass className="absolute bottom-9 left-0 w-56">
                        <div className="mb-1 text-[11px] font-semibold text-zinc-300">화면에 표시</div>
                        {VIEW_TOGGLES.map(([k, l]) => (
                          <label key={k} className="flex cursor-pointer items-center gap-1.5 py-0.5 text-[11px] text-zinc-200">
                            <input type="checkbox" checked={view[k]} onChange={(e) => setView({ ...view, [k]: e.target.checked })} className="accent-sky-500" />
                            {l}
                          </label>
                        ))}
                        <div className="mb-1 mt-2 text-[11px] font-semibold text-zinc-300">카메라 시점</div>
                        <div className="grid grid-cols-3 gap-1">
                          {CAMERAS.map(([k, l]) => (
                            <button key={k} onClick={() => camera.current?.preset(k)} className="rounded bg-white/5 py-1 text-[11px] text-zinc-200 hover:bg-white/10">
                              {l}
                            </button>
                          ))}
                        </div>
                        <p className="mt-2 text-[10px] leading-snug text-zinc-500">드래그: 회전 · 오른쪽 드래그: 이동 · 휠: 확대</p>
                      </Glass>
                    )}
                  </div>
                </div>
                {selection && <SelectionInfo c={c} selection={selection} onClose={() => setSelection(null)} />}
              </div>
            </div>
          </main>

          {/* 하단 분석 */}
          <section className="grid h-[248px] shrink-0 grid-cols-[1fr_1.5fr_1fr_1fr] gap-2 border-t border-zinc-800 bg-[#0c0d10] p-2" aria-label="분석">
            <MiniMap c={c} />
            <VolumePanel c={c} />
            <GradePanel c={c} onDetail={() => setModal("kpi")} />
            <AlertsPanel c={c} />
          </section>
        </div>
      </div>

      {modal === "compare" && (
        <Modal title="ITS 적용 전후 효과 비교" onClose={() => setModal(null)} wide>
          <div className="h-[70vh] overflow-y-auto">
            <ComparePanel c={c} onSave={saveComparison} saved={project.comparisons} />
          </div>
        </Modal>
      )}
      {modal === "kpi" && (
        <Modal title="전체 지표와 계산 방법" onClose={() => setModal(null)} wide>
          <KpiTable c={c} />
        </Modal>
      )}
      {modal === "help" && (
        <Modal title="사용 방법" onClose={() => setModal(null)}>
          <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
            <li>▶ 시작을 누르면 기본 데모(출근시간 교차로)가 바로 실행돼요.</li>
            <li>왼쪽 위 카드에서 ITS 시스템을 켜고 끄면 실행 중에도 바로 반영돼요. AI 횡단보도를 켜면 교통섬에 전광판·카메라가 설치돼요.</li>
            <li>왼쪽 메뉴에서 교통량(평상시·출근·퇴근)과 신호 시간을 바꾸면 화면에 바로 반영돼요. 도로 모양을 바꾸면 교차로를 새로 만들어요.</li>
            <li>3D 화면은 드래그로 회전, 오른쪽 드래그로 이동, 휠로 확대해요. 차·보행자·신호등을 클릭하면 상태가 보여요.</li>
            <li>&apos;효과 비교&apos;에서 같은 교통 상황으로 ITS를 켰을 때와 껐을 때를 비교할 수 있어요.</li>
          </ol>
          <div className="mt-3 rounded border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] leading-relaxed text-amber-300">
            모든 결과는 가상 시뮬레이션 결과예요. 위험 점수는 실제 사고 확률이 아니며, AI 횡단보도는 실제 영상 AI가 아닌 규칙 기반 가상 감지입니다.
          </div>
        </Modal>
      )}
    </div>
  );
}

function LiveToast({ kind, running }: { kind: "live" | "rebuild"; running: boolean }) {
  return (
    <Glass className="border-emerald-700/60">
      <div className="flex items-center gap-2 text-[12px] text-emerald-200" role="status">
        <span aria-hidden>✓</span>
        {kind === "live"
          ? running
            ? "바뀐 설정이 지금 화면에 바로 반영됐어요"
            : "설정이 반영됐어요. ▶ 시작을 누르면 바뀐 조건으로 움직여요"
          : "도로 모양이 바뀌어 교차로를 새로 만들었어요"}
      </div>
    </Glass>
  );
}

/** 잘못된 값이 있으면 반영하지 않고 안내 (고치는 즉시 반영됨) */
function ErrorBar({ c }: { c: SimController }) {
  return (
    <Glass className="max-w-[460px] border-red-700/60">
      <div role="alert">
        <div className="mb-1 text-[12px] font-semibold text-red-300">설정을 확인해 주세요 · 고치면 바로 반영돼요</div>
        <ul className="text-[11px] text-red-300">
          {c.errors.slice(0, 3).map((e, i) => (
            <li key={i}>• {e.message}</li>
          ))}
        </ul>
        <Button onClick={() => c.setDraft(c.applied)} className="mt-1.5 whitespace-nowrap">
          마지막으로 반영된 값으로 되돌리기
        </Button>
      </div>
    </Glass>
  );
}

function KpiTable({ c }: { c: SimController }) {
  useController(c);
  const k = c.sim.kpi();
  const groups = [
    ["traffic", "차량 흐름"],
    ["ped", "보행자"],
    ["safety", "안전 (가상)"],
    ["its", "ITS 작동"],
  ] as const;
  return (
    <div className="max-h-[70vh] overflow-y-auto">
      <p className="mb-2 text-[11px] text-zinc-400">
        {c.sim.t < c.applied.run.warmup ? `아직 준비 시간이라 집계 전이에요 (${fmt(c.applied.run.warmup - c.sim.t, 0)}초 남음).` : `시작 후 준비 시간 ${c.applied.run.warmup}초를 뺀 ${fmt(k.measuredTime, 0)}초 동안의 결과예요.`} · 계산 버전 {KPI_VERSION}
      </p>
      {c.sim.liveChanges.length > 0 && (
        <p className="mb-2 rounded border border-amber-900/60 bg-amber-950/30 px-2 py-1 text-[11px] text-amber-300">
          실행 도중 설정을 {c.sim.liveChanges.length}번 바꿨어요 (마지막 {fmtTime(c.sim.liveChanges[c.sim.liveChanges.length - 1])}). 아래 결과에는 바뀌기 전·후가 섞여 있어요. 정확히 비교하려면 &apos;효과 비교&apos;를 쓰세요.
        </p>
      )}
      {groups.map(([g, title]) => (
        <table key={g} className="mb-3 w-full text-[11px]">
          <caption className="mb-1 text-left text-xs font-semibold text-zinc-200">{title}</caption>
          <tbody>
            {KPI_DEFS.filter((d) => d.group === g).map((d) => (
              <tr key={d.key} className="border-t border-zinc-800">
                <td className="w-56 py-1 text-zinc-200">
                  {d.label} <span className="text-[10px] text-zinc-500">({d.term})</span>
                </td>
                <td className="w-28 whitespace-nowrap text-right tabular-nums text-zinc-50">
                  {fmt(k[d.key] as number, d.digits)} <span className="text-zinc-500">{d.unit}</span>
                </td>
                <td className="pl-4 text-zinc-400">{d.formula}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      <p className="text-[11px] text-zinc-500">
        위험 점수 가중치:{" "}
        {Object.entries(RISK_WEIGHTS)
          .map(([kk, w]) => `${RISK_LABEL[kk] ?? kk} ×${w}`)
          .join(" · ")}
      </p>
    </div>
  );
}

function ProjectDrawer({
  project,
  setProject,
  onSave,
  onSaveScenario,
  onOpen,
  onLoadScenario,
  c,
}: {
  project: Project;
  setProject: (p: Project) => void;
  onSave: () => void;
  onSaveScenario: () => void;
  onOpen: (p: Project) => void;
  onLoadScenario: (cfg: Project["current"]) => void;
  c: SimController;
}) {
  const [list, setList] = useState(listProjects);
  return (
    <div className="flex flex-col gap-3 p-3">
      <label className="flex flex-col gap-1 text-[11px] text-zinc-400">
        프로젝트 이름
        <input value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="primary"
          onClick={() => {
            onSave();
            setList(listProjects());
          }}
        >
          프로젝트 저장
        </Button>
        <Button onClick={onSaveScenario}>시나리오로 저장</Button>
        <Button onClick={() => downloadJSON(`${project.name}.json`, { ...project, current: c.draft, exportedAt: new Date().toISOString(), engineVersion: ENGINE_VERSION })}>파일로 내보내기</Button>
        <Button onClick={() => onOpen(newProject("새 프로젝트", defaultScenario()))}>새 프로젝트</Button>
      </div>
      <p className="text-[11px] text-zinc-500">이 브라우저에만 저장돼요. 다른 기기에서는 보이지 않아요.</p>

      {project.scenarios.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-zinc-300">저장한 시나리오</h3>
          <ul className="flex flex-col gap-1">
            {project.scenarios.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 rounded border border-zinc-800 px-2 py-1.5">
                <div className="min-w-0 text-[11px] text-zinc-300">
                  <div className="truncate">{s.name}</div>
                  <div className="text-[10px] text-zinc-500">{new Date(s.createdAt).toLocaleString("ko-KR")}</div>
                </div>
                <Button onClick={() => onLoadScenario(s.config)}>불러오기</Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="mb-1 text-xs font-semibold text-zinc-300">저장된 프로젝트</h3>
        <ul className="flex flex-col gap-1">
          {list.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded border border-zinc-800 px-2 py-1.5">
              <div className="min-w-0">
                <div className="truncate text-xs text-zinc-100">
                  {p.name} {p.id === project.id && <Badge tone="sky">현재</Badge>}
                </div>
                <div className="text-[10px] text-zinc-500">
                  시나리오 {p.scenarios.length} · 비교 {p.comparisons.length}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button onClick={() => onOpen(p)}>열기</Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (!window.confirm(`'${p.name}' 프로젝트를 삭제할까요? 되돌릴 수 없어요.`)) return;
                    deleteProject(p.id);
                    setList(listProjects());
                  }}
                >
                  삭제
                </Button>
              </div>
            </li>
          ))}
          {!list.length && <li className="text-[11px] text-zinc-500">아직 저장된 프로젝트가 없어요.</li>}
        </ul>
      </div>
    </div>
  );
}

function SelectionInfo({ c, selection, onClose }: { c: SimController; selection: NonNullable<Selection>; onClose: () => void }) {
  const sim = c.sim;
  let rows: [string, string][] = [];
  let title = "";
  if (selection.kind === "vehicle") {
    const v = sim.vehicles.find((x) => x.id === selection.id);
    if (!v) rows = [["상태", "교차로를 빠져나갔어요"]];
    else {
      title = `${VEHICLE_LABEL[v.type]} #${v.id}`;
      rows = [
        ["가는 길", `${DIR_LABEL[v.path.from]}쪽 → ${DIR_LABEL[v.path.to]}쪽 ${TURN_LABEL[v.path.turn]}${v.path.channelized ? " (교통섬)" : ""}`],
        ["속도", `${fmt(v.v * 3.6)} km/h`],
        ["멈춰 있던 시간", `${fmt(v.waitTime)} 초`],
        ["운전 습관", v.aggressive ? "과속하는 편" : "보통"],
        ["AI 경고", v.warned ? (v.complied ? "받고 속도 줄임" : "받았지만 무시") : "-"],
      ];
    }
  } else if (selection.kind === "ped") {
    const p = sim.peds.find((x) => x.id === selection.id);
    if (!p) rows = [["상태", "다 건넜어요"]];
    else {
      title = `보행자 #${p.id}`;
      rows = [
        ["횡단보도", `${DIR_LABEL[p.crosswalk.arm]}쪽 ${p.crosswalk.kind === "slip" ? "교통섬" : "신호"} 횡단보도`],
        ["상태", p.state === "waiting" ? "기다리는 중" : p.stranded ? "건너는 중 (빨간불로 바뀜)" : "건너는 중"],
        ["걷는 속도", `${fmt(p.speed, 2)} m/s${p.slow ? " (천천히 걷는 분)" : ""}`],
        ["진행", `${fmt(p.t * 100, 0)}%`],
        ["기다린 시간", `${fmt((p.state === "waiting" ? sim.t : p.startT) - p.arriveT)} 초`],
      ];
    }
  } else {
    const s = sim.headSignal(selection.dir);
    const info = sim.signalInfo();
    const L = (x: string) => (x === "G" ? "초록불" : x === "Y" ? "노란불" : "빨간불");
    title = `${DIR_LABEL[selection.dir]}쪽 신호등`;
    rows = [
      ["직진", L(s.T)],
      ["좌회전", L(s.L)],
      ["남은 시간", `${fmt(info.remain, 0)} 초`],
      ["줄 선 차량", `${sim.queueByDir[selection.dir]} 대`],
    ];
  }
  return (
    <Glass
      title={title || "선택한 것"}
      className="w-64"
      right={
        <button onClick={onClose} aria-label="닫기" className="text-zinc-400 hover:text-zinc-100">
          ✕
        </button>
      }
    >
      <dl className="grid grid-cols-[84px_1fr] gap-y-0.5 text-[11px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-zinc-400">{k}</dt>
            <dd className="text-zinc-100">{v}</dd>
          </div>
        ))}
      </dl>
    </Glass>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] overflow-hidden rounded-xl border border-zinc-700 bg-[#121317] p-4 shadow-2xl ${wide ? "w-[min(1500px,95vw)]" : "w-[560px]"}`} onClick={(e) => e.stopPropagation()}>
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
