import { DEFAULT_CRUISE, legSeconds } from "../src/cruise";
import { DOMAIN } from "../src/domains";
import { drawTrap, TRAP_SHARE } from "../src/false-beacon";
import { type Galaxy, generateGalaxy, type SystemRecord } from "../src/galaxy";
import { JUMP_CHARGE_S } from "../src/hyperspace";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { drawIncidentCause, voyageDraw } from "../src/incident-cause";
import { anchorFor } from "../src/incident-resume";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	attackOver,
	chooseShipment,
	LATE_SHARE,
	lateLossPos,
} from "../src/late-departure";
import {
	type MissingShipment,
	selectMissingShipment,
} from "../src/missing-shipment";
import { makeSystem } from "../src/sim";
import { projectSystemTrafficAuthority } from "../src/station-route";
import { TRAFFIC_MATERIALIZE_KM } from "../src/station-traffic";
import { arrivalPoint, generateContents, placeBodies } from "../src/system";
import { add, sub } from "../src/vec3";
import { shipmentSearch } from "../src/world-state";
import { arrivesAtS, dueWorld, GAP, SEEDS } from "./measure-false-beacon";

const LEAVES_LATE_S = 30;

type Rule = "before" | "after";

interface Attack {
	leftS: number;
	reachS: number;
	dueAtRefinery: boolean;
}

interface Case {
	sinceDueS: number;
	lateS: number | null;
	drewLate: boolean;
	trapDrawn: boolean;
	scheduledPhase: string;
	before: Attack | null;
	after: Attack | null;
}

interface Measured {
	seed: number;
	arrivals: number;
	otherCauses: number;
	later: number;
	selectionMs: number;
	lateCheckMs: number;
	cases: Case[];
}

interface Arrival {
	record: SystemRecord;
	now: number;
}

function met(
	{ record, now }: Arrival,
	{ lossAtS, lossPos, arrivalAtS }: MissingShipment,
): Attack | null {
	if (attackOver(lossAtS, now)) return null;
	const system = makeSystem(record, now);
	const { bodyId, offset } = anchorFor(
		placeBodies(system.contents, lossAtS),
		lossPos,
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

/** Every pirate case that a pilot meets who arrives once in each system while a
 *  later incident is due: as the schedule holds it, and with the freighters
 *  that left late.
 *  https://github.com/jcfischer/seelite/issues/1719 */
export function measureCallRates(seed: number, galaxy: Galaxy): Measured {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const total: Measured = {
		seed,
		arrivals: galaxy.systems.length,
		otherCauses: 0,
		later: 0,
		selectionMs: 0,
		lateCheckMs: 0,
		cases: [],
	};
	for (const record of galaxy.systems) {
		const { index } = record;
		const actors = buildHaulerPlans(galaxy, index, get).map((p) => p.actor);
		const now = arrivesAtS(seed, index);
		const at = { record, now };
		const search = shipmentSearch(
			dueWorld(seed, galaxy.index, now),
			record,
			actors,
		);
		if (!search) continue;
		const startedMs = performance.now();
		const scheduled = selectMissingShipment(search);
		const selectedMs = performance.now();
		total.selectionMs = Math.max(total.selectionMs, selectedMs - startedMs);
		const chosen = chooseShipment(search);
		if (!scheduled || !chosen) continue;
		if (drawIncidentCause(seed, scheduled, record.government) !== "piracy") {
			total.otherCauses++;
			continue;
		}
		if (scheduled.lossAtS > now) {
			total.later++;
			continue;
		}
		const actor = actors.find(({ key }) => key === chosen.key)!;
		const checkedMs = performance.now();
		lateLossPos(record, actor, chosen);
		total.lateCheckMs = Math.max(
			total.lateCheckMs,
			performance.now() - checkedMs,
		);
		total.cases.push({
			sinceDueS: now - scheduled.arrivalAtS,
			lateS: chosen.lateS ?? null,
			drewLate: voyageDraw(seed, scheduled, DOMAIN.SHIPMENT_LATE) < LATE_SHARE,
			trapDrawn: drawTrap(seed, scheduled, scheduled.lossAtS),
			scheduledPhase: projectSystemTrafficAuthority({
				record,
				actor,
				gameTime: now,
			}).phase,
			before: met(at, scheduled),
			after: met(at, chosen),
		});
	}
	return total;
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

function report(m: Total, rule: Rule) {
	const running = m.cases.flatMap(({ [rule]: attack, trapDrawn }) =>
		attack ? [{ ...attack, trapDrawn }] : [],
	);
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
		rule,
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
		trapShare: percent(running.filter((a) => a.trapDrawn).length, n),
		shortOnArrival: tenth(over + due * (1 - TRAP_SHARE)),
		wrecksOnArrival: over,
		startedInLastTenSeconds: running.filter(
			(a) => a.leftS > INCIDENT_ATTACK_S - 10,
		).length,
	};
}

function phases(cases: readonly Case[]) {
	const count: Record<string, number> = {};
	for (const { scheduledPhase } of cases)
		count[scheduledPhase] = (count[scheduledPhase] ?? 0) + 1;
	return count;
}

function print(seeds: string, m: Total) {
	const over = m.cases.filter((c) => !c.before);
	const late = over.filter((c) => c.lateS !== null);
	console.log(
		JSON.stringify({
			seeds,
			arrivals: m.arrivals,
			incidents: m.cases.length + m.later + m.otherCauses,
			accidentsAndFailures: m.otherCauses,
			pirate: m.cases.length + m.later,
			pirateStartsAfterArrival: m.later,
			sinceDueAtRefineryS: spread(m.cases.map((c) => c.sinceDueS)),
			overOnArrival: over.length,
			drewLateDeparture: over.filter((c) => c.drewLate).length,
			leftLate: late.length,
			lateS: spread(late.map((c) => c.lateS!)),
			borrowedFreighterOnSchedule: phases(m.cases.filter((c) => c.before)),
			borrowedFreighterLate: phases(late),
			longestSelectionMs: Math.round(m.selectionMs),
			longestLateCheckMs: tenth(m.lateCheckMs),
		}),
	);
	for (const rule of ["before", "after"] as const)
		console.log(JSON.stringify({ seeds, ...report(m, rule) }));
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
			selectionMs: Math.max(...runs.map((m) => m.selectionMs)),
			lateCheckMs: Math.max(...runs.map((m) => m.lateCheckMs)),
			cases: runs.flatMap((m) => m.cases),
		});
	}
}
