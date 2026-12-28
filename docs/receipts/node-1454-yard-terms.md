Node #1454: manufacture quotes, held off until #1428

Deterministic bills use the existing hull mass and module size/grade. Hulls use ceil(dry mass/10) Alloys, ceil(Alloys/5) Machinery and one Computers tonne. Modules use size tonnes of Alloys and one Computers tonne for grade A. Existing catalogue, tech, role, reach, stock, law and ladder gates remain authoritative.

Default: Reference component costs are the current station ask through the existing market quote, because they follow displayed market repricing without another price table.
Default: Allocate whole credits; use the existing 25 Cr module price quantum as protection on hulls and fittings, because integer per-tonne charges make every displayed amount exactly spendable. Fractional residual remains in service.
Default: Assign proportional integer remainder in bill order, then tonne order, because replay needs no random draw.
Default: Retain existing list purchase-cost provenance for fittings, because manufacturing does not mint resale ladder credit.
Default: The optional ConsoleInput.manufacture switch defaults absent/false and has no URL control, because #1428 owns rollout.

Service is list less the smaller of reference material costs and positive list/resale spread less 25 Cr. Margin is floor(service/5); labour gets the rounding. Missing tonnes are priced by the displayed allocation for each tonne. A narrow spread keeps list price, is flagged and consumes no contribution. Nonpositive purchase sources are unsupported by manufacture and remain on their legacy path. Contributions use exact commodity removal and never record a market sale. Consumption occurs before fit/hold checks and overflow sales; a refusal returns original input references. Quotes, cargo and fees share the existing production offer and transaction paths, including legacy Equipment.

No saved fields or migration were added. Existing cash/accounting, cargo and fitting purchaseCostCr serialize. The yard-terms test writes through SaveStore, creates a fresh store, reloads and resells; it compares the durable state with wire replay and tests repeat refusal.

Measurement: bun scripts/measure-industry.ts, JSON /tmp/node-1454-industry.json. Yard fixture seed 47, galaxy 0, game time 0, real generated station stock and real hull reach. Each row names system/station and slot/hull. Seven purchasable hulls and all 164 catalogue module rows carry bills, allocations per tonne, labour, margin, service, payable amount, immediate resale, trade-in and legacy wallet control. 143 fitting rows are compatible; 21 remain module-slot refusals. Across three supply arms, 450 accepted purchase/resale cycles are checked. Best fitting cash cycle -28 Cr; worst -7,875 Cr. No cash profit or trade progression credit. The original eight-world industry comparison remains unchanged.

The new economic effects are internal and off in normal play. No changelog entry: returning pilots see no default change. Screenshots are evidence for review, not human visual approval. The existing principal visual and merge gates remain required.

The provided worktree remains for the supervisor's verification and push, as required by the ranger task contract. No other worktree or branch was created. PR, Sage and merge are the supervisor/principal's responsibility.

Exact reference costs are lifted into the existing money ticks before proportional allocation and whole-credit flooring. A regression uses 6×38.4 + 2×43.6 + 50.4 Cr: the retained binary64 costs are below 368 Cr, so allocation is 367 Cr. This prevents rounding the reference budget upward. Enabled manufacture Equipment and Shipyard tabs repaint when component market prices change; the default redraw/focus behavior is retained.

Host verification: the one full npm test run completed with 11,930 passes and one stale test binding failure in tests/station-console-commit-repaint.test.ts. The fixture still supplied stationEquipmentScreen after the production wrapper became equipmentScreen; its binding was corrected. The final focused rerun, including that fixture, exact-price boundary, repaint, visible quote and durable save tests, passed 21 tests across three files. The full run was not repeated, following the ranger single-full-run rule. Typecheck, lint:comments, format and build pass. Logs: /tmp/node-1454-full-test.log, /tmp/node-1454-final-focused.log, /tmp/node-1454-lint.log, /tmp/node-1454-build.log.

Independent read-only review found and checked corrections to legacy Equipment disclosure, exact-price flooring, supported-item refusal detection and quote redraws; its final verdict found no remaining correctness gap. Sage on the eventual PR remains with the supervisor.
