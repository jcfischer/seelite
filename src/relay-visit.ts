import type { CarrierKey } from "./carrier-key";
import { targetArrowBearingDeg } from "./cockpit";
import { defenderEncounter, type Encounter } from "./encounter";
import type { SystemRecord } from "./galaxy";
import { angleOffNose, directionTo, type Quat } from "./hud";
import type { HullId } from "./hull";
import { equipmentNames, fittedCapacity, type Loadout } from "./loadout";
import {
	RELAY_IDENTIFY_RANGE_KM,
	RELAY_INTEGRITY,
	type RelaySignal,
	relayActive,
	relayDestruction,
	relayIdentified,
	relayInSights,
	relayPosition,
	relayScannerFitted,
	relaySignal,
	relayVelocity,
} from "./pirate-relay";
import type { RelayCue } from "./relay-cue";
import {
	answerHit,
	type DefenderWatches,
	tenderVisitInstance,
} from "./relay-defender";
import {
	RELAY_TENDER_HULL_ID,
	type RelayPlan,
	relayPlan,
	relaySlot,
	relayTenderSlot,
} from "./relay-slot";
import {
	tenderEntry,
	tenderInSights,
	tenderKill,
	tenderOffset,
	tenderPresentSince,
} from "./relay-tender";
import {
	applyDamage,
	fullCondition,
	isAlive,
	type ShipCondition,
	sideStruck,
	stepCondition,
} from "./ship-condition";
import type { SystemContents } from "./system";
import { add, length, scale, sub, type Vec3 } from "./vec3";
import {
	type EffectiveCarrier,
	effectiveCarrier,
	type OperationalCondition,
	readKnowledge,
	type TransitionEvent,
	type WorldState,
} from "./world-state";

/** The system the pilot is in, at the clock as it stands. */
export interface RelayPlace {
	record: SystemRecord;
	contents: SystemContents;
	now: number;
}

/** A shot that does damage. `eye` is where the hit is seen to come from. */
export interface RelayShot {
	damage: number;
	origin: Vec3;
	aim: Vec3;
	eye: Vec3;
}

/** `raidersFly` is whether a hit may call a defender at all. */
export interface RelayFacts extends RelayPlace {
	world: WorldState;
	dt: number;
	shipPos: Vec3;
	hull: HullId;
	loadout: Loadout;
	shot: RelayShot | null;
	raidersFly: boolean;
	encounterActive: boolean;
}

/** `watched` is the watched station's name. */
export interface RelayReading {
	key: CarrierKey;
	pos: Vec3;
	vel: Vec3;
	condition: OperationalCondition;
	identified: boolean;
	signal: RelaySignal | null;
	watched: string;
}

export interface TenderReading {
	key: CarrierKey;
	since: number;
	nose: Vec3;
	pos: Vec3;
	vel: Vec3;
}

/** Apply every transition, in the order given. */
export interface RelayKill {
	target: "relay" | "tender";
	key: CarrierKey;
	pos: Vec3;
	vel: Vec3;
	transitions: { key: CarrierKey; event: TransitionEvent }[];
}

/** What a step asks of the game, to apply in the order of the fields: `found` is the carrier to record as identified. */
export interface RelayEffects {
	found: CarrierKey | null;
	defender: Encounter | null;
	kill: RelayKill | null;
}

interface Visit {
	plan: { system: number; relay: RelayPlan | null } | null;
	reading: RelayReading | null;
	hull: number;
	hullInstance: number;
	tender: { key: CarrierKey; since: number; entry: Vec3 } | null;
	tenderCondition: ShipCondition;
}

const newVisit = (): Visit => ({
	plan: null,
	reading: null,
	hull: RELAY_INTEGRITY,
	hullInstance: 0,
	tender: null,
	tenderCondition: fullCondition(RELAY_TENDER_HULL_ID),
});

const NO_EFFECTS: RelayEffects = { found: null, defender: null, kill: null };

const carrierAt = (f: RelayFacts, key: CarrierKey): EffectiveCarrier =>
	effectiveCarrier(f.world.galaxies[f.record.galaxy], key, f.now, f.world);

/**
 * The pirate relay and its repair tender in the system the pilot is in: what
 * is read of them, the damage they carry and the defenders they call.
 *
 * Call `arrive` whenever the flight starts over somewhere, by a jump or a
 * reset; it replaces everything known of the last visit. The calls outlive a
 * jump, because they are kept per system, and only `forgetCalls` drops them.
 * It never writes the world it is given: apply what `step` returns. Readings
 * are placed where the clock stands when asked, not where the step left them,
 * because the relay moves tens of kilometres a second.
 */
export class RelayVisit {
	private visit = newVisit();
	private watches: DefenderWatches = {};

	arrive(): void {
		this.visit = newVisit();
	}

	forgetCalls(): void {
		this.watches = {};
	}

	get calls(): DefenderWatches {
		return this.watches;
	}

	get hull(): number {
		return this.visit.hull;
	}

	get condition(): OperationalCondition | null {
		return this.visit.reading?.condition ?? null;
	}

	get tenderCondition(): ShipCondition {
		return this.visit.tenderCondition;
	}

	planIn({ record, contents }: Omit<RelayPlace, "now">): RelayPlan | null {
		if (this.visit.plan?.system !== record.index)
			this.visit.plan = {
				system: record.index,
				relay: relayActive(record) ? relayPlan(contents, record.seed) : null,
			};
		return this.visit.plan.relay;
	}

	relayAt(place: RelayPlace): RelayReading | null {
		const { reading } = this.visit;
		const plan = this.planIn(place);
		if (!reading || !plan) return null;
		return {
			...reading,
			pos: relayPosition(plan, place.contents, place.now),
			vel: relayVelocity(plan, place.contents, place.now),
		};
	}

	tenderAt(place: RelayPlace): TenderReading | null {
		const { tender } = this.visit;
		const plan = this.planIn(place);
		if (!tender || !plan) return null;
		const { key, since, entry } = tender;
		const { offset, vel } = tenderOffset(entry, place.now - since);
		return {
			key,
			since,
			nose: scale(entry, -1),
			pos: add(relayPosition(plan, place.contents, place.now), offset),
			vel: add(relayVelocity(plan, place.contents, place.now), vel),
		};
	}

	cue(
		place: RelayPlace,
		pilot: { pos: Vec3; nose: Vec3; orientation: Quat },
	): RelayCue | null {
		const relay = this.relayAt(place);
		if (!relay?.signal) return null;
		const { condition, identified, pos, signal, watched } = relay;
		const dir = directionTo(pilot.pos, pos);
		const found = condition === "operational" ? "identified" : "down";
		return {
			phase: identified ? found : "signal",
			strength: signal.strength,
			offNoseDeg: dir ? (angleOffNose(dir, pilot.nose) * 180) / Math.PI : 0,
			arrowDeg: targetArrowBearingDeg(pilot.pos, pos, pilot.orientation),
			watched,
			km: identified ? length(sub(pos, pilot.pos)) : null,
			condition,
		};
	}

	step(f: RelayFacts): RelayEffects {
		const { visit } = this;
		const plan = this.planIn(f);
		if (!plan) {
			visit.reading = null;
			visit.tender = null;
			return NO_EFFECTS;
		}
		const { key } = relaySlot(f.record.index);
		const pos = relayPosition(plan, f.contents, f.now);
		const vel = relayVelocity(plan, f.contents, f.now);
		const { found, identified, signal } = this.search(f, key, pos);
		const carrier = carrierAt(f, key);
		if (carrier.instanceOrdinal !== visit.hullInstance) {
			visit.hullInstance = carrier.instanceOrdinal;
			visit.hull = RELAY_INTEGRITY;
		}
		const operational = carrier.condition === "operational";
		if (operational) visit.tender = null;
		const fired = operational
			? this.fireOnRelay(f, plan, { key, pos, vel }, carrier)
			: this.stepTender(f, plan, carrier);
		visit.reading = {
			key,
			pos,
			vel,
			condition:
				fired.kill?.target === "relay" ? "destroyed" : carrier.condition,
			identified,
			signal,
			watched: f.contents.stations.find((s) => s.id === plan.watchedStationId)!
				.name,
		};
		return { ...fired, found };
	}

	private search(f: RelayFacts, key: CarrierKey, pos: Vec3) {
		const equipment = equipmentNames(f.loadout);
		const signal = relayScannerFitted(equipment)
			? relaySignal(
					f.shipPos,
					pos,
					fittedCapacity(f.hull, f.loadout).signalRangeKm,
				)
			: null;
		const known = relayIdentified(
			equipment,
			readKnowledge(f.world.galaxies[f.record.galaxy], key),
		);
		const finds =
			!known && signal !== null && signal.km <= RELAY_IDENTIFY_RANGE_KM;
		return {
			signal,
			identified: known || finds,
			found: finds ? key : null,
		};
	}

	private fireOnRelay(
		f: RelayFacts,
		plan: RelayPlan,
		at: { key: CarrierKey; pos: Vec3; vel: Vec3 },
		carrier: EffectiveCarrier,
	): RelayEffects {
		const { visit } = this;
		const { shot } = f;
		if (!shot || !relayInSights(shot.origin, shot.aim, at.pos))
			return NO_EFFECTS;
		visit.hull = Math.max(0, visit.hull - shot.damage);
		const defender = this.callDefender(f, at.key, carrier.instanceOrdinal);
		if (visit.hull > 0) return { ...NO_EFFECTS, defender };
		const event = relayDestruction(
			f.record.index,
			f.now,
			plan.watchedStationId,
		);
		return {
			...NO_EFFECTS,
			defender,
			kill: { target: "relay", ...at, transitions: [{ key: at.key, event }] },
		};
	}

	private stepTender(
		f: RelayFacts,
		plan: RelayPlan,
		relay: EffectiveCarrier,
	): RelayEffects {
		const { visit } = this;
		const { shot } = f;
		const { key } = relayTenderSlot(f.record.index);
		const carrier = carrierAt(f, key);
		const since = tenderPresentSince(relay, carrier, f.now);
		if (since === null) {
			visit.tender = null;
			return NO_EFFECTS;
		}
		if (visit.tender?.key !== key || visit.tender.since !== since) {
			visit.tender = { key, since, entry: tenderEntry(f.record.seed) };
			visit.tenderCondition = fullCondition(RELAY_TENDER_HULL_ID);
		}
		visit.tenderCondition = stepCondition(
			visit.tenderCondition,
			f.dt,
			false,
		).condition;
		const tender = this.tenderAt(f);
		if (!tender || !shot || !tenderInSights(shot.origin, shot.aim, tender.pos))
			return NO_EFFECTS;
		visit.tenderCondition = applyDamage(
			visit.tenderCondition,
			shot.damage,
			sideStruck(tender.nose, sub(shot.eye, tender.pos)),
		);
		const defender = this.callDefender(
			f,
			key,
			tenderVisitInstance(carrier.instanceOrdinal, since),
		);
		if (isAlive(visit.tenderCondition)) return { ...NO_EFFECTS, defender };
		visit.tender = null;
		const { pos, vel } = tender;
		return {
			...NO_EFFECTS,
			defender,
			kill: {
				target: "tender",
				key,
				pos,
				vel,
				transitions: tenderKill(f.record.index, f.now, plan.watchedStationId),
			},
		};
	}

	private callDefender(
		f: RelayFacts,
		target: CarrierKey,
		instance: number,
	): Encounter | null {
		if (!f.raidersFly) return null;
		const answer = answerHit(
			this.watches,
			{ target, instance },
			f.encounterActive,
			(ordinal) =>
				defenderEncounter(
					(key) => carrierAt(f, key).condition === "operational",
					f.record.index,
					f.record,
					{ target, instance, ordinal, calledAtS: f.now },
				),
		);
		this.watches = answer.watches;
		return answer.encounter;
	}
}
