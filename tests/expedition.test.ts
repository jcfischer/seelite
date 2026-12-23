import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { systemFields } from "../src/asteroid-field";
import { derelictSlots } from "../src/derelict-slots";
import {
	COLD_FROM_LY,
	EXPEDITION_WORLD_SEED,
	HOME_SYSTEMS,
	disableExpedition,
	enableExpedition,
	isCold,
	isWild,
} from "../src/expedition/corridor";
import { EXPEDITION_STORE_KEY, readCheckpoint } from "../src/expedition/host";
import {
	type Effect,
	ExpeditionRun,
	type Facts,
	type RunState,
	newRun,
} from "../src/expedition/run";
import { ENCOUNTERS, ENCOUNTER_IDS } from "../src/expedition/script";
import {
	EXPEDITION_HULL,
	RANGE_LY,
	STOP_IDS,
	TANK_LY,
	type Trail,
	expeditionLoadout,
	planTrail,
} from "../src/expedition/trail";
import {
	type SystemRecord,
	distanceLy,
	generateGalaxy,
	isConnected,
	meanNeighbours,
} from "../src/galaxy";
import { planRoute } from "../src/galaxy-route";
import { planJump } from "../src/hyperspace";
import { stepFuelScoop } from "../src/loadout";
import { raiderSlots } from "../src/raider-slots";
import { generateContents } from "../src/system";

const ordinary = JSON.stringify(generateGalaxy(EXPEDITION_WORLD_SEED, 0));
let systems: SystemRecord[] = [];
let trail: Trail;

beforeAll(() => {
	enableExpedition("FISCHER");
	systems = generateGalaxy(EXPEDITION_WORLD_SEED, 0).systems;
	trail = planTrail(EXPEDITION_WORLD_SEED);
});
afterAll(disableExpedition);

const at = (index: number) =>
	systems.find((s) => s.index === index) as SystemRecord;

describe("the corridor", () => {
	test("holds about 200 wild systems, joined at a Courier's range", () => {
		const wild = systems.filter((s) => isWild(s.index));
		expect(wild.length).toBe(256 - HOME_SYSTEMS);
		expect(isConnected(systems.map((s) => s.pos))).toBe(true);
		expect(meanNeighbours(wild.map((s) => s.pos))).toBeGreaterThan(5);
	});

	test("has nobody in it", () => {
		for (const s of systems.filter((x) => isWild(x.index))) {
			expect(generateContents(s).stations).toEqual([]);
			expect(generateContents(s).planets.length).toBeGreaterThan(0);
			expect(() => systemFields(s, generateContents(s))).not.toThrow();
			expect(raiderSlots(s.index, s.government)).toEqual([]);
			expect(derelictSlots(s.index, s.government)).toEqual([]);
			expect(s.population).toBe(0);
		}
	});

	test("starts at a station and takes about 20 jumps", () => {
		expect(isWild(trail.start.index)).toBe(false);
		expect(
			generateContents(trail.start).stations.some((s) => s.type === "trade"),
		).toBe(true);
		expect(trail.path.length - 1).toBe(20);
	});

	test("is gone when the flag is off", () => {
		disableExpedition();
		expect(JSON.stringify(generateGalaxy(EXPEDITION_WORLD_SEED, 0))).toBe(
			ordinary,
		);
		enableExpedition("FISCHER");
	});
});

const facts = (over: Partial<Facts> = {}): Facts => ({
	dt: 0.5,
	flying: true,
	cruising: false,
	scooping: false,
	speedKms: 0,
	fuelLy: 5,
	tankLy: TANK_LY,
	sceneKm: null,
	sceneSelected: false,
	courseSet: true,
	nextHop: null,
	...over,
});

type Habit = "ignore" | "first" | "second";

function flyTrail(habit: Habit, state: RunState = newRun()) {
	let here = trail.start;
	let fuel = TANK_LY;
	const run = new ExpeditionRun(state, trail, systems, here);
	run.begin();
	let scoops = 0;
	let lowest = fuel;
	const take = (effects: Effect[]) => {
		for (const e of effects) {
			if (e.kind === "refill") fuel = TANK_LY;
			if (e.kind === "fuel") fuel = e.ly;
		}
	};
	const stay = (over: Partial<Facts>, seconds: number) => {
		for (let t = 0; t < seconds; t += 0.5)
			take(run.tick(facts({ fuelLy: fuel, ...over })));
	};
	for (let guard = 0; guard < 60; guard++) {
		const next = run.nextStop();
		if (next === null) break;
		if (isWild(here.index) && !isCold(here)) {
			while (fuel < TANK_LY - 1e-6) {
				const got = stepFuelScoop({
					rOverR: 1.3,
					cruising: true,
					hull: EXPEDITION_HULL,
					loadout: expeditionLoadout(),
					fuelLy: fuel,
					energy: 100,
					dt: 0.5,
				});
				if (got.fuelLy <= fuel) throw new Error("the scoop gave nothing");
				fuel = got.fuelLy;
				scoops++;
			}
		}
		const route = planRoute(systems, here, at(trail.stops[next]), RANGE_LY);
		const hop = route?.hops[0]?.system;
		if (!hop) throw new Error(`no way to ${next}`);
		stay({ nextHop: hop.index }, 6);
		stay({ cruising: true, nextHop: hop.index }, 4);
		if (habit !== "ignore" && run.currentScene()) {
			stay({ sceneKm: 1, nextHop: hop.index }, 120);
			const f = facts({ sceneKm: 1, fuelLy: fuel, sceneSelected: true });
			if (run.action(f)?.kind === "reply") take(run.press(habit, f));
			stay({ sceneKm: 1 }, 10);
		}
		const jump = planJump(here, hop, fuel, EXPEDITION_HULL);
		if (!jump.ok) throw new Error(`${jump.refusal} at ${here.name}`);
		fuel = jump.plan.fuelLeftLy;
		lowest = Math.min(lowest, fuel);
		here = hop;
		take(run.arrive(here));
		if (Object.values(trail.stops).includes(here.index)) {
			stay({}, 8);
			stay({ sceneKm: 1 }, 1);
		}
	}
	return { run, scoops, lowest, here };
}

describe("the trail", () => {
	test("is flown to its end on the tank, the scoop and the caches", () => {
		const { run, lowest, here } = flyTrail("ignore");
		expect(run.state.finished).toBe(true);
		expect(run.state.read).toEqual([...STOP_IDS]);
		expect(run.state.jumps).toBe(20);
		expect(run.state.muleCalls).toBe(0);
		expect(here.index).toBe(trail.stops["second-opinion"]);
		expect(lowest).toBeGreaterThanOrEqual(0);
	});

	test("needs Osei's cans: a full tank does not cross the cold", () => {
		const edge = at(trail.stops.tuesday);
		const cold = trail.path.filter(isCold);
		const across = trail.path[trail.path.indexOf(cold[cold.length - 1]) + 1];
		const route = planRoute(systems, edge, across, RANGE_LY);
		expect(route?.totalLy).toBeGreaterThan(TANK_LY);
		expect(edge.pos.x).toBeLessThan(COLD_FROM_LY);
	});

	test("names every next star in the log it is read from", () => {
		const { run } = flyTrail("ignore");
		const logs = run.state.log.filter((e) => e.kind === "log").slice(1);
		for (const [i, entry] of logs.slice(0, -1).entries()) {
			const next = STOP_IDS[i + 1];
			const text = entry.lines.map((l) => l.text).join(" ");
			const record = at(trail.stops[next]);
			expect(text).toContain(record.name);
		}
	});

	test("ends with the star named after the pilot", () => {
		const { run } = flyTrail("ignore");
		const last = run.state.charted[run.state.charted.length - 1];
		expect(last.index).toBe(trail.stops["second-opinion"]);
		expect(last.name).toContain("FISCHER");
	});

	test("brings older mail from home, then none", () => {
		const { run } = flyTrail("ignore");
		const ages = run.state.log.filter((e) => e.kind === "mail");
		expect(ages.map((m) => m.title).slice(0, 4)).toEqual([
			"sent 2 hours ago",
			"sent yesterday",
			"sent 4 days ago",
			"sent 11 days ago",
		]);
		expect(ages.length).toBe(5);
	});
});

describe("the roadside", () => {
	test("every encounter turns up on the way and can be passed", () => {
		const { run } = flyTrail("ignore");
		expect(Object.keys(run.state.met).sort()).toEqual(
			[...ENCOUNTER_IDS].sort(),
		);
		expect(Object.values(run.state.met).every((m) => m === -1)).toBe(true);
		expect(run.state.finished).toBe(true);
	});

	for (const habit of ["first", "second"] as const)
		test(`every encounter can be finished with the ${habit} answer`, () => {
			const { run } = flyTrail(habit);
			expect(Object.values(run.state.met).every((m) => m !== -1)).toBe(true);
			expect(run.state.finished).toBe(true);
		});

	test("each is hinted from a jump away, and most systems hold nothing", () => {
		const { run } = flyTrail("ignore");
		expect(run.state.log.filter((e) => e.kind === "hint").length).toBe(5);
		const busy = STOP_IDS.length + ENCOUNTER_IDS.length;
		expect(busy).toBeLessThan(trail.path.length * 0.6);
	});

	test("nothing in the copy calls itself a mission", () => {
		const copy = JSON.stringify(ENCOUNTERS).toLowerCase();
		for (const word of ["mission", "quest", "reward", "objective"])
			expect(copy).not.toContain(word);
	});
});

describe("a dry tank", () => {
	test("has a way out of every wild system", () => {
		for (const s of systems.filter((x) => isWild(x.index))) {
			const run = new ExpeditionRun(newRun(), trail, systems, s);
			run.arrive(s, false);
			const dry = facts({ fuelLy: 0, courseSet: false });
			expect(run.action(dry)?.kind).toBe("mule");
			run.press("first", dry);
			let fuel = 0;
			for (let t = 0; t < 120; t++)
				for (const e of run.tick({ ...dry, dt: 1 }))
					if (e.kind === "fuel") fuel = e.ly;
			expect(fuel).toBeGreaterThanOrEqual(run.nearestLy());
			expect(
				systems.some(
					(o) => o.index !== s.index && distanceLy(o.pos, s.pos) <= fuel,
				),
			).toBe(true);
		}
	});
});

describe("the checkpoint", () => {
	test("reads the prototype's own key and nothing else", () => {
		const asked: string[] = [];
		const store = {
			getItem: (key: string) => {
				asked.push(key);
				return null;
			},
			setItem: () => {},
			removeItem: () => {},
		};
		expect(readCheckpoint(store)).toBeNull();
		expect(asked).toEqual([EXPEDITION_STORE_KEY]);
	});

	test("carries a run through a reload", () => {
		const { run } = flyTrail("first");
		const store = {
			getItem: () => JSON.stringify({ envelope: {}, run: run.state }),
			setItem: () => {},
			removeItem: () => {},
		};
		expect(readCheckpoint(store)?.run).toEqual(run.state);
	});
});
