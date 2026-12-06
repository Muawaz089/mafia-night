import React from "react";

export function Card({ children, className = "" }) {
  return (
    <div className={`rounded-2xl border border-slate-800 bg-slate-900/80 shadow-xl backdrop-blur ${className}`}>
      {children}
    </div>
  );
}

export function Button({ children, className = "", variant = "primary", ...props }) {
  const base = "inline-flex items-center justify-center rounded-xl px-4 py-3 min-h-[48px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]";
  const variants = {
    primary: "bg-indigo-500 hover:bg-indigo-400 text-white focus-visible:outline-indigo-300",
    secondary: "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 focus-visible:outline-slate-300",
    danger: "bg-rose-600 hover:bg-rose-500 text-white focus-visible:outline-rose-300",
    ghost: "bg-transparent hover:bg-slate-800 text-slate-200 focus-visible:outline-slate-300",
  };
  return (
    <button className={`${base} ${variants[variant] || variants.primary} ${className}`} {...props}>
      {children}
    </button>
  );
}

export const Input = React.forwardRef(function Input({ label, hint, className = "", ...props }, ref) {
  return (
    <label className="block">
      {label && <div className="mb-1.5 text-sm font-medium text-slate-300">{label}</div>}
      <input
        ref={ref}
        className={`w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 min-h-[48px] text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 ${className}`}
        {...props}
      />
      {hint && <div className="mt-1.5 text-xs text-slate-400">{hint}</div>}
    </label>
  );
});

export function Select({ label, children, className = "", ...props }) {
  return (
    <label className="block">
      {label && <div className="mb-1.5 text-sm font-medium text-slate-300">{label}</div>}
      <select
        className={`w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 min-h-[48px] text-slate-100 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 ${className}`}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function Badge({ children, tone = "slate", className = "" }) {
  const tones = {
    slate: "bg-slate-800 text-slate-200 border-slate-700",
    green: "bg-emerald-950 text-emerald-300 border-emerald-800",
    red: "bg-rose-950 text-rose-300 border-rose-800",
    amber: "bg-amber-950 text-amber-300 border-amber-800",
    indigo: "bg-indigo-950 text-indigo-300 border-indigo-800",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${tones[tone] || tones.slate} ${className}`}>
      {children}
    </span>
  );
}

export function Banner({ children, tone = "info", className = "" }) {
  const tones = {
    info: "border-indigo-800 bg-indigo-950/50 text-indigo-200",
    error: "border-rose-800 bg-rose-950/50 text-rose-200",
    warn: "border-amber-800 bg-amber-950/50 text-amber-200",
    ok: "border-emerald-800 bg-emerald-950/50 text-emerald-200",
  };
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${tones[tone] || tones.info} ${className}`} role="status">
      {children}
    </div>
  );
}
