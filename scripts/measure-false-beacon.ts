import { DOMAIN } from "../src/domains";
import { TRAP_SHARE } from "../src/false-beacon";
import { type Galaxy, generateGalaxy } from "../src/galaxy";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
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
const SEEDS = [47, 1, 1234];
const GAP = (SHIPMENT_JUMPS_MIN + SHIPMENT_JUMPS_MAX) / 2;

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

interface Tally {
	arrivals: number;
	cases: number;
	pirate: number;
	running: number;
	traps: number;
	over: number;
	startAfterArrivalInS: number[];
}

/** What a pilot meets who arrives once in each system, on the first day, while
 *  a later incident is due.
 *  https://github.com/jcfischer/seelite/issues/1452 */
export function measureFalseBeacon(seed: number, galaxy: Galaxy): Tally {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const tally: Tally = {
		arrivals: galaxy.systems.length,
		cases: 0,
		pirate: 0,
		running: 0,
		traps: 0,
		over: 0,
		startAfterArrivalInS: [],
	};
	for (const record of galaxy.systems) {
		const { index } = record;
		const actors = buildHaulerPlans(galaxy, index, get).map((p) => p.actor);
		const day = seededRand(mix(mix(seed, index), DOMAIN.SHIPMENT_CAUSE));
		const now = Math.floor((1 + 23 * day()) * HOUR_S);
		const world = dueWorld(seed, galaxy.index, now);
		const search = shipmentSearch(world, record, actors);
		const chosen = search && selectMissingShipment(search);
		if (!search || !chosen) continue;
		tally.cases++;
		const { lossPos: _lossPos, ...binding } = chosen;
		if (drawIncidentCause(seed, binding, record.government) !== "piracy")
			continue;
		tally.pirate++;
		const armed = armMissingShipment(world, search, chosen, true);
		const [row] = armed.galaxies[galaxy.index].missingShipments;
		if (chosen.lossAtS > now)
			tally.startAfterArrivalInS.push(Math.round(chosen.lossAtS - now));
		else if (row?.phase === "attacked") {
			tally.running++;
			if (row.attack?.trap) tally.traps++;
		} else if (chosen.lossAtS + INCIDENT_ATTACK_S <= now) tally.over++;
	}
	return tally;
}

/** Jumps per call: with a case due at every arrival, and with the full wait
 *  after every case. */
function rates({ arrivals, cases, running, startAfterArrivalInS }: Tally) {
	const calls = running + startAfterArrivalInS.length;
	const jumps = [arrivals, arrivals + GAP * cases];
	return {
		jumpsPerCall: jumps.map((n) => Math.round(n / calls)),
		jumpsPerTrap: jumps.map((n) => Math.round(n / (running * TRAP_SHARE))),
		callsThatStartAfterArrival: `${startAfterArrivalInS.length} of ${calls}`,
	};
}

if (import.meta.main) {
	const { FREIGHTER_SEED } = process.env;
	const seeds = FREIGHTER_SEED ? [Number(FREIGHTER_SEED)] : SEEDS;
	if (!seeds.every(Number.isInteger)) throw new Error("invalid world seed");
	const tallies = seeds.map((seed) => {
		const tally = measureFalseBeacon(seed, generateGalaxy(seed, 0));
		console.log(JSON.stringify({ seed, ...tally, ...rates(tally) }));
		return tally;
	});
	const sum = (pick: (t: Tally) => number) =>
		tallies.reduce((n, t) => n + pick(t), 0);
	const all: Tally = {
		arrivals: sum((t) => t.arrivals),
		cases: sum((t) => t.cases),
		pirate: sum((t) => t.pirate),
		running: sum((t) => t.running),
		traps: sum((t) => t.traps),
		over: sum((t) => t.over),
		startAfterArrivalInS: tallies.flatMap((t) => t.startAfterArrivalInS),
	};
	console.log(JSON.stringify({ seed: "all", ...all, ...rates(all) }));
}
