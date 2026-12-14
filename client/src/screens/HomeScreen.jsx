import React, { useEffect, useRef, useState } from "react";
import { Button, Card, Input, Select } from "../components/ui.jsx";
import { AVATARS, defaultAvatar, sanitizeAvatar } from "../../../shared/profile.js";

const PROFILE_KEY = "mafia-night.profile";

function initialAvatar() {
  try {
    const stored = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}");
    const saved = sanitizeAvatar(stored?.avatar);
    if (saved) return saved;
  } catch {}
  return defaultAvatar(String(Math.random()));
}

const RULES = [
  ["Keep roles secret", "Read your own role and keep your screen private. Follow the host’s cues at night."],
  ["Play the night", "Each Mafia can attack a living Town player. The Doctor can protect one person, including themselves, and must choose a different person on consecutive nights."],
  ["Watch for Grandma", "In Grandma Edition, a Mafia player who targets Grandma is caught and removed. Grandma survives the attack."],
  ["Debate and vote", "Living players vote in secret or abstain. A sole top-voted Mafia is eliminated. A tie or a Town player leading the vote means everyone stays."],
  ["Play to the finish", "Eliminated players watch the rest of the game. Town wins when all Mafia are out. Mafia wins when everyone on the Town team is out — or immediately in a 1 vs 1 against the last Town member."],
];

function initialCodeFromUrl() {
  return (new URLSearchParams(window.location.search).get("code") || "").trim().toUpperCase().slice(0, 8);
}

export default function HomeScreen({ onCreate, onJoin, busy }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState(initialCodeFromUrl);
  const [edition, setEdition] = useState("simple");
  const [mode, setMode] = useState("join");
  const [agreed, setAgreed] = useState(false);
  const [avatar, setAvatar] = useState(initialAvatar);
  const nameRef = useRef(null);

  function chooseAvatar(next) {
    setAvatar(next);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ avatar: next }));
    } catch {}
  }

  const profile = { avatar };

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("code")) nameRef.current?.focus({ preventScroll: true });
  }, []);

  const joining = mode === "join";
  const canSubmit = !busy && agreed && name.trim() && (!joining || code.trim().length >= 4);

  function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    if (joining) onJoin({ name: name.trim(), code, profile });
    else onCreate({ name: name.trim(), edition, profile });
  }

  return (
    <div className="home-layout">
      <section className="home-hero">
        <div className="home-hero-copy">
          <p className="game-kicker">Social deduction · 6–30 players</p>
          <h1>Mafia<br /><em>Night</em></h1>
          <p>Find the Mafia before they take over the town. Gather around, keep your role secret, and trust your instincts.</p>
        </div>
      </section>

      <Card className="home-entry p-5 sm:p-7">
        <div className="home-tabs" aria-label="Room options">
          <button type="button" aria-pressed={joining} onClick={() => setMode("join")}>Join room</button>
          <button type="button" aria-pressed={!joining} onClick={() => setMode("create")}>Create room</button>
        </div>

        <form className="mt-6 space-y-4" onSubmit={submit}>
          <Input ref={nameRef} label="Display name" placeholder="e.g. Alex" maxLength={24}
            value={name} onChange={(event) => setName(event.target.value)} autoComplete="nickname" />
          {joining ? (
            <Input label="Room code" placeholder="ABCD" maxLength={8} value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              autoCapitalize="characters" spellCheck={false} />
          ) : (
            <Select label="Edition" value={edition} onChange={(event) => setEdition(event.target.value)}>
              <option value="simple">Simple · Mafia, Doctor, Civilians</option>
              <option value="grandma">Grandma · Adds the Grandma role</option>
            </Select>
          )}
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1.5 text-sm font-medium text-bone-dim">Avatar</legend>
            {AVATARS.map((emoji) => (
              <button key={emoji} type="button" onClick={() => chooseAvatar(emoji)}
                aria-label={`Avatar ${emoji}`} aria-pressed={avatar === emoji}
                className={`rounded-lg border px-2 py-1 text-lg ${avatar === emoji ? "border-mafia bg-mafia-bg" : "border-line-strong"}`}>
                {emoji}
              </button>
            ))}
          </fieldset>
          <div className="rules-consent">
            <input id="agree-rules" type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <div>
              <label htmlFor="agree-rules">I agree to the game rules.</label>
              <a href="#game-rules">Read the rules</a>
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={!canSubmit}>
            {busy ? (joining ? "Joining…" : "Creating…") : (joining ? "Join game" : "Create room")}
          </Button>
        </form>
      </Card>

      <section id="game-rules" className="rules-board" aria-labelledby="rules-heading">
        <h2 id="rules-heading">Rules of the game</h2>
        <dl>
          {RULES.map(([heading, description]) => (
            <div key={heading}>
              <dt>{heading}</dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
