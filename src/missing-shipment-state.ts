import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { flyFreighter, freighterManifest } from "./freighter-voyages";
import { generateGalaxy } from "./galaxy";
import { type IncidentMemory, parseIncidentMemory } from "./incident-memory";
import { STORED_CAUSES, type StoredCause } from "./incident-cause";
import { resumedArrivalS } from "./incident-resume";
import {
	bodyIds,
	clockDueS,
	type IncidentClock,
	INCIDENT_ATTACK_S,
	isAttackScene,
	isClock,
	lostAtS,
	type ShipmentAttack,
} from "./incident-attack";
import { attackedPos, freedArrivalS } from "./incident-attack-place";
import {
	adriftEndS,
	advanceIncident,
	INCIDENT_INTERVENTION_S,
	INCIDENT_WRECK_S,
	settledByExpiry,
	towDueS,
	wreckDueS,
} from "./incident-time";
import {
	drawShipmentCadence,
	SHIPMENT_JUMPS_MAX,
	SHIPMENT_PENDING_LIMIT,
	type ShipmentCadence,
} from "./missing-shipment-cadence";
import { buildHaulerPlans } from "./inter-system-traffic";
import {
	lossPoint,
	routeLossPoint,
	missingShipmentRoundTrips,
	type MissingShipment,
	missingShipmentCargo,
} from "./missing-shipment";
import { findShipment, memoryIncidentId } from "./missing-shipment-rows";
import { raiderSlots } from "./raider-slots";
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
		cargo: { tonnes: 1; state: RecoveryState };
		recorder: { partial: true; state: RecoveryState };
	};
	resolvedAtS?: number;
	claim?: { rewardCr: number };
	rescue?: { galaxy: number; system: number; stationId: string };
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
	if (raw === undefined) return undefined;
	const loss = object(raw, ["pos", "damage", "observation"]);
	const pos = object(loss.pos, ["x", "y", "z"]);
	const observation = object(loss.observation, ["complete", "attacker"]);
	const expected = lossRecord(cause);
	if (
		phase !== "lost" ||
		loss.damage !== expected.damage ||
		observation.complete !== false ||
		observation.attacker !== expected.observation.attacker
	)
		return fail();
	return { x: pos.x, y: pos.y, z: pos.z };
}

const ITEM_FIELDS = {
	pod: ["state", "name", "sealed", "berth"],
	cargo: ["state", "tonnes"],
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
];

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
	if (!future && b.arrivalAtS > boundAtS) return fail();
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
	if (!leg) return fail();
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
		if (b[key] !== leg[key])
			return fail(`binding ${key}: expected ${leg[key]}, received ${b[key]}`);
	const { good, tonnes } =
		missingShipmentCargo(
			freighterManifest(record, actor, b.instance, b.voyage),
		) ?? {};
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
	if (!loss || loss.lossAtS !== b.lossAtS || b.lossAtS <= start) return fail();
	return loss;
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

const isEmpty = (raw: unknown) => JSON.stringify(raw) === "{}";

function parseAttack(seed: number, r: Record<string, any>, now: number): void {
	const b = r.binding as MissingShipmentRow["binding"];
	if (r.cause !== undefined || b.enRoute !== true) fail();
	if (now < b.lossAtS) {
		if (r.phase !== "scheduled" || !isEmpty(r.attack) || r.clock) fail();
		return;
	}
	const a = object(r.attack, [
		"slot",
		"instance",
		"scene",
		"endedAtS",
		"arrivesAtS",
	]);
	const { galaxy, system } = b;
	const { slot, instance, scene } = a;
	validateOnce(
		JSON.stringify([seed, galaxy, system, { slot, instance, scene }]),
		() => {
			const record = generateGalaxy(seed, galaxy).systems[system];
			if (
				!raiderSlots(system, record.government).some((s) => s.key === slot) ||
				!ordinal(instance) ||
				(scene !== undefined &&
					!isAttackScene(scene, bodyIds(generateContents(record))))
			)
				fail();
		},
	);
	const over = r.phase === "lost" || r.phase === "freed";
	if (over !== between(a.endedAtS, b.lossAtS, now)) fail();
	if ((r.phase === "freed") !== (a.arrivesAtS !== undefined)) fail();
	if (r.phase === "lost") {
		if (r.clock !== undefined) fail();
		return;
	}
	if (r.claim !== undefined || r.observations.length) fail();
	const row = r as MissingShipmentRow;
	if (r.phase === "attacked") {
		if (
			!isClock(r.clock, b.lossAtS, INCIDENT_ATTACK_S, now) ||
			clockDueS(r.clock) <= now ||
			(r.clock.local && !a.scene) ||
			!isEmpty(r.timeline)
		)
			fail();
		return;
	}
	if (r.phase !== "freed" || !a.scene || r.clock !== undefined) fail();
	validateOnce(JSON.stringify([seed, b, a]), () => {
		if (freedArrivalS(seed, row) !== a.arrivesAtS) fail();
	});
	const settled = { ...row, resolvedAtS: undefined, timeline: {} };
	const { timeline, resolvedAtS } = advanceIncident(settled, now);
	if (
		r.resolvedAtS !== resolvedAtS ||
		JSON.stringify(r.timeline) !== JSON.stringify(timeline)
	)
		fail();
}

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
		"clock",
	]);
	const b = object(r.binding, BINDING_FIELDS);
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
	if (r.cause !== undefined && !STORED_CAUSES.includes(r.cause)) return fail();
	const lossPos = parseLossPosition(r.loss, r.phase, r.cause);
	validateOnce(
		JSON.stringify([seed, galaxyIndex, r.boundAtS, b, r.loss, r.attack]),
		() => {
			const projected = checkFlownBinding(b, seed, galaxyIndex, r.boundAtS);
			const expected = r.attack?.endedAtS
				? attackedPos(seed, r as MissingShipmentRow, r.attack.endedAtS)
				: projected.lossPos;
			if (
				lossPos &&
				(["x", "y", "z"] as const).some(
					(axis) => lossPos[axis] !== expected[axis],
				)
			)
				return fail();
		},
	);
	const afterLoss = (v: unknown): v is number => between(v, b.lossAtS, now);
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
		const rescue = object(r.rescue, ["galaxy", "system", "stationId"]);
		if (
			items.pod.state !== "handed-over" ||
			!indexUpTo(rescue.galaxy, 7) ||
			!indexUpTo(rescue.system, 255) ||
			!named(rescue.stationId)
		)
			return fail();
	}
	if (r.attack !== undefined) parseAttack(seed, r, now);
	if (r.phase === "freed") {
		parseIncidentMemory(r.memory, r as MissingShipmentRow, now);
		return structuredClone(r) as MissingShipmentRow;
	}
	if (r.cause === "failure") {
		parseAdrift(seed, r, b.lossAtS, now);
		parseIncidentMemory(r.memory, r as MissingShipmentRow, now);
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
	parseIncidentMemory(r.memory, r as MissingShipmentRow, now);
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
				delete items.pod.berth;
				if (items.pod.state === "held")
					items.pod.berth = saved!.items.pod.berth;
				return settledByExpiry({ ...row, items });
			});
			return { ...env, missingShipments };
		}),
	};
}
