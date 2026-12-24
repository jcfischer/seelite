# Node #1440: the survivor's voluntary trip home

## Fixtures

- Headless (`tests/survivor-passage.test.ts`): seed 47, galaxy 0, system 2, the
  reserved missing freighter. Production `handOverEnvelope`, `SaveStore.commit`,
  `holdingsAfterDeath` and the till drive it.
- Browser (`scripts/probe-requests.mjs`): seed 1, the boot system's missing
  freighter. The checkpoint is the world with the pod aboard, before the rescue
  dock. One branch accepts and flies home across reloads; the other declines.

## Results, 2026-12-23

- Accept branch: 0 t before the press, 1 t after it, 0 t at home with one
  introduction. Decline branch: 0 t, no promise, no second offer.
- `npm run probe:one -- requests` is **red on this branch and on its base
  `de529ad7`** at "every term is visible before acceptance", which stops the run
  before the shipment section.
- With only that check forced to pass, in an uncommitted copy: base 80/80;
  this branch 83/83 on the last complete run. One earlier run was 82/83, red at
  "Communications carries the relayed report", and one stopped with the dev
  server refusing a reload.

## Defaults

- Home is the voyage's `from` station.
- The passenger takes 1 t of hold, as the sealed pod does. There is no berth
  hardware.
- The offer waits at the rescue dock until accepted or declined.
- A passage ends early at any lawful dock other than the rescue dock and home.
- The survivor becomes a contact at acceptance, because the saved passage
  promise requires one. The introduction is added on arrival only.
- A destroyed or out-of-range home is not offered. A disabled one is.

## Base merge pass, 2026-12-24

Merged `origin/main` and retained its multiple incidents per galaxy. Passage
commands, custody, automatic landings and the browser fixture now select the
incident by voyage identity. A two-incident regression accepts one passage and
declines the other, reloads, and verifies that only the accepted one occupies
capacity and earns an introduction. Removed the superseded identity adapter.

- Typecheck and 60 focused rescue/passage tests pass.
- Full host suite: 9,526 pass, one failure in
  `tests/field-flight-collision.test.ts`, the worker-stall comparison: 281.36 ms
  against a limit of 279.58 ms. That test and its field/rock implementation are
  unchanged from `origin/main`. Isolated checks passed on both an `origin/main`
  fixture (357 ms inline, 25 ms worker) and this branch (274 ms inline, 31 ms
  worker); the full-suite failure was not reproduced in isolation.
- Final changed-line mutation run: five files, 268 mutants, zero survivors.
  `src/main.ts` was skipped by the runner as browser code.
- Logs: `/tmp/node-1440-full-test.log`, `/tmp/node-1440-final-targeted.log`,
  `/tmp/node-1440-base-timing.log`, `/tmp/node-1440-branch-timing.log`,
  `/tmp/node-1440-mutation-final.log`.
- Browser probes were not rerun in this base-only merge pass. The browser results
  above remain historical evidence; this pass does not claim a new browser pass.

Default: Passage actions identify the voyage explicitly, because several
incidents can now share a galaxy.
