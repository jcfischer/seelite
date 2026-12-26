# System sweep — node #482

Rare fields (node #1191) also emit a system-space sweep reading through this same sweep.
The stable field slot in its source ID is provenance, never a selectable target;
the row carries own-sensors source and the original observation time, without
coordinates or a named field contact. A sweep does not discover the field.
Discovery instead occurs within 1,000 km of its centre, with or without a scanner,
for all pilots. The per-galaxy discovered-ID set is independent of surveys,
deposits and field-generator versions. Charted fields remain public contacts.
Save schema 19 admits the new field reading and discovery domain; older saves
load unknown rare fields and refuse assembled discovery data or field readings.
The Navigation SYSTEM MAP caption is currently static, and the galaxy chart
plots systems only; rare contact visibility belongs to the shared selection
projection used by Navigation, scope and target markers.

## Belt discoveries (#1632)

In a system with a generated belt, each completed sweep charts one previously
unknown site until all sites are known. The panel names the site and offers a
separate Target button with the current range. It uses the same contact as
Navigation and leaves the current selection alone until the pilot presses it.
A subsequent sweep with no sites left reports that the belt is fully charted.
A saved reading alone cannot create a target. The charted site must still
resolve through the current system's selectable contacts.

## Operation

The Long-Range Scanner has a **Sweep** tab beside Navigation on the left
console. The tab appears only while the module is fitted. One explicit press
starts a ten-second charge on the game clock; release, changing tabs and looking
away do not cancel it. It consumes no drive charge. Cruise engagement (including
spooling), docking and leaving the system break the charge. A new press starts
from zero. Cruise and docked actions refuse with a readable reason.

Completion reads the current system once. Operational active pirate relays name
the watched station's surrounds. Active derelict slots produce one salvage
reading each. Operational raider slots produce **one** pressure region, around
the outpost where one exists, otherwise along the system's **cruise lanes**
(node #769): raiders have no standing position, and a cruise leg is the only
place the leg law brings one. Disabled ordinary
carriers and repair tenders are never sweep sources. Derelict hull placement and
capital content are separate builds. Node #732 gives a derelict a pose beside a
planet or moon (`derelictPose`), but a derelict region still names system
space, with no body and no position. The sweep does not author their placement
or their close cues.

`CommanderRecord.sweepReadings` holds **Sweep readings** (`SweepReading`): a stable id
names the galaxy, system and source; the row records `own-sensors`, observation
time and a named region. This ledger is distinct from Requests' retained
`SavedLead`: it has no confirmation action or state. No coordinates, identified reference,
condition snapshot or target id is saved. Region rows are plain reading blocks,
visually separate from Navigation's selectable contact rows. They have no
target control, contact registration or marker path.

The per-galaxy `KnowledgeRow` remains the only discovery/condition authority
(`missions-and-requests.md` §1). Sweep code invokes no knowledge writer. The
existing fitted relay cue appears inside `RELAY_SIGNAL_RANGE_KM`; flown
identification inside `RELAY_IDENTIFY_RANGE_KM` alone makes it a contact.

Age is derived from the saved observation time using the same formatter as the
Identity Scanner. At one hour the row adds **STALE**. Looking at the tab cannot
refresh it. A past reading remains even if its source disappears; the next
completed sweep replaces only this galaxy/system's readings, including
absences, as `salvage.md` S22 requires.

## Raider pressure strength — node #769

A pressure row reads a **strength**, light, moderate or heavy, and never a
count (#468 D5: a region of pressure, not a roster of ships). The strength
buckets `raiderLegMeetChance` in `raider-slots.ts`: the leg law's chance for the
system's government, times the share of its raider slots that are operational.
That product is what a law leg delivers, because `scheduleEncounter` does not
move a draw from a down slot to another. The edges are
`PRESSURE_HEAVY_CHANCE` and `PRESSURE_MODERATE_CHANCE` in `system-sweep.ts`;
at full strength they read governments 0–2 heavy, 3–5 moderate and 6–7 light,
and every reachable product sits clear of both edges.

Rulings taken at the build, open to the principal:

- **Three levels.** Two would leave a downed raider invisible everywhere but
  at one edge.
- **Destroyed or repairing raider slots lower the strength until their
  replacement is operational**, because the leg law is lower by exactly that
  share. An anarchy that lost three of four raiders reads light.
- **An outpost keeps its station name** as the region; the strength is on the
  row's label in both cases. The raider outpost is where the pressure comes
  from (#490).
- **The strength is recorded at observation, like the region**, so a stale row
  keeps the strength it was read at. Deriving it on read would make a row show
  today's slot conditions, which is a refresh by looking.

Save schema 15 adds the strength to pressure rows and the `cruise-lanes` region
kind, which only a pressure row may name. A version 11–14 pressure row keeps
its region exactly as observed and loads with a `null` strength, labelled
*strength not recorded*; today's slots cannot say what it was, and the next
sweep replaces it. Those versions refuse a row carrying either new field;
version 15 refuses a pressure row without the strength key, a strength on any
other row, a `null` strength beside the cruise lanes, and a recorded strength
beside system space.

## Damaged beacon — node #1517

A completed sweep of the system where the missing freighter was lost, before its
wreck is identified, records one `beacon` reading. Its region is a distance band
from a named body, saved as observed, never a position. It follows the ledger's
rules: identification and world changes leave it ageing, and the next completed
sweep of the system replaces it. The shipment lead records the same sweep as its
own clue, so identification resolves the lead and not the reading.

Since node #1661 the freighter's own **Distress beacon** is also on the
Navigation list once the pilot has heard of the loss, by report, relay or this
sweep. That contact is the ship's, not the sweep reading's: the reading keeps its
band and stays without a target. A loss within 20,000 km of a body has a band in
km from that body. Any other loss has a band 0.2 million km wide, read in
millions of km from the star.

Save schema 24 admits the `beacon` kind and its `beacon-area` region. Older
versions refuse them. A version 23 save with a swept beacon clue gains no reading
until the next sweep.

## Save

Save schema 11 adds a required sweep ledger, empty or populated. Versions 2–10
retain their original integrity check and migrate to an empty ledger. Those
versions refuse an assembled sweep field; version 11 refuses a missing ledger.
Older readers refuse version 11 instead of silently dropping readings.
Nonempty provenance is validated
against the named galaxy/system and enabled generated subject, with finite clock bounds,
unique identities, supported region kinds and a fixed field set. Malformed
provenance refuses the whole save. Load validation does not read current source
condition: disappearance after an observation cannot erase a dated reading.
Region validation checks its shape and any named station, not today's generated
placement: a historical reading survives later placement changes unchanged.
Charge and console status are session state. The domain module owns charge,
sources and parsing; `system-sweep-view.ts` owns the read-only cockpit projection.

## Verification

`tests/system-sweep.test.ts` covers charge/refusal, source purity,
save validation and ages, and node #769's buckets, the leg law's delivered
rate, downed slots and the schema 11–14 migrations; `scripts/probe-system-sweep.mjs` covers the live
console press, interruption, target isolation, save reload and relay proximity
identification. This is scoped worker evidence; principal visual approval and
the checkpoint gate remain the supervisor's delivery steps.
