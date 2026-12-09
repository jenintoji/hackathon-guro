"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { GLOSSARY } from "./kpiDefs";

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-b border-zinc-800 px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-wide text-zinc-300">{title}</h3>
        {right}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  error,
  hint,
}: {
  label: ReactNode;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  error?: boolean;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1 text-xs text-zinc-400">
        <label htmlFor={id}>{label}</label>
        {hint && <HelpTip text={hint} />}
      </span>
      <div className="flex items-center gap-1">
        <input
          id={id}
          type="number"
          value={Number.isFinite(value) ? value : ""}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          aria-invalid={error || undefined}
          className={`w-20 rounded border bg-zinc-900 px-2 py-1 text-right text-xs tabular-nums text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
            error ? "border-red-500" : "border-zinc-700"
          }`}
        />
        {unit && <span className="w-9 text-[11px] text-zinc-500">{unit}</span>}
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1 text-xs text-zinc-400">
        <label htmlFor={id}>{label}</label>
        {hint && <HelpTip text={hint} />}
      </span>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          checked ? "bg-sky-600" : "bg-zinc-700"
        }`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
        <span className="sr-only">{checked ? "켜짐" : "꺼짐"}</span>
      </button>
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "default",
  disabled,
  title,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "default" | "primary" | "danger" | "ghost";
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  const styles = {
    default: "bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700",
    primary: "bg-sky-600 hover:bg-sky-500 text-white border border-sky-500",
    danger: "bg-red-700 hover:bg-red-600 text-white border border-red-600",
    ghost: "hover:bg-zinc-800 text-zinc-300",
  }[variant];
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-40 ${styles} ${className}`}
    >
      {children}
    </button>
  );
}

export function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "amber" | "sky" | "red" | "green" }) {
  const t = {
    zinc: "bg-zinc-800 text-zinc-300 border-zinc-700",
    amber: "bg-amber-950 text-amber-300 border-amber-800",
    sky: "bg-sky-950 text-sky-300 border-sky-800",
    red: "bg-red-950 text-red-300 border-red-800",
    green: "bg-emerald-950 text-emerald-300 border-emerald-800",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${t}`}>{children}</span>;
}

export function fmt(v: number, digits = 1) {
  if (!Number.isFinite(v)) return "-";
  return v.toLocaleString("ko-KR", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

/** 접히는 고급 설정 */
export function Advanced({ children, label = "고급 설정" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded border border-zinc-800">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between px-2 py-1.5 text-[11px] text-zinc-400 hover:text-zinc-200">
        {label}
        <span aria-hidden>{open ? "▾" : "▸"}</span>
      </button>
      {open && <div className="flex flex-col gap-2 border-t border-zinc-800 p-2">{children}</div>}
    </div>
  );
}

/** 선택 버튼 묶음 */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T | null; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex overflow-hidden rounded border border-zinc-700" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`flex-1 px-2 py-1.5 text-[11px] ${value === o.id ? "bg-sky-700 text-white" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Help({ children }: { children: ReactNode }) {
  return <p className="text-[11px] leading-relaxed text-zinc-500">{children}</p>;
}
/** 작은 물음표: 마우스를 올리거나 포커스하면 설명 말풍선 (카드 밖으로 잘리지 않게 body에 띄움) */
export function HelpTip({ text, label = "설명" }: { text: ReactNode; label?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const id = useId();
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 110;
    setPos({ x: Math.min(window.innerWidth - 140, Math.max(140, r.left + r.width / 2)), y: below ? r.bottom + 6 : r.top - 6, below });
  };
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-describedby={pos ? id : undefined}
        onPointerEnter={show}
        onPointerLeave={() => setPos(null)}
        onFocus={show}
        onBlur={() => setPos(null)}
        onClick={(e) => e.stopPropagation()}
        className="inline-flex h-3.5 w-3.5 shrink-0 cursor-default items-center justify-center rounded-full border border-zinc-500 text-[9px] font-bold leading-none text-zinc-400 hover:border-sky-400 hover:text-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        ?
      </button>
      {pos &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-[100] w-64 rounded-md border border-zinc-600 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-normal leading-relaxed text-zinc-200 shadow-xl"
            style={{ left: pos.x, top: pos.y, transform: `translate(-50%, ${pos.below ? "0" : "-100%"})` }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  );
}

/** 전문 용어 + 물음표 설명 (용어집에 없으면 글자만) */
export function Term({ children, tip }: { children: string; tip?: string }) {
  const t = tip ?? GLOSSARY[children];
  return (
    <span className="inline-flex items-center gap-1">
      {children}
      {t && <HelpTip text={t} label={`${children} 설명`} />}
    </span>
  );
}
