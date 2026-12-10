import React, { useEffect, useRef, useState } from "react";
import { Badge, Button, Card } from "./ui.jsx";
import Avatar from "./Avatar.jsx";
import { CLIENT_EVENTS, PHASES } from "../../../shared/events.js";

const MAX_LENGTH = 200;

function timeOf(at) {
  try {
    return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export default function ChatPanel({
  view,
  api,
  sendChannel = "public",
  channels = [sendChannel],
  className = "",
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef(null);

  const me = view?.me;
  const isDeadChat = sendChannel === "spectator";
  const canSend = isDeadChat
    ? !!me && !me.alive && view?.phase !== PHASES.LOBBY
    : !!me?.alive && (view?.phase === PHASES.DISCUSSION || view?.phase === PHASES.VOTE);
  const shownChannels = Array.isArray(channels) && channels.length > 0 ? channels : [sendChannel];
  const messages = (view?.chat || []).filter((m) => m && shownChannels.includes(m.channel));

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function send(e) {
    e?.preventDefault?.();
    const value = text.trim();
    if (!value || busy || !canSend || !api) return;
    setBusy(true);
    setError("");
    const res = await api(CLIENT_EVENTS.CHAT_SEND, { text: value });
    if (!res?.ok) {
      setError(res?.error?.message || "Could not send message.");
    } else {
      setText("");
    }
    setBusy(false);
  }

  return (
    <Card className={`flex flex-col p-5 sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold text-white">{isDeadChat ? "Dead chat" : "Day chat"}</h3>
        <Badge tone={isDeadChat ? "amber" : "indigo"}>
          {isDeadChat ? "Eliminated only" : "Living players"}
        </Badge>
      </div>
      {isDeadChat ? (
        <p className="mt-2 text-xs text-amber-200/80">
          Private to eliminated players. Living players never see this channel.
        </p>
      ) : (
        <p className="mt-2 text-xs text-slate-400">
          Open to everyone alive during discussion and voting. Everyone alive can read it.
        </p>
      )}

      <div
        ref={listRef}
        className="mt-4 h-64 space-y-2 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/40 p-3"
      >
        {messages.length === 0 && (
          <div className="flex h-full items-center justify-center text-center text-sm text-slate-500">
            {isDeadChat ? "No dead-chat messages yet." : "No messages yet. Start the conversation."}
          </div>
        )}
        {messages.map((m) => {
          const mine = m.fromId === me?.id;
          const dead = m.channel === "spectator";
          return (
            <div
              key={m.id || `${m.fromId}-${m.at}`}
              className={`flex gap-2 rounded-xl border px-3 py-2 ${
                dead
                  ? "border-amber-900/60 bg-amber-950/30"
                  : mine
                    ? "border-indigo-900/60 bg-indigo-950/30"
                    : "border-slate-800 bg-slate-900/60"
              }`}
            >
              <Avatar player={{ avatar: m.avatar, color: m.color }} size="xs" className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-200">
                    {mine ? "You" : m.fromName}
                  </span>
                  {dead && <Badge tone="amber" className="px-1.5 py-0.5 text-[10px]">Dead</Badge>}
                  <span className="ml-auto text-slate-500">{timeOf(m.at)}</span>
                </div>
                <p className="mt-1 break-words text-sm text-slate-300">{m.text}</p>
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={send} className="mt-3 flex gap-2">
        <input
          className="min-h-[48px] w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
          placeholder={canSend ? "Type a message..." : "Chat is closed right now"}
          maxLength={MAX_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={!canSend || busy}
          aria-label={isDeadChat ? "Dead chat message" : "Day chat message"}
        />
        <Button
          type="submit"
          className="min-h-[48px] shrink-0 px-4 py-3"
          disabled={!canSend || busy || text.trim().length === 0}
        >
          {busy ? "..." : "Send"}
        </Button>
      </form>
      {!canSend && (
        <p className="mt-2 text-xs text-slate-500">
          {isDeadChat
            ? "Dead chat is only available to eliminated players."
            : "Day chat opens for living players during discussion and voting."}
        </p>
      )}
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
    </Card>
  );
}
