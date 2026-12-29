# A tip from someone you helped: node #1456

A rescued captain, or the buyer of a first-hand flight recording, tells the pilot about one posted job in another system. The rules are in `docs/specs/missions-and-requests.md` §6.

## Where it lives

- `src/follow-up.ts` decides who tips, about what, and when a tip closes.
- `needElsewhere` and `needAt` in `src/arcs.ts` find the offer in the station boards.
- The record is an ordinary `arcsById` entry, so capacity, the Journal, the Board line and death restore come from the pursuit code.

## Defaults

Default: The captain tips only a Procurement need, because a Courier job is always posted and is not an unmet need.
Default: The buyer tips only a Courier job.
Default: Submitting the original recorder to the refinery is not a sale, so it earns no buyer's tip.
Default: One buyer's tip per incident, from the earliest buyer who still trusts the pilot.
Default: The interval is `DERELICT_SALVAGER_S`, counted from the introduction or the sale.
Default: A tip takes one of the three pursuit slots.
Default: The save version is not raised. `followUp` is an optional field on a new id, and records without it read as before.
Default: A Procurement tip is withdrawn when the station no longer posts the goods it named.
Default: `followUp` holds the family with those goods, or with the buyer who gave the tip.

## Live probe

`npm run probe:one -- arcs`, second section, a guided new game at seed 1. The fixture moves the clock to the first freighter's loss, identifies it, puts the pod and recorder aboard and sets a Food shortage one jump out. Docking, the sale, the passage, the decline, the jump, the job and both reloads are the game's own, except that the Food is put in the hold rather than bought.

| Case | Result |
|---|---|
| Captain home at CEEDAR, recording sold at DIRA | two dated tips, 2 of 3 pursuits |
| Buyer's tip declined, then reload | stays declined; captain's tip stays open |
| Jump to the named system and dock | the station posts the Procurement job |
| Deliver and report | pays 95 Cr, the job's own pay; tip concluded |
| Reload | both tips read in Past |

The screenshots are `06-personal-tips.png` and `07-personal-conclusion.png`. They are not committed.
