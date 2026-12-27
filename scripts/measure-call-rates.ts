import { DEFAULT_CRUISE, legSeconds } from "../src/cruise";
import { drawTrap, TRAP_SHARE } from "../src/false-beacon";
import { flyFreighter, UnfinishedVisitError } from "../src/freighter-voyages";
import { type Galaxy, generateGalaxy, type SystemRecord } from "../src/galaxy";
import { JUMP_CHARGE_S } from "../src/hyperspace";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { drawIncidentCause, voyageDraw } from "../src/incident-cause";
import { anchorFor } from "../src/incident-resume";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	clearForLoss,
	type MissingShipment,
	type MissingShipmentInput,
	missingShipmentCargo,
	missingShipmentRoundTrips,
	replayMissingShipment,
	routeLossPoint,
	selectMissingShipment,
} from "../src/missing-shipment";
import { fnv1a, mix, seededRand } from "../src/rng";
import { makeSystem } from "../src/sim";
import { TRAFFIC_MATERIALIZE_KM } from "../src/station-traffic";
import { arrivalPoint, generateContents, placeBodies } from "../src/system";
import { add, sub, type Vec3 } from "../src/vec3";
import { shipmentSearch } from "../src/world-state";
import { arrivesAtS, dueWorld, GAP, SEEDS } from "./measure-false-beacon";

const LEAST_LEFT_S = 60;
const LEAVES_LATE_S = 30;
const LATE = fnv1a("shipment-left-late");
const LATE_AGE = fnv1a("shipment-left-late-age");

const VARIANTS = {
	today: { from: "late", share: 0 },
	"a third left late": { from: "late", share: 1 / 3 },
	"two thirds left late": { from: "late", share: 2 / 3 },
	"all left late": { from: "late", share: 1 },
	"rejected: another freighter on its cruise": { from: "other", share: 1 },
	"rejected: a voyage lost before it is due": { from: "early", share: 1 },
} as const;
type Variant = keyof typeof VARIANTS;

type Actor = MissingShipmentInput["roster"][number]["actor"];
type Voyage = Pick<
	MissingShipment,
	"scheduledDepartureAtS" | "voyage" | "homeBerthId" | "arrivalAtS" | "to"
>;

interface Attack {
	leftS: number;
	reachS: number;
	dueAtRefinery: boolean;
}

interface Case {
	ageS: number;
	sinceDueS: number;
	draw: number;
	trapDrawn: boolean;
	today: Attack | null;
	late: (Attack & { lateS: number; asDrawn: boolean }) | null;
	other: Attack | null;
	early: Attack | null;
}

interface Measured {
	seed: number;
	arrivals: number;
	otherCauses: number;
	later: number;
	cases: Case[];
}

interface Arrival {
	record: SystemRecord;
	now: number;
}

function clearCruisePos(
	{ record }: Arrival,
	actor: Actor,
	leg: Voyage,
	at: number,
): Vec3 | null {
	const pose = replayMissingShipment(record, actor, leg, at);
	const clear =
		pose.phase === "cruise" &&
		pose.destinationStationId === leg.to &&
		clearForLoss(pose.pos, placeBodies(generateContents(record), at));
	return clear ? pose.pos : null;
}

function met(
	{ record, now }: Arrival,
	{ arrivalAtS }: Pick<Voyage, "arrivalAtS">,
	lossAtS: number,
	stoppedAt: Vec3,
): Attack {
	const system = makeSystem(record, now);
	const { bodyId, offset } = anchorFor(
		placeBodies(system.contents, lossAtS),
		stoppedAt,
		system.contents.star.id,
	);
	const place = (at: number) =>
		add(
			placeBodies(system.contents, at).find((b) => b.id === bodyId)!.pos,
			offset,
		);
	const pos = place(now);
	const masses = system.bodies
		.filter((b) => b.kind === "star" || b.kind === "planet")
		.map(({ id, kind, pos, radiusKm }) => ({ id, kind, pos, radiusKm }));
	const cruiseS = legSeconds(
		arrivalPoint(record, system.contents, null, now),
		{ pos, radiusKm: 0, vel: sub(place(now + 1), pos) },
		masses,
		{ ...DEFAULT_CRUISE, dropRadiusKm: TRAFFIC_MATERIALIZE_KM },
	);
	return {
		leftS: lossAtS + INCIDENT_ATTACK_S - now,
		reachS: JUMP_CHARGE_S + cruiseS,
		dueAtRefinery: arrivalAtS <= now,
	};
}

function leftLate(
	at: Arrival,
	actor: Actor,
	chosen: MissingShipment,
	drawnAgeS: number,
): Case["late"] {
	const lateS = at.now - drawnAgeS - chosen.lossAtS;
	const leg = {
		...chosen,
		scheduledDepartureAtS: chosen.scheduledDepartureAtS + lateS,
		arrivalAtS: chosen.arrivalAtS + lateS,
	};
	const oldest = INCIDENT_ATTACK_S - LEAST_LEFT_S;
	for (let off = 0; off < oldest; off++)
		for (const ageS of [drawnAgeS + off, drawnAgeS - off]) {
			if (ageS < 0 || ageS > oldest) continue;
			const pos = clearCruisePos(at, actor, leg, at.now - ageS);
			if (pos)
				return {
					...met(at, leg, at.now - ageS, pos),
					lateS,
					asDrawn: off === 0,
				};
		}
	return null;
}

function flownLegs(
	{ record, searchStartAtS }: MissingShipmentInput,
	{ actor, instance }: MissingShipmentInput["roster"][number],
	now: number,
) {
	const trips = missingShipmentRoundTrips(
		searchStartAtS,
		now,
		actor.schedule.cycleS,
	);
	try {
		return flyFreighter(record, actor, trips, { instance, searchStartAtS })
			.legs;
	} catch (error) {
		if (error instanceof UnfinishedVisitError) return [];
		throw error;
	}
}

function refineryVoyages(input: MissingShipmentInput, now: number) {
	return input.roster
		.filter(
			({ actor }) => actor.vocation === "local" && actor.hullId === "freighter",
		)
		.flatMap((entry) =>
			flownLegs(input, entry, now)
				.filter(
					(leg) =>
						leg.destinationType === "refinery" &&
						leg.departureAtS <= now &&
						leg.arrivalAtS > now - INCIDENT_ATTACK_S &&
						missingShipmentCargo(leg.manifest),
				)
				.map((leg) => ({ actor: entry.actor, leg })),
		);
}

function onTheirCruise(
	at: Arrival,
	input: MissingShipmentInput,
	rand: () => number,
): Pick<Case, "other" | "early"> {
	const { record, now } = at;
	const from = Math.max(input.searchStartAtS, now - INCIDENT_ATTACK_S);
	const found: { leg: Voyage; atS: number; pos: Vec3 }[] = [];
	let early: Attack | null = null;
	for (const { actor, leg } of refineryVoyages(input, now)) {
		const own = routeLossPoint(record, actor, leg);
		if (own && own.lossAtS > from && own.lossAtS <= now)
			early = met(at, leg, own.lossAtS, own.lossPos);
		for (let atS = leg.departureAtS; atS < leg.arrivalAtS; atS++) {
			if (atS <= from || atS > now) continue;
			const pos = clearCruisePos(at, actor, leg, atS);
			if (pos) found.push({ leg, atS, pos });
		}
	}
	const pick = found[Math.floor(rand() * found.length)];
	return { early, other: pick ? met(at, pick.leg, pick.atS, pick.pos) : null };
}

/** Every pirate case that a pilot meets who arrives once in each system while a
 *  later incident is due: as it is today, with the same voyage left late so
 *  that its attack is running, and with two rejected ways to find a running one.
 *  https://github.com/jcfischer/seelite/issues/1719 */
export function measureCallRates(seed: number, galaxy: Galaxy): Measured {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const cases: Case[] = [];
	let otherCauses = 0;
	let later = 0;
	for (const record of galaxy.systems) {
		const { index } = record;
		const actors = buildHaulerPlans(galaxy, index, get).map((p) => p.actor);
		const now = arrivesAtS(seed, index);
		const at = { record, now };
		const world = dueWorld(seed, galaxy.index, now);
		const search = shipmentSearch(world, record, actors);
		const chosen = search && selectMissingShipment(search);
		if (!search || !chosen) continue;
		const { lossPos, ...binding } = chosen;
		if (drawIncidentCause(seed, binding, record.government) !== "piracy") {
			otherCauses++;
			continue;
		}
		if (chosen.lossAtS > now) {
			later++;
			continue;
		}
		const runs = now < chosen.lossAtS + INCIDENT_ATTACK_S;
		const actor = actors.find(({ key }) => key === chosen.key)!;
		const ageS =
			voyageDraw(seed, binding, LATE_AGE) * (INCIDENT_ATTACK_S - LEAST_LEFT_S);
		const rand = seededRand(mix(mix(fnv1a("other-freighter"), seed), index));
		const elsewhere = runs
			? { other: null, early: null }
			: onTheirCruise(at, search, rand);
		cases.push({
			ageS: now - chosen.lossAtS,
			sinceDueS: now - chosen.arrivalAtS,
			draw: voyageDraw(seed, binding, LATE),
			trapDrawn: drawTrap(seed, binding, chosen.lossAtS),
			today: runs ? met(at, chosen, chosen.lossAtS, lossPos) : null,
			late: runs ? null : leftLate(at, actor, chosen, ageS),
			...elsewhere,
		});
	}
	return { seed, arrivals: galaxy.systems.length, otherCauses, later, cases };
}

type Total = Omit<Measured, "seed">;

const percent = (n: number, of: number) => `${Math.round((100 * n) / of)}%`;
const tenth = (n: number) => Number(n.toFixed(1));

function spread(values: readonly number[]) {
	const sorted = [...values].sort((a, b) => a - b);
	const at = (q: number) =>
		Math.round(sorted[Math.floor(q * (sorted.length - 1))]);
	return [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map(at).join(" ");
}

function report(m: Total, variant: Variant) {
	const { from, share } = VARIANTS[variant];
	const running = m.cases.flatMap((c) => {
		const attack = c.today ?? (c.draw < share ? c[from] : null);
		return attack ? [{ ...attack, trapDrawn: c.trapDrawn }] : [];
	});
	const n = running.length;
	const pirate = m.cases.length + m.later;
	const over = m.cases.length - n;
	const caseCount = pirate + m.otherCauses;
	const traps = n * TRAP_SHARE;
	const reached = (delayS: number) =>
		running.filter((a) => a.reachS + delayS < a.leftS).length;
	const jumps = (count: number) =>
		[m.arrivals / count, (m.arrivals + GAP * caseCount) / count]
			.map(Math.round)
			.join(" to ");
	const due = running.filter((a) => a.dueAtRefinery).length;
	return {
		variant,
		running: `${n} of ${pirate}, ${percent(n, pirate)}`,
		jumpsPerCall: jumps(n + m.later),
		jumpsPerTrap: jumps(traps),
		leftS: spread(running.map((a) => a.leftS)),
		reachS: spread(running.map((a) => a.reachS)),
		reachedAtOnce: percent(reached(0), n),
		reachedLeavingLate: percent(reached(LEAVES_LATE_S), n),
		lost: tenth(pirate - traps),
		wouldBeLostUnhelped: tenth(n - traps),
		couldBeSaved: tenth(reached(0) * (1 - TRAP_SHARE)),
		traps: tenth(traps),
		trapsDrawn: running.filter((a) => a.trapDrawn).length,
		shortOnArrival: tenth(over + due * (1 - TRAP_SHARE)),
		wrecksOnArrival: over,
		startedInLastTenSeconds: running.filter(
			(a) => a.leftS > INCIDENT_ATTACK_S - 10,
		).length,
	};
}

function print(seeds: string, m: Total) {
	const over = m.cases.filter((c) => !c.today);
	const late = over.flatMap((c) => c.late ?? []);
	console.log(
		JSON.stringify({
			seeds,
			arrivals: m.arrivals,
			incidents: m.cases.length + m.later + m.otherCauses,
			accidentsAndFailures: m.otherCauses,
			pirate: m.cases.length + m.later,
			pirateStartsAfterArrival: m.later,
			sinceLossS: spread(m.cases.map((c) => c.ageS)),
			sinceDueAtRefineryS: spread(m.cases.map((c) => c.sinceDueS)),
			overOnArrival: over.length,
			overThatCanLeaveLate: late.length,
			atTheSecondDrawn: late.filter((a) => a.asDrawn).length,
			lateS: spread(late.map((a) => a.lateS)),
		}),
	);
	for (const variant of Object.keys(VARIANTS) as Variant[])
		console.log(JSON.stringify({ seeds, ...report(m, variant) }));
}

async function measured(seed: number): Promise<Measured> {
	const run = Bun.spawn(["bun", import.meta.path], {
		env: { ...process.env, FREIGHTER_SEED: String(seed) },
		stderr: "inherit",
	});
	const text = await new Response(run.stdout).text();
	if ((await run.exited) !== 0) throw new Error(`seed ${seed} failed`);
	return JSON.parse(text);
}

if (import.meta.main) {
	const { FREIGHTER_SEED } = process.env;
	if (FREIGHTER_SEED) {
		const seed = Number(FREIGHTER_SEED);
		if (!Number.isInteger(seed)) throw new Error("invalid world seed");
		console.log(
			JSON.stringify(measureCallRates(seed, generateGalaxy(seed, 0))),
		);
	} else {
		const runs = await Promise.all(SEEDS.map(measured));
		for (const run of runs) print(String(run.seed), run);
		const sum = (pick: (m: Measured) => number) =>
			runs.reduce((n, m) => n + pick(m), 0);
		print("all", {
			arrivals: sum((m) => m.arrivals),
			otherCauses: sum((m) => m.otherCauses),
			later: sum((m) => m.later),
			cases: runs.flatMap((m) => m.cases),
		});
	}
}
