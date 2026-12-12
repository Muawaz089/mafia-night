import React, { useEffect, useRef, useState } from "react";
import { playDeathCue } from "../audio/narrator.js";

const TITLE = "YOU ARE DEAD";

export default function DeathScreen({ onDone }) {
  const [leaving, setLeaving] = useState(false);
  const announcedRef = useRef(false);

  useEffect(() => {
    if (announcedRef.current) return;
    announcedRef.current = true;
    void playDeathCue();
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    const holdMs = reduced ? 2000 : 3000;
    const fadeMs = reduced ? 300 : 900;
    const leaveTimer = setTimeout(() => setLeaving(true), holdMs);
    const doneTimer = setTimeout(onDone, holdMs + fadeMs);
    return () => {
      clearTimeout(leaveTimer);
      clearTimeout(doneTimer);
    };
  }, [onDone]);

  return (
    <div
      className={`death-screen${leaving ? " death-screen-leaving" : ""}`}
      role="alert"
      aria-live="assertive"
    >
      <span className="sr-only">You are dead. You have been eliminated.</span>
      <div className="death-splatter" aria-hidden="true" />
      <div className="death-title" aria-hidden="true">
        {TITLE.split("").map((letter, index) => (
          <span
            key={index}
            className={letter === " " ? "death-letter death-letter-gap" : "death-letter"}
            style={{ "--letter": index }}
          >
            {letter === " " ? "\u00A0" : letter}
          </span>
        ))}
      </div>
      <p className="death-caption" aria-hidden="true">
        You have been eliminated
      </p>
    </div>
  );
}
