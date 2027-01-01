import { describe, expect, test } from "bun:test";
import { NOTHING, box, carried, obstaclesOf } from "./helpers/route-fixtures";
import {
	ApproachRoute,
	DRUM_CLEARANCE_KM,
	type Drum,
	EXIT_LOOK_KM,
	EXIT_ROOMS_KM,
	EXIT_SLACK_S,
	RECHECK_S,
	REHEARSAL_START_S,
	RIM_ROOM_KM,
	type Rehearsal,
	type RouteAsk,
	SEARCH_RATE,
	STOP_SPEED_KMS,
	clears,
	stationDrum,
	within,
} from "../src/approach-route";
import type { Primitive } from "../src/collision";
import {
	type ApertureFrame,
	COMPUTER_STANDOFF_KM,
	apertureFrame,
} from "../src/docking";
import { seededRand } from "../src/rng";
import type { StationProxy } from "../src/station-proxy";
import { type Vec3, add, dot, length, scale, sub, v3 } from "../src/vec3";

const unit = (a: Vec3) => scale(a, 1 / length(a));
const expectDrum = (
	got: Drum,
	radiusKm: number,
	bottomKm: number,
	topKm: number,
) => {
	expect(got.radiusKm).toBeCloseTo(radiusKm, 9);
	expect(got.bottomKm).toBeCloseTo(bottomKm, 9);
	expect(got.topKm).toBeCloseTo(topKm, 9);
};

describe("stationDrum", () => {
	const staged = (...list: Primitive[]) =>
		stationDrum(obstaclesOf({ staged: list }));

	test("holds a ball, a capsule and a box to their furthest points", () => {
		const ball: Primitive = {
			kind: "sphere",
			centre: v3(3, 4, 1),
			radiusKm: 2,
		};
		expectDrum(staged(ball), 7, -1, 3);
		expectDrum(
			staged({
				kind: "capsule",
				a: v3(0, 0, -5),
				b: v3(6, 8, 2),
				radiusKm: 0.5,
			}),
			10.5,
			-5.5,
			2.5,
		);
		expectDrum(staged(box(v3(2, 1, 4), [1, 3, 2])), 5, 2, 6);
		expectDrum(staged(box(v3(-2, -1, -4), [1, 3, 2])), 5, -6, -2);
	});

	test("measures the same solids once, however often it is asked", () => {
		let reads = 0;
		const ball: Primitive = {
			kind: "sphere",
			get centre() {
				reads++;
				return v3(3, 4, 1);
			},
			radiusKm: 2,
		};
		const obstacles = obstaclesOf({ staged: [ball] });
		const first = stationDrum(obstacles);
		const once = reads;
		expect(stationDrum(obstacles)).toEqual(first);
		expect(once).toBeGreaterThan(0);
		expect(reads).toBe(once);
	});

	test("holds a box along its own axes", () => {
		const turned: Primitive = {
			kind: "box",
			centre: v3(),
			axes: [v3(0, 0, 1), v3(1, 0, 0), v3(0, 1, 0)],
			half: [5, 3, 4],
		};
		expectDrum(staged(turned), 5, -5, 5);
	});

	test("joins what turns, what stands still, the wheels and the staged ships", () => {
		const part = (cx: number, cz: number) =>
			({ kind: "box", cx, cy: 0, cz, hx: 1, hy: 0, hz: 1 }) as const;
		const proxy = {
			spinning: [part(4, 0)],
			static: [part(0, -9)],
			wheels: [{ x: 3, z: 6, solids: [box(v3(1, 0, 2), [1, 4, 1])] }],
		} as unknown as StationProxy;
		expectDrum(stationDrum(obstaclesOf({ proxy })), Math.hypot(5, 5), -10, 11);
		expectDrum(
			stationDrum(
				obstaclesOf({ proxy, staged: [box(v3(0, 0, 20), [9, 0, 1])] }),
			),
			9,
			-10,
			21,
		);
	});
});

test("a wheel is held to its rim, whichever way it has turned", () => {
	const ball: Primitive = {
		kind: "sphere",
		centre: v3(1, 0, 2),
		radiusKm: 0.5,
	};
	const proxy = {
		...NOTHING,
		wheels: [{ x: 3, z: 6, solids: [ball] }],
	} as unknown as StationProxy;
	expectDrum(
		stationDrum(obstaclesOf({ proxy })),
		Math.hypot(4.5, 2.5),
		3.5,
		8.5,
	);
});

describe("clears", () => {
	const d: Drum = { radiusKm: 2, bottomKm: -1, topKm: 3 };

	test.each([
		["straight across", v3(-5, 0, 0), v3(5, 0, 0), false],
		["over the top", v3(-5, 0, 4), v3(5, 0, 4), true],
		["along the top", v3(-5, 0, 3), v3(5, 0, 3), true],
		["along the bottom", v3(-5, 0, -1), v3(5, 0, -1), true],
		["under the bottom", v3(-5, 0, -2), v3(5, 0, -2), true],
		["beside it", v3(-5, 2.1, 0), v3(5, 2.1, 0), true],
		["just inside its side", v3(-5, 1.9, 0), v3(5, 1.9, 0), false],
		["along its side", v3(-5, 2, 0), v3(5, 2, 0), true],
		["stopping short", v3(-5, 0, 0), v3(-2.1, 0, 0), true],
		["ending on its side", v3(-5, 0, 0), v3(-2, 0, 0), true],
		["down the axis to its top", v3(0, 0, 9), v3(0, 0, 3), true],
		["starting past it", v3(2.1, 0, 0), v3(5, 0, 0), true],
		["down the axis", v3(0, 0, 9), v3(0, 0, -9), false],
		["down the axis, short", v3(0, 0, 9), v3(0, 0, 3.1), true],
		["up the axis from above", v3(0, 0, 3.1), v3(0, 0, 9), true],
		["down beside it", v3(2, 0, 9), v3(2, 0, -9), true],
		["over the rim, then down", v3(-5, 0, 6), v3(5, 0, 2.2), true],
		["through the rim", v3(-5, 0, 4), v3(5, 0, 1), false],
	])("%s", (_, a, b, clear) => {
		expect(clears(d, a, b)).toBe(clear);
	});

	test("agrees with walking the line", () => {
		const random = seededRand(7);
		const at = () => v3(8 * random() - 4, 8 * random() - 4, 10 * random() - 4);
		let blocked = 0;
		for (let i = 0; i < 400; i++) {
			const a = at();
			const b = at();
			const walk = (by: number) =>
				Array.from({ length: 401 }, (_, k) =>
					add(a, scale(sub(b, a), k / 400)),
				).some((p) =>
					within({ radiusKm: 2 + by, bottomKm: -1 - by, topKm: 3 + by }, p),
				);
			if (walk(0.03) !== walk(-0.03)) continue;
			expect({ i, clear: clears(d, a, b) }).toEqual({ i, clear: !walk(0) });
			if (walk(0)) blocked++;
		}
		expect(blocked).toBeGreaterThan(50);
	});

	test("the drum's own edge is outside it", () => {
		expect(within(d, v3(0, 0, 0))).toBe(true);
		for (const p of [v3(2, 0, 0), v3(0, 0, 3), v3(0, 0, -1), v3(0, 0, 4)])
			expect(within(d, p)).toBe(false);
	});
});

const FRAME = apertureFrame("trade", v3(1, 2, 3), 0.7, v3(0, 0, 1));
const PLANE_KM = FRAME.planeKm;
const { world, local } = carried(FRAME);
const ENTRY = v3(0, 0, PLANE_KM + COMPUTER_STANDOFF_KM);
const REACH_KM = 0.1;
const STATION = obstaclesOf({ staged: [box(v3(), [0.6, 0.8, 1])] });
const KEEP_KM = 1 + REACH_KM + DRUM_CLEARANCE_KM;
const WIDE_KM = KEEP_KM + RIM_ROOM_KM;

const never = (): Rehearsal => {
	throw new Error("no rehearsal is asked for out here");
};
const askAt = (at: Vec3, more: Partial<RouteAsk> = {}): RouteAsk => ({
	frame: FRAME,
	rel: world(at),
	nose: world(v3(0, 0, 1)),
	up: world(v3(1, 0, 0)),
	gameTime: 100,
	dt: 0.05,
	obstacles: STATION,
	hullReachKm: REACH_KM,
	vRel: v3(),
	driftS: 2,
	rehearse: never,
	...more,
});
const near = (got: Vec3 | undefined, want: Vec3) =>
	expect(length(sub(local(got ?? v3(99)), want))).toBeLessThan(1e-9);
const nose = (from: Vec3, to: Vec3) => world(unit(sub(to, from)));
const pathKm = (...points: Vec3[]) =>
	points.slice(1).reduce((sum, p, i) => sum + length(sub(p, points[i])), 0);

describe("outside the drum", () => {
	test("a clear line goes straight to the corridor entry", () => {
		const from = v3(3, 0, 2);
		const leg = new ApproachRoute().leg(
			askAt(from, { nose: nose(from, ENTRY) }),
		);
		near(leg?.aim, ENTRY);
		expect(leg?.pathKm).toBeCloseTo(pathKm(from, ENTRY), 9);
		expect(leg?.up).toBeUndefined();
	});

	test("from beside it the way goes over the top rim on the ship's own side", () => {
		const from = v3(-1.2, -1.6, -0.5);
		const rim = v3(-0.6 * WIDE_KM, -0.8 * WIDE_KM, WIDE_KM);
		const leg = new ApproachRoute().leg(askAt(from, { nose: nose(from, rim) }));
		near(leg?.aim, rim);
		expect(leg?.pathKm).toBeCloseTo(pathKm(from, rim, ENTRY), 9);
	});

	test("from behind it goes by the bottom rim and then the top", () => {
		const from = v3(0.3, 0.4, -5);
		const bottom = v3(0.6 * WIDE_KM, 0.8 * WIDE_KM, -WIDE_KM);
		const top = v3(0.6 * WIDE_KM, 0.8 * WIDE_KM, WIDE_KM);
		const leg = new ApproachRoute().leg(
			askAt(from, { nose: nose(from, bottom) }),
		);
		near(leg?.aim, bottom);
		expect(leg?.pathKm).toBeCloseTo(pathKm(from, bottom, top, ENTRY), 9);
	});

	test("on the axis it picks a side", () => {
		const leg = new ApproachRoute().leg(askAt(v3(0, 0, -5)));
		near(leg?.aim, v3(WIDE_KM, 0, -WIDE_KM));
	});

	test("thrust waits while the nose still points into the drum", () => {
		const from = v3(0, 0, -5);
		const at = (n: Vec3) =>
			new ApproachRoute().leg(askAt(from, { nose: world(n) }))?.pathKm;
		expect(at(v3(0, 0, 1))).toBe(0);
		expect(at(v3(0, 0, -1))).toBeGreaterThan(0);
		expect(at(v3(1, 0, 0))).toBeGreaterThan(0);
	});

	test("close to the rim it leaves by the edge it is at", () => {
		const from = v3(KEEP_KM + RIM_ROOM_KM / 4, 0, 0);
		const leg = new ApproachRoute().leg(askAt(from));
		near(leg?.aim, v3(WIDE_KM, 0, WIDE_KM));
		const roomy = v3(KEEP_KM + 0.75 * RIM_ROOM_KM, 0, -0.5);
		near(new ApproachRoute().leg(askAt(roomy))?.aim, v3(WIDE_KM, 0, WIDE_KM));
	});
});

interface Tried {
	to: Vec3;
	bare: boolean;
	leaves: (p: Vec3, v?: Vec3, at?: ApertureFrame) => boolean;
	leg: Parameters<RouteAsk["rehearse"]>[0];
}
const HERE = v3(0.2, -0.1, 0.3);
const lost: Rehearsal = { roomKm: null, seconds: 0 };
const scripted =
	(...answers: [number, number, number][]) =>
	(k: number): Rehearsal => {
		const found = answers.find(([at]) => at === k);
		return found ? { roomKm: found[1], seconds: found[2] } : lost;
	};
const rehearsals = (answer: (k: number, to: Vec3) => Rehearsal) => {
	const log: Tried[] = [];
	const rehearse: RouteAsk["rehearse"] = (leg, done, rooms) => {
		const { aim } = leg(FRAME, world(HERE), world(v3(0, 0, 1)));
		const bare = rooms.length === 1 && rooms[0] === 0;
		if (!bare) expect(rooms).toEqual(EXIT_ROOMS_KM);
		log.push({
			to: unit(sub(local(aim), HERE)),
			bare,
			leaves: (p, v = v3(), at = FRAME) => done(world(p), world(v), at),
			leg,
		});
		return answer(log.length - 1, local(aim));
	};
	return { log, rehearse };
};
const PER_TICK = Math.ceil((SEARCH_RATE * 0.05) / REHEARSAL_START_S - 1e-9);

describe("inside the drum", () => {
	const inHere = (more: Partial<RouteAsk> = {}) => askAt(HERE, more);

	test("the line-up's own curve is tried first and flown at once, however tight", () => {
		const { log, rehearse } = rehearsals(() => ({ roomKm: 0, seconds: 4 }));
		const leg = new ApproachRoute().leg(inHere({ rehearse }));
		expect(log.map(({ bare }) => bare)).toEqual([true]);
		near(leg?.aim, ENTRY);
		expect(leg?.pathKm).toBeCloseTo(pathKm(HERE, ENTRY), 9);
	});

	test("a rehearsal is over once the ship is out of the drum", () => {
		const { log, rehearse } = rehearsals(() => ({ roomKm: 0, seconds: 4 }));
		new ApproachRoute().leg(inHere({ rehearse }));
		expect(log[0].leaves(HERE)).toBe(false);
		expect(log[0].leaves(v3(0, 0, KEEP_KM + 0.01))).toBe(true);
	});

	test("a rehearsal goes on until the ship is out of the drum as it then stands", () => {
		const { log, rehearse } = rehearsals(() => ({ roomKm: 0, seconds: 4 }));
		new ApproachRoute().leg(inHere({ rehearse }));
		const [{ leaves }] = log;
		const later = apertureFrame(
			"trade",
			unit(v3(0.01, 0, 1)),
			0,
			unit(v3(1, 0, -0.01)),
		);
		const overtaken = v3(-0.5, 0, KEEP_KM + 0.001);
		expect(leaves(overtaken)).toBe(true);
		expect(leaves(overtaken, v3(), later)).toBe(false);
		const uncovered = v3(0.5, 0, KEEP_KM - 0.001);
		expect(leaves(uncovered)).toBe(false);
		expect(leaves(uncovered, v3(), later)).toBe(true);
	});

	test("it holds still, as it is, while the search goes on", () => {
		const { log, rehearse } = rehearsals(() => lost);
		const route = new ApproachRoute();
		const ask = inHere({ rehearse, nose: world(v3(0, 1, 0)) });
		const leg = route.leg(ask);
		expect(log).toHaveLength(PER_TICK);
		near(leg?.aim, add(HERE, v3(0, 1, 0)));
		expect(leg?.pathKm).toBe(0);
		expect(leg?.up).toEqual(ask.up);
	});

	test("the search is paced by the flight it rehearses", () => {
		const { log, rehearse } = rehearsals(() => ({
			roomKm: null,
			seconds: 0.9,
		}));
		new ApproachRoute().leg(inHere({ rehearse }));
		expect(log).toHaveLength(3);
	});

	test("at the stopped-speed limit it searches, and above it an unsafe curve keeps braking", () => {
		const stopped = rehearsals(() => lost);
		new ApproachRoute().leg(
			inHere({ rehearse: stopped.rehearse, vRel: v3(STOP_SPEED_KMS) }),
		);
		expect(stopped.log).toHaveLength(PER_TICK);
		const moving = rehearsals(() => lost);
		new ApproachRoute().leg(
			inHere({ rehearse: moving.rehearse, vRel: v3(STOP_SPEED_KMS * 1.01) }),
		);
		expect(moving.log).toHaveLength(1);
	});

	test("an exhausted search keeps braking a ship that is still moving", () => {
		const { log, rehearse } = rehearsals(() => lost);
		const route = new ApproachRoute();
		route.leg(inHere({ rehearse }));
		while (log.length < 50)
			route.leg(inHere({ rehearse, vRel: world(v3(0.1)) }));
		expect(route.braking).toBe(true);
		const tried = log.length;
		route.leg(inHere({ rehearse, vRel: world(v3(0.1)) }));
		expect(log).toHaveLength(tried);
		expect(route.braking).toBe(true);
		route.reset();
		expect(route.braking).toBe(false);
		route.leg(inHere({ rehearse, vRel: world(v3(0.1)) }));
		expect(log).toHaveLength(tried + 1);
	});

	test("after the curve come the line to the entry and every way round, the shortest first, and then it gives up", () => {
		const { log, rehearse } = rehearsals(() => lost);
		const route = new ApproachRoute();
		let ticks = 1;
		while (route.leg(inHere({ rehearse }))) ticks++;
		expect(log).toHaveLength(50);
		expect(ticks).toBe(Math.floor(50 / PER_TICK) + 1);
		const toEntry = unit(sub(ENTRY, HERE));
		expect(length(sub(log[1].to, toEntry))).toBeLessThan(1e-9);
		expect(log.slice(1).every(({ bare }) => !bare)).toBe(true);
		const ways = log.slice(2).map(({ to }) => to);
		expect(ways[0].z).toBeGreaterThan(0.8);
		expect(ways.at(-1)?.z).toBeLessThan(0);
		const mean = ways.reduce((sum, w) => add(sum, w), v3());
		expect(length(mean)).toBeLessThan(1);
		for (const [i, a] of ways.entries())
			for (const b of ways.slice(i + 1)) expect(dot(a, b)).toBeLessThan(0.97);
		const acrossKm = Math.hypot(2 * KEEP_KM, 2 * KEEP_KM);
		for (const { to, leg } of log.slice(2))
			expect(leg(FRAME, world(HERE), world(to)).pathKm).toBeGreaterThan(
				acrossKm,
			);
		const outKm = ways.map((way) => {
			let km = 0;
			const drum = { radiusKm: KEEP_KM, bottomKm: -KEEP_KM, topKm: KEEP_KM };
			while (within(drum, add(HERE, scale(way, km)))) km += 1e-4;
			const edge = add(HERE, scale(way, km));
			const leg = new ApproachRoute().leg(
				askAt(edge, { nose: world(way), rehearse }),
			);
			return km + (leg?.pathKm ?? 0);
		});
		for (let i = 1; i < outKm.length; i++)
			expect(outKm[i]).toBeGreaterThan(outKm[i - 1] - 1e-3);
		log.length = 0;
		expect(route.leg(inHere({ rehearse }))).not.toBeNull();
		expect(log[0].bare).toBe(true);
	});

	test("room to spare is taken at once, and less only when nothing has it", () => {
		const roomy = rehearsals(scripted([2, 0.01, 1], [3, 0.025, 1]));
		new ApproachRoute().leg(inHere({ rehearse: roomy.rehearse }));
		expect(roomy.log).toHaveLength(4);

		const tight = rehearsals(scripted([5, 0, 0], [9, 0.01, 0], [51, 0, 0]));
		const route = new ApproachRoute();
		while (route.leg(inHere({ rehearse: tight.rehearse }))?.pathKm === 0)
			if (tight.log.length >= 52) break;
		expect(tight.log).toHaveLength(52);
		expect(length(sub(tight.log[50].to, tight.log[9].to))).toBeLessThan(1e-9);
		expect(length(sub(tight.log[51].to, tight.log[5].to))).toBeLessThan(1e-9);
		expect([tight.log[50].bare, tight.log[51].bare]).toEqual([false, true]);
	});

	test("an exit that keeps no room the second time is rehearsed again in flight", () => {
		const { log, rehearse } = rehearsals(scripted([9, 0.01, 0], [50, 0, 4]));
		const route = new ApproachRoute();
		while (log.length < 51) route.leg(inHere({ rehearse }));
		route.leg(inHere({ rehearse, gameTime: 100 + RECHECK_S }));
		expect(log[51].bare).toBe(true);
	});

	test("the tight exit with the most room is flown on the second pass", () => {
		const { log, rehearse } = rehearsals(
			scripted([5, 0, 0], [9, 0.01, 0], [50, 0.01, 0]),
		);
		const route = new ApproachRoute();
		while (log.length < 51) route.leg(inHere({ rehearse }));
		const flown = route.leg(inHere({ rehearse, gameTime: 101 }));
		expect(log).toHaveLength(51);
		expect(
			length(sub(unit(sub(local(flown?.aim ?? v3()), HERE)), log[9].to)),
		).toBeLessThan(1e-9);
	});

	const lineUp = (dtS = 0) => {
		const { log, rehearse } = rehearsals(scripted([1, 0.025, 4]));
		const route = new ApproachRoute();
		const line = unit(sub(ENTRY, HERE));
		const at = (alongKm: number, n = line, more: Partial<RouteAsk> = {}) =>
			route.leg(
				askAt(add(HERE, scale(line, alongKm)), {
					rehearse,
					nose: world(n),
					gameTime: 100 + dtS,
					...more,
				}),
			);
		at(0);
		return { log, at, line, wholeKm: length(sub(ENTRY, HERE)) };
	};

	test("a straight exit is followed along its line, and flown only with the nose on it", () => {
		const { log, at, line, wholeKm } = lineUp();
		const leg = at(0.2);
		near(leg?.aim, add(HERE, scale(line, 0.2 + EXIT_LOOK_KM)));
		expect(leg?.pathKm).toBeCloseTo(wholeKm - 0.2, 9);
		near(at(-0.1)?.aim, add(HERE, scale(line, EXIT_LOOK_KM)));
		const across = unit(v3(line.z, 0, -line.x));
		const off = (deg: number) => {
			const a = (deg * Math.PI) / 180;
			return add(scale(line, Math.cos(a)), scale(across, Math.sin(a)));
		};
		expect(at(0.2, off(1.9))?.pathKm).toBeGreaterThan(0);
		expect(at(0.2, off(2.1))?.pathKm).toBe(0);
		expect(log).toHaveLength(2);
	});

	test("a line never aims past its end", () => {
		const { log } = lineUp();
		const { aim } = log[1].leg(
			FRAME,
			world(add(ENTRY, v3(0, 0, -0.1))),
			FRAME.axis,
		);
		near(aim, ENTRY);
	});

	test("an exit is given up when it takes longer than its rehearsal allows", () => {
		const { log, at, line } = lineUp();
		at(0.1, line, { gameTime: 104 + EXIT_SLACK_S });
		expect(log).toHaveLength(2);
		at(0.1, line, { gameTime: 104.01 + EXIT_SLACK_S });
		expect(log.length).toBeGreaterThan(2);
	});

	test("an exit with no room is rehearsed again as it is flown", () => {
		let clear = true;
		const { log, rehearse } = rehearsals(() =>
			clear ? { roomKm: 0, seconds: 4 } : lost,
		);
		const route = new ApproachRoute();
		const at = (t: number) =>
			route.leg(inHere({ rehearse, gameTime: 100 + t }));
		at(0);
		at(RECHECK_S - 0.01);
		expect(log).toHaveLength(1);
		at(RECHECK_S);
		expect(log).toHaveLength(2);
		at(1.9 * RECHECK_S);
		expect(log).toHaveLength(2);
		clear = false;
		expect(at(2 * RECHECK_S)?.pathKm).toBe(0);
		expect(log.length).toBe(3 + PER_TICK);
	});

	test("what stands at the station changing, leaving the drum or a new engage starts afresh", () => {
		for (const change of [
			{ obstacles: { ...STATION, staged: [...STATION.staged] } },
			{ obstacles: { ...STATION, proxy: { ...NOTHING } } },
		]) {
			const { log, at, line } = lineUp();
			at(0.1, line, { obstacles: { ...STATION } });
			expect(log).toHaveLength(2);
			at(0.1, line, change);
			expect(log[2].bare).toBe(true);
		}
		const out = lineUp();
		out.at(2);
		out.at(0);
		expect(out.log[2].bare).toBe(true);
		const { log, rehearse } = rehearsals(scripted([0, 0, 4]));
		const route = new ApproachRoute();
		route.leg(inHere({ rehearse }));
		route.reset();
		route.leg(inHere({ rehearse }));
		expect(log[1].bare).toBe(true);
		route.reset();
		route.leg(inHere({ rehearse }));
		expect(log[1 + PER_TICK].bare).toBe(true);
	});
});

describe("engaged at speed", () => {
	const OUT = v3(1.8, 0, -0.9);
	const DRIFT_S = 2;
	const TO_DRUM_KMS = (OUT.x - KEEP_KM) / DRIFT_S;
	const inward = (kms: number, more: Partial<RouteAsk> = {}) =>
		askAt(OUT, { vRel: world(v3(-kms, 0, 0)), driftS: DRIFT_S, ...more });
	const flown = () => rehearsals(() => ({ roomKm: 0, seconds: 4 }));
	const RIM = v3(WIDE_KM, 0, WIDE_KM);

	test("a course that coasts into the drum tries the line-up's own curve, and flies it", () => {
		const { log, rehearse } = flown();
		const route = new ApproachRoute();
		const leg = route.leg(inward(TO_DRUM_KMS + 0.01, { rehearse }));
		expect(log.map(({ bare }) => bare)).toEqual([true]);
		near(leg?.aim, ENTRY);
		expect(leg?.pathKm).toBeCloseTo(pathKm(OUT, ENTRY), 9);
		const next = askAt(HERE, {
			vRel: world(v3(-0.1, 0, 0)),
			gameTime: 100 + RECHECK_S / 2,
		});
		near(route.leg(next)?.aim, ENTRY);
	});

	test("a course that stops short of it does not", () => {
		near(new ApproachRoute().leg(inward(TO_DRUM_KMS - 0.01))?.aim, RIM);
	});

	test("a new engage can fly a clear curve after the previous engage had to stop", () => {
		const route = new ApproachRoute();
		const unsafe = rehearsals(() => lost);
		route.leg(inward(1, { rehearse: unsafe.rehearse }));
		expect(route.braking).toBe(true);
		route.reset();
		const clear = flown();
		near(route.leg(inward(1, { rehearse: clear.rehearse }))?.aim, ENTRY);
		expect(route.braking).toBe(false);
	});

	const VIEW = v3(3, 0, -0.5);
	const roomyKm = KEEP_KM + RIM_ROOM_KM / 2;
	const drifting = (x: number) => v3((x - VIEW.x) / DRIFT_S, 0, 0);

	test("the curve is done once the entry is in clear view and the ship would stay out, with room", () => {
		const { log, rehearse } = flown();
		new ApproachRoute().leg(inward(1, { rehearse }));
		const [{ leaves }] = log;
		expect(leaves(HERE, v3(9, 0, 0))).toBe(false);
		expect(leaves(OUT, v3(9, 0, 0))).toBe(false);
		expect(leaves(VIEW, drifting(roomyKm - 0.01))).toBe(false);
		expect(leaves(VIEW, drifting(roomyKm + 0.01))).toBe(true);
		expect(leaves(v3(roomyKm - 0.01, 0, KEEP_KM + 0.01))).toBe(false);
	});

	test("and then the way round goes on from there", () => {
		const { rehearse } = flown();
		const route = new ApproachRoute();
		route.leg(inward(1, { rehearse }));
		const askew = { nose: world(v3(-1, 0, 0)) };
		expect(route.leg(askAt(OUT, askew))?.pathKm).toBeGreaterThan(0);
		expect(route.leg(askAt(VIEW, askew))?.pathKm).toBe(0);
		near(route.leg(askAt(OUT, askew))?.aim, RIM);
	});

	test("an exit that was searched for ends at the drum, whatever is in view", () => {
		const { rehearse } = rehearsals(scripted([1, EXIT_ROOMS_KM[0], 4]));
		const route = new ApproachRoute();
		expect(route.leg(askAt(HERE, { rehearse }))).not.toBeNull();
		near(route.leg(askAt(OUT))?.aim, RIM);
	});

	test("an unsafe first curve brakes before the way round is searched", () => {
		const { log, rehearse } = rehearsals(() => lost);
		const route = new ApproachRoute();
		expect(route.leg(inward(1, { rehearse }))?.pathKm).toBe(0);
		expect(route.braking).toBe(true);
		expect(route.leg(inward(1, { rehearse }))?.pathKm).toBe(0);
		near(route.leg(inward(0, { rehearse }))?.aim, RIM);
		expect(route.braking).toBe(false);
		expect(log).toHaveLength(1);
		route.reset();
		route.leg(inward(1, { rehearse }));
		expect(log).toHaveLength(2);
	});

	test("a curve that stops being clear out there is dropped for the way round", () => {
		const { log, rehearse } = rehearsals(scripted([0, 0, 4]));
		const route = new ApproachRoute();
		route.leg(inward(1, { rehearse }));
		const gameTime = 100 + RECHECK_S;
		near(route.leg(inward(1, { rehearse, gameTime }))?.aim, RIM);
		expect(log[1].leaves(OUT, v3(-1, 0, 0))).toBe(false);
	});
});
