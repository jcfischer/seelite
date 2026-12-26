---
name: verify-docking
description: Model-check Seelite's docking clearance protocol, docking computer session and held launch. Use before merging any change to requestClearance, tickDocking, grantLive or releaseBerth in src/docking.ts, to src/station-visit.ts, src/docking-computer.ts or src/launch-hold.ts, or to the Game's engageDockingComputer, cancelComputerApproach, dockByProtocol, resolveCrossing, stepDockPhase or stepHeldLaunch in src/main.ts; and when tests/docking-model.test.ts goes red.
---

# Verify docking clearance, the computer and the launch hold

`tests/docking-model.test.ts` is an explicit-state, breadth-first model checker over one station. It drives the **shipped** `StationVisit` (`src/station-visit.ts`), which owns the grants, the lane turns, the dock session, the held launch and the waiting hull, and the real `DockingComputer` (`src/docking-computer.ts`), and tries every order of the events below within fixed bounds. The laws behind the visit are `src/docking.ts`, `src/dock-session.ts` and `src/launch-hold.ts`. The model restates none of the visit's wiring; what it still restates is `Game`'s pairing of the visit with the computer. The search is `exploreBreadthFirst` (`tests/helpers/model-check.ts`), shared with `verify-save-restore`.

State: dock phase (flying, arriving, docked, launching) × grant (none, queued, live, and the berth it holds) × computer (off, engaged, refused) × held launch, plus the other ships' berths, whether Traffic holds the lane, and the clock.

## The seven promises

| Invariant | Promise | Harm when broken |
| --- | --- | --- |
| `live-grant-kept` | No event turns a live grant into `queued` or moves it to another berth. | A pilot cleared to dock waits on their own reservation (#520). |
| `engaged-shows-no-refusal` | An engaged computer never reports a refusal beside `computerEngaged: true`. | The glass and the probes read a refusal for an approach that is flying (#596). |
| `refused-launch-keeps-first-ready-at` | From the first press until the launch goes or is cancelled, Traffic is asked with the first press's `readyAt`, and a held launch keeps a launch request at its station. | Every retry goes to the back of the lane queue (#314). |
| `docked-berth-kept` | While arriving, docked or launching, the reserved berth is the berth the ship is in. | A clearance press after the grant lapsed reserved a second berth while the ship stayed parked in the first (#1371). |
| `owned-arrival-turn-kept` | While the pilot flies under a live grant, the arrival turn keeps its first stamp, whatever the computer does. | Letting the computer go sent the pilot to the back of the lane (#521). |
| `closing-pilot-has-priority` | From the grant on, a flying pilot has priority at any range while they last closed within `TURN_PATIENCE_S`, has none after that until they close again, and is placed from the grant throughout. | A ship that started, or was let into a berth, after the grant went first (#1672); or an idle pilot closes the station for the whole grant. |
| `launch-has-priority` | Every launch asks for the lane with priority, and a launch turn is open exactly while a launch is held. | A launch queued behind every carrier after a docking (#1672); or a cancelled launch keeps the lane closed to Traffic. |

## Run it

```bash
bun test tests/docking-model.test.ts                        # unit profile, about 15 to 30 s
DOCKING_MODEL_DEEP=1 bun test tests/docking-model.test.ts   # wider bounds, a few minutes
```

The run also asserts that its paths reached the cases the invariants guard: a request on a live grant, a request at a full station, a request in the dock session after the grant lapsed, an engage after a refusal, a held launch retried, a hold cancelled, a crossing the lane turned back, an arrival turn kept, a priority held, rested and renewed, and a launch held with priority and its turn ended (`DockingModelResult.observed`). The profiles are counted together. A zero there means a check went quiet, and it fails rather than passing.

## The events, in the code's terms

After every event the model runs one frame, in `Game.step`'s order: `retryHeldLaunch` and its `launch`, then `stepClearance`, then `stepArrivalTurns` while flying.

| Event | What the model does | Mirrors |
| --- | --- | --- |
| `request` | `StationVisit.requestClearance`; any phase | `askForClearance`, which `requestDockingClearance` and the radio's `dockingAnswer` call; the `dock.clearance` key has no phase guard, `requestClearance` answers a request in the session with the state it has |
| `traffic-fills`, `traffic-frees` | other ships take every berth but the player's, or free one | Traffic's `berthOccupancy` |
| `wait`, `wait-out-grant` | the clock moves 1 s, or `GRANT_WINDOW_S` | the world clock |
| `close-in`, `leave-director-range`, `idle` | the pilot halves the range, flies out past `DIRECTOR_RANGE_KM`, or holds the range for longer than `TURN_PATIENCE_S` | the ship's own flight, which the visit reads as `rangeKm` |
| `engage-toggle`, `disengage-toggle` | `engage()`, or `disengage({ idle: true })` and `dropArrivalTurns` | `toggleDockingComputer` |
| `engage-dock-by-protocol` | request; engage on a grant, else `withdrawGrant`, `disengage()` and `dropArrivalTurns` | `dockByProtocol` (guided start, docked restore) |
| `engage-opening-order` | `engage()` | the opening's `engage-computer` order |
| `computer-refuses` | `disengage({ refused })` and `dropArrivalTurns` | `stepDockingComputer` |
| `control-input` | `disengage()` and `dropArrivalTurns` | `cancelComputerApproach` on stick input |
| `dock`, `arrive` | a square crossing under a live grant through `cross`, then `disengage()`: it enters the arrival, or a busy lane turns it back; then `endTraversal` into the docked phase | `resolveCrossing`, `stepDockPhase` |
| `lane-busy`, `lane-frees` | Traffic refuses the lane, or stops refusing | `trafficLaneRefusal` |
| `launch` | `StationVisit.launch`; held or launching | `Game.launch` |
| `cancel-launch` | `StationVisit.cancelLaunch` | `Game.cancelLaunch` |
| `launch-out` | `endTraversal` into flight, which releases the berth | `stepDockPhase`'s outward crossing |
| `reset` | `disengage()`; the dock session and the grant stay | `resetFlightToStart` → `clearFlightSession` |
| `death` | everything new, outside the docked phase | `game.onDeath` reloads the page |

Every engage in `main.ts` goes through `engageDockingComputer`; `tests/docking-computer.test.ts` counts the call sites, so the three engage events stand for all four paths.

## Reading a red

The failure prints the invariant, one sentence, and the shortest event sequence that breaks it:

```text
live-grant-kept: a live grant moved from berth deck-near to port-near
  1. request
  2. request
```

1. **A real bug** when every step is one `Game` can take (check the Mirrors column). Fix the code, and keep the red as the regression proof.
2. **A modeling error** when a step is impossible in the game, or an expected value is wrong for an intended change. Fix the event's `enabled` or `apply` in `tests/helpers/docking-model.ts` and say why in the PR.
3. Never widen an invariant or drop one to get green.

## Putting a past bug back

The model drives `StationVisit`, which commits before node #1622 do not have, so a past bug is re-applied to the current source in a scratch worktree, not replayed at its old commit. Each edit below is red with the shortest path shown:

| Bug | Edit | Red |
| --- | --- | --- |
| #520 | `src/docking.ts`, `requestClearance`: drop `grantLive(state, req.gameTime)` from the early return | `live-grant-kept` after `request, request` |
| #1371 | `src/station-visit.ts`, `requestClearance`: `sessionHere: false` | `docked-berth-kept` after `request, dock, wait-out-grant, request` |
| #314 | `src/launch-hold.ts`, `pressLaunch`: delete the request on a refusal, or stamp a retry with `gameTime` | `refused-launch-keeps-first-ready-at` after `request, dock, arrive, lane-busy, launch` (then `wait`) |
| #1672 | `src/launch-hold.ts`, `pressLaunch`: drop `priority: true` | `launch-has-priority` after `request, dock, arrive, launch` |
| #521 | `src/station-visit.ts`, `dropArrivalTurns`: end every turn, owned or not | `owned-arrival-turn-kept` after `request, wait` |
| #596 | `src/docking-computer.ts`, `engage`: drop `this.#refusal = null` | `engaged-shows-no-refusal` after `engage-toggle, computer-refuses, engage-toggle` |

Writing `this.dockingComputer.engaged = true` in `main.ts`, #596's original shape, is TS2540. To replay an old commit itself, take the model from before #1622 (`git show 8901e4be:tests/helpers/docking-model.ts`), which restates `Game`'s wiring and needs only the three law modules.

## What it does not cover

- A hold ending with the dock. No event here leaves the docked phase except a launch, which clears the hold, so `retryHeldLaunch`'s cancel branch is never taken; `tests/station-visit.test.ts` holds it by example.
- Geometry: every crossing here is square and in tolerance, so the corridor phases, a barge and a bounce off the gate stay with `tests/station-visit.test.ts` and `tests/docking.test.ts`.
- Hostility, the law, contraband scans and closed berths: the model asks with all of them false.
- The computer's own wait (`queueForLane`) is not an event, and the model closes by halves rather than at the exact share that renews a turn; `tests/station-visit.test.ts` holds both by example.
- What a carrier does when the priority opens: `tests/granted-arrival.test.ts` and `tests/prompt-launch.test.ts` run the visit against live `TrafficAuthority`, which also derives the turn of a launch on its rails.
- More than one station, jumps and `clearSystemScopedState`, hull delivery that moves the berth (`receiveHull`).
- The order `Game` applies a visit's effects in (saves, sound, notices, the drawn hull): `tests/station-visit-pin.test.ts` records it.
- A pass covers the bounds of the profile that ran, not every length of play.

## Coverage record

| Check | Covers |
| --- | --- |
| `live-grant-kept` | `src/docking.ts`: `requestClearance`, `tickDocking`, `grantLive`, `releaseBerth`; `src/station-visit.ts`: `requestClearance`, `occupiedAt`, `stepClearance`, `withdrawGrant` |
| `engaged-shows-no-refusal` | `src/docking-computer.ts`: `DockingComputer.engage`, `disengage`, `snapshot` |
| `refused-launch-keeps-first-ready-at` | `src/launch-hold.ts`: `pressLaunch`, `cancelHeldLaunch`, `heldLaunchStep`; `src/station-visit.ts`: `launch`, `cancelLaunch`, `retryHeldLaunch` |
| `launch-has-priority` | `src/launch-hold.ts`: `pressLaunch`, `cancelHeldLaunch`; `src/station-visit.ts`: `launch`, `cancelLaunch`, `retryHeldLaunch`, `hasPriority` |
| `docked-berth-kept` | `src/docking.ts`: `requestClearance`'s `sessionHere`, `tickDocking`; `src/station-visit.ts`: `cross`, `endTraversal`, `requestClearance`, `stepClearance` |
| `owned-arrival-turn-kept`, `closing-pilot-has-priority` | `src/station-visit.ts`: `stepArrivalTurns`, `stepArrivalTurn`, `dropArrivalTurns`, `renewTurn`, `endTurn`, `hasPriority` |

**Sync commit: 8901e4be**, with node #1622's move and node #1672's priority on top of it; the deep profiles ran on #1672's branch. The model was last confirmed to describe the covered code at that commit. When `git log 8901e4be..HEAD -- src/docking.ts src/docking-computer.ts src/launch-hold.ts src/station-visit.ts` lists commits that touch the functions above, or `src/main.ts` changes the Game methods named here, re-read them against the events table, run the deep profiles, and only then move this commit forward. `/maintain-formal-verification-skill` walks that.
