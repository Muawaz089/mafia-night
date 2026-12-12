import React from "react";
import { EVENT_TYPES } from "../../../shared/events.js";
import { OutcomeScene } from "./OutcomeScene.jsx";
import { Badge, Card } from "./ui.jsx";

export function playerName(view, id) {
  return view.players.find((player) => player.id === id)?.name || "Unknown player";
}

export function NightOutcomes({ view }) {
  return view.log.filter((event) => event.round === view.round).map((event, index) => {
    const name = playerName(view, event.playerId);
    const key = `${view.round}-${index}`;

    switch (event.type) {
      case EVENT_TYPES.ELIMINATED:
        if (event.cause === "VOTE") return null;
        return <OutcomeScene key={key} kind="attack" title={`${name} was eliminated`} detail="The Mafia struck during the night." />;
      case EVENT_TYPES.ATTACKED_BUT_SAVED:
        return <OutcomeScene key={key} kind="saved" title={`${name} was saved`} detail="The Doctor stopped the Mafia’s attack." />;
      case EVENT_TYPES.MAFIA_REMOVED:
        return <OutcomeScene key={key} kind="caught" title={`${name} was caught`} detail="Grandma survived the attack and took a Mafia player out of the game." />;
      case EVENT_TYPES.NOBODY_DIED:
        return <OutcomeScene key={key} kind="quiet" title="Nobody died last night" />;
      default:
        return null;
    }
  });
}

export function PublicRoster({ view }) {
  return (
    <Card className="p-5 sm:p-7">
      <h3 className="result-section-title">Players</h3>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {view.players.map((player) => (
          <li key={player.id} className="result-roster-row">
            <div className="min-w-0">
              <div className="break-words font-semibold">{player.name}{player.id === view.me?.id && <span className="text-bone-muted"> (you)</span>}</div>
              {!player.alive && player.roleId && <div className="text-xs capitalize text-bone-muted">{player.roleId}</div>}
            </div>
            <Badge tone={player.alive ? "green" : "slate"}>{player.alive ? "Alive" : "Out"}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}
