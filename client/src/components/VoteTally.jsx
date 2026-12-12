import React from "react";

export function VoteTally({ players = [], totals = {}, eliminatedId }) {
  const names = new Map(players.map((player) => [player.id, player.name]));
  const rows = Object.entries(totals)
    .map(([id, count]) => ({ id, name: names.get(id) || "Unknown player", count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const total = rows.reduce((sum, row) => sum + row.count, 0);

  return (
    <section className="vote-tally" aria-label="Vote totals">
      <div className="vote-tally-heading">
        <h3>Vote totals</h3>
        <span>{total} {total === 1 ? "vote" : "votes"} counted</span>
      </div>
      {rows.length ? (
        <ol>
          {rows.map(({ id, name, count }) => (
            <li key={id}>
              <div className="vote-tally-row">
                <strong>{name}</strong>
                {id === eliminatedId && <span className="vote-tally-out">Eliminated</span>}
                <span className="vote-tally-count">{count} {count === 1 ? "vote" : "votes"}</span>
              </div>
              <div className="vote-tally-track" aria-hidden="true">
                <div className={id === eliminatedId ? "vote-tally-bar vote-tally-bar-out" : "vote-tally-bar"}
                  style={{ width: `${100 * count / total}%` }} />
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-bone-muted">No candidate received a vote.</p>
      )}
    </section>
  );
}
