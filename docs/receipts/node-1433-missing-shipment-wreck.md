# Missing freighter wreck — node #1433

Authority: [Missing freighter, stage 1](https://github.com/jcfischer/seelite/issues/563), D34, and the principal's instruction to deliver autonomously.

A lost shipment projects one freighter derelict from its incident row. It is anchored as flight anchors a frame: the nearest body within the near layer at the loss position, else the star. It reuses the derelict mesh, container mesh, tether layout, tumble, collision proxy and contact. It is not a derelict slot or a death wreck, so scoops, Salvage jobs, sweeps and compaction never see it.

A flown identification writes `identifiedAtS` and a dated, sourced observation on the incident row. The replacement vessel reuses the original carrier key, so no knowledge row is written under it.

Default: The wreck stays until the incident is resolved; a held item only removes its tether, so a death that returns custody finds the hull still there.
Default: The display id is `<system>:missing-freighter` and the contact keeps the derelict's source name, so it collides with no carrier key.
Default: Identification uses the derelict ranges and earns the existing once-only "wreck" exploration kind.
Default: A fitted scanner gives the same pre-identification bearing and strength cue as for any derelict, with no range or position.
Default: The three tether labels are one line on the existing wreck cue, shown only for an identified wreck inside identification range, with or without a scanner.

Verification:

- `tests/missing-shipment-wreck.test.ts` covers hidden, approached, identified and completed states, reload, time advance past vessel replacement, and an unrelated salvage slot.
- `probe:one -- derelict` (GPU) flies from 11 km to inside 10 km, checks absent then selectable contact, three tethers, and frame and identification after a page reload.
- Nothing was judged visually. The added cue line is for the principal to look at before merge.
