import React from "react";

const COLOR_STYLES = {
  rose: "bg-rose-500/15 text-rose-200 ring-rose-400/30",
  amber: "bg-amber-500/15 text-amber-100 ring-amber-400/30",
  emerald: "bg-emerald-500/15 text-emerald-100 ring-emerald-400/30",
  sky: "bg-sky-500/15 text-sky-100 ring-sky-400/30",
  violet: "bg-violet-500/15 text-violet-100 ring-violet-400/30",
  orange: "bg-orange-500/15 text-orange-100 ring-orange-400/30",
  teal: "bg-teal-500/15 text-teal-100 ring-teal-400/30",
  indigo: "bg-indigo-500/15 text-indigo-100 ring-indigo-400/30",
};

const SIZES = {
  xs: "h-7 w-7 text-sm rounded-lg",
  sm: "h-8 w-8 text-base rounded-lg",
  md: "h-10 w-10 text-lg rounded-xl",
  lg: "h-14 w-14 text-2xl rounded-2xl",
  xl: "h-20 w-20 text-4xl rounded-3xl",
};

export default function Avatar({ player, size = "md", className = "" }) {
  const tone = COLOR_STYLES[player?.color] || "bg-slate-800 text-slate-200 ring-slate-700";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center ring-1 ${tone} ${SIZES[size] || SIZES.md} ${className}`}
    >
      {player?.avatar || "🎭"}
    </span>
  );
}
