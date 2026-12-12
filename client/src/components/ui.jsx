import React from "react";

export function Card({ children, className = "" }) {
  return (
    <div className={`game-card rounded-2xl border shadow-xl ${className}`}>
      {children}
    </div>
  );
}

export function Button({
  children,
  className = "",
  variant = "primary",
  size = "md",
  type = "button",
  ...props
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.99]";
  const sizes = {
    xs: "min-h-[36px] px-2.5 py-1 text-xs",
    sm: "min-h-[40px] px-3 py-1.5 text-xs",
    md: "min-h-[48px] px-4 py-3 text-sm",
  };
  const variants = {
    primary: "game-button-primary text-bone focus-visible:outline-brass",
    secondary:
      "border border-line-strong bg-ink-800 text-bone hover:border-line-strong hover:bg-ink-700 focus-visible:outline-brass",
    danger: "bg-mafia text-bone hover:brightness-110 focus-visible:outline-bone",
    dangerGhost:
      "bg-transparent text-mafia hover:bg-mafia-bg/40 focus-visible:outline-mafia",
    ghost:
      "bg-transparent text-bone-dim hover:bg-ink-800 hover:text-bone focus-visible:outline-brass",
  };
  return (
    <button
      type={type}
      className={`${base} ${sizes[size] || sizes.md} ${variants[variant] || variants.primary} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export const Input = React.forwardRef(function Input({ label, hint, className = "", ...props }, ref) {
  return (
    <label className="block">
      {label && <div className="mb-1.5 text-sm font-medium text-bone-dim">{label}</div>}
      <input
        ref={ref}
        className={`w-full min-h-[48px] rounded-xl border border-line-strong bg-ink-950/70 px-4 py-3 text-bone transition-colors placeholder:text-bone-muted/70 hover:border-line-strong focus:border-brass focus:outline-none focus:ring-2 focus:ring-brass/30 ${className}`}
        {...props}
      />
      {hint && <div className="mt-1.5 text-xs text-bone-muted">{hint}</div>}
    </label>
  );
});

export function Select({ label, children, className = "", ...props }) {
  return (
    <label className="block">
      {label && <div className="mb-1.5 text-sm font-medium text-bone-dim">{label}</div>}
      <select
        className={`w-full min-h-[48px] rounded-xl border border-line-strong bg-ink-950/70 px-4 py-3 text-bone transition-colors hover:border-line-strong focus:border-brass focus:outline-none focus:ring-2 focus:ring-brass/30 ${className}`}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function Badge({ children, tone = "slate", className = "" }) {
  const tones = {
    slate: "bg-ink-800 text-bone-dim border-line-strong",
    green: "bg-town-bg text-town border-town/60",
    red: "bg-mafia-bg text-mafia border-mafia/60",
    amber: "bg-brass-bg text-brass-bright border-brass/60",
    indigo: "bg-brass-bg text-brass-bright border-brass/60",
    dead: "bg-dead-bg text-dead border-dead/60",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold leading-none ${tones[tone] || tones.slate} ${className}`}
    >
      {children}
    </span>
  );
}

export function Banner({ children, tone = "info", className = "" }) {
  const tones = {
    info: "border-brass/50 bg-brass-bg/50 text-brass-bright",
    error: "border-mafia/50 bg-mafia-bg/50 text-mafia",
    warn: "border-warn/50 bg-warn-bg/50 text-warn",
    ok: "border-town/50 bg-town-bg/50 text-town",
  };
  return (
    <div
      className={`rounded-xl border px-4 py-3 text-sm ${tones[tone] || tones.info} ${className}`}
      role="status"
    >
      {children}
    </div>
  );
}
