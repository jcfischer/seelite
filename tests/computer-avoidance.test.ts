import { describe, expect, test } from "bun:test";
import type { Primitive } from "../src/collision";
import { COMPUTER_STANDOFF_KM } from "../src/docking";
import { computerNotice } from "../src/docking-notice";
import type { HullId } from "../src/hull";
import { stagedHull } from "../src/staged-hulls";
import {
	SPIN_RPM_RANGE,
	STATION_GEOMETRY,
	STATION_TYPES,
	type StationType,
	formsInPlay,
} from "../src/station";
import { projectActivity } from "../src/station-activity";
import { admittedHulls } from "../src/station-interior";
import { stationSilhouetteKm, type ShipyardForm } from "../src/station-mesh";
import {
	type ProxyBox,
	type StationProxy,
	proxyListDistanceKm,
} from "../src/station-proxy";
import { type Vec3, add, dot, length, scale, sub, v3 } from "../src/vec3";
import { direction } from "./helpers/route-fixtures";
import {
	type ComputerTraceStep,
	FASTEST_ORBIT_SWING_RAD_PER_S,
	FIXTURE_AXIS,
	FIXTURE_REFERENCE,
	type FlightOptions,
	flightStation,
	flyTheComputer,
} from "./helpers/fly-the-computer";

const megaship = (form: ShipyardForm) => {
	const berth = projectActivity({
		type: "shipyard",
		seed: 0,
		time: 0,
		distanceKm: 1,
		silhouetteKm: stationSilhouetteKm("shipyard", form),
		traffic: [],
		authoredYard: form,
	}).find(({ kind }) => kind === "yard");
	if (!berth?.crown) throw new Error(`no megaship berthed at ${form}`);
	return stagedHull("yard", {
		pos: berth.pos,
		bow: berth.direction,
		crown: berth.crown,
	});
};

const PORTS = STATION_TYPES.flatMap((type) =>
	formsInPlay(type).map((form) => {
		const plan = { formId: form, berthSeed: 1, assemblySeed: 0 };
		return {
			name: `${type}/${form}`,
			type,
			plan,
			proxy: flightStation({ type, stationPlan: plan }).proxy,
			staged: type === "shipyard" ? megaship(form as ShipyardForm) : undefined,
		};
	}),
);
type Port = (typeof PORTS)[number];

const NEAR_KM = [0.9, 1.4, 2.5, 5, 12];
const STARTS = 48;
const spiral = (i: number): Vec3 =>
	scale(direction(i, STARTS), NEAR_KM[i % NEAR_KM.length]);

const asProxy = (staged: readonly Primitive[]): ProxyBox[] =>
	staged.flatMap((p) =>
		p.kind === "box"
			? [
					{
						kind: "box",
						cx: p.centre.x,
						cy: p.centre.y,
						cz: p.centre.z,
						hx: p.half[0],
						hy: p.half[1],
						hz: p.half[2],
						axes: p.axes,
					},
				]
			: [],
	);
const middleOf = (staged: readonly Primitive[]): Vec3 => {
	const boxes = asProxy(staged);
	const sum = boxes.reduce((at, b) => add(at, v3(b.cx, b.cy, b.cz)), v3());
	return scale(sum, 1 / boxes.length);
};
const clearanceKm = ({ proxy, staged }: Port, { x, y, z }: Vec3) =>
	Math.min(
		...[proxy.spinning, proxy.static, asProxy(staged ?? [])].map((list) =>
			proxyListDistanceKm(list, x, y, z),
		),
	);
const OPEN_KM = 0.05;

const spinOf = (type: StationType, i: number) =>
	STATION_GEOMETRY[type].spins
		? [SPIN_RPM_RANGE.minRpm, SPIN_RPM_RANGE.maxRpm][i % 2]
		: 0;

const fly = (
	{ type, plan, staged }: Port,
	hull: HullId,
	i: number,
	more: Partial<FlightOptions> = {},
) =>
	flyTheComputer({
		type,
		hull,
		staged,
		stationPlan: plan,
		axis: FIXTURE_AXIS,
		reference: FIXTURE_REFERENCE,
		spinRpm: spinOf(type, i),
		axisSwingRadPerS: FASTEST_ORBIT_SWING_RAD_PER_S,
		from: spiral(i),
		...more,
	});

const failures = (
	port: Port,
	starts: readonly number[],
	more: Partial<FlightOptions> = {},
) => {
	const hulls = admittedHulls(port.type);
	return starts
		.filter((i) => clearanceKm(port, spiral(i)) > OPEN_KM)
		.flatMap((i) => {
			const hull = hulls[i % hulls.length];
			const { docked, refused, impacts, gameTime } = fly(port, hull, i, more);
			return docked
				? []
				: [{ i, hull, refused, impacts: impacts.length, gameTime }];
		});
};
const ALL_ROUND = Array.from({ length: STARTS }, (_, i) => i);

describe("the docking computer flies round the station (node #1753)", () => {
	test.each(PORTS)("$name: every start in open space docks", (port) => {
		expect(failures(port, ALL_ROUND)).toEqual([]);
	});

	test.each(PORTS)("$name: and at a frame rate that varies", (port) => {
		const near = ALL_ROUND.filter((i) => i % NEAR_KM.length < 2);
		const dt = (step: number) => [1 / 60, 1 / 60, 1 / 120, 1 / 30][step % 4];
		expect(failures(port, near, { dt })).toEqual([]);
	});

	test.each(PORTS)(
		"$name: and when engaged while closing in at speed",
		(port) => {
			const far = ALL_ROUND.filter((i) => NEAR_KM[i % NEAR_KM.length] >= 5);
			const failed = far.flatMap((i) => {
				const from = spiral(i);
				const vel = scale(from, -1 / length(from));
				return failures(port, [i], { vel });
			});
			expect(failed).toEqual([]);
		},
	);

	test.each([
		{ name: "trade/e", hull: "miner", i: 47, km: 1.4, kms: 0.5, spinRpm: 3 },
		{ name: "trade/a", hull: "miner", i: 82, km: 1.4, kms: 0.5, spinRpm: 1.8 },
		{
			name: "shipyard/b",
			hull: "explorer",
			i: 79,
			km: 1.5,
			kms: 0.5,
			spinRpm: 0,
		},
		{ name: "refinery/b", hull: "tug", i: 72, km: 1.4, kms: 0.5, spinRpm: 0 },
		{ name: "refinery/a", hull: "miner", i: 72, km: 2.5, kms: 1, spinRpm: 0 },
	] as const)(
		"$name: $hull that would coast in among the parts flies on past them",
		({ name, hull, i, km, kms, spinRpm }) => {
			const port = PORTS.find((at) => at.name === name);
			if (!port) throw new Error(name);
			const way = direction(i, 120);
			const run = fly(port, hull, 0, {
				from: scale(way, km),
				vel: scale(way, -kms),
				spinRpm,
				axisSwingRadPerS: 0,
			});
			expect(run.docked).toBe(true);
		},
	);

	test("shipyard/b: an explorer closing too late beside the roof bridges is refused without a hit", () => {
		const port = PORTS.find(({ name }) => name === "shipyard/b");
		if (!port) throw new Error("no shipyard/b");
		const way = direction(79, 120);
		const run = fly(port, "explorer", 0, {
			from: scale(way, 1.4),
			vel: scale(way, -0.5),
			axisSwingRadPerS: 0,
		});
		expect({
			docked: run.docked,
			refused: run.refused,
			impacts: run.impacts.length,
		}).toEqual({ docked: false, refused: "no-route", impacts: 0 });
	});

	test("an exit with no room to spare is given up when the frame rate shifts it", () => {
		const port = PORTS.find(({ name }) => name === "refinery/d");
		if (!port) throw new Error("no refinery/d");
		const dt = (step: number) =>
			[1 / 60, 1 / 60, 1 / 120, 1 / 30, 1 / 60, 1 / 75][
				(step * 7 + (step >> 3)) % 6
			];
		const tight = [
			{ hull: "freighter", i: 58, km: 0.5 },
			{ hull: "miner", i: 58, km: 0.5 },
			{ hull: "miner", i: 100, km: 0.9 },
			{ hull: "explorer", i: 69, km: 0.5 },
		] as const;
		for (const { hull, i, km } of tight) {
			const from = scale(direction(i, 120), km);
			const run = fly(port, hull, 0, { from, dt });
			expect({ hull, i, hit: run.impacts.length }).toEqual({ hull, i, hit: 0 });
		}
	});

	test.each(PORTS.filter(({ staged }) => staged))(
		"$name: every admitted hull docks from behind the megaship",
		(port) => {
			const berth = middleOf(port.staged ?? []);
			const failed = admittedHulls(port.type).flatMap((hull) =>
				[3, 8].flatMap((km) => {
					const from = scale(berth, km / length(berth));
					const run = fly(port, hull, 0, { from });
					return run.docked ? [] : [{ hull, km, refused: run.refused }];
				}),
			);
			expect(failed).toEqual([]);
		},
	);

	test("a start with a clear line to the corridor keeps today's line-up", () => {
		const port = PORTS[0];
		const from = v3(2, 1, 9);
		const trace: ComputerTraceStep[] = [];
		const run = fly(port, "courier", 0, { from, trace, axisSwingRadPerS: 0 });
		expect(run.docked).toBe(true);
		const [start] = trace;
		const entryKm =
			STATION_GEOMETRY.trade.aperturePlaneKm + COMPUTER_STANDOFF_KM;
		const entry = scale(FIXTURE_AXIS, entryKm);
		const settled = trace
			.filter(({ phase }) => phase === "line-up")
			.reduce((a, b) => (b.throttle > a.throttle ? b : a));
		const line = sub(entry, start.rel);
		expect(dot(settled.nose, line) / length(line)).toBeGreaterThan(0.999);
	});
});

describe("a ship with no way out", () => {
	const HERE = v3(0, 0.3, -1.5);
	const wall = (axis: "cx" | "cy" | "cz", side: number): ProxyBox => {
		const at = { cx: HERE.x, cy: HERE.y, cz: HERE.z };
		at[axis] += side * 0.12;
		const half = { hx: 0.15, hy: 0.15, hz: 0.15 };
		half[`h${axis[1]}` as "hx"] = 0.01;
		return { kind: "box", ...at, ...half };
	};
	const cage = (["cx", "cy", "cz"] as const).flatMap((axis) =>
		[-1, 1].map((side) => wall(axis, side)),
	);
	const port = PORTS[0];
	const caged: StationProxy = { ...port.proxy, static: cage };

	test("the computer lets go where it stands, and says why", () => {
		const trace: ComputerTraceStep[] = [];
		const run = fly(port, "courier", 0, { from: HERE, proxy: caged, trace });
		expect(run.refused).toBe("no-route");
		expect(run.impacts).toEqual([]);
		expect(trace.every(({ throttle }) => throttle === 0)).toBe(true);
		expect(
			computerNotice("no-route", { stationId: "s1", rangeKm: 1 }),
		).toMatchObject({
			tone: "action",
			text: "AUTOPILOT OFF · no clear way out · fly clear first",
		});
	});

	test("with one wall gone it leaves by the gap and docks", () => {
		const open = { ...caged, static: cage.slice(1) };
		const run = fly(port, "courier", 0, { from: HERE, proxy: open });
		expect(run.docked).toBe(true);
	});
});
