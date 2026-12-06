# Node #1397: save-envelope comment removal

## PR body handoff

Remove all 122 `seelite/no-comments` suppressions in `src/save-envelope.ts`.
Preserve exported documentation by moving member docs onto their exported
interfaces, moving the module introduction onto `SaveEnvelope`, and combining
the seven schema-version docblocks. Replace the nested request-version ternary
with typed inline dispatch, preserving migration and validation order. Remove
only this file's entry from `eslint-suppressions.json`, including its six
stacked-doc suppressions and one nested-ternary suppression.

The 122 comment hits comprise 10 narration or banner removals, 97 constraint
comments covered by the tests below, and 15 documentation relocations. There
are no external-constraint keeps or deferred removals. The six stacked-doc hits
are separate from those 122 comment hits. No public API, save schema or gameplay
behavior changes.

## Removed constraints and their tests

Copy this mapping into the PR body. Test names below are literal names in the
listed files. Several adjacent comment lines describe one constraint.

| Constraint | Enforcing test |
| --- | --- |
| The world and commander share one checksum. | `tests/save-envelope.test.ts`: “obligation 2: the hash spans both halves, so a graft fails” |
| Check the original outer checksum before parsing either half. | `tests/save-envelope.test.ts`: “the outer checksum fails before either malformed half is parsed” |
| Migration preserves input bytes; unsupported records remain available. | `tests/requests-save.test.ts`: “verified schema 2 migrates a copy to empty journal; corrupt and unsupported originals stay untouched” |
| An empty v3 journal migrates; retired trial content is refused. | `tests/requests-save.test.ts`: “a schema 3 journal migrates when empty and is refused when it is not” |
| Lift v4 cargo offers before validating the current journal. | `tests/requests-save.test.ts`: “a schema 4 journal lifts its flat cargo fields into an operand” |
| Delete v4 flat keys rather than retaining them beside the operand. | `tests/requests-save.test.ts`: “a lifted schema 4 record re-serializes as a native current version” |
| Refuse an operand inside a v4 offer. | `tests/requests-save.test.ts`: “a schema 4 offer carrying an operand is refused by name” |
| Preserve hostile row keys through migration so validation can refuse them. | `tests/requests-save.test.ts`: “a v4 offer keyed __proto__ is refused, not silently dropped” |
| Seed a new commander's ladders without paying for its starting system. | `tests/ladder-save.test.ts`: “a new commander starts at zero, seeded with where it starts” |
| Producer and cargo key order cannot change serialized bytes. | `tests/save-envelope.test.ts`: “commander producer and cargo key order cannot change serialized bytes” |
| Preserve entrusted cargo obligations alongside credits and requests. | `tests/requests-save.test.ts`: “Requests and credits round-trip under one hash at every stage” |
| A pre-v9 save cannot carry derelict rows. | `tests/derelict.test.ts`: “a version 8 save carrying a derelict row was assembled, and is refused” |
| Rates default to rest before v8, reject an early field, and are required and preserved from v8. | `tests/rates-save.test.ts`: “a version 7 record loads at rest”; “a version 7 record carrying rates was assembled, and is refused”; “a current record without rates is truncated, and is refused”; “a tumbling save round-trips its rates” |
| Legacy ladders start at zero, keep possessions, and include the world's visited systems. | `tests/ladder-save.test.ts`: “a v6 record migrates at zero, seeded, and keeps what it owns”; “a v6 migration seeds every system the old world marks visited” |
| Optional legacy forbids do not reject current saves; forbidden keys are named. | `tests/save-envelope.test.ts`: “obligation 1: every field of both halves survives a round trip”; `tests/first-day-save.test.ts`: “every older version carrying the key is refused by name” |
| Cargo keys must name known commodities. | `tests/save-envelope.test.ts`: “the commander record refuses a cargo key that is not a commodity” |
| Missing dock identity is a truncation; explicit null means undocked. | `tests/save-envelope.test.ts`: “an omitted dockedAt is truncated rather than an undocked commander” |
| First-day choice defaults to free before v6, is retained from v6, and cannot be omitted from current records. | `tests/first-day-save.test.ts`: “a version 5 record, which has no choice, loads as free”; “a version 6 record keeps its choice (#564 made 6 legacy)”; “a current record without the key is truncated, not free” |
| Legacy transaction sequences start at zero; current sequences must be present, nonnegative safe integers. | `tests/save-envelope.test.ts`: “a v15 record loads with txSeq 0”; “a v15 record carrying txSeq was assembled, and is refused”; “a v16 record without txSeq is truncated, and is refused”; “a negative, fractional or unsafe txSeq fails parseSave” |
| Both location indices must be in range. | `tests/save-envelope.test.ts`: “an index that parses but cannot be restored is refused here” |
| Missing current ladders are truncated; basis names known goods actually aboard. | `tests/ladder-save.test.ts`: “a current record without the key is truncated, not zero”; “a basis for a good that is not a commodity, or not aboard, is refused” |
| Sweep provenance is validated against the loaded world. | `tests/system-sweep.test.ts`: “bad provenance, clocks, references and point geometry refuse on load” |
| Clamp fuel and drive charge to their hull ceilings; retain fitted-tank fuel. | `tests/hull-reach.test.ts`: “a saved tank or charge above the hull's is clamped on load, not refused”; `tests/fuel-tank-capacity.test.ts`: “a courier saved full at 9 LY with a tank loads at 9” |
| Refresh station labels while preserving accepted operands and input bytes. | `tests/requests-save.test.ts`: “requester labels refresh by CarrierKey without rejecting or changing the stored input” |
| Both requester and report station must exist in the generated world. | `tests/requests-save.test.ts`: “request journal cannot reference a nonexistent generated requester”; “a valid requester cannot hide a nonexistent generated report station” |

The existing test named “a v16 record without txSeq” exercises a current-version
record. This receipt does not claim it supplies a historical v16 fixture.

## Design and independent review

The how trace checked the emphatic claims against the implementation and tests,
rather than treating comments as evidence. It identified missing direct checks
for an omitted dock identity, the system-index ceiling, and a nonexistent report
station. Those checks were added before the production edit. The label test now
also changes a saved operand and both station labels.

The architect comparison considered inline dispatch and a private helper.
Inline dispatch keeps policy at its existing site and adds no function. It
moves request evaluation only across the allocation of an empty array, with no
fallible operation between dispatch and the return. A Claude Opus design judge
preferred the helper to protect against hypothetical future reordering. The
inline choice keeps the present change smaller. The two agent candidates used
the available OpenAI model family; a Claude CLI supplied the third candidate
and cross-family judgment. The third candidate was assessed only from the
supplied source, because its claim about the worktree was not verified.

Independent reviewer `/root/slice_review` returned PASS after checking every
classification and the updated diff. Its three findings were addressed: the
relocated orientation documentation now points to `SaveEnvelope`, checksum
precedence has a direct test, and serialization checks producer object order
as well as cargo order. The reviewer independently ran the final two changed
test files: 52 passed, none failed.

## Verification evidence

Before production edits, 110 affected tests passed. After the implementation,
199 tests across 13 affected files passed. After the final review additions,
the two changed test files passed all 52 tests.

Four targeted mutations each failed its matching test: accepting omitted
`dockedAt`, removing the system-index ceiling, removing report-station lookup,
and removing cargo sorting. All mutations were restored.

The file passes ESLint with an empty suppression file. Pruning removes only
its suppression entry. Transpilation with comments removed confirms identical
executable output outside the reviewed request dispatch. All exported
documentation content is preserved through relocation and consolidation,
with the corrected orientation pointer.

The worker's final report supplies the full host-suite and selected browser-gate
results. The browser runner requires committed HEAD, so that gate runs after
the implementation commit. This internal change is not a major change under
`src/changelog.ts` and adds no public changelog entry.

Deleted comments carried references to nodes #46, #89, #183, #411, #443, #453,
#554, #926 and #936. Their constraints are mapped above; schema-version notes and
exported API references remain in the source.
