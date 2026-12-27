import { HAIL_RANGE_KM } from "../src/conversation";
import { DEFAULT_CRUISE, legSeconds } from "../src/cruise";
import { DOMAIN } from "../src/domains";
import { flyFreighter, UnfinishedVisitError } from "../src/freighter-voyages";
import { type Galaxy, generateGalaxy } from "../src/galaxy";
import { clockDueS } from "../src/incident-attack";
import { drawIncidentCause, type IncidentCause } from "../src/incident-cause";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import {
	SHIPMENT_JUMPS_MAX,
	SHIPMENT_JUMPS_MIN,
} from "../src/missing-shipment-cadence";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { raiderSlots } from "../src/raider-slots";
import { mix, seededRand } from "../src/rng";
import { makeSystem } from "../src/sim";
import { arrivalPoint, generateContents } from "../src/system";
import { length, sub } from "../src/vec3";
import {
	armMissingShipment,
	effectiveCarrier,
	newWorld,
	shipmentSearch,
	type WorldState,
} from "../src/world-state";

const HOUR_S = 3_600;
const RECORD_S = 15 * 60;
const CLAIM_GAP_S = 2 * 60;
const CLAIM_LATEST_S = 30;
const SHARES = [8, 4, 3, 2];

const quantiles = (values: readonly number[]) => {
	const sorted = [...values].sort((a, b) => a - b);
	const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))] ?? null;
	return {
		least: at(0),
		tenth: at(0.1),
		median: at(0.5),
		ninth: at(0.9),
		most: at(1),
	};
};

const dueWorld = (seed: number, galaxy: number, now: number): WorldState => {
	const fresh = newWorld(seed);
	return {
		...fresh,
		gameTime: now,
		galaxies: fresh.galaxies.map((env) =>
			env.galaxyIndex === galaxy
				? {
						...env,
						shipmentCadence: { heard: 1, jumpsLeft: 0 },
						shipmentDepartures: {},
					}
				: env,
		),
	};
};

/** What a pilot meets who arrives once in each system, on the first day, while
 *  a later incident is due. https://github.com/jcfischer/seelite/issues/1452 */
export function measureFalseBeacon(
	seed: number,
	galaxy: Galaxy,
	systems = galaxy.systems.map(({ index }) => index),
) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const causes: Record<IncidentCause, number> = {
		piracy: 0,
		accident: 0,
		failure: 0,
	};
	const raiders: Record<number, number> = {};
	const pirate = { over: 0, running: 0, ahead: 0 };
	const live = {
		withAFreeRaider: 0,
		withAnotherIfOneIsLost: 0,
		heardByAStation: 0,
		portInRadioRange: 0,
		reachedInTime: 0,
	};
	const leftS: number[] = [];
	const cruiseS: number[] = [];
	const sinceDepartureS: number[] = [];
	const departures: number[] = [];
	const ahead = { voyages: 0, provablyFalseTime: 0, visitsThatNeverEnd: 0 };
	const waitS: number[] = [];
	for (const index of systems) {
		const record = galaxy.systems[index];
		const actors = buildHaulerPlans(galaxy, index, get).map((p) => p.actor);
		const day = seededRand(mix(mix(seed, index), DOMAIN.SHIPMENT_CAUSE));
		const now = Math.floor((1 + 23 * day()) * HOUR_S);
		const world = dueWorld(seed, galaxy.index, now);
		const search = shipmentSearch(world, record, actors);
		const chosen = search && selectMissingShipment(search);
		if (!search || !chosen) continue;
		const { lossPos: _lossPos, ...binding } = chosen;
		const cause = drawIncidentCause(seed, binding, record.government);
		causes[cause]++;
		if (cause !== "piracy") continue;
		const departuresTo = (until: number) =>
			actors
				.filter((a) => a.vocation === "local" && a.hullId === "freighter")
				.flatMap((actor) => {
					const searchStartAtS = Math.max(0, until - RECORD_S);
					const trips = Math.ceil(RECORD_S / actor.schedule.cycleS) + 1;
					try {
						return flyFreighter(record, actor, trips, { searchStartAtS }).legs;
					} catch (error) {
						if (!(error instanceof UnfinishedVisitError)) throw error;
						ahead.visitsThatNeverEnd++;
						return [];
					}
				})
				.filter(
					({ departureAtS }) =>
						departureAtS <= until && departureAtS > until - RECORD_S,
				);
		const coming = selectMissingShipment({
			...search,
			bindingAtS: undefined,
			searchStartAtS: now,
		});
		if (coming) {
			ahead.voyages++;
			waitS.push(coming.lossAtS - now);
			const listed = departuresTo(coming.lossAtS)
				.filter((leg) => leg.from === coming.from)
				.map((leg) => leg.departureAtS);
			const claims = Array.from(
				{ length: RECORD_S - CLAIM_LATEST_S },
				(_, s) => coming.lossAtS - CLAIM_LATEST_S - s,
			);
			if (
				claims.some((at) =>
					listed.every((left) => Math.abs(left - at) >= CLAIM_GAP_S),
				)
			)
				ahead.provablyFalseTime++;
		}
		const armed = armMissingShipment(world, search, chosen);
		const env = armed.galaxies[galaxy.index];
		const [row] = env.missingShipments;
		if (chosen.lossAtS > now) pirate.ahead++;
		if (row?.phase !== "attacked") {
			if (chosen.lossAtS <= now) pirate.over++;
			continue;
		}
		pirate.running++;
		const slots = raiderSlots(index, record.government);
		const free = slots.filter(
			({ key }) =>
				effectiveCarrier(world.galaxies[galaxy.index], key, now, world)
					.condition === "operational",
		).length;
		raiders[free] = (raiders[free] ?? 0) + 1;
		if (free > 0) live.withAFreeRaider++;
		if (free > 1) live.withAnotherIfOneIsLost++;
		if (env.incidentReports?.length) live.heardByAStation++;

		const system = makeSystem(record, now);
		const { pos, vel } = missingShipmentWreck(armed, system, now)!.pose;
		const from = arrivalPoint(record, system.contents, null, now);
		const masses = system.bodies
			.filter((b) => b.kind === "star" || b.kind === "planet")
			.map(({ id, kind, pos, radiusKm }) => ({ id, kind, pos, radiusKm }));
		const cruise = legSeconds(
			from,
			{ pos, radiusKm: 0, vel },
			masses,
			DEFAULT_CRUISE,
		);
		const left = clockDueS(row.clock!) - now;
		cruiseS.push(cruise);
		leftS.push(left);
		if (cruise < left) live.reachedInTime++;
		const port = system.bodies.find((b) => b.id === chosen.from)!;
		if (length(sub(port.pos, from)) <= HAIL_RANGE_KM) live.portInRadioRange++;

		departures.push(departuresTo(now).length);
		sinceDepartureS.push(chosen.lossAtS - chosen.departureAtS);
	}
	const cases = causes.piracy + causes.accident + causes.failure;
	const gap = (SHIPMENT_JUMPS_MIN + SHIPMENT_JUMPS_MAX) / 2;
	const jumpsPerLure = (eligible: number) =>
		Object.fromEntries(
			SHARES.map((n) => [
				`one in ${n}`,
				{
					ifNoCaseIsHeardOf: Math.round((systems.length * n) / eligible),
					ifEveryCaseIsHeardOf: Math.round(
						((systems.length + gap * cases) * n) / eligible,
					),
				},
			]),
		);
	return {
		arrivals: systems.length,
		arrivalsWithACase: cases,
		causes,
		pirate,
		live,
		freeRaidersPerLiveCase: raiders,
		attackLeftOnArrivalS: quantiles(leftS),
		cruiseFromArrivalS: quantiles(cruiseS),
		onsetAfterDepartureS: quantiles(sinceDepartureS),
		freighterDeparturesInQuarterHour: quantiles(departures),
		nextVoyage: { ...ahead, waitS: quantiles(waitS) },
		jumpsPerLure: {
			attacksRunningOnArrival: jumpsPerLure(pirate.running),
			everyPirateCase: jumpsPerLure(causes.piracy),
		},
	};
}

if (import.meta.main) {
	const seed = Number(process.env.FREIGHTER_SEED ?? 47);
	if (!Number.isInteger(seed)) throw new Error("invalid world seed");
	const galaxy = generateGalaxy(seed, 0);
	console.log(
		JSON.stringify({ worldSeed: seed, ...measureFalseBeacon(seed, galaxy) }),
	);
}
