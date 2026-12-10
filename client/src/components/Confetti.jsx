import React, { useMemo } from "react";

const COLORS = ["#d6a84b", "#edc878", "#7fa37a", "#c24a42", "#a08cb8", "#f2eadb"];

export default function Confetti({ active = true, pieces = 70 }) {
  const drops = useMemo(
    () =>
      Array.from({ length: pieces }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 1.8,
        duration: 2.6 + Math.random() * 2.2,
        size: 6 + Math.random() * 8,
        color: COLORS[i % COLORS.length],
        rotate: Math.round(Math.random() * 360),
      })),
    [pieces]
  );

  if (!active) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {drops.map((d) => (
        <span
          key={d.id}
          className="confetti-piece absolute top-0 block"
          style={{
            left: `${d.left}%`,
            width: d.size,
            height: d.size * 1.6,
            backgroundColor: d.color,
            animationDelay: `${d.delay}s`,
            animationDuration: `${d.duration}s`,
            transform: `rotate(${d.rotate}deg)`,
          }}
        />
      ))}
    </div>
  );
}
