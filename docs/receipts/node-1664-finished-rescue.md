# A finished rescue leaves the Board: node #1664

A closed missing-freighter incident with nothing left to answer is no longer on the Board. In the Journal it is one dated line in Past. A survivor's request for passage home ends when the pilot next jumps out of the system.

## Where it lives

- `shipmentHandoffs` in `src/missing-shipment-handoff.ts` decides what an incident still shows: the whole report, the passage alone, or one past line, marked by `closedAtS`.
- `incidentPastLine` in `src/incident-history.ts` owns the words of the past line.
- `endOpenPassages` in `src/survivor-passage.ts` ends the requests. The `arrival` hold event in `src/holdings.ts` is its only caller.
- `src/requests-view.ts` draws the past lines after the past jobs, oldest first.
- The saved `rescue` gains an optional `unanswered: true`. A save without it reads as before, and the parser refuses any other value and a mark beside an accepted or declined passage. There is no migration.

## When an incident is closed

The existing rules decide, and this node did not change them.

- All three items are handed over: closed at the last handover.
- Salvagers cleared the wreck, eight hours after the loss: closed at that time, once the pilot holds nothing from it. Until then the full report stays.
- A disabled freighter: closed when it arrives or is towed.
- A freighter saved from an attack never had a report. It still has none, and no past line.

## Fixed on the way

After salvagers cleared a wreck, handing over the last item still aboard wrote a save that the parser refused, because the incident was not marked closed until the next clock step. `shipmentHandedOver` now closes it in the same write.

## Defaults

Default: Any jump ends every open request, not only one in the system left. A new request is always in the system the pilot is in. An older save can hold one from a system the pilot has already left, and it ends at the next jump.
Default: An accepted passage also shows alone, under the same heading, once the three items are handled.
Default: Away from the rescue dock the request keeps its line, with the existing line that says where the survivor is, and no buttons.
Default: A survivor who landed at home, or whose home is destroyed or out of jump range, has no request to wait for, so the incident is past at once.
Default: Waking at a dock after a death is not leaving the system.
Default: The past line stays neutral when the pilot destroyed the freighter.

## Limits

- A galaxy keeps the latest closed incident and those that still owe something (#1438). When a later incident begins, an older past line can therefore disappear.

## Not settled

The past lines, the heading `Passage home.` and the changelog sentence need the principal's approval, and so do the pictures.

## Verification

- `tests/finished-rescue.test.ts` and `tests/attacked-rescue-ends.test.ts` save and reload after each step: every cargo outcome, partial recovery, the jump, an accepted passage, a disabled freighter, attacks that the pirates or the pilot ended, and refused saves.
- `npm run test:mutation:changed`, in two shards: 187 mutants, no survivors.
- `npm run probe:one -- requests`, GPU: 93/93. It reads the Board and Journal with only the request left, after the passage home, after a refusal and after a reload. The jump is covered headless only.
- The headless suite in two shards: 11,601 pass, 0 fail. Format, lint, comment lint, launcher wiring, typecheck and build pass.
