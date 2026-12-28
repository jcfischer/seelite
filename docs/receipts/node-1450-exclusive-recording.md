# An exclusive flight recording and a broken promise: node #1450

A merchant pays double for a flight recording that nobody else has had. The pilot promises to give it to nobody else. A broken promise costs the pilot that merchant's private tips, and only once the merchant hears of it.

## Where it lives

- `src/recording-promise.ts` owns the length of the promise and of the penalty, and the questions asked of a promise at a given time.
- `src/breach-report.ts` owns how news of a breach travels, the notices and Journal lines, and `tipsWithheldUntilS`, the one place that says whether a merchant trusts the pilot.
- `src/recording-market.ts` prices the two sales and writes their terms.
- `FreighterIncident` in `src/freighter-incident.ts` holds the open question. It is not saved, and leaving the berth drops it.

## Defaults

Default: The exclusive bid is double the ordinary bid.
Default: The promise and the penalty each last as long as one salvage window. The length is a constant of its own.
Default: Only the affected merchant buys exclusivity. A lawful authority does not.
Default: A private tip is the refinery's own report of an overdue freighter. No other private tip exists in the game. A carrier's relay, a sweep, public bulletins, rewards and legal heat do not change.
Default: The merchant hears of a breach the way station reports travel since #1442: the pilot's ship carries the authority's record to another lawful station and back. A pilot who never does that is never found out.
Default: The penalty runs once, from the time the merchant hears. Further relays change nothing.
Default: Giving the copy to the authority for free breaks the promise too. Handing the original to the refinery does not, because the merchant already has the recording.
Default: A transfer after the promise has ended is an ordinary one. A breach made before that can still be discovered afterwards.
Default: An undiscovered breach keeps its incident in the save, without a time limit, until it is heard and the penalty is over.
Default: `buyer` and `beneficiary` hold the role, as #1446 already saved it. The station is the destination in the incident's binding.
Default: Receipts keep `exclusive: false`. That flag means that the copy was surrendered; the promise carries the exclusivity.

## Saves

`breach` and `untilS` are two optional fields of an `IncidentPromise`. A save without them reads as before. `untilS` keeps the agreed end, so a later change of the window does not change a promise already made. The parser refuses a breach without a matching receipt, outside the promise's time, or heard before it was carried. A stored breach cannot be removed or changed, only completed.

## Live probe

`npm run probe:one -- requests`, on the page opened with `gameUrl(origin, { seed: 1 })`. The incident is the home system's first lost freighter, from CEEDAR to the refinery DIRA. The fixture puts the recorder aboard, moves the clock and picks the next overdue freighter; every sale, docking and reload is the game's own.

| Case | Cash | The merchant's tip at DIRA |
|---|---|---|
| Exclusive terms on screen | 100.0 Cr, unchanged | not asked |
| Exclusive sale, 120.2 Cr against an ordinary 60.1 Cr | 220.2 Cr | not asked |
| Secret breach: copy sold to the authority for 15.0 Cr | 235.2 Cr | given |
| Relayed breach: carried to CEEDAR and back | 235.2 Cr, also after a reload | withheld for 8 h, with the merchant's notice |
| Promise ended, then sold to the authority for 7.5 Cr | 227.7 Cr | given |

The screenshots are `19-exclusive-terms.png`, `20-breach-warning.png`, `21-breach-carried.png` and `22-tips-withheld.png`. They are not committed.
