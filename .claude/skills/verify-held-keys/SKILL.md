---
name: verify-held-keys
description: Model-check Seelite's held-key sets against every interleaving of keydowns, keyups (plain, under Option, under Meta), OS repeats, blur and focus, hidden and shown tabs, and screens opening and closing. Use before merging any change to src/held-keys.ts, to the release rule in src/key-dispatch.ts, or to Game's onKey, releasePhysicalKey, releaseHeldKeys, loseEjectFocus or the keys/keysPhysicallyDown fields in src/main.ts; and when tests/held-keys-model.test.ts goes red.
---

# Verify the held keys

`tests/held-keys-model.test.ts` is an explicit-state, breadth-first model checker (`exploreBreadthFirst`, `tests/helpers/model-check.ts`). It drives the **real** `HeldKeys` and `clearOnFocusLoss` (`src/held-keys.ts`) and the real `keyDispatch` (`src/key-dispatch.ts`) through a fake window and document, wired as `Game` wires them. The state space is finite and is explored whole; no bounds.

Two physical keys: `KeyD` (`d`, `∂` under Option) and `Backspace` (the eject).

## The four promises

| Invariant | Promise | Harm when broken |
| --- | --- | --- |
| `release-clears` | A keyup that reaches the game takes out the key it names and the key its code was pressed as, whatever Option, Meta or Ctrl it carries. | The ship keeps yawing after D is let go under Option (#390, #1332); a keyup under Meta is swallowed (#377 ruling 1). |
| `focus-loss-clears` | After a blur, a hidden tab, a Cmd release or a screen opening, no key reads held until a fresh keydown (an OS repeat counts as one). | The ship flies on behind a tab switch or a settings screen (#1332, #710). |
| `fresh-press-held` | A keydown that reaches the held set reads held. | Controls go dead. |
| `physical-cleared-only-by-keyup` | `keysPhysicallyDown` changes only on a keydown or a capture-phase keyup; a blur and a screen do not clear it. | A refused eject held through a screen comes back unspent and ejects (#710, sage round 4). |

## Run it

```bash
bun test tests/held-keys-model.test.ts    # about a second
```

The test also asserts the paths reached an Option press, an Option release, a Meta release, a clear with a key held, a keyup a screen stopped, a keyup lost while unfocused, an OS repeat after a clear and a physical key kept through a clear. A zero fails.

## The events, in the code's terms

| Event | What the model does | Mirrors |
| --- | --- | --- |
| `down <code> plain\|option` | the key goes down; if focused, visible and no screen is open, `keys.route`, then `press` on both sets on a `key` route, or on a `chord` route the layout does not bind (`unboundChordKey`) | `Game.onKey` |
| `repeat <code> plain\|option` | an OS auto-repeat keydown for a key still down | `Game.onKey` |
| `up <code> plain\|option\|meta` | the key goes up; if focused and visible, `keysPhysicallyDown.route`, then `keys.route` unless a screen stops the keyup | `releasePhysicalKey` (capture), `Game.onKey` (bubble; the Postcard screen stops keyups) |
| `meta-down`, `lose-up <code>`, `meta-up` | Cmd goes down; a key goes up under it with no keyup, as on macOS; Cmd's own keyup, which `clearOnMetaRelease` hears | `window` listeners |
| `blur`, `focus` | the window's events; `clearOnFocusLoss` hears the blur | `window` listeners |
| `hide`, `show` | `visibilitychange` | `document` listener |
| `screen-open`, `screen-close` | `keys.clearAll()` on open; while open, keydowns and bubbling keyups do not reach the game | `Game.releaseHeldKeys` from the settings, commander, postcard and pad-bindings screens and photo mode |

## Reading a red

The failure names the invariant and the shortest event trace. A step `Game` can take means a real bug; fix the code. A step it cannot take is a modelling error; fix `enabled` or `apply` in `tests/helpers/held-keys-model.ts` and say why in the PR. Never widen or drop an invariant to get green.

## Known reds, re-applied on `src/held-keys.ts`

None of the bugs' parents has this module, so each is re-applied in it:

- #1332 (`24d9aff1^` released by name only): drop the `#pressedAs` delete in `route`. Red on `release-clears` after `down KeyD plain, up KeyD option`.
- #1332 (`24d9aff1^`'s blur did not clear the held set): drop the blur listener in `clearOnFocusLoss`. Red on `focus-loss-clears` after `down KeyD plain, blur`.
- #377 ruling 1 / #391: move `keyDispatch`'s Meta swallow above the release. Red on `release-clears` after `down KeyD plain, up KeyD meta`.
- The keyup macOS withholds under Cmd: drop the `clearAll` in `clearOnMetaRelease`. Red on `focus-loss-clears` after `down KeyD plain, meta-down, meta-up`.
- #710: `checkHeldKeysModel({ separatePhysical: false })` reads the eject off `keys`; red on `physical-cleared-only-by-keyup`. The test asserts it.
- #349 (`799b0ef2^` returned for the Requests surface before `this.keys.delete`): not expressible. `HeldKeys` has no public release, and `route` applies it before a caller sees the route; `this.keys.delete(route.key)` is TS2339.

## What it does not cover

- `keysPhysicallyDown` after a keyup lost under Cmd: only a keyup clears it, so the eject's physical key reads down until it is pressed and let go again.
- Which screens call `releaseHeldKeys` on open; `probe-boot` holds the settings screen.
- The eject hold's fill and spent latch (`tests/eject.test.ts`, `tests/display-contact.test.ts`).
- Ctrl, Alt chords and text fields beyond the release route (`tests/key-dispatch.test.ts`).
- Two keys on one code, or a layout change between press and release.

## Coverage record

| Check | Covers |
| --- | --- |
| all four | `src/held-keys.ts`: `HeldKeys`, `clearOnFocusLoss`, `clearOnMetaRelease`; `src/key-dispatch.ts`: the release route; `src/commands.ts`: `unboundChordKey` |
| `physical-cleared-only-by-keyup` | `Game.releasePhysicalKey`, `ejectDown`, `loseEjectFocus` |

**Sync commit: the merge of this skill's PR.** When `git log <sync>..HEAD -- src/held-keys.ts src/key-dispatch.ts` lists commits, `src/commands.ts` changes `unboundChordKey`, or `src/main.ts` changes the methods named here, re-read them against the events table, rerun, and move the commit forward. `/maintain-formal-verification-skill` walks that.
