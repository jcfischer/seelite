---
name: verify-docking
description: Model-check Seelite's docking clearance protocol, docking computer session and held launch. Use before merging any change to requestClearance, tickDocking, grantLive or releaseBerth in src/docking.ts, to src/docking-computer.ts or src/launch-hold.ts, or to the Game's requestDockingClearance, engageDockingComputer, cancelComputerApproach, dockByProtocol, launch, cancelLaunch or stepHeldLaunch in src/main.ts; and when tests/docking-model.test.ts goes red.
---

# Verify docking clearance, the computer and the launch hold

`tests/docking-model.test.ts` is an explicit-state, breadth-first model checker over one station. It drives the **real** `requestClearance`, `tickDocking` and `releaseBerth` (`src/docking.ts`), the real `DockingComputer` (`src/docking-computer.ts`) and the real `pressLaunch`, `cancelHeldLaunch` and `heldLaunchStep` (`src/launch-hold.ts`), wired as `Game` wires them, and tries every order of the events below within fixed bounds. The search is `exploreBreadthFirst` (`tests/helpers/model-check.ts`), shared with `verify-save-restore`.

State: dock phase (flying, arriving, docked, launching) × grant (none, queued, live, and the berth it holds) × computer (off, engaged, refused) × held launch, plus the other ships' berths, whether Traffic holds the lane, and the clock.

## The four promises

| Invariant | Promise | Harm when broken |
| --- | --- | --- |
| `live-grant-kept` | No event turns a live grant into `queued` or moves it to another berth. | A pilot cleared to dock waits on their own reservation (#520). |
| `engaged-shows-no-refusal` | An engaged computer never reports a refusal beside `computerEngaged: true`. | The glass and the probes read a refusal for an approach that is flying (#596). |
| `refused-launch-keeps-first-ready-at` | From the first press until the launch goes or is cancelled, Traffic is asked with the first press's `readyAt`, and a held launch keeps a launch request at its station. | Every retry goes to the back of the lane queue (#314). |
| `docked-berth-kept` | While arriving, docked or launching, the reserved berth is the berth the ship is in. | A clearance press after the grant lapsed reserved a second berth while the ship stayed parked in the first (#1371). |

## Run it

```bash
bun test tests/docking-model.test.ts                        # unit profile, about 7 s
DOCKING_MODEL_DEEP=1 bun test tests/docking-model.test.ts   # wider bounds, under a minute
```

Each profile also asserts that its paths reached the cases the invariants guard: a request on a live grant, a request at a full station, a request in the dock session after the grant lapsed, an engage after a refusal, a held launch retried and a hold cancelled (`DockingModelResult.observed`). A zero there means a check went quiet, and it fails rather than passing.

## The events, in the code's terms

After every event the model runs one frame: `stepHeldLaunch`, then `tickDocking` with `sessionHere` set when the phase is not `flying`, as `Game.step` does.

| Event | What the model does | Mirrors |
| --- | --- | --- |
| `request` | `requestClearance` with the player's berth in the occupancy and `sessionHere` set when the phase is not `flying`; any phase | `requestDockingClearance`, `occupiedAt`; the `dock.clearance` key has no phase guard, `requestClearance` answers a request in the session with the state it has |
| `traffic-fills`, `traffic-frees` | other ships take every berth but the player's, or free one | Traffic's `berthOccupancy` |
| `wait`, `wait-out-grant` | the clock moves 1 s, or `GRANT_WINDOW_S` | the world clock |
| `engage-toggle`, `disengage-toggle` | `engage()`, or `disengage({ idle: true })` | `toggleDockingComputer` |
| `engage-dock-by-protocol` | request; engage on a grant, else `disengage()` | `dockByProtocol` (guided start, docked restore) |
| `engage-opening-order` | `engage()` | the opening's `engage-computer` order |
| `computer-refuses` | `disengage({ refused })` | `stepDockingComputer` |
| `control-input` | `disengage()` | `cancelComputerApproach` on stick input |
| `dock`, `arrive` | a crossing under a live grant enters the arrival with the grant's berth and `disengage()`; then docked | `resolveCrossing`, `stepDockPhase` |
| `lane-busy`, `lane-frees` | Traffic refuses the lane, or stops refusing | `trafficLaneRefusal` |
| `launch` | `pressLaunch`; held or launching | `Game.launch` |
| `cancel-launch` | `cancelHeldLaunch` | `Game.cancelLaunch` |
| `launch-out` | flying, `releaseBerth` | `stepDockPhase`'s outward crossing |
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

## Replaying a past bug

```bash
git worktree add --detach /tmp/replay f49c49f6~1
ln -s "$PWD/node_modules" /tmp/replay/node_modules
mkdir -p /tmp/replay/tests/helpers
cp tests/helpers/docking-model.ts tests/helpers/model-check.ts /tmp/replay/tests/helpers/
cp tests/docking-model.test.ts /tmp/replay/tests/
for f in src/launch-hold.ts src/docking-computer.ts; do [ -e /tmp/replay/$f ] || cp $f /tmp/replay/$f; done
(cd /tmp/replay && bun test tests/docking-model.test.ts)   # red: live-grant-kept, request, request
git worktree remove --force /tmp/replay
```

Known reds:

- `f49c49f6~1` (#520): a second request re-deals from an occupancy that holds the player's own berth. Green at `f49c49f6`.
- #314, re-applied on `src/launch-hold.ts` (its parent `da80923a~1` held the logic inline in `Game.launch`): deleting the request on a refused press, or stamping a retry with the current time, is red on `refused-launch-keeps-first-ready-at`.
- #1371, on `7e385b45` (before its fix): `docked-berth-kept` after `request, dock, wait-out-grant, request`; the ship is arriving in `deck-near` and reserves `starboard-deep`.
- #596, re-applied by dropping `this.#refusal = null` from `DockingComputer.engage` (its parent `582773c8~1` had no class): red on `engaged-shows-no-refusal` after `engage-toggle, computer-refuses, engage-toggle`. Writing `this.dockingComputer.engaged = true` in `main.ts`, the bug's original shape, is TS2540.

## What it does not cover

- A hold ending with the dock. No event here leaves the docked phase except a launch, which clears the hold, so `heldLaunchStep`'s cancel branch is never taken; `tests/launch-hold.test.ts` holds it by example.
- Geometry: whether a crossing passes §3's checks, the corridor phases and the bounce. A dock is taken whenever a grant is live.
- Hostility, the law, contraband scans and closed berths: the model asks with all of them false.
- The arrival lane turn (`stepArrivalTurns`, `ownsArrivalTurn`) and its requests; only the launch request is modelled.
- More than one station, jumps and `clearSystemScopedState`, hull delivery that moves the berth (`deliverHull`).
- A pass covers the bounds of the profile that ran, not every length of play.

## Coverage record

| Check | Covers |
| --- | --- |
| `live-grant-kept` | `src/docking.ts`: `requestClearance`, `tickDocking`, `grantLive`, `releaseBerth`; `Game.requestDockingClearance`, `occupiedAt` |
| `engaged-shows-no-refusal` | `src/docking-computer.ts`: `DockingComputer.engage`, `disengage`, `snapshot` |
| `refused-launch-keeps-first-ready-at` | `src/launch-hold.ts`: `pressLaunch`, `cancelHeldLaunch`, `heldLaunchStep`; `Game.launch`, `cancelLaunch`, `stepHeldLaunch` |
| `docked-berth-kept` | `src/docking.ts`: `requestClearance`'s `sessionHere`, `tickDocking`; `Game.requestDockingClearance` |

**Sync commit: e5076be2.** The model was last confirmed to describe the covered code at that commit. When `git log e5076be2..HEAD -- src/docking.ts src/docking-computer.ts src/launch-hold.ts` lists commits that touch the functions above, or `src/main.ts` changes the Game methods named here, re-read them against the events table, run the deep profiles, and only then move this commit forward. `/maintain-formal-verification-skill` walks that.
