import { DOMAIN } from "../src/domains";
import { type Galaxy, generateGalaxy } from "../src/galaxy";
import { clockDueS } from "../src/incident-attack";
import { drawIncidentCause } from "../src/incident-cause";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import {
	SHIPMENT_JUMPS_MAX,
	SHIPMENT_JUMPS_MIN,
} from "../src/missing-shipment-cadence";
import { mix, seededRand } from "../src/rng";
import { generateContents } from "../src/system";
import {
	armMissingShipment,
	newWorld,
	shipmentSearch,
	type WorldState,
} from "../src/world-state";

const HOUR_S = 3_600;
const SHARES = [4, 6, 8];
const STAYS_S = [300, 600, 1_200, Number.POSITIVE_INFINITY];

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

/** Which distress calls a pilot hears who arrives once in each system, on the
 *  first day, while a later incident is due, and how many of them are traps.
 *  https://github.com/jcfischer/seelite/issues/1452 */
export function measureFalseBeacon(
	seed: number,
	galaxy: Galaxy,
	systems = galaxy.systems.map(({ index }) => index),
) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const real = { running: 0, over: 0, aheadInS: [] as number[] };
	const trapInS: number[] = [];
	let cases = 0;
	let pirate = 0;
	for (const index of systems) {
		const record = galaxy.systems[index];
		const actors = buildHaulerPlans(galaxy, index, get).map((p) => p.actor);
		const day = seededRand(mix(mix(seed, index), DOMAIN.SHIPMENT_CAUSE));
		const now = Math.floor((1 + 23 * day()) * HOUR_S);
		const world = dueWorld(seed, galaxy.index, now);
		const search = shipmentSearch(world, record, actors);
		const chosen = search && selectMissingShipment(search);
		if (!search || !chosen) continue;
		cases++;
		const { lossPos: _lossPos, ...binding } = chosen;
		if (drawIncidentCause(seed, binding, record.government) !== "piracy")
			continue;
		pirate++;
		const armed = armMissingShipment(world, search, chosen);
		const [row] = armed.galaxies[galaxy.index].missingShipments;
		if (chosen.lossAtS > now) real.aheadInS.push(chosen.lossAtS - now);
		else if (row?.phase === "attacked" && clockDueS(row.clock!) > now)
			real.running++;
		else real.over++;
		const next = selectMissingShipment({
			...search,
			bindingAtS: undefined,
			searchStartAtS: now,
		});
		if (next) trapInS.push(next.lossAtS - now);
	}
	const gap = (SHIPMENT_JUMPS_MIN + SHIPMENT_JUMPS_MAX) / 2;
	const soon = (waits: readonly number[], stayS: number) =>
		waits.filter((wait) => wait <= stayS).length;
	const heard = STAYS_S.map((stayS) => {
		const attacks = real.running + soon(real.aheadInS, stayS);
		const traps = soon(trapInS, stayS);
		return {
			staysS: Number.isFinite(stayS) ? stayS : "until it calls",
			attacksToHear: attacks,
			trapsToHear: traps,
			shares: Object.fromEntries(
				SHARES.map((n) => {
					const trap = traps / n;
					const calls = trap + attacks * (1 - 1 / n);
					return [
						`one in ${n}`,
						{
							trapShareOfCalls: trap / calls,
							jumpsPerTrap: [
								systems.length / trap,
								(systems.length + gap * cases) / trap,
							].map(Math.round),
						},
					];
				}),
			),
		};
	});
	return {
		arrivals: systems.length,
		cases,
		pirate,
		attacksRunningOnArrival: real.running,
		attacksOverOnArrival: real.over,
		attacksAhead: real.aheadInS.length,
		trapWaitS: quantiles(trapInS),
		heard,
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
