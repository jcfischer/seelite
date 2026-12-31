/**
 * The domain tags: the second-level stream split, per `galaxy-generation.md` §1.
 *
 * **A leaf, and that is the point.** These are fixed integer tags, and every module
 * that draws a seeded number needs them — including `market.ts`, which has no
 * other business with the galaxy generator. Living in `galaxy.ts` they dragged
 * the whole of system generation into anything that wanted one constant, which
 * is the dependency shape `CLAUDE.md`'s leaf discipline exists to prevent. This
 * file imports nothing.
 */

/**
 * The second-level stream split, per spec §1.
 *
 * Safe to extend, unsafe to renumber. Every existing seed's output is a
 * function of these values.
 */
export const DOMAIN = {
	POS: 1,
	NAME: 2,
	POLITY: 3,
	BODIES: 4,
	STATIONS: 5,
	DESC: 6,
	/** The new-game arrival bearing (`system.ts`). Not in the spec's list of
	 *  six: it was added because reusing `POS` for it silently correlated the
	 *  bearing with the system's own position — the first draw of a replayed
	 *  stream is the same number both times. Adding a tag is the safe operation
	 *  this table was designed for; reusing one is the unsafe one. */
	ARRIVAL: 7,
	/** The per-station flags — today just `blackMarket` (`station-types.md`
	 *  §5.3). Its own tag rather than a draw inside `STATIONS`, because that
	 *  stream is consumed in station order and an inserted draw re-places every
	 *  station after it. */
	STATION_FLAGS: 8,
	/** Station spin (`station-types.md` §8.2). Separate from `STATION_FLAGS`
	 *  rather than sharing it: `spinRpm` is kept conditionally on type, so a
	 *  third flag added later would shift it — reproducing inside one tag
	 *  exactly the coupling the tags exist to escape. */
	STATION_SPIN: 9,
	/** The station market (`economy-trade.md` §5.1): the fluctuation byte and
	 *  the phase that staggers one system's stations. Its own tag for the reason
	 *  the two above have theirs — the market is drawn per station and per
	 *  epoch, and folding it into `STATION_FLAGS` would make a market a function
	 *  of how many flags a station happens to carry. */
	MARKET: 10,
	/** Proper station names. One sub-stream per fixed station-type slot, so an
	 *  absent refinery cannot hand its name to the shipyard and a collision
	 *  redraw cannot advance a sibling's stream. */
	STATION_NAME: 11,
	/** The per-station berth draw (`docking.md` §13.2): today only which side an
	 *  outpost's second berth is on. Its own tag rather than a draw inside
	 *  `STATION_FLAGS` for that table's own reason — a flag added later would
	 *  shift it, reproducing inside one tag exactly the coupling the tags exist
	 *  to escape. */
	STATION_BERTHS: 12,
	/** The per-station assembly draw: the plan a wave-function-collapse form
	 *  solves its modules onto (`station-types.md` §7.1). Its own tag rather
	 *  than a read of `STATION_BERTHS`, which is what #255 shipped for the
	 *  trade Assembly and what sage asked to split there: a form whose shape
	 *  and whose berth side come from one number cannot vary one without the
	 *  other. */
	STATION_ASSEMBLY: 13,
	/** A cruise leg's raider encounter (`raider-slots.ts`, #324): whether one
	 *  comes, which slot, where and when. Split again by the leg, so a leg's
	 *  draw moves nothing else in the system and no two legs share one. */
	ENCOUNTER: 14,
	/** A destroyed raider's cargo drop (`raider-wreck.ts`, #324 part d): how
	 *  many canisters and of what. Split again by the carrier and the second
	 *  of the kill, so no two kills share a draw. */
	CARGO_DROP: 15,
	/** The pirate sensor relay's placement (`pirate-relay.ts`, #43): which way
	 *  along the watched station's orbit it stands, how far, and how far off
	 *  the plane. Its own tag, so a relay draw moves no station or berth. */
	RELAY: 16,
	/** An ordinary carrier's standing (`carrier-identity.md` §2, #362): its
	 *  rotation phase and the draw per rotation. Split by the carrier key and
	 *  the instance, so a replacement draws its own timeline (H1). */
	CARRIER_STANDING: 17,
	/** An ordinary carrier's hold (`carrier-identity.md` §3, #362): what it
	 *  carries on one voyage. Split by the key, the instance and the voyage. */
	CARRIER_MANIFEST: 18,
	/** An engaged carrier's flight (#362): the draws its combat controller makes
	 *  for manoeuvre durations and pull axes. Split by the key and the instance,
	 *  so a replacement does not fly its predecessor's evasion. */
	TRAFFIC_ENGAGEMENT: 19,
	/** An ordinary carrier's drawn name (`carrier-identity.md` §1, #364): the
	 *  proper name beside the registry. Its own tag rather than a draw inside
	 *  `CARRIER_STANDING`, for that table's own reason — a name taken from the
	 *  standing's stream would move whenever the standing's rotation was
	 *  retuned, and a name a pilot remembers cannot move under them. */
	CARRIER_NAME: 20,
	/** Display-only mechanical fill on authored ship regions (#130). Its own
	 * tag keeps a hull's clutter independent of every world and gameplay draw. */
	SHIP_GREEBLES: 21,
	/** The ordinary-work board (`ordinary-requests.md` §2, #411): which
	 *  authored row a family posts, and where a courier is sent. Its own tag
	 *  rather than a read of `STATION_FLAGS` or `MARKET`, for this table's own
	 *  reason — a job drawn from the market's stream would move every price
	 *  behind it the day a second row was authored. Split again by the family
	 *  and the episode, so consecutive episodes do not repeat one row. */
	JOB_OFFERS: 22,
	/** Which way the galaxy lies from a system: the seeded rotation between the
	 *  cluster's frame and that system's own world frame (`galaxy-frame.ts`,
	 *  #430). Its own tag rather than a draw off `backdrop`, which is what #100
	 *  named in its own constraints — the point field's scatter and the sky's
	 *  orientation are two different questions, and sharing a stream makes a
	 *  system's band tilt a function of how many stars were scattered. */
	SKY_FRAME: 23,
	/** Whether a system's pirate relay is active (`pirate-relay.ts`, #351): one
	 *  draw per system against a chance that falls with government. Its own tag,
	 *  so the roll moves neither the relay's placement nor anything else. */
	RELAY_ACTIVE: 24,
	/** The relay tender's way in (`relay-tender.ts`, #351): the direction it
	 *  flies in from. Its own tag, so it moves no relay placement or roll. */
	RELAY_TENDER: 25,
	/** The relay's defender (`relay-defender.ts`, #515): which raider slot a hit
	 *  on the relay or its tender calls, when and where it drops in. Split by
	 *  the target, its instance and the call ordinal, so no two calls share a
	 *  draw and a call moves no leg's encounter. */
	RELAY_DEFENDER: 26,
	/** A system's music (`music-generate.ts`, #548 D8): its theme — tonic,
	 *  mode, tempo, palette — and the notes each variant draws. Its own tag,
	 *  so the score moves no world draw and a system keeps its sound. */
	MUSIC: 27,
	/** A planet rung's formation mass (#64/#590). One draw per rung, including
	 * discarded rungs, on a stream separate from BODIES and STATIONS. Changing
	 * the giant/rocky threshold can reclassify a rung, but does not move those
	 * existing draws or another rung's formation roll. */
	FORMATION_MASS: 28,
	/** Per-system gas cloud parameters (node #433): colour, density, and the
	 * direction the gas concentrates toward. Its own tag rather than a draw off
	 * `SKY_FRAME`, which seeds the galactic frame — the gas is a different
	 * question from which way the band lies, and sharing a stream would make a
	 * system's gas a function of its frame's three draws. */
	GAS: 29,
	/** The raider outpost's placement (`system.ts`, node #491): which planet's
	 *  orbit it shares, which side of that planet it stands on, and its berth
	 *  and assembly seeds. Its own tag rather than draws inside `STATIONS` or
	 *  the per-station streams, so a system gaining an outpost moves no station
	 *  it already had — the coupling `drawSpinRpm`'s discard exists to prevent. */
	RAIDER_OUTPOST: 30,
	// glossary-ignore: slot
	/** A derelict slot's loss schedule (`derelict-slots.ts`, node #731): its
	 *  first loss and the gap after each strip. Split by the slot key and the
	 *  instance. Its own tag rather than a draw beside the contents, so retuning
	 *  a gap moves no manifest and a drawn manifest moves no loss. */
	DERELICT_SCHEDULE: 31,
	/** A derelict instance's contents (`salvage.md` S6, node #731): its manifest
	 *  lines and its fitting, stored on the slot's row when the pilot first touches
	 *  the instance and re-drawn on every read until then. Split by the slot key
	 *  and the instance, so no two instances share one. */
	DERELICT_CONTENTS: 32,
	/** Which form each of a system's stations is built in (`station-form.ts`,
	 *  node #717): one draw per fixed station-type slot, from that role's pool. // glossary-ignore: slot
	 *  Its own tag rather than a read of `STATION_ASSEMBLY` or
	 *  `STATION_BERTHS`, so growing a pool moves no plan and no berth — and
	 *  split by the type slot rather than consumed in station order, so a // glossary-ignore: slot
	 *  system without a refinery draws its shipyard's form exactly as one with
	 *  a refinery does. */
	STATION_FORM: 33,
	/** Seeded body frame, roster hull and tumble of a derelict (node #732). */
	DERELICT_POSE: 34,
	/** Losing station of each derelict instance (node #734). */
	DERELICT_HOME: 35,
	/** Per-death, per-item survival; independent of salvage schedules. */
	DEATH_WRECK: 36,
	/** Station module availability per market epoch, independent of commodity draws. */
	MODULE_STOCK: 37,
	/** Galactic nebula volumes; independent of system gas and sky-frame draws (#685). */
	NEBULA: 38,
	/** Whether a system has a rare uncharted asteroid field (`asteroid-field.ts`,
	 *  node #965, #948 D1): one draw per system. Its own tag, the
	 *  `RELAY_ACTIVE` precedent, so tuning the chance moves no placement.
	 *  #948 numbered these four 38–41; `NEBULA` took 38 first, so they are
	 *  appended after it rather than renumbering it. */
	ASTEROID_FIELD_ROLL: 39,
	/** An asteroid field's placement and frame orientation, split by field slot
	 *  (#948 D1). A rare field draws a fixed budget whatever branch it takes, so
	 *  a system gaining a belt or a giant moves no other draw. */
	ASTEROID_FIELD: 40,
	/** One rock's layout, split by field slot then rock slot (#948 D1, D5):
	 *  occupancy, radius, anchor, shape, spin and drift, in a fixed order. */
	ASTEROID_ROCKS: 41,
	/** A rock's hidden deposit contents, split like `ASTEROID_ROCKS` and kept
	 *  off it so a charted layout is public while its contents are not
	 *  (#948 D1, D2). Reserved: #951 and #920 draw from it. */
	ASTEROID_DEPOSIT: 42,
	/** Whether a raider carries missile ammunition (node #874). */
	RAIDER_MISSILE_FIT: 43,
	MODULE_VARIANT: 44,
	NPC_LOADOUT: 45,
	NPC_FITTING_DROP: 46,
	CAPABILITY_TIME: 47,
	// https://github.com/jcfischer/seelite/issues/1209 — lobes split by field slot; anchor and keep by rock slot too.
	ASTEROID_LOBES: 48,
	ASTEROID_ANCHOR: 49,
	ASTEROID_KEEP: 50,
	// https://github.com/jcfischer/seelite/issues/1324 — which version of the docking waltz a station plays.
	STATION_WALTZ: 51,
	// https://github.com/jcfischer/seelite/issues/1434 — the stable offset of the lost freighter's search bands.
	SHIPMENT_CLUE: 52,
	// https://github.com/jcfischer/seelite/issues/1443 — why a later missing freighter was lost, one draw per voyage.
	SHIPMENT_CAUSE: 53,
	// https://github.com/jcfischer/seelite/issues/1661 — where on its route a freighter is lost, one draw per voyage.
	SHIPMENT_PLACE: 54,
	// https://github.com/jcfischer/seelite/issues/1447 — which raider attacks a later missing freighter, one draw per voyage.
	SHIPMENT_ATTACKER: 55,
	// https://github.com/jcfischer/seelite/issues/1452 — whether a running attack is a pirate's lure, one draw per voyage.
	SHIPMENT_TRAP: 56,
	// https://github.com/jcfischer/seelite/issues/1719 — whether a freighter left late, one draw per voyage.
	SHIPMENT_LATE: 57,
	// https://github.com/jcfischer/seelite/issues/1719 — how long a late freighter has been under attack, one draw per voyage.
	SHIPMENT_LATE_AGE: 58,
	// https://github.com/jcfischer/seelite/issues/1577 — whether a pilot says what the ship carries, one draw per leg.
	CARGO_ANSWER: 59,
	// https://github.com/jcfischer/seelite/issues/1577 — whether a raider asks for cargo before it tries for a lock, one draw per encounter.
	RAIDER_DEMAND: 60,
} as const;

export type DomainName = keyof typeof DOMAIN;
