# Codex substrate dispatch — canonical SOP is `CLAUDE.md`

<!-- Intentionally maintained by this repository, not projected by Soma. -->

Read and follow `CLAUDE.md` as the repository SOP, including its mandatory
browser-probe selection step before running probes for a pull request.

## Claude audit authorization

The principal authorizes audits with Claude, including sending relevant project
transcripts, decision trails and supporting evidence to Claude for review. This
authorization persists across sessions; do not ask again. Exclude credentials,
secrets and unrelated private information.

## Rules and what enforces them

Each rule came from a mistake Sage review caught in at least two PRs. A rule
whose mistake can no longer happen is dropped.

| Rule | Enforced by | Proven on |
| --- | --- | --- |
| A `CONTEXT.md` `_Avoid_` alias is a word that means only that concept; a word with another sense in the code is a prose sentence beside the term, not an `_Avoid_` entry. | docs only (Sage's glossary lens matches aliases without their sense) | 37c9cdcf: PR #561 replay 53 -> 14 findings, PR #285 44 -> 1 |
| A doc comment sits directly on what it documents. | `seelite/no-stacked-docs` (`scripts/eslint/no-stacked-docs.mjs`), `tests/eslint-no-stacked-docs.test.ts` | 238535ac `src/main.ts:2258` (PR #1005), 1540cb94 `scripts/lib/decode-glb.ts:5` (PR #836) |
| A function takes at most five positional parameters; group the rest into an object. | ESLint `max-params` with the `eslint-suppressions.json` ratchet | bb03be27 `src/field-discovery.ts:39` (PR #1202) |
| A ternary does not nest; use `if`, a lookup or a named helper. | ESLint `no-nested-ternary` with the `eslint-suppressions.json` ratchet | 61e00655 `scripts/measure-planet-cost.mjs:1354` (PR #1141), 2772b080 `src/main.ts:9764` (PR #1127) |
| A `.ts` file declares no import, local or parameter it never reads; a parameter a signature needs is named `_x`. | `noUnusedLocals` and `noUnusedParameters` in `tsconfig.json`, run by `npx tsc --noEmit` and `npm run build` (the `.mjs` scripts are parsed but not checked: `allowJs` without `checkJs`) | 57e55176 `scripts/measure-arcs.ts:10` (PR #1349) |
| No static import cycle among `src/` modules; move a shared value into a leaf that imports nothing (as `src/relay-signal-range.ts`). Type-only and dynamic imports are not edges. | `staticCycleReport` (`tests/helpers/import-cycles.ts`), `tests/import-cycles.test.ts` "src has none" | f86cff5c^ (PR #1114): `loadout -> module-catalog -> pirate-relay -> world-state -> loadout` |
| A probe reads a constant the page owns instead of restating it. Linted shapes: a rows count, a `src/units.ts` value, a seed in text; other copies (a canvas coordinate, a per-case field) are not caught. | `seelite/probe-reads-page-constants` (`scripts/eslint/probe-reads-page-constants.mjs`) on `scripts/probe-*.mjs`, with the `eslint-suppressions.json` ratchet; `tests/eslint-probe-reads-page-constants.test.ts` | ddd4c365^ (PR #1318): `rows.length === 17` in probe-station-console, probe-market-shelf, probe-dock-arrival; aa41340a^ (PR #173): seed 47 in probe-arrival; 1ae6ad50^: `299792.458` in probe-cruise |
| Per-leg flight state is a field of `FlightLeg`, and arriving anywhere (a jump or a reset) replaces the leg whole; state a jump keeps stays on `Game` under the reset scan. | `newFlightLeg` typed as `FlightLeg` (`src/flight-leg.ts`, `npx tsc --noEmit`: a field with no boot value is TS2741), `tests/flight-leg.test.ts`, the "replace the flight leg whole" row of `tests/leg-reset-coverage.test.ts` | 4dc9df6c^ (PR #910): the scan red on `firedMuzzleIndices`, fixed by a hand-written reset line; 4aa6db62^ (PR #1202): `selectableDiscoveries`, likewise. Neither line exists now. |
| A death restores the commander as it launched; a committed transaction is never lost or applied twice; nothing commits while a commit is uncertain; a never-docked death still has a checkpoint. | `checkSaveRestoreModel` (`tests/helpers/save-restore-model.ts`), `tests/save-restore-model.test.ts`, skill `.claude/skills/verify-save-restore` | 9c620e19^ (PR #708): `death, read-back` throws, `dock, undock, write-ok, write-fail` holds no `lastDocked` fault; e65eed2e (PR #708 before its snapshot fix); d42b3a94 and 2bd8b429 (PR #1024 before Sage rounds 1 and 2): double adoption, an answered commit reinstated as uncertain |
| A second clearance request keeps a live grant and its berth; an engaged docking computer shows no refusal; a refused launch keeps its first `readyAt` until it launches or is cancelled. | `checkDockingModel` (`tests/helpers/docking-model.ts`) over the real `requestClearance`, `tickDocking`, `DockingComputer` and `src/launch-hold.ts`, `tests/docking-model.test.ts`, `tests/launch-hold.test.ts`, skill `.claude/skills/verify-docking`; the read-only `DockingComputer` fields (TS2540 on a direct write) | f49c49f6^ (PR #520): `live-grant-kept` after `request, request`; #596 (582773c8) and #314 (da80923a, PR #319) re-applied on main, since neither parent has the module the fix created: `engaged-shows-no-refusal`, `refused-launch-keeps-first-ready-at` |
| A keyup that reaches the game clears its key and the key its code was pressed as; a blur, a hidden tab or a screen opening clears every held key until a fresh keydown; `keysPhysicallyDown` changes only on a keydown or keyup. | `HeldKeys` and `clearOnFocusLoss` (`src/held-keys.ts`): no public release, `route` applies it before returning; `checkHeldKeysModel` (`tests/helpers/held-keys-model.ts`), `tests/held-keys-model.test.ts`, `tests/held-keys.test.ts`, skill `.claude/skills/verify-held-keys` | 24d9aff1^ (PR #1332) re-applied on `src/held-keys.ts`: `release-clears` after `down KeyD plain, up KeyD option`, `focus-loss-clears` after `down KeyD plain, blur`; #391's release under Meta: `release-clears`; #710: `physical-cleared-only-by-keyup` with one shared set; #349 (799b0ef2^): `this.keys.delete(route.key)` is TS2339 |
| A backticked `src/` or `scripts/` path (with an optional `:line`), SCREAMING_CASE constant or `CONST.member` in `docs/specs/**/*.md` or `CONTEXT.md` names something that exists; when the code is renamed, the doc follows or the name goes back. | `docMisses` (`tests/helpers/doc-identifiers.ts`), `tests/doc-identifiers.test.ts`, with the `tests/doc-identifiers-baseline.json` ratchet that may only shrink | c68e8623 (PR #1023): `docs/specs/inter-system-traffic.md:305,367` cite `WITCHSPACE.RING_HULL_RATIO`, which no module defines |
