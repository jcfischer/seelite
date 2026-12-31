# Node #1578: named people and stations remember the pilot

Status: built, in one pull request. The principal approved the goodbyes, the remark lines
of the Comms page and the refusal of a survivor whose ship the pilot attacked, on 2026-12-31. They are
in §11 of `docs/specs/communications.md`, and the rules are in §5.

## What is built

- `src/meeting.ts` holds a remark, its topics, the rule for a ninth one and its parser.
- `src/known-people.ts` owns a galaxy's list: who is in it, what is dropped when it is
  full, and the move of an incident's people when the incident is let go.
- `src/known-people-save.ts` checks a saved list.
- `src/incident-memory.ts` stays the record of anybody whose incident is kept. A contact
  can now hold the last conversation, remarks and where they went ashore.
- `src/people-talk.ts` turns those records into speakers: the opening, the topics, the
  place, and the approach-control thanks.
- `src/people-met.ts` lists the same people on the Comms page.
- The approved lines are in `src/pilot-lines.ts` and `src/pilot-topics.ts`.
  `tests/contact-memory.test.ts` compares them with §11 in both directions.

## What a pilot meets

- A survivor aboard can be hailed and counts on the pilot. One who was brought home, or
  is safe ashore, thanks the pilot in the first conversation and greets them after that.
- A survivor whose passage was broken off says so every time.
- A merchant holds the pilot to a running exclusive sale. After the news of a breach has
  reached them they say so and offer no tip, until the penalty is over.
- A station thanks the pilot once for its returned cargo or for a report they carried in.
- A survivor whose ship the pilot attacked refuses every hail and passes on no tip. The
  incident saves sustained fire or a missile hit, so it counts when somebody else destroys
  the ship. A stray hit does not count.
- "Heard of any work?" repeats the tip that is in the Journal. It opens nothing new.

## Saves

The new list and the new contact fields are optional. A save without them loads as
before and keeps its hash. Nothing is migrated.

An incident is now also kept while an introduction can still bring a tip. Everybody in
the list is therefore free to be dropped: first the station met longest ago, then the
person met longest ago.

`bun scripts/measure-save-size.ts` prints the size of a save with full lists.

A save written before this node does not say where a broken passage ended. That survivor
is listed under "You have met" and cannot be hailed.

## Checks

| Check | Command |
| --- | --- |
| Tests | `bun test tests/contact-memory.test.ts tests/incident-memory.test.ts tests/personal-followup.test.ts tests/comms-page.test.ts` |
| Save and restore model | `bun test tests/save-restore-model.test.ts` |
| Mutation | `npm run test:mutation:changed` |
| Browser, the people | `npm run probe:one -- people --show-output`, with `PEOPLE_SHOTS=<folder>` for pictures |
| Browser, the save | `npm run probe:one -- save --show-output` |
| Browser, every line fits | `npm run probe:one -- comms --show-output` |

`scripts/probe-people.mjs` stages its people: it makes an incident of the system and
plays the handovers through the game's own rules, then hails with the mouse. The breach
in it is marked as heard by hand. The headless tests of #1450 carry that news by ship.
