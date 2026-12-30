# One voyage flown two ways: node #1464

<!-- glossary-ignore: beacon, tow, slot, scoop -->

One pirate attack is replayed from one saved checkpoint. In the first flight the pilot fights it off. In the second the pilot stays docked, recovers the wreck late and follows the tip that the recording earns. No game code changed.

## The checkpoint

`npm run probe:one -- missing-freighter` writes it to `/tmp/node-1464-checkpoint.seelite-save.json`. It is a guided Commander at seed 41, system ESBERE, docked at the refinery ONBEEN. The voyage is 12 t of Machinery from ENRAAN, `101:station-trade/traffic-00`, voyage 0. It was saved at 255 s of game time and the attack starts at 297 s.

The fixture sets one thing before saving: the galaxy counts one incident as already heard, so this voyage is attacked and not lost at once. A guided game reaches such a voyage after several jumps.

Loading a docked save flies the run-in again, which the game already did before this change. The imported game therefore reads about 336 s, and the attack is already on.

## Flying it yourself

Start the game, choose `Import a Commander from a file…` and pick the checkpoint. Import it again, under another name, for the second flight.

**Fought off**

1. Press Enter to launch.
2. Press 1, click `Distress beacon` on the Navigation list, press 2.
3. Put the nose on the beacon and press J to cruise. Cruise drops beside the two ships.
4. Put the nose on the raider and hold Space in gun range until it is destroyed.
5. Wait for the freighter to arrive, then dock at ONBEEN. The Journal says the freighter got away.

**Left alone**

1. Stay docked. At 597 s the freighter is lost. The Board reports the overdue shipment and the shortage.
2. Wait until about 25 minutes of game time (20 minutes after the attack began), launch, select the beacon and cruise to it.
3. Scoop the survivor pod, the tonne and the recorder, then dock at ONBEEN.
4. In the Journal, decline the passage, copy the recording, sell it to the merchant, submit the recorder and return the tonne.
5. Launch and dock at ONBEEN again. The Journal holds one tip from the merchant, for a delivery at RIXEENOR in CEANIS.
6. Jump there, dock, accept the job on the Board, deliver and report it.

## Observed

Game seconds, from the probe on 2026-12-29. The script points the ship exactly, so a hand-flown run takes longer.

| Fought off | | Left alone | |
| --- | --- | --- | --- |
| Cruise to the ships | 27 s | Import to loss | 262 s |
| Firing until the raider is destroyed | 40 s | Cruise to the wreck | 27 s |
| Cruise start to freighter freed | 72 s | Tip job paid | 231 Cr |
| Freed to arrival | 52 s more | | |

| Ending | Freighter | Refinery | Recovery | Tip |
| --- | --- | --- | --- | --- |
| Fought off | delivers | no shortage once it arrives | none offered | none |
| Left alone | wreck | short of Machinery by 10 t | pod, tonne, recorder | one, from the recording |

## Failure cases met while building it

- **Flying from ENRAAN, behind the freighter, the pilot does not reach gun range.** The Courier, freighter and raider have the same top speed. In one trial the range held near 72 km for over 200 s. This is why the checkpoint is at ONBEEN, which the freighter flies toward. Tuning is outside this node.
- **Leaving for the wreck right after the loss met an interdiction.** Raider 02 stopped the Courier 300 km short, and a pilot who did not fight back was destroyed. Leaving 20 minutes after the loss met none.
- **A pilot already loitering outside at onset sometimes saw the attack cancelled.** The checkpoint keeps the pilot docked until it starts.

## Hooks the script uses

Docking, the approach to each tether and the two jumps after the tip are the hooks the earlier freighter flights use. The script also steps the game clock in ordinary frames instead of waiting. Cruise, steering, throttle, firing, target selection and every station and Journal action are the game's own. No result is written into the save.

## Verification

- `tests/incident-flight.test.ts`: both endings from one saved checkpoint, refused and repeated steps, passage accepted and declined, the tip, save boundaries, and the failure and accident controls (systems 18 and 24, seed 47).
- `npm run probe:one -- missing-freighter`: 95 of 95 checks on the hardware renderer.
- Screenshots: `/tmp/node-1464-defended.png`, `/tmp/node-1464-shortage.png`, `/tmp/node-1464-tip.png`. They are not committed, and no visual change needs approval.
