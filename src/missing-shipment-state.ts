import { buildHaulerPlans } from "./inter-system-traffic";
import { generateGalaxy, SYSTEMS_PER_GALAXY } from "./galaxy";
import { flyFreighter, freighterManifest } from "./freighter-voyages";
import {
	clearOfBodies,
	missingShipmentCargo,
	MISSING_SHIPMENT_ROUND_TRIPS,
	lossPoint,
	replayMissingShipment,
	type MissingShipment,
} from "./missing-shipment";
import { trafficScheduleAt, nextTrafficDepartureAtS } from "./station-traffic";
import { makeSystem } from "./sim";
import { generateContents } from "./system";
import type { WorldState } from "./world-state";

const validatedBindings = new Set<string>();
export const MISSING_SHIPMENT_OBSERVATION_LIMIT = 16;

export type RecoveryState = "wreck" | "held" | "handed-over";
export interface MissingShipmentRow {
	binding: Omit<MissingShipment, "lossPos">;
	boundAtS: number;
	phase: "scheduled" | "lost";
	marketAppliedAtS?: number;
	observations: { source: string; atS: number }[];
	identifiedAtS?: number;
	items: {
		pod: { name: string; sealed: true; state: RecoveryState };
		cargo: { tonnes: 1; state: RecoveryState };
		recorder: { partial: true; state: RecoveryState };
	};
	resolvedAtS?: number;
}

export function missingShipmentPhaseAt(
	lossAtS: number,
	now: number,
): MissingShipmentRow["phase"] {
	return now < lossAtS ? "scheduled" : "lost";
}

export function advanceMissingShipment(
	row: MissingShipmentRow | undefined,
	at: number,
): MissingShipmentRow | undefined {
	if (!row) return undefined;
	const phase = missingShipmentPhaseAt(row.binding.lossAtS, at);
	if (row.phase === phase) return row;
	return { ...row, phase };
}

const fail = (detail = "inconsistent incident"): never => {
	throw new Error(`missing shipment: ${detail}`);
};
const object = (raw: unknown, fields: string[]): Record<string, any> => {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail();
	if (Object.keys(raw).some((k) => !fields.includes(k))) return fail();
	return raw as Record<string, any>;
};
const time = (v: unknown): v is number =>
	typeof v === "number" && Number.isFinite(v) && v >= 0;
const ordinal = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const named = (v: unknown) =>
	typeof v === "string" && v.trim().length > 0 && v.length <= 128;

/** Validates the saved binding against its generated carrier, flown visit and manifest. */
export function parseMissingShipment(
	raw: unknown,
	seed: number,
	galaxyIndex: number,
	now: number,
): MissingShipmentRow | undefined {
	if (raw === undefined) return undefined;
	const r = object(raw, [
		"binding",
		"boundAtS",
		"phase",
		"marketAppliedAtS",
		"observations",
		"identifiedAtS",
		"items",
		"resolvedAtS",
	]);
	const b = object(r.binding, [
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
	]);
	if (
		b.galaxy !== galaxyIndex ||
		!ordinal(b.system) ||
		b.system >= SYSTEMS_PER_GALAXY ||
		!ordinal(b.instance) ||
		!ordinal(b.voyage)
	)
		return fail();
	if (
		![
			b.scheduledDepartureAtS,
			b.departureAtS,
			b.arrivalAtS,
			b.completedAtS,
			b.lossAtS,
			r.boundAtS,
		].every(time) ||
		r.boundAtS > now ||
		r.boundAtS > b.lossAtS ||
		b.lossAtS <= b.departureAtS ||
		b.lossAtS >= b.arrivalAtS ||
		b.completedAtS < b.arrivalAtS
	)
		return fail();
	if (r.phase !== missingShipmentPhaseAt(b.lossAtS, now)) return fail();
	const validationKey = JSON.stringify([seed, galaxyIndex, r.boundAtS, b]);
	if (!validatedBindings.has(validationKey)) {
		const galaxy = generateGalaxy(seed, galaxyIndex);
		const record = galaxy.systems[b.system];
		const plans = buildHaulerPlans(galaxy, record.index, (i) =>
			generateContents(galaxy.systems[i]),
		);
		const actor = plans.find(
			(p) => p.vocation === "local" && p.actor.key === b.key,
		)?.actor;
		if (
			!actor ||
			actor.hullId !== "freighter" ||
			b.systemSeed !== record.seed ||
			b.systemName !== record.name
		)
			return fail();
		if (
			trafficScheduleAt(actor, b.scheduledDepartureAtS + 1e-7).awayOrdinal !==
				b.voyage ||
			nextTrafficDepartureAtS(actor.schedule, b.scheduledDepartureAtS) !==
				b.scheduledDepartureAtS
		)
			return fail();
		const binding = b as MissingShipmentRow["binding"];
		const leg = flyFreighter(record, actor, MISSING_SHIPMENT_ROUND_TRIPS, {
			instance: b.instance,
			searchStartAtS: r.boundAtS,
		}).legs.find(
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
		const cargo = missingShipmentCargo(
			freighterManifest(record, actor, b.instance, b.voyage),
		);
		if (
			b.destinationType !== "refinery" ||
			cargo?.good !== b.good ||
			cargo.tonnes !== b.tonnes
		)
			return fail();
		const loss = replayMissingShipment(
			record,
			actor,
			binding as MissingShipment,
			b.lossAtS,
		);
		if (
			loss.phase !== "local-approach" ||
			loss.destinationStationId !== b.to ||
			!clearOfBodies(loss.pos, makeSystem(record, b.lossAtS).bodies)
		)
			return fail();
		const point = lossPoint(record, actor, leg, r.boundAtS);
		if (!point || point.lossAtS !== b.lossAtS) return fail();
		validatedBindings.add(validationKey);
		if (validatedBindings.size > 16)
			validatedBindings.delete(validatedBindings.values().next().value!);
	}
	const afterLoss = (v: unknown) => time(v) && v >= b.lossAtS && v <= now;
	if (r.marketAppliedAtS !== undefined && !afterLoss(r.marketAppliedAtS))
		return fail();
	if (
		!Array.isArray(r.observations) ||
		r.observations.length > MISSING_SHIPMENT_OBSERVATION_LIMIT
	)
		return fail();
	for (const rawObservation of r.observations) {
		const observation = object(rawObservation, ["source", "atS"]);
		if (!named(observation.source) || !afterLoss(observation.atS))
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
		const item = object(items[key], [
			"state",
			{ pod: "name", cargo: "tonnes", recorder: "partial" }[key],
			...(key === "pod" ? ["sealed"] : []),
		]);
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
	const done = Object.values(items).every((i) => i.state === "handed-over");
	if (
		done !== (r.resolvedAtS !== undefined) ||
		(done && !afterLoss(r.resolvedAtS))
	)
		return fail();
	return structuredClone(r) as MissingShipmentRow;
}

/** Restores launch custody while preserving the world's committed handovers and observations. */
export function restoreMissingShipmentCustody(
	live: WorldState,
	checkpoint?: WorldState,
): WorldState {
	return {
		...live,
		galaxies: live.galaxies.map((env, index) => {
			const row = env.missingShipment;
			if (!row) return env;
			const saved = checkpoint?.galaxies[index].missingShipment;
			const same =
				saved &&
				saved.binding.key === row.binding.key &&
				saved.binding.instance === row.binding.instance &&
				saved.binding.voyage === row.binding.voyage;
			const items = structuredClone(row.items);
			for (const key of ["pod", "cargo", "recorder"] as const) {
				if (items[key].state === "handed-over") continue;
				items[key].state = same ? saved.items[key].state : "wreck";
			}
			return { ...env, missingShipment: { ...row, items } };
		}),
	};
}
