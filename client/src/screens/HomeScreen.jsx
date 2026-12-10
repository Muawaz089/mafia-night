import React, { useEffect, useRef, useState } from "react";
import { Button, Card, Input, Select } from "../components/ui.jsx";
import { RulesBody } from "../components/GameRules.jsx";

function initialCodeFromUrl() {
  if (typeof window === "undefined") return "";
  try {
    const raw = new URLSearchParams(window.location.search).get("code") || "";
    return raw.trim().toUpperCase().slice(0, 8);
  } catch {
    return "";
  }
}

export default function HomeScreen({ onCreate, onJoin, busy }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState(() => initialCodeFromUrl());
  const [edition, setEdition] = useState("simple");
  const [mode, setMode] = useState("join");
  const nameRef = useRef(null);

  useEffect(() => {
    if (code && nameRef.current) {
      nameRef.current.focus();
    }
  }, []);

  const nameOk = name.trim().length > 0;
  const codeOk = code.trim().length >= 4;

  return (
    <div className="flex flex-1 items-center justify-center py-4">
      <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
        <Card className="p-6 sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-indigo-300">Social deduction</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight text-white sm:text-5xl">Mafia Night</h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-slate-300">
            Everyone plays. The server runs the game, deals roles, and keeps secrets safe.
            Join from a phone or laptop on the same network.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            <InfoPill label="Players" value="6 to 15" />
            <InfoPill label="Setup" value="Room code" />
            <InfoPill label="Devices" value="Phone / Laptop" />
          </div>
          <div className="mt-8 rounded-2xl border border-slate-800 bg-slate-950/50 p-4 text-sm text-slate-400">
            <div className="font-semibold text-slate-200">How it works</div>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>One person creates a room and shares the code.</li>
              <li>Everyone joins with a name.</li>
              <li>Start the game and follow your private screen.</li>
            </ol>
          </div>
          <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/50 p-4">
            <div className="mb-3 font-semibold text-slate-200">Rules &amp; win conditions</div>
            <RulesBody edition={edition} />
          </div>
        </Card>

        <Card className="p-6 sm:p-8">
          <div className="flex gap-2 rounded-xl bg-slate-950/60 p-1 ring-1 ring-slate-800">
            <TabButton active={mode === "join"} onClick={() => setMode("join")}>Join room</TabButton>
            <TabButton active={mode === "create"} onClick={() => setMode("create")}>Create room</TabButton>
          </div>

          <div className="mt-6 space-y-4">
            <Input
              ref={nameRef}
              label="Your name"
              placeholder="e.g. Alex"
              maxLength={24}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
            />

            {mode === "join" ? (
              <>
                <Input
                  label="Room code"
                  placeholder="ABCD"
                  maxLength={8}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === "Enter" && nameOk && codeOk && !busy) onJoin({ name: name.trim(), code }); }}
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <Button
                  className="w-full"
                  disabled={!nameOk || !codeOk || busy}
                  onClick={() => onJoin({ name: name.trim(), code })}
                >
                  {busy ? "Joining..." : "Join game"}
                </Button>
              </>
            ) : (
              <>
                <Select label="Edition" value={edition} onChange={(e) => setEdition(e.target.value)}>
                  <option value="simple">Simple (Mafia, Doctor, Civilians)</option>
                  <option value="grandma">Grandma (adds Grandma)</option>
                </Select>
                <Button
                  className="w-full"
                  disabled={!nameOk || busy}
                  onClick={() => onCreate({ name: name.trim(), edition })}
                >
                  {busy ? "Creating..." : "Create room"}
                </Button>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function InfoPill({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-sm font-semibold text-slate-200">{value}</div>
    </div>
  );
}

function TabButton({ active, children, ...props }) {
  return (
    <button
      className={`flex-1 rounded-lg px-3 py-2.5 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 ${active ? "bg-indigo-500 text-white" : "text-slate-300 hover:bg-slate-800"}`}
      {...props}
    >
      {children}
    </button>
  );
}
