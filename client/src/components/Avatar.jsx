import React from "react";

const COLOR_STYLES = {
  rose: "bg-mafia/15 text-mafia ring-mafia/30",
  amber: "bg-warn/15 text-warn ring-warn/30",
  emerald: "bg-town/15 text-town ring-town/30",
  sky: "bg-brass/15 text-brass-bright ring-brass/30",
  violet: "bg-dead/15 text-dead ring-dead/30",
  orange: "bg-warn/15 text-warn ring-warn/30",
  teal: "bg-town/15 text-town ring-town/30",
  indigo: "bg-brass/15 text-brass-bright ring-brass/30",
};

const SIZES = {
  xs: "h-7 w-7 text-sm rounded-lg",
  sm: "h-8 w-8 text-base rounded-lg",
  md: "h-10 w-10 text-lg rounded-xl",
  lg: "h-14 w-14 text-2xl rounded-2xl",
  xl: "h-20 w-20 text-4xl rounded-3xl",
};

export default function Avatar({ player, size = "md", className = "" }) {
  const tone = COLOR_STYLES[player?.color] || "bg-ink-800 text-bone ring-line";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center ring-1 ${tone} ${SIZES[size] || SIZES.md} ${className}`}
    >
      {player?.avatar || "🎭"}
    </span>
  );
}
