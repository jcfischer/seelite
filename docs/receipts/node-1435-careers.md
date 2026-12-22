# Node #1435 — optional career investigations

Authority: [Missing freighter, stage 1, D34](https://github.com/jcfischer/seelite/issues/563)
and node #1435's principal instruction to deliver autonomously, with the stated
defaults: first banked promotion per career, existing cockpit controls, and
attack direction estimated only from recorded bearings. The supervisor should
carry this authority and the defaults into the PR.

Reports in the cockpit Journal offer a market comparison at trade rung 1, a
beacon interpretation at exploration rung 1, and damage reconstruction at combat
rung 1 after flown identification. The action handler rechecks the banked record
and incident identity. Pending credit grants nothing. No job access, prices,
reward, hostility, flight model or saved schema changes.

Default: Market quotes are session observations of the visible docked Market,
because the existing save has no historical market-quote domain. Each quote names
its source and observation time. Without a quote, the report identifies the
shipment origin and explicitly leaves current stock unknown. Reloading loses
session quotes and interpretations; it preserves the original incident and clues.

Default: Beacon interpretation chooses the containing half of the stored sweep
band, because that halves uncertainty without making a target or changing the
original sensor observation. Repeated actions do not repeatedly halve it.

Default: Damage reconstruction reports inconclusive, because the production
incident stores pirate damage and an unidentified attacker but no observed
bearings. It does not invent a direction or identify an unseen attacker.

Default: Keep the incident report available after identification until resolution,
because damage reconstruction is an action on the report after approach.

Verification includes the production report and handler with banked records in
`tests/missing-shipment-careers.test.ts`, including no careers, each career, all
careers, pending credit, exact trade credit, stale identity and a novice's ordinary
proximity identification and scoop recovery. Existing clue, pickup, report-view
and import-cycle tests also cover the change.

The implementation uses the existing cockpit button styles. Merge remains held
for the principal's visual judgment and approval of the changelog sentence.
Sage review and PR creation belong to the supervisor under this worker's SOP.
