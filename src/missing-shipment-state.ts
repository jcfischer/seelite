import { DERELICT_SALVAGER_S } from "./derelict-slots";
import {
	flyFreighter,
	freighterCapacityT,
	freighterManifest,
} from "./freighter-voyages";
import { generateGalaxy } from "./galaxy";
import {
	type IncidentClock,
	isClock,
	lostAtS,
	type ShipmentAttack,
	stoppedAtS,
} from "./incident-attack";
import { attackedPos } from "./incident-attack-place";
import { isShotEarly, parseAttack } from "./incident-attack-save";
import { STORED_CAUSES, type StoredCause } from "./incident-cause";
import { type IncidentMemory, parseIncidentMemory } from "./incident-memory";
import { resumedArrivalS } from "./incident-resume";
import {
	adriftEndS,
	INCIDENT_INTERVENTION_S,
	INCIDENT_WRECK_S,
	passageAnswered,
	settledByExpiry,
	towDueS,
	wreckDueS,
} from "./incident-time";
import { buildHaulerPlans } from "./inter-system-traffic";
import { attackOver, delayedLeg, lateLossPos } from "./late-departure";
import {
	lossPoint,
	type MissingShipment,
	missingShipmentCargo,
	missingShipmentRoundTrips,
	routeLossPoint,
} from "./missing-shipment";
import {
	drawShipmentCadence,
	SHIPMENT_JUMPS_MAX,
	SHIPMENT_PENDING_LIMIT,
	type ShipmentCadence,
} from "./missing-shipment-cadence";
import { findShipment, memoryIncidentId } from "./missing-shipment-rows";
import {
	CARGO_TITLES,
	type CargoTitle,
	claimExpiresAtS,
} from "./shipment-claim";
import { generateContents } from "./system";
import type { WorldState } from "./world-state";

export const MISSING_SHIPMENT_OBSERVATION_LIMIT = 16;
/** Incidents a galaxy may hold unresolved at once (#1551 D2). */
export const MISSING_SHIPMENT_OPEN_LIMIT = 3;

export type RecoveryState = "wreck" | "held" | "handed-over";
export const SHIPMENT_CHANNELS = ["report", "relay", "sweep"] as const;
export type ShipmentChannel = (typeof SHIPMENT_CHANNELS)[number];

/** `channel` and `heardAtS` mark a clue; an identification carries neither.
 *  `atS` is when the source observed, `heardAtS` when the pilot got it. */
export interface ShipmentObservation {
	source: string;
	atS: number;
	channel?: ShipmentChannel;
	heardAtS?: number;
}

/** What game time has decided about an incident, whoever knows of it. Absent on
 *  a row from before the timeline, which never expires. The cause
 *  is the loss's own `damage`. */
export interface IncidentTimeline {
	intervention?: "none" | "aid";
	outcome?: "lost" | "recovered" | "towed";
	expiredAtS?: number;
	aidAtS?: number;
	arrivesAtS?: number;
}

type LossAttacker = "unidentified" | "none recorded";

export interface MissingShipmentRow {
	memory?: IncidentMemory;
	timeline?: IncidentTimeline;
	binding: Omit<MissingShipment, "lossPos">;
	boundAtS: number;
	phase: "scheduled" | "attacked" | "lost" | "freed";
	attack?: ShipmentAttack;
	assaultedByPilot?: true;
	clock?: IncidentClock;
	cause?: StoredCause;
	loss?: {
		pos: { x: number; y: number; z: number };
		damage: "pirate" | StoredCause;
		observation: { complete: false; attacker: LossAttacker };
	};
	marketAppliedAtS?: number;
	observations: ShipmentObservation[];
	identifiedAtS?: number;
	items: {
		pod: { name: string; sealed: true; berth?: string; state: RecoveryState };
		cargo: { tonnes: 1; state: RecoveryState; title?: CargoTitle };
		recorder: { partial: true; state: RecoveryState };
	};
	resolvedAtS?: number;
	claim?: { rewardCr: number };
	rescue?: {
		galaxy: number;
		system: number;
		stationId: string;
		unanswered?: true;
	};
}

export function missingShipmentPhaseAt(
	lossAtS: number,
	now: number,
): "scheduled" | "lost" {
	return now < lossAtS ? "scheduled" : "lost";
}

const fail = (detail = "inconsistent incident"): never => {
	throw new Error(`missing shipment: ${detail}`);
};
const object = (raw: unknown, fields: string[]): Record<string, any> => {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail();
	if (Object.keys(raw).some((k) => !fields.includes(k))) return fail();
	return raw as Record<string, any>;
};
const ordinal = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const indexUpTo = (v: unknown, max: number) =>
	ordinal(v) && (v as number) <= max;
const named = (v: unknown) =>
	typeof v === "string" && v.trim().length > 0 && v.length <= 128;
const between = (v: unknown, from: number, to: number): v is number =>
	typeof v === "number" && v >= from && v <= to;

/** What a loss of this cause leaves on record. */
export const lossRecord = (
	cause: StoredCause | undefined,
): Omit<NonNullable<MissingShipmentRow["loss"]>, "pos"> => ({
	damage: cause ?? "pirate",
	observation: {
		complete: false,
		attacker: cause ? "none recorded" : "unidentified",
	},
});

function parseLossPosition(
	raw: unknown,
	phase: MissingShipmentRow["phase"],
	cause: StoredCause | undefined,
): NonNullable<MissingShipmentRow["loss"]>["pos"] | undefined {
	if (raw === undefined) return phase === "lost" ? fail() : undefined;
	const loss = object(raw, ["pos", "damage", "observation"]);
	const pos = object(loss.pos, ["x", "y", "z"]);
	const observation = object(loss.observation, ["complete", "attacker"]);
	const expected = lossRecord(cause);
	if (
		phase !== "lost" ||
		loss.damage !== expected.damage ||
		observation.complete !== false ||
		observation.attacker !== expected.observation.attacker ||
		![pos.x, pos.y, pos.z].every(Number.isFinite)
	)
		return fail();
	return { x: pos.x, y: pos.y, z: pos.z };
}

const ITEM_FIELDS = {
	pod: ["state", "name", "sealed", "berth"],
	cargo: ["state", "tonnes", "title"],
	recorder: ["state", "partial"],
};

/** Runs `check` once per key among the last `limit` keys that passed it. */
export function rememberPassed(limit: number) {
	const passed = new Set<string>();
	return (key: string, check: () => void): void => {
		if (passed.has(key)) return;
		check();
		passed.add(key);
		if (passed.size > limit) passed.delete(passed.values().next().value!);
	};
}

const validateOnce = rememberPassed(
	// Stryker disable next-line ArithmeticOperator: every memo size parses a save the same way
	3 * 8 * (MISSING_SHIPMENT_OPEN_LIMIT + SHIPMENT_PENDING_LIMIT),
);

const BINDING_FIELDS = [
	"galaxy",
	"system",
	"systemName",
	"systemSeed",
	"key",
	"instance",
	"voyage",
	"direction",
	"from",
	"to",
	"destinationType",
	"scheduledDepartureAtS",
	"departureAtS",
	"arrivalAtS",
	"completedAtS",
	"homeBerthId",
	"good",
	"tonnes",
	"lossAtS",
	"searchStartAtS",
	"enRoute",
	"lateS",
	"planned",
	"loadedAtS",
];

function checkLoadedCargo(b: Record<string, any>, now: number): void {
	if (
		b.loadedAtS !== undefined &&
		(b.planned !== true ||
			!between(b.loadedAtS, b.scheduledDepartureAtS, now) ||
			b.loadedAtS >= b.lossAtS)
	)
		fail("invalid committed cargo departure");
}

function checkFlownBinding(
	b: Record<string, any>,
	seed: number,
	galaxyIndex: number,
	boundAtS: number,
) {
	const start = b.searchStartAtS === undefined ? boundAtS : b.searchStartAtS;
	if (!between(start, Math.max(0, boundAtS - DERELICT_SALVAGER_S), boundAtS))
		return fail("invalid search start");
	const future = start === boundAtS;
	if (b.lateS !== undefined && !Number.isFinite(b.lateS))
		return fail("invalid delay");
	const galaxy = generateGalaxy(seed, galaxyIndex);
	const record = galaxy.systems.find((s) => s.index === b.system);
	if (!record) return fail();
	const actor = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.vocation === "local" && p.actor.key === b.key)?.actor;
	if (actor?.hullId !== "freighter") return fail();
	const leg = flyFreighter(
		record,
		actor,
		missingShipmentRoundTrips(start, boundAtS, actor.schedule.cycleS),
		{
			instance: b.instance,
			searchStartAtS: start,
		},
	).legs.find(
		(candidate) =>
			candidate.voyage === b.voyage && candidate.direction === b.direction,
	);
	if (!leg || (!future && leg.arrivalAtS > boundAtS)) return fail();
	const flown = b.lateS === undefined ? leg : delayedLeg(leg, b.lateS);
	for (const key of [
		"system",
		"systemName",
		"systemSeed",
		"key",
		"instance",
		"voyage",
		"direction",
		"from",
		"to",
		"destinationType",
		"scheduledDepartureAtS",
		"departureAtS",
		"arrivalAtS",
		"completedAtS",
		"homeBerthId",
	] as const)
		if (b[key] !== flown[key])
			return fail(`binding ${key}: expected ${flown[key]}, received ${b[key]}`);
	if (
		b.planned !== undefined &&
		// Stryker disable next-line EqualityOperator: no replay yields a leg that departs exactly when the search starts
		(b.planned !== true ||
			(!(leg.departureAtS > boundAtS) && b.loadedAtS === undefined))
	)
		return fail("invalid planned load");
	const { good, tonnes } =
		missingShipmentCargo(
			b.planned
				? [{ good: b.good, tonnes: b.tonnes }]
				: freighterManifest(record, actor, b.instance, b.voyage),
		) ?? {};
	if (
		b.planned &&
		b.tonnes >
			freighterCapacityT(record.seed, actor.key, b.instance, actor.hullId)
	)
		return fail("planned load over the hold");
	if (
		b.destinationType !== "refinery" ||
		!good ||
		good !== b.good ||
		tonnes !== b.tonnes
	)
		return fail();
	if (b.enRoute !== undefined && b.enRoute !== true) return fail();
	const loss = b.enRoute
		? routeLossPoint(record, actor, leg)
		: lossPoint(record, actor, leg, boundAtS);
	if (!loss || loss.lossAtS <= start) return fail();
	if (loss.lossAtS + (b.lateS ?? 0) !== b.lossAtS) return fail();
	if (b.lateS === undefined) return loss.lossPos;
	const lossPos = lateLossPos(
		record,
		actor,
		b as MissingShipmentRow["binding"],
	);
	if (
		!lossPos ||
		!attackOver(loss.lossAtS, boundAtS) ||
		b.lossAtS > boundAtS ||
		attackOver(b.lossAtS, boundAtS)
	)
		return fail("inconsistent delay");
	return lossPos;
}

/**
 * A galaxy's saved incidents: the list, or the single row a save written
 * before the list holds. One refused row refuses them all.
 */
export function parseMissingShipments(
	saved: { list: unknown; single: unknown },
	seed: number,
	galaxyIndex: number,
	now: number,
): MissingShipmentRow[] {
	const { list, single } = saved;
	if (list !== undefined && single !== undefined)
		return fail("both a single incident and an incident list are saved");
	if (list !== undefined && !Array.isArray(list))
		return fail("the incidents are not a list");
	const raws = (list ?? (single === undefined ? [] : [single])) as unknown[];
	const rows = raws.map((raw) =>
		parseMissingShipment(raw, seed, galaxyIndex, now),
	);
	const open = rows.filter((row) => row.resolvedAtS === undefined);
	if (open.length > MISSING_SHIPMENT_OPEN_LIMIT)
		return fail(
			`more than ${MISSING_SHIPMENT_OPEN_LIMIT} incidents open in galaxy ${galaxyIndex}`,
		);
	const ids = new Set<string>();
	for (const row of rows) {
		const id = memoryIncidentId(row);
		if (ids.has(id)) return fail(`two incidents bound to voyage ${id}`);
		ids.add(id);
	}
	const systems = new Set<number>();
	for (const { binding } of open) {
		if (systems.has(binding.system))
			return fail(`two incidents open in system ${binding.system}`);
		systems.add(binding.system);
	}
	return rows;
}

function checkCargoTitle(row: MissingShipmentRow, now: number): void {
	const { title, state } = row.items.cargo;
	if (title === undefined) return;
	if (
		!CARGO_TITLES.includes(title) ||
		state !== (title === "lapsed" ? "held" : "handed-over") ||
		(title === "released" &&
			(row.rescue === undefined || row.attack?.byPilot)) ||
		(title === "lapsed" &&
			(row.claim !== undefined || now < claimExpiresAtS(row)))
	)
		return fail("inconsistent cargo title");
}

function parseTimeline(
	raw: unknown,
	row: Record<string, any>,
	lossAtS: number,
	now: number,
): number | undefined {
	if (raw === undefined) return undefined;
	const t = object(raw, ["intervention", "outcome", "expiredAtS"]);
	const decided = t.outcome !== undefined;
	if (decided !== (t.intervention !== undefined)) return fail();
	if (
		decided &&
		(t.outcome !== "lost" ||
			t.intervention !== "none" ||
			now < lossAtS + INCIDENT_INTERVENTION_S)
	)
		return fail();
	if (
		t.expiredAtS !== undefined &&
		(!decided ||
			t.expiredAtS !== wreckDueS(lossAtS, row.observations) ||
			t.expiredAtS > now)
	)
		return fail();
	return t.expiredAtS;
}

function parseAdrift(
	seed: number,
	r: Record<string, any>,
	lossAtS: number,
	now: number,
): void {
	const t = object(r.timeline, [
		"intervention",
		"outcome",
		"aidAtS",
		"arrivesAtS",
	]);
	if (
		r.claim !== undefined ||
		Object.values(r.items).some((i: any) => i.state !== "wreck")
	)
		fail();
	if ((t.intervention === "aid") !== (t.aidAtS !== undefined)) fail();
	if (
		t.aidAtS !== undefined &&
		(!between(t.aidAtS, lossAtS, now) ||
			t.aidAtS >= towDueS(r as MissingShipmentRow) ||
			!(r.identifiedAtS <= t.aidAtS))
	)
		fail();
	const flown = t.aidAtS !== undefined && r.binding.enRoute === true;
	if (flown !== (t.arrivesAtS !== undefined)) fail();
	if (flown)
		validateOnce(
			JSON.stringify([seed, r.binding, r.loss, t.aidAtS, t.arrivesAtS]),
			() => {
				const row = r as MissingShipmentRow;
				if (resumedArrivalS(seed, row, t.aidAtS) !== t.arrivesAtS) fail();
			},
		);
	const outcomes =
		t.aidAtS === undefined ? ["none", "towed"] : ["aid", "recovered"];
	if (t.outcome === undefined) {
		if (t.intervention === "none" || r.resolvedAtS !== undefined) fail();
		return;
	}
	const end = adriftEndS(r as MissingShipmentRow);
	if (
		t.intervention !== outcomes[0] ||
		t.outcome !== outcomes[1] ||
		r.resolvedAtS !== end ||
		end > now
	)
		fail();
}

const isLateAttack = ({ attack, binding }: Record<string, any>, now: number) =>
	attack !== undefined && !isShotEarly(attack, binding, now);

/** Validates the saved binding against its generated carrier, flown visit and manifest. */
export function parseMissingShipment(
	raw: unknown,
	seed: number,
	galaxyIndex: number,
	now: number,
): MissingShipmentRow {
	const r = object(raw, [
		"loss",
		"binding",
		"boundAtS",
		"phase",
		"marketAppliedAtS",
		"observations",
		"identifiedAtS",
		"items",
		"resolvedAtS",
		"claim",
		"rescue",
		"memory",
		"timeline",
		"cause",
		"attack",
		"assaultedByPilot",
		"clock",
	]);
	const b = object(r.binding, BINDING_FIELDS);
	checkLoadedCargo(b, now);
	if (b.galaxy !== galaxyIndex || !ordinal(b.instance)) return fail();
	if (!between(r.boundAtS, 0, now)) return fail();
	if (
		r.attack === undefined &&
		r.phase !== missingShipmentPhaseAt(b.lossAtS, now)
	)
		return fail();
	if (
		r.clock !== undefined &&
		r.attack === undefined &&
		(r.cause !== "failure" ||
			!isClock(r.clock, b.lossAtS, INCIDENT_WRECK_S, now))
	)
		return fail();
	if (
		r.assaultedByPilot !== undefined &&
		(r.assaultedByPilot !== true || now < b.departureAtS || r.attack?.trap)
	)
		return fail("inconsistent attack by the pilot");
	if (r.cause !== undefined && !STORED_CAUSES.includes(r.cause)) return fail();
	if (b.lateS !== undefined && !isLateAttack(r, now))
		return fail("a delay without a running attack");
	const lossPos = parseLossPosition(r.loss, r.phase, r.cause);
	validateOnce(
		JSON.stringify([seed, galaxyIndex, r.boundAtS, b, r.loss, r.attack]),
		() => {
			const projected = checkFlownBinding(b, seed, galaxyIndex, r.boundAtS);
			if (isShotEarly(r.attack, b as MissingShipmentRow["binding"], now))
				return;
			const expected = r.attack?.endedAtS
				? attackedPos(seed, r as MissingShipmentRow, r.attack.endedAtS)
				: projected;
			if (
				lossPos &&
				(["x", "y", "z"] as const).some(
					(axis) => lossPos[axis] !== expected[axis],
				)
			)
				return fail();
		},
	);
	const from = stoppedAtS(r as MissingShipmentRow);
	const afterLoss = (v: unknown): v is number => between(v, from, now);
	if (r.marketAppliedAtS !== undefined && !afterLoss(r.marketAppliedAtS))
		return fail();
	if (
		!Array.isArray(r.observations) ||
		r.observations.length > MISSING_SHIPMENT_OBSERVATION_LIMIT
	)
		return fail();
	for (const rawObservation of r.observations) {
		const observation = object(rawObservation, [
			"source",
			"atS",
			"channel",
			"heardAtS",
		]);
		if (!named(observation.source) || !afterLoss(observation.atS))
			return fail();
		if (
			observation.channel !== undefined &&
			!SHIPMENT_CHANNELS.includes(observation.channel)
		)
			return fail();
		if (
			observation.heardAtS !== undefined &&
			!between(observation.heardAtS, observation.atS, now)
		)
			return fail();
	}
	if (
		r.identifiedAtS !== undefined &&
		(!afterLoss(r.identifiedAtS) ||
			!r.observations.some((o) => o.atS <= r.identifiedAtS))
	)
		return fail();
	const items = object(r.items, ["pod", "cargo", "recorder"]);
	for (const key of ["pod", "cargo", "recorder"] as const) {
		const item = object(items[key], ITEM_FIELDS[key]);
		if (
			!["wreck", "held", "handed-over"].includes(item.state) ||
			(item.state !== "wreck" && r.identifiedAtS === undefined)
		)
			return fail();
	}
	if (
		!named(items.pod.name) ||
		items.pod.sealed !== true ||
		items.cargo.tonnes !== 1 ||
		items.recorder.partial !== true
	)
		return fail();
	checkCargoTitle(r as MissingShipmentRow, now);
	if (
		items.pod.berth !== undefined &&
		(!named(items.pod.berth) || items.pod.state !== "held")
	)
		return fail();
	if (r.claim !== undefined) {
		const { rewardCr } = object(r.claim, ["rewardCr"]);
		if (!(Number.isFinite(rewardCr) && rewardCr > 0)) return fail();
	}
	if (r.rescue !== undefined) {
		const rescue = object(r.rescue, [
			"galaxy",
			"system",
			"stationId",
			"unanswered",
		]);
		if (
			items.pod.state !== "handed-over" ||
			!indexUpTo(rescue.galaxy, 7) ||
			!indexUpTo(rescue.system, 255) ||
			!named(rescue.stationId) ||
			(rescue.unanswered !== undefined && rescue.unanswered !== true)
		)
			return fail();
	}
	if (r.attack !== undefined) parseAttack(seed, r, now, validateOnce);
	if (r.phase === "freed") {
		parseIncidentMemory(r.memory, r as MissingShipmentRow, now, seed);
		return structuredClone(r) as MissingShipmentRow;
	}
	if (r.cause === "failure") {
		parseAdrift(seed, r, b.lossAtS, now);
		parseIncidentMemory(r.memory, r as MissingShipmentRow, now, seed);
		return structuredClone(r) as MissingShipmentRow;
	}
	const expiredAtS = parseTimeline(
		r.timeline,
		r,
		lostAtS(r as MissingShipmentRow),
		now,
	);
	const done = Object.values(items).every(
		(i) =>
			i.state === "handed-over" ||
			(expiredAtS !== undefined && i.state === "wreck"),
	);
	if (
		done !== (r.resolvedAtS !== undefined) ||
		(done && !afterLoss(r.resolvedAtS))
	)
		return fail();
	parseIncidentMemory(r.memory, r as MissingShipmentRow, now, seed);
	if (r.rescue?.unanswered && passageAnswered(r as MissingShipmentRow))
		return fail();
	return structuredClone(r) as MissingShipmentRow;
}

/** A freed incident's voyage, kept until its shortage applies. */
export type FreedShortage = Pick<MissingShipmentRow, "binding" | "boundAtS">;

export function parseFreedShortages(
	raw: unknown,
	seed: number,
	galaxyIndex: number,
	now: number,
	retained: readonly MissingShipmentRow[],
): FreedShortage[] {
	if (raw === undefined) return [];
	if (!Array.isArray(raw) || raw.length > SHIPMENT_PENDING_LIMIT)
		return fail("freed shortages are not a short list");
	const ids = new Set(retained.map(memoryIncidentId));
	return raw.map((entry) => {
		const r = object(entry, ["binding", "boundAtS"]);
		const b = object(r.binding, BINDING_FIELDS);
		checkLoadedCargo(b, now);
		if (
			b.galaxy !== galaxyIndex ||
			!ordinal(b.instance) ||
			!between(r.boundAtS, 0, now) ||
			!between(b.lossAtS, b.searchStartAtS ?? r.boundAtS, now)
		)
			return fail();
		validateOnce(
			JSON.stringify([seed, galaxyIndex, r.boundAtS, b]),
			() => void checkFlownBinding(b, seed, galaxyIndex, r.boundAtS),
		);
		const owed = structuredClone(r) as FreedShortage;
		const id = memoryIncidentId(owed);
		if (ids.has(id)) return fail(`two incidents bound to voyage ${id}`);
		ids.add(id);
		return owed;
	});
}

/** A galaxy's saved count. A save from before the count that holds a heard
 *  incident draws one. */
export function parseShipmentCadence(
	raw: unknown,
	rows: readonly MissingShipmentRow[],
	seed: number,
	galaxyIndex: number,
): ShipmentCadence | undefined {
	if (raw === undefined) {
		const heard = rows.filter((row) => row.observations.length).length;
		return heard ? drawShipmentCadence(seed, galaxyIndex, heard) : undefined;
	}
	const { heard, jumpsLeft } = object(raw, ["heard", "jumpsLeft"]);
	if (!ordinal(heard) || heard < 1 || !indexUpTo(jumpsLeft, SHIPMENT_JUMPS_MAX))
		return fail("inconsistent incident count");
	return { heard, jumpsLeft };
}

/** Restores launch custody while preserving the world's committed handovers and observations. */
export function restoreMissingShipmentCustody(
	live: WorldState,
	checkpoint?: WorldState,
): WorldState {
	return {
		...live,
		galaxies: live.galaxies.map((env, index) => {
			// Stryker disable next-line ConditionalExpression: an empty list maps to an equal envelope
			if (!env.missingShipments.length) return env;
			const missingShipments = env.missingShipments.map((row) => {
				const saved =
					checkpoint &&
					findShipment(checkpoint.galaxies[index], memoryIncidentId(row));
				const items = structuredClone(row.items);
				for (const key of ["pod", "cargo", "recorder"] as const) {
					if (items[key].state === "handed-over") continue;
					items[key].state = saved ? saved.items[key].state : "wreck";
				}
				if (items.cargo.state !== "handed-over") {
					delete items.cargo.title;
					const title = saved?.items.cargo.title;
					if (title) items.cargo.title = title;
				}
				delete items.pod.berth;
				if (items.pod.state === "held")
					items.pod.berth = saved!.items.pod.berth;
				return settledByExpiry({ ...row, items });
			});
			return { ...env, missingShipments };
		}),
	};
}
