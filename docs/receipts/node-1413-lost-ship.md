# Node #1413: the lost ship

The death sequence uses wall time while flight is held: 0.7 seconds of unpowered
panels, a 3-second outside shot and a 0.5-second fade. The outside shot waits for
the death restore to settle. A fresh key, pointer or pad edge after the initial
hold skips to the existing dark frame; an unsettled restore still finishes before
reload. The restored save and its carried cause are ready before the outside shot.
An early carry is marked unseen, so a manual reload during that shot starts its
reading clock when the dark frame actually appears.

The existing cabin faces and lamp intensities provide the power loss. The hull
is shown for 0.15 seconds before the existing kill explosion and its audio cue
start together. Its own elapsed time drives the effect, including during the
fade. The fixed camera eye is twice the final cloud radius from the hull, with
a slow roll. Clearance reads the simulation's solid poses; rocks use conservative
envelopes. If no acceptable eye exists, the panels fade without an outside shot.

## Capture for the pull request

Canonical view: `lost-ship-explosion`, registered against lever 1413.

- Image: `/tmp/seelite-node-1413/canonical/after/lost-ship-explosion.png`
- Sheet: `/tmp/seelite-node-1413/canonical/index.html`
- Manifest: `/tmp/seelite-node-1413/canonical/after/manifest.json`
- Renderer: ANGLE Metal, Apple M5 Pro; 1440 × 900.

The image shows the courier explosion at effect age 0.4 seconds. Capture files
stay outside the repository. The principal's visual review follows the merge,
under the node's recorded exception; this receipt does not claim that review.

## Verification scope

The new browser contract is `probe-death-sequence.mjs`. It exercises real raider
gunfire and a station collision, watched beats, held and fresh input, a delayed
restore, a reload during the outside shot, the death cost, no-save, restore
failure, permadeath and an enclosed camera fallback. The existing death,
death-wreck and kill-explosion contracts cover the neighboring paths.

The ranger worker runs these affected contracts under the task's explicit
browser scope. The repository selector expands shared `main.ts` changes to all
probes; these focused runs are not a full browser-suite result.

The one full host `npm test` run recorded 8,944 passes and three source-assertion
failures: the broad empty-solids guard, the cabin getter's mutation fixture and
the new probe's default-layout label. The implementation was adjusted with all
three assertions intact, and their test files were rerun with the sequence tests.
The full suite was not repeated, following the worker contract.
The final recheck passed 119/119 tests across four files; its log is
`/tmp/node-1413-final-rechecks.log`. Final build, typecheck, format and lint passed.

Browser evidence: `/tmp/node-1413-sequence-final.log` (21/21),
`/tmp/node-1413-neighbor-probes.log` (death and kill-explosion both passed), and
`/tmp/node-1413-final-death-probes.log` (death-wreck 6/6). The quarantined death
probe needed 611.7 seconds alone; its first run hit the 600-second launcher cap.
