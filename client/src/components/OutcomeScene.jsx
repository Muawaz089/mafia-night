import React from "react";

export function OutcomeScene({ kind, title, detail, heading: Heading = "h3" }) {
  const showMafia = kind === "caught" || kind === "escape";
  const symbol = { saved: "+", attack: "✦", quiet: "☾", town: "✦" }[kind];
  return (
    <div className={`outcome-scene outcome-${kind}`}>
      <div className="outcome-art" aria-hidden="true">
        <div className="outcome-moon" />
        <div className="outcome-horizon" />
        {showMafia ? (
          <div className="outcome-figure">
            {kind === "caught" && <span className="outcome-rope" />}
            <span className="figure-hat" />
            <span className="figure-face"><i /><b /></span>
            <span className="figure-coat" />
            <span className="figure-feet" />
          </div>
        ) : (
          <span className="outcome-symbol">{symbol}</span>
        )}
      </div>
      <div className="outcome-copy">
        <Heading className="outcome-title">{title}</Heading>
        {detail && <p>{detail}</p>}
      </div>
    </div>
  );
}
