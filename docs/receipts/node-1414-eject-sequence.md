# Node #1414: eject sequence

Eject now uses the lost-ship presentation clock with its own 2.5 s outside shot.
The cockpit panels go dark for 0.7 s, the intact hull recedes without engine glow
or navigation lights, and a 0.5 s fade reaches “You ejected.” No player explosion
or explosion cue starts. The pod tries the ship's up axis first, then the other
axes in a fixed order; a thin box spanning the path checks the live solids. If
all paths are blocked, the panels fade directly to dark.

The eject ends its simulation tick immediately. Without this return, the rest
of that tick moved the hull after the camera anchor was captured; the live
projection assertion caught the hull leaving the frame even though its visible
flag was true.

## Verification

- Focused headless run: 100 tests passed across the death sequence, death frame,
  canonical view set and changelog tests (`/tmp/node-1414-focused.log`).
- Hardware `probe-eject`: 48/48 checks passed at code commit `22419157`
  (`/tmp/node-1414-probe-final2.log`). It samples every beat, checks the projected
  hull stays in frame, checks lights and the absence of explosions/cues, ejects
  with full hull and no fuel, reads a dock after a real reload, and exercises a
  pending write plus skip, failed write, closed tab, enclosed path and permadeath
  through the Commander overlay.
- Hardware `probe-death-sequence`: 21/21 checks passed at the same code commit
  (`/tmp/node-1414-lost-ship-probe.log`).
- Typecheck, build, format, Biome lint and comment lint passed. The build's
  distribution-size check passed.

Both browser probes reported the Apple M5 Pro hardware renderer. These are
focused runs, not a full browser suite. The repository selector expands this
change to all probes because of Game/boot wiring; the worker SOP reserves that
full run for the supervisor. Selection is in `/tmp/node-1414-selection.log`.

## Captures for the PR

The new canonical entry is `eject-receding-ship`, covering node #1414. The final
selected contact sheet is `/tmp/node-1414-final-views/index.html`; its frame is
`/tmp/node-1414-final-views/final-node-1414/eject-receding-ship.png`.
The live watched eject is `/tmp/node-1414-eject-receding.png` and its dark frame
is `/tmp/seelite-death-frame/held-eject.png`. Captures stay outside the repository.

The principal's 2026-12-16 exception permits the visual review after merge;
this receipt does not claim approval by eye.

The required full host `npm test` run passed once before the final receipt
commit: 8,965 tests across 538 files, 153 snapshots, zero failures
(`/tmp/node-1414-full-test.log`). No full browser suite was run by this worker.

## Sage round 1

The sequence now reads its outside duration, explosion, flash and hull-through-fade
settings from one frozen profile per cause. The quit probe uses the same fresh
context setup as the failure, permadeath and enclosed cases, with its own close
and resume block. The game and eject sampler share `isShipLight`, which reuses
the drive-glow naming predicate from `src/ship-mesh.ts`.

The existing sequence and view-set pins passed before and after the refactor:
81 tests, zero failures (`/tmp/node-1414-review-baseline.log` and
`/tmp/node-1414-review-focused.log`). Typecheck, format, both lints and build
passed (`/tmp/node-1414-review-build.log` for the build).

The hardware eject probe passed 48/48 checks after the refactor
(`/tmp/node-1414-review-eject.log`), including the extracted quit/resume path.
The shared lost-ship sequence probe passed 21/21
(`/tmp/node-1414-review-death.log`). Both used the Apple M5 Pro hardware renderer.
These remain focused browser runs; the supervisor owns the full browser gate.
The watched receding-ship capture was refreshed at
`/tmp/node-1414-eject-receding.png`.

The required final full host test run for this review pass passed once:
8,965 tests across 538 files, 153 snapshots, zero failures
(`/tmp/node-1414-review-full-test.log`).

## CI pass: changed-line mutation coverage

`npm run test:mutation:changed` at `c7f1173c` reported 13 surviving mutants in
`src/death-sequence.ts` (`src/changelog.ts` killed 3/3). Two of those survivors
exposed an enclosed-eject defect: when `ejectCamera` returned `null` because
every axis was blocked, `DeathSequence` skipped `"outside"` and entered `"fade"`,
where `hullThroughFade: true` still reported `hullVisible === true` while the
camera remained in the cockpit. `CAUSE_PROFILE` drops `hullThroughFade` and
`DeathSequence.hullVisible` now requires `endCamera !== null`, keeping the
receding hull visible through an outside fade and hidden whenever no outside
shot exists.

`ejectCamera` also pairs each candidate axis directly with its frame `up`
vector instead of branching on a `0.95` dot threshold over fixed ship axes.
`tests/death-sequence.test.ts` now checks `hullVisible` across `power-loss`,
`outside`, open and enclosed `fade`, and `dark`, asserts the pod camera's
halfway interpolation and final distance, and walks all six ship-axis fallbacks
with their `startPos`, `pos`, `forward` and `up` vectors.

- Pre-commit Stryker check on `src/death-sequence.ts` killed 64/64 mutants with
  zero survivors and no new Stryker suppressions.
- Hardware `probe-death-sequence` passed 21/21 checks in 252.2 s, and hardware
  `probe-eject` passed 48/48 checks in 275.5 s (`/tmp/node-1414-ci-eject.log`),
  both on the Apple M5 Pro renderer.
- Typecheck, Biome format, Biome script lint, ESLint comment lint, launcher
  wiring, production build and dist-size gates passed.
- Final full host `npm test` run passed once before commit: 8,966 tests across
  538 files, 153 snapshots, zero failures.
