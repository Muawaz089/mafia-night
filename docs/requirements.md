# Mafia Night — Requirements Document

Version 0.1 · Prepared for ZeroN · 5 December 2026

## 1. Purpose and scope

Mafia Night is a web version of the Mafia card game the class played on paper. The server replaces the human Host (narration, dealing roles, night actions, counting votes, checking wins), so every person gets to play. It is designed first for classmates sitting in the same room, using phones as private screens. Version 1 covers the Simple and Grandma editions.

## 2. Goals and non-goals

Goals

- Everyone plays; there is no dedicated Host.
- Secrets stay secret: roles, night actions and votes.
- Rules are enforced automatically and identically every game.
- Joining is easy (room code or QR) and works in any phone browser with no install.
- New roles can be added later without rewriting the game.
Non-goals for version 1

- Remote play with built-in voice or video chat.
- The Jester role (postponed) and the Detective role (removed by design).
- Accounts, rankings or saved statistics.
- Native mobile apps.
## 3. Users and context

- Players: classmates, 6 to 30 per game, usually in one room, talking face to face.
- Room creator: creates the room, picks the edition, Mafia count and timers, then starts the game. Also plays. Has admin controls (pause, skip, kick) but no secret knowledge.
- Eliminated players: watch the public game until it ends and talk in a private dead chat.
## 4. Game rules specification

### 4.1 Roles

| Role | Team | Night action | Notes |
|---|---|---|---|
| Mafia | Mafia | Select a target and press Kill | Auto count, or a legal count chosen by the host |
| Doctor | Town | Save one person (anyone, including self) | Exactly 1 per game |
| Civilian | Town | None | Fills the remaining seats |
| Grandma | Town | None | Grandma Edition only, exactly 1. Any Mafia who targets her is removed |

### 4.2 Setup

Players: 6 to 30. Everyone not Mafia, Doctor or Grandma is a Civilian.

Auto Mafia count: 1 for 6 players, 2 for 7–10, 3 for 11–15, 4 for 16–20,
5 for 21–25, and 6 for 26–30. The host may override this with any legal count
(always leaving the Doctor and, in Grandma Edition, Grandma).

| Players (auto) | Mafia | Doctor | Grandma Edition: Grandma | Civilians (Simple) |
|---|---|---|---|---|
| 6 | 1 | 1 | 1 | 4 |
| 7–10 | 2 | 1 | 1 | 4–7 |
| 11–15 | 3 | 1 | 1 | 7–11 |
| 16–20 | 4 | 1 | 1 | 11–15 |
| 21–25 | 5 | 1 | 1 | 15–19 |
| 26–30 | 6 | 1 | 1 | 19–23 |

### 4.3 Night

Narration order: everyone sleep, mafia wake up, mafia sleep, doctor wake up, doctor sleep, everyone wake up.

- Mafia phase: each living Mafia selects a living player other than themselves or their partner. The selection can be changed until they press Kill, which locks it. Each Mafia sees the partner's current selection and whether it is locked. When the timer ends, a selected target counts as locked. No selection means no kill from that Mafia.
- Doctor phase (only if the Doctor is alive): the Doctor selects any living player, including themselves, but cannot save the same person on two consecutive nights. The Doctor can confirm the save (or skip without one) to resolve the night immediately; otherwise the timer ends the phase with the current selection. No selection means no save.
- Everyone else: sees an identical neutral eyes-closed screen during both phases.
### 4.4 Night resolution

All night actions resolve at once, in this order:

- Any Mafia who selected the Grandma is removed from the game and revealed. Their kill is discarded.
- Remaining kills are combined. If both Mafia chose the same person, that is one attack.
- An attacked person who matches the Doctor's save survives and 'attacked but saved' is announced. Otherwise they are eliminated.
- A save that matches no attack is silent.
- The Doctor's save still applies even if the Doctor is attacked the same night.
### 4.5 Dawn announcements

- 'The mafia attacked X, and X was eliminated.' (their card is shown)
- 'The mafia attacked X. The doctor saved X, so X lives.'
- 'The mafia attacked Grandma Y. Mafia X was caught by Grandma and removed; Y lives.' (card shown)
- 'Nobody died last night.' (only when nothing else happened)

Night and vote results are spoken with player names when narration is enabled.
The host device uses server-generated speech for names, with browser speech and
generic recorded clips as fallbacks. Players can opt in to hear public dawn and
voting announcements on their own device.
### 4.6 Day

- Discussion: face to face, with a timer. Living players also have a text day chat that everyone alive can read.
- Voting: every living player votes for one living player other than themselves (abstaining is allowed). Individual votes are never revealed. After everyone has voted or the timer ends, only the total votes each player received are shown. The client briefly builds suspense before revealing the totals.
- The player with the most votes is eliminated (their card is shown) only if that player is a Mafia. A tie or a non-Mafia top target means nobody is eliminated.
### 4.7 Win conditions

Checked after dawn and after every vote.

- Town wins when no Mafia remain.
- Mafia wins when no living non-Mafia remain.
- Parity (equal living Mafia and non-Mafia) does not end the game. Play continues until one side is completely eliminated, so the Town still gets a chance to vote out a Mafia and the Mafia must finish the town.
### 4.8 Eliminated players

They cannot act or vote. They see public information only. The role of an eliminated or removed player is public. Eliminated players can talk in a dead-only chat. The server decides the chat channel from alive status, so living players never receive dead-chat messages.

## 5. Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-01 | Create a room with a short code; join with a display name | Must |
| FR-02 | Display names are unique within a room | Must |
| FR-03 | Join by scanning a QR code | Should |
| FR-04 | Room creator chooses the edition (Simple or Grandma), Mafia count and timers | Must |
| FR-05 | Game can only start with 6 to 30 players | Must |
| FR-06 | Roles are dealt randomly on the server; each role is sent only to its owner | Must |
| FR-07 | Role reveal uses hold-to-reveal to prevent shoulder surfing | Should |
| FR-08 | Mafia and Doctor night actions work as in section 4.3 | Must |
| FR-09 | Each Mafia sees the partner's live selection and lock state | Must |
| FR-10 | Narration cues play from one shared device (the room creator's), not from every phone | Must |
| FR-11 | Night resolution follows section 4.4 | Must |
| FR-12 | Dawn announcements follow section 4.5 and name the players involved | Must |
| FR-13 | Discussion timer with room-creator extend or skip | Should |
| FR-14 | Secret voting by living players only, no self-vote, per-player totals shown afterward | Must |
| FR-15 | A tied vote eliminates nobody | Must |
| FR-16 | An eliminated player's card is revealed to everyone | Must |
| FR-17 | Win check after dawn and after every vote | Must |
| FR-18 | End screen showing winner, all roles and a night-by-night log | Should |
| FR-19 | A player who refreshes or loses connection can rejoin the same game | Must |
| FR-20 | Room creator can pause, skip a phase, kick a player and restart | Should |
| FR-21 | Play again in the same room with the same players | Should |
| FR-22 | Living players can send day-chat messages during discussion | Should |
| FR-23 | Eliminated players can send dead-chat messages that living players never receive | Should |
| FR-24 | First visit shows a short guided tutorial, reopenable from the header | Should |
| FR-25 | Room standings accumulate games, Town/Mafia wins and per-player results across rounds | Should |
| FR-26 | Narration device can adjust volume, speaking rate and voice | Could |
| FR-27 | Vote totals are revealed after a short suspense beat | Could |

## 6. Non-functional requirements

- Responsiveness: actions appear on all devices within about 1 second on a local network.
- Capacity: one server runs several rooms at once, each up to 30 players.
- Mobile first: works at 360 px width, large tap targets, dark theme at night.
- Compatibility: current Chrome and Safari on Android and iOS.
- Fairness and security: the server is the single authority. It never sends hidden information to a player who should not have it, and it validates every action by phase, role, alive status and target.
- Reliability: timers run on the server. A disconnected player never blocks the game.
- Privacy: no accounts; only display names are held, and rooms are deleted after inactivity.
- Maintainability: the game engine is separate from networking and UI, and is covered by automated tests.
- Audio: browsers block autoplay, so the room creator's Start tap unlocks narration.
## 7. Decisions log

| Topic | Decision | Source |
|---|---|---|
| Detective | Removed | You |
| Jester | Postponed | You |
| Mafia count | Auto by player count, host can override with a legal count | You (updated) |
| Mafia targeting | Independent picks, partner's pick visible before Kill | You |
| Kills per night | One per Mafia (2 Mafia means up to 2 kills) | You |
| Both Mafia pick the same person | One attack, one death | Proposed |
| Mafia targets self or partner | Not allowed | You |
| No target selected | No kill | You |
| Selected but unlocked at timer end | Counts as locked | You |
| Doctor | Saves anyone, any night, including self | You |
| Successful save | 'Attacked but saved' announced | You |
| Wasted save | Silent | You |
| Grandma targeted | That Mafia is removed and revealed; partner's kill continues | You |
| Grandma announcement | Name the Grandma target and say the mafia was caught and the target lives | You (updated) |
| Voting | Secret; the single highest target is eliminated only if that target is a Mafia; ties and non-Mafia top targets eliminate nobody | You |
| Mafia win rule | Mafia wins only when every non-Mafia is dead; parity does not end the game | You (updated) |
| Night result narration | Speak attacked, saved and Grandma-trap outcomes with player names | You (updated) |
| Abstaining in votes | Allowed | You (confirmed) |
| Eliminated players | See public information only, not other roles | You (confirmed) |
| Day chat | Living players only, during discussion, visible to all living players | You |
| Dead chat | Eliminated players only; server filters it out for living players | You |
| Narration controls | Volume, rate and voice stored on the narration device | Proposed |
| Cross-round standings | Per-room games, team wins and per-player wins/survivals | Proposed |
| Tutorial | First-visit guide with a header shortcut | Proposed |

## 8. Edge cases

- Both Mafia pick the same person: one attack, and one death or one 'attacked but saved'.
- Both Mafia pick the Grandma: both are removed and Town wins.
- A Mafia is the Grandma's attacker and the partner attacks someone else: the attacker is removed, the partner's attack resolves normally.
- The Doctor is attacked and saves themselves: the Doctor survives.
- The Doctor is attacked, is not saved, but saved someone else: the save still applies.
- The Doctor is dead: the Doctor phase is skipped. This leaks nothing because dead roles are public.
- All attacks are saved or nobody attacked: 'Nobody died last night.'
- The Mafia reach parity at dawn: play continues to discussion and voting.
- A lone Doctor cannot save the same person forever: the no-repeat-save rule keeps a 1-vs-1 Mafia/Doctor endgame resolvable.
- A mafia is caught by Grandma: the Grandma target lives and is announced by name.
- The Doctor confirms a save: the night resolves immediately instead of waiting for the timer.
- Player disconnects mid-phase: timer rules apply; they can rejoin.
- Vote with all players abstaining or tied: nobody is eliminated.
## 9. Confirmed decisions and playtest watch-list

Confirmed decisions:

- Grandma announcement: announced as 'Mafia X was caught attacking Grandma Y; Y lives.' The reason is now public, as requested.
- Abstaining: allowed in voting.
- Eliminated players: see public information only, not other players' roles.
- Language: English interface first; Urdu or Punjabi narration later.
- Narration: recorded clips with text-to-speech fallback.
To watch in playtests:

- Consecutive saves: the Doctor may currently save the same person every night. Revisit after playtests.
- Balance: multiple kills a night and no Detective favor Mafia. Tune with bot simulations; the host can now choose the Mafia count directly.
## 10. Acceptance criteria

- A full 6-player Simple game completes with no manual host intervention.
- A 30-player game works on the lab network or a phone hotspot.
- Inspecting a player's network traffic reveals no other player's role or action.
- Refreshing a phone mid-night restores that player's screen.
- Every case in section 8 has an automated test.
- Three classmate playtests are held, noting game length, who wins and where players get confused.
