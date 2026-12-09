"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cloneConfig, defaultScenario, WEATHER } from "@/sim/config";
import { DIR_LABEL, DIRS, ENGINE_VERSION, TURN_LABEL, VEHICLE_LABEL, type Turn, type Weather } from "@/sim/types";
import { AlertsPanel, GradePanel, MiniMap, VolumePanel } from "./BottomPanels";
import { AnalysisPage } from "./AnalysisPage";
import { Icon, type IconName } from "./icons";
import { SimController, SPEEDS, useController } from "./controller";
import { Glass, ITSCard, SignalOpsCard, SignalStrip, StatusPill } from "./Overlays";
import Scene3D, { HUD_COLOR, type CameraApi, type HudTarget, type Selection, type ViewOptions } from "./Scene3D";
import { ITSSettings, RoadSettings, RunSettings, SignalSettings, TrafficSettings } from "./SettingsPanel";
import { deleteProject, downloadJSON, listProjects, newProject, saveProject, snapshotScenario, type Project } from "./storage";
import { Badge, Button, fmt, fmtTime, HelpTip, Term } from "./ui";

const LAST_KEY = "its-sim.lastProject";

type DrawerId = "road" | "traffic" | "signal" | "its" | "run" | "project";
type ModalId = "help" | null;
type PageId = "live" | "analysis";
type NavId = DrawerId;

const NAV: { id: NavId; icon: IconName; label: string; title: string; errPrefix?: string }[] = [
  { id: "road", icon: "road", label: "도로", title: "도로 모양 설정", errPrefix: "intersection" },
  { id: "traffic", icon: "car", label: "교통량", title: "차량·보행자 수", errPrefix: "demand" },
  { id: "signal", icon: "signal", label: "신호", title: "신호 시간 설정", errPrefix: "signal" },
  { id: "its", icon: "its", label: "시스템", title: "시스템 세부 설정", errPrefix: "its" },

  { id: "run", icon: "clock", label: "실행 조건", title: "실행 조건", errPrefix: "run" },
  { id: "project", icon: "save", label: "저장", title: "저장·불러오기" },
];

const VIEW_TOGGLES = [
  ["showQueue", "대기행렬 구간"],
  ["showRisk", "위험 상황"],
  ["showZones", "시스템 검지 영역"],
  ["showPaths", "차량 주행 경로"],
  ["aiHud", "AI 인식 박스"],
  ["shadows", "그림자 (저사양 시 해제)"],
  ["realistic", "후처리 효과 (저사양 시 해제)"],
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
  const [page, setPage] = useState<PageId>("live");
  const [selection, setSelection] = useState<Selection>(null);
  const [view, setView] = useState<ViewOptions>({ showPaths: false, showZones: true, showQueue: true, showRisk: true, shadows: true, realistic: true, aiHud: true, hudTypes: { car: true, bus: true, truck: true, ped: true }, night: false, focusDir: null, focusTurn: null });
  const [quick, setQuick] = useState<QuickId | null>(null);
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
    setPage("live");
    setDrawer(drawer === id ? null : id);
  };
  const drawerDef = NAV.find((n) => n.id === drawer);

  return (
    <div className="flex h-screen min-h-[760px] min-w-[1280px] flex-col bg-[#0c0d10] text-zinc-100">
      {/* 상단 바 */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800 bg-[#121317] px-3">
        <span className="whitespace-nowrap text-sm font-bold tracking-tight">AI 스마트교차로 시뮬레이터</span>
        <Badge tone="amber">가상 시뮬레이션</Badge>
        <span className="max-w-40 truncate text-xs text-zinc-400">{project.name}</span>
        <div className="flex overflow-hidden rounded-md border border-zinc-700" role="tablist" aria-label="화면">
          {(
            [
              ["live", "실시간 현황"],
              ["analysis", "통계·분석"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={page === id}
              onClick={() => {
                setPage(id);
                setDrawer(null);
              }}
              className={`whitespace-nowrap px-3 py-1 text-[12px] ${page === id ? "bg-sky-700 text-white" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mx-auto flex items-center gap-2">
          {running ? (
            <Button onClick={() => c.pause()} variant="primary" className="w-24 whitespace-nowrap py-1.5">
              <Icon name="pause" size={14} className="mr-1 inline -mt-0.5" />일시정지
            </Button>
          ) : (
            <Button onClick={() => c.start()} variant="primary" className="w-24 whitespace-nowrap py-1.5" disabled={c.errors.length > 0} title={c.errors.length ? "설정 오류 수정 필요" : undefined}>
              <Icon name="play" size={14} className="mr-1 inline -mt-0.5" />{c.state === "paused" ? "계속" : c.state === "finished" ? "다시 시작" : "시작"}
            </Button>
          )}
          <Button onClick={() => c.reset()} className="whitespace-nowrap py-1.5">
            <Icon name="reset" size={14} className="mr-1 inline -mt-0.5" />처음부터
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
          {unsaved ? "미저장 변경" : saveMsg?.text}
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
            const active = page === "live" && drawer === n.id;
            const hasErr = !!n.errPrefix && c.errors.some((e) => e.field.startsWith(n.errPrefix!));
            return (
              <button
                key={n.id}
                onClick={() => navClick(n.id)}
                aria-pressed={active}
                title={n.title}
                className={`relative flex w-14 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${active ? "bg-sky-900/60 text-sky-200" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"}`}
              >
                <Icon name={n.icon} />
                {n.label}
                {hasErr && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500" aria-label="오류 있음" />}
              </button>
            );
          })}
        </nav>

        {page === "analysis" ? (
          <div className="min-w-0 flex-1">
            <AnalysisPage c={c} />
          </div>
        ) : (
        <div className="flex min-w-0 flex-1 flex-col">
          {/* 간편 조정 패널은 3D 화면 영역만 줄이고 하단 대시보드는 전체 폭 유지 */}
          <div className="flex min-h-0 flex-1">
        <QuickPanel
          open={quick}
          setOpen={setQuick}
          c={c}
          view={view}
          setView={setView}
          onItsDetail={() => setDrawer("its")}
          onCamera={(k) => camera.current?.preset(k)}
          counts={{ car: sim.vehicles.filter((v) => v.type === "car").length, bus: sim.vehicles.filter((v) => v.type === "bus").length, truck: sim.vehicles.filter((v) => v.type === "truck").length, ped: sim.peds.length }}
        />
          <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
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
                      기본 설정으로 초기화
                    </Button>
                  </div>
                )}
              </aside>
            )}

            {/* 떠 있는 카드 */}
            <div className={`pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3 ${drawer ? "pl-[352px]" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <span />
                <div className="flex flex-col items-center gap-2">
                  <SignalStrip c={c} />
                  {c.errors.length > 0 ? <ErrorBar c={c} /> : c.lastChange && <LiveToast kind={c.lastChange.kind} running={c.state === "running"} />}
                </div>
                <SignalOpsCard c={c} />
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="flex items-end gap-2">
                  <StatusPill c={c} />
                </div>
                {selection && <SelectionInfo c={c} selection={selection} onClose={() => setSelection(null)} />}
              </div>
            </div>
          </main>
          </div>

          {/* 하단 분석 */}
          <section className="grid h-[248px] shrink-0 grid-cols-[1fr_1.5fr_1fr_1fr] gap-2 border-t border-zinc-800 bg-[#0c0d10] p-2" aria-label="분석">
            <MiniMap c={c} />
            <VolumePanel c={c} />
            <GradePanel c={c} onDetail={() => setPage("analysis")} />
            <AlertsPanel c={c} />
          </section>
        </div>
        )}
      </div>

      {modal === "help" && (
        <Modal title="사용 방법" onClose={() => setModal(null)}>
          <ul className="flex list-disc flex-col gap-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
            <li>▶ 시작: 기본 시나리오(출근 시간대) 실행</li>
            <li>간편 조정 (좌측 접이식 탭): 주·야간, 시스템 켜기/끄기, 차로 강조, 보기·시점. 탭 클릭 시 패널 펼침</li>
            <li>좌측 메뉴: 도로 구조·교통량·신호시간 설정 (도로 구조 변경 시 교차로 재생성)</li>
            <li>3D 화면: 드래그 회전 · 우클릭 드래그 이동 · 휠 확대 · 차량/보행자/신호등 클릭 시 상세 정보</li>
            <li>차로 강조: 진입 방향·회전 방향 선택 시 해당 차량만 표시, 나머지 반투명</li>
            <li>통계·분석 탭: 상세 결과, 분석 자료별 엑셀 다운로드</li>
            <li>용어 옆 ? 아이콘: 마우스를 올리면 설명 표시</li>
          </ul>
          <div className="mt-3 rounded border border-amber-900/60 bg-amber-950/30 p-2 text-[11px] leading-relaxed text-amber-300">
            모든 결과는 가상 시뮬레이션 결과. 가상 위험도는 실제 사고 확률 아님. AI 횡단보도는 규칙 기반 가상 검지.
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
        {kind === "live" ? (running ? "설정 반영됨" : "설정 반영됨 · ▶ 시작 시 적용") : "도로 구조 변경 · 교차로 재생성"}
      </div>
    </Glass>
  );
}

/** 잘못된 값이 있으면 반영하지 않고 안내 (고치는 즉시 반영됨) */
function ErrorBar({ c }: { c: SimController }) {
  return (
    <Glass className="max-w-[460px] border-red-700/60">
      <div role="alert">
        <div className="mb-1 text-[12px] font-semibold text-red-300">설정 오류 · 수정 시 즉시 반영</div>
        <ul className="text-[11px] text-red-300">
          {c.errors.slice(0, 3).map((e, i) => (
            <li key={i}>• {e.message}</li>
          ))}
        </ul>
        <Button onClick={() => c.setDraft(c.applied)} className="mt-1.5 whitespace-nowrap">
          마지막 반영값으로 복원
        </Button>
      </div>
    </Glass>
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
      <p className="text-[11px] text-zinc-500">현재 브라우저에만 저장 (다른 기기와 공유 안 됨)</p>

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
                  시나리오 {p.scenarios.length}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button onClick={() => onOpen(p)}>열기</Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (!window.confirm(`'${p.name}' 프로젝트 삭제 (복구 불가)`)) return;
                    deleteProject(p.id);
                    setList(listProjects());
                  }}
                >
                  삭제
                </Button>
              </div>
            </li>
          ))}
          {!list.length && <li className="text-[11px] text-zinc-500">저장된 프로젝트 없음</li>}
        </ul>
      </div>
    </div>
  );
}

function SelectionInfo({ c, selection, onClose }: { c: SimController; selection: NonNullable<Selection>; onClose: () => void }) {
  const sim = c.sim;
  let rows: [string, string, string?][] = [];
  let title = "";
  if (selection.kind === "vehicle") {
    const v = sim.vehicles.find((x) => x.id === selection.id);
    if (!v) rows = [["상태", "교차로 통과 완료"]];
    else {
      title = `${VEHICLE_LABEL[v.type]} #${v.id}`;
      rows = [
        ["이동 경로", `${DIR_LABEL[v.path.from]}쪽 → ${DIR_LABEL[v.path.to]}쪽 ${TURN_LABEL[v.path.turn]}${v.path.channelized ? " (도류화)" : ""}`],
        ["속도", `${fmt(v.v * 3.6)} km/h`],
        ["정지지체", `${fmt(v.waitTime)} 초`, "이 차량이 5km/h 이하로 정지해 있던 누적 시간"],
        ["운전 성향", v.aggressive ? "공격적" : "보통", "공격적 운전자: 도류화 차로 과속, 보행자 양보 안 함"],
        ["AI 경고", v.warned ? (v.complied ? "수신 · 감속" : "수신 · 무시") : "-"],
      ];
    }
  } else if (selection.kind === "ped") {
    const p = sim.peds.find((x) => x.id === selection.id);
    if (!p) rows = [["상태", "횡단 완료"]];
    else {
      title = `보행자 #${p.id}`;
      rows = [
        ["횡단보도", `${DIR_LABEL[p.crosswalk.arm]}쪽 ${p.crosswalk.kind === "slip" ? "도류화(비신호)" : "신호"} 횡단보도`],
        ["상태", p.state === "waiting" ? "대기" : p.stranded ? "횡단 중 (잔류)" : "횡단 중", p.stranded ? "보행신호가 적색으로 바뀐 뒤에도 횡단보도 위에 남아 있음" : undefined],
        ["보행속도", `${fmt(p.speed, 2)} m/s${p.slow ? " (교통약자)" : ""}`],
        ["횡단 진행률", `${fmt(p.t * 100, 0)}%`],
        ["보행 대기시간", `${fmt((p.state === "waiting" ? sim.t : p.startT) - p.arriveT)} 초`],
      ];
    }
  } else {
    const s = sim.headSignal(selection.dir);
    const info = sim.signalInfo();
    const L = (x: string) => (x === "G" ? "녹색" : x === "Y" ? "황색" : "적색");
    title = `${DIR_LABEL[selection.dir]}쪽 신호등`;
    rows = [
      ["직진", L(s.T)],
      ["좌회전", L(s.L)],
      ["잔여 시간", `${fmt(info.remain, 0)} 초`],
      ["대기행렬", `${sim.queueByDir[selection.dir]} 대`],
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
        {rows.map(([k, v, tip]) => (
          <div key={k} className="contents">
            <dt className="text-zinc-400">
              <Term tip={tip}>{k}</Term>
            </dt>
            <dd className="text-zinc-100">{v}</dd>
          </div>
        ))}
      </dl>
    </Glass>
  );
}

const HUD_TARGETS: { id: HudTarget; label: string }[] = [
  { id: "car", label: "승용차" },
  { id: "bus", label: "버스" },
  { id: "truck", label: "화물차" },
  { id: "ped", label: "보행자" },
];

/** AI 감지 박스 대상 선택: 선택한 차종(보행자 포함)에만 박스 표시. 대상별 박스 색 구분 */
function HudTypeFilter({ view, setView, counts }: { view: ViewOptions; setView: (v: ViewOptions) => void; counts: Record<HudTarget, number> }) {
  const off = !view.aiHud;
  return (
    <fieldset className={`mt-2 ${off ? "opacity-50" : ""}`} disabled={off}>
      <legend className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-zinc-300">
        AI 감지 박스 대상
        <HelpTip text="선택한 차종·보행자에만 감지 박스 표시. 박스 색으로 대상 구분 (AI 인식 박스 켜짐 상태에서 적용)" />
      </legend>
      <div className="grid grid-cols-2 gap-1">
        {HUD_TARGETS.map((t) => (
          <label key={t.id} className={`flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-[11px] ${view.hudTypes[t.id] ? "bg-white/10 text-zinc-100" : "bg-white/[0.03] text-zinc-500"}`}>
            <input type="checkbox" checked={view.hudTypes[t.id]} onChange={(e) => setView({ ...view, hudTypes: { ...view.hudTypes, [t.id]: e.target.checked } })} className="accent-sky-500" />
            <span className="inline-block h-2.5 w-2.5 rounded-sm border-2" style={{ borderColor: HUD_COLOR[t.id] }} aria-hidden />
            {t.label}
            <span className="ml-auto tabular-nums text-zinc-500">{counts[t.id]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type QuickId = "daynight" | "weather" | "its" | "focus" | "view";
const QUICK: { id: QuickId; icon: React.ReactNode; label: string }[] = [
  { id: "daynight", icon: <span className="text-base leading-none">☀</span>, label: "주·야간" },
  { id: "weather", icon: <span className="text-base leading-none">☂</span>, label: "날씨" },
  { id: "its", icon: <Icon name="its" size={18} />, label: "시스템" },
  { id: "focus", icon: <span className="text-base leading-none">◎</span>, label: "차로 강조" },
  { id: "view", icon: <Icon name="eye" size={18} />, label: "보기·시점" },
];

/** 간편 조정: 좌측에 접힌 탭 → 클릭 시 오른쪽으로 패널이 펼쳐짐 (3D 화면은 그만큼 줄어듦) */
function QuickPanel({
  open,
  setOpen,
  c,
  view,
  setView,
  onItsDetail,
  onCamera,
  counts,
}: {
  open: QuickId | null;
  setOpen: (q: QuickId | null) => void;
  c: SimController;
  view: ViewOptions;
  setView: (v: ViewOptions) => void;
  onItsDetail: () => void;
  onCamera: (k: (typeof CAMERAS)[number][0]) => void;
  counts: Record<HudTarget, number>;
}) {
  const itsOn = (["pedExtension", "smart", "aiCrosswalk"] as const).filter((k) => c.draft.its[k].enabled).length;
  const focusOn = view.focusDir !== null || view.focusTurn !== null;
  const badge: Record<QuickId, React.ReactNode> = {
    daynight: <span className={`text-[9px] ${view.night ? "text-indigo-300" : "text-amber-300"}`}>{view.night ? "야간" : "주간"}</span>,
    weather: <span className="text-[9px] text-sky-300">{WEATHER[c.draft.weather ?? "clear"].label}</span>,
    its: <span className="text-[9px] text-sky-300">{itsOn}/3</span>,
    focus: focusOn ? <span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> : null,
    view: null,
  };
  return (
    <div className="flex shrink-0 border-r border-zinc-800 bg-[#0f1013]">
      {/* 접힌 탭 */}
      <div className="flex w-[52px] flex-col items-center gap-1 py-2" role="tablist" aria-label="간편 조정" aria-orientation="vertical">
        <button onClick={() => setOpen(open ? null : "daynight")} className="mb-1 w-11 rounded py-0.5 text-base leading-none text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100" aria-label={open ? "간편 조정 접기" : "간편 조정 펼치기"} title={open ? "접기" : "펼치기"}>
          {open ? "«" : "»"}
        </button>
        {QUICK.map((q) => (
          <button
            key={q.id}
            role="tab"
            aria-selected={open === q.id}
            onClick={() => setOpen(open === q.id ? null : q.id)}
            className={`flex w-11 flex-col items-center gap-0.5 rounded-md py-1.5 text-[9.5px] leading-tight ${open === q.id ? "bg-sky-900/60 text-sky-200" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"}`}
          >
            {q.icon}
            <span className="whitespace-nowrap">{q.label}</span>
            {badge[q.id]}
          </button>
        ))}
      </div>
      {/* 펼친 패널 */}
      <div className={`overflow-hidden transition-[width] duration-200 ${open ? "w-[300px]" : "w-0"}`} aria-hidden={!open}>
        {open && (
          <div className="flex h-full w-[300px] flex-col border-l border-zinc-800">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
              <h2 className="text-sm font-semibold">{QUICK.find((q) => q.id === open)?.label}</h2>
              <button onClick={() => setOpen(null)} aria-label="간편 조정 접기" className="text-zinc-400 hover:text-zinc-100">
                «
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 text-[11px]">
              {open === "daynight" && (
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="주간·야간">
                  {(
                    [
                      [false, "☀ 주간"],
                      [true, "☾ 야간"],
                    ] as const
                  ).map(([n, label]) => (
                    <button key={label} aria-pressed={view.night === n} onClick={() => setView({ ...view, night: n })} className={`rounded-md py-3 text-[12px] font-medium ${view.night === n ? (n ? "bg-indigo-700 text-white" : "bg-amber-600 text-white") : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {open === "weather" && <WeatherControl c={c} />}
              {open === "its" && <ITSCard c={c} onDetail={onItsDetail} className="w-full !bg-transparent !p-0 !shadow-none !border-0" />}
              {open === "focus" && <FocusControl view={view} setView={setView} />}
              {open === "view" && (
                <>
                  <div className="mb-1 font-semibold text-zinc-300">표시 항목</div>
                  {VIEW_TOGGLES.map(([k, l]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-1.5 py-0.5 text-zinc-200">
                      <input type="checkbox" checked={view[k]} onChange={(e) => setView({ ...view, [k]: e.target.checked })} className="accent-sky-500" />
                      {l}
                    </label>
                  ))}
                  <HudTypeFilter view={view} setView={setView} counts={counts} />
                  <div className="mb-1 mt-3 font-semibold text-zinc-300">카메라 시점</div>
                  <div className="grid grid-cols-3 gap-1">
                    {CAMERAS.map(([k, l]) => (
                      <button key={k} onClick={() => onCamera(k)} className="rounded bg-white/5 py-1 text-zinc-200 hover:bg-white/10">
                        {l}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[10px] leading-snug text-zinc-500">드래그 회전 · 우클릭 드래그 이동 · 휠 확대</p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** 날씨 선택 (주·야간과 독립, 실행 중 즉시 반영) + 적용 계수 */
function WeatherControl({ c }: { c: SimController }) {
  useController(c);
  const cur = c.draft.weather ?? "clear";
  const rows: [string, (w: (typeof WEATHER)[Weather]) => string][] = [
    ["차량 목표속도", (w) => `${Math.round(w.speed * 100)}%`],
    ["가속 성능", (w) => `${Math.round(w.accel * 100)}%`],
    ["감속 성능", (w) => `${Math.round(w.decel * 100)}%`],
    ["안전거리", (w) => (w.gap === 1 ? "기본" : `+${Math.round((w.gap - 1) * 100)}%`)],
    ["보행속도", (w) => (w.ped === 1 ? "기본" : `-${Math.round((1 - w.ped) * 100)}%`)],
    ["가시거리", (w) => w.visibility],
    ["위험도 가중치", (w) => `${w.risk.toFixed(1)}배`],
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="날씨">
        {(Object.keys(WEATHER) as Weather[]).map((w) => (
          <button
            key={w}
            aria-pressed={cur === w}
            onClick={() => c.updateDraft((x) => void (x.weather = w))}
            className={`flex flex-col items-center gap-0.5 rounded-md py-2.5 text-[12px] font-medium ${cur === w ? "bg-sky-700 text-white" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}
          >
            <span className="text-lg leading-none">{WEATHER[w].icon}</span>
            {WEATHER[w].label}
          </button>
        ))}
      </div>
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-zinc-500">
            <th className="py-1 text-left font-normal">적용 항목</th>
            {(Object.keys(WEATHER) as Weather[]).map((w) => (
              <th key={w} className={`text-right font-normal ${cur === w ? "text-sky-300" : ""}`}>
                {WEATHER[w].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(([label, f]) => (
            <tr key={label} className="border-t border-zinc-800/70">
              <td className="py-1 text-zinc-300">{label}</td>
              {(Object.keys(WEATHER) as Weather[]).map((w) => (
                <td key={w} className={`text-right ${cur === w ? "font-semibold text-zinc-50" : "text-zinc-400"}`}>
                  {f(WEATHER[w])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[10px] leading-snug text-zinc-500">시뮬레이션용 기본값 (실제 도로 물리 기준 아님). 주·야간과 함께 선택 가능, 실행 중 즉시 반영.</p>
    </div>
  );
}

/** 차로 강조: 진입 방향·회전 방향을 고르면 해당 차량만 또렷하게, 나머지는 반투명 */
function FocusControl({ view, setView }: { view: ViewOptions; setView: (v: ViewOptions) => void }) {
  const active = view.focusDir !== null || view.focusTurn !== null;
  const turns: (Turn | null)[] = [null, "L", "T", "R"];
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1 font-semibold text-zinc-200">
        진입 방향 · 회전 방향
        <HelpTip text="선택한 진입 방향·회전 방향의 차량만 표시하고 나머지 차량은 반투명 처리" />
      </span>
      <select
        aria-label="강조할 진입 방향"
        value={view.focusDir ?? ""}
        onChange={(e) => setView({ ...view, focusDir: (e.target.value || null) as ViewOptions["focusDir"] })}
        className="w-full rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-100"
      >
        <option value="">전체 방향</option>
        {DIRS.map((d) => (
          <option key={d} value={d}>
            {DIR_LABEL[d]}쪽 진입
          </option>
        ))}
      </select>
      <div className="grid grid-cols-4 overflow-hidden rounded border border-zinc-700" role="group" aria-label="강조할 회전 방향">
        {turns.map((t) => (
          <button key={t ?? "all"} aria-pressed={view.focusTurn === t} onClick={() => setView({ ...view, focusTurn: t })} className={`whitespace-nowrap px-1.5 py-1 ${view.focusTurn === t ? "bg-sky-700 text-white" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
            {t ? TURN_LABEL[t] : "전체"}
          </button>
        ))}
      </div>
      {active && (
        <button onClick={() => setView({ ...view, focusDir: null, focusTurn: null })} className="self-start rounded bg-white/5 px-2 py-1 text-zinc-300 hover:bg-white/10" aria-label="차로 강조 해제">
          ✕ 강조 해제
        </button>
      )}
    </div>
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
