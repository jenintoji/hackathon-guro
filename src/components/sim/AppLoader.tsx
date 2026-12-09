"use client";

import dynamic from "next/dynamic";

// WebGL·localStorage 를 사용하므로 브라우저에서만 렌더링
const SimulatorApp = dynamic(() => import("./SimulatorApp"), {
  ssr: false,
  loading: () => <div className="flex h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">시뮬레이터 불러오는 중…</div>,
});

export default function AppLoader() {
  return <SimulatorApp />;
}
