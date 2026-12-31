import { describe, expect, test } from "bun:test";
import { type Primitive, shipPose } from "../src/collision";
import { apertureFrame, slotBasis } from "../src/docking";
import { HULL_SPECS } from "../src/hull";
import {
	type BerthedSolid,
	bodyVelocity,
	type ExtraSolid,
	type FleetShip,
	flightPerformance,
	makeWorld,
	markShipPlaced,
	speedDemand,
	stationApertureFrame,
	stepWorld,
	type World,
	worldSolids,
	worldStarts,
} from "../src/sim";
import { add, dot, scale, sub, type Vec3, v3 } from "../src/vec3";
import { hullSolid } from "./helpers/hull-solid";

const STEP_S = 0.1;
const SPEED_KMS = 0.1;

const block = (x: number): Primitive => ({
	kind: "box",
	centre: v3(x, 0, 0),
	axes: [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)],
	half: [0.1, 0.1, 0.1],
});
const HULL = [block(6), block(6.2)];

function port() {
	const world = makeWorld(1);
	const placed = world.system.contents.stations.filter(({ id }) =>
		world.system.byId.has(id),
	);
	expect(placed.length).toBeGreaterThan(1);
	const station = placed.at(-1)!;
	const { id } = station;
	const staged: BerthedSolid = { id, primitives: HULL };
	const basis = () => {
		const frame = stationApertureFrame(world.system, id, world.gameTime);
		return slotBasis({ ...frame, phaseRad: 0 });
	};
	const origin = () => world.system.byId.get(id)!.pos;
	const at = (x: number) => add(origin(), scale(basis().across, x));
	const put = (x: number, speed: number) => {
		world.ship.pos = at(x);
		world.ship.vel = add(
			bodyVelocity(world.system, id, world.gameTime),
			scale(basis().across, speed),
		);
	};
	const fly = (steps: number, extra?: ExtraSolid[]) => {
		const { across, up } = basis();
		const seen = { impacts: 0, ghosts: 0 };
		for (let i = 0; i < steps; i++) {
			const start = world.gameTime;
			const frame = {
				start: bodyVelocity(world.system, id, start),
				end: bodyVelocity(world.system, id, start + STEP_S),
			};
			const step = stepWorld(
				world,
				{ nose: across, up, rates: { pitch: 0, yaw: 0, roll: 0 } },
				{
					stick: { pitch: 0, yaw: 0, roll: 0 },
					turnAssist: true,
					translation: { demand: speedDemand(0), assist: false, frame },
				},
				STEP_S,
				flightPerformance("courier"),
				hullSolid("courier"),
				[],
				[],
				extra,
			);
			seen.impacts += step.impacts.length;
			seen.ghosts += step.ghosts.length;
			if (step.impacts.length) {
				expect(step.impacts[0].bodyId).toBe(id);
				break;
			}
		}
		const x = dot(sub(world.ship.pos, origin()), basis().across);
		return { ...seen, x };
	};
	return { world, id, staged, at, put, fly };
}

const stepsFor = (km: number) => Math.round(km / SPEED_KMS / STEP_S);

describe("a hull staged at a station, in the step", () => {
	test("stops a ship at its surface, and is not there when it is not given", () => {
		const { put, fly, staged } = port();
		put(5.5, SPEED_KMS);
		const met = fly(stepsFor(1), [staged]);
		expect(met).toMatchObject({ impacts: 1, ghosts: 0 });
		expect(met.x).toBeGreaterThan(5.8);
		expect(met.x).toBeLessThan(5.9);

		put(5.5, SPEED_KMS);
		const open = fly(stepsFor(1));
		expect(open).toMatchObject({ impacts: 0, ghosts: 0 });
		expect(open.x).toBeCloseTo(6.5, 1);
	});

	test("lets out a ship it appears around, and then is solid again", () => {
		const { put, fly, staged } = port();
		put(5.5, SPEED_KMS);
		fly(1);
		put(6, SPEED_KMS);
		const out = fly(stepsFor(0.6), [staged]);
		expect(out.impacts).toBe(0);
		expect(out.ghosts).toBeGreaterThan(stepsFor(0.2));
		expect(out.x).toBeGreaterThan(6.4);
		put(out.x, -SPEED_KMS);
		expect(fly(stepsFor(0.4), [staged]).impacts).toBe(1);
	});

	test("lets out a ship that is placed inside it", () => {
		const { world, put, fly, staged } = port();
		put(5.5, 0);
		fly(2, [staged]);
		put(6, SPEED_KMS);
		markShipPlaced(world);
		expect(fly(stepsFor(0.6), [staged]).impacts).toBe(0);
	});

	test("ignores only the overlapped part for a ship that was already flying beside it", () => {
		const { put, fly, staged } = port();
		put(5.5, 0);
		fly(2, [staged]);
		put(6, SPEED_KMS);
		expect(fly(stepsFor(0.6), [staged])).toMatchObject({ impacts: 1 });
	});

	test("a hull its owner poses gets no such leave for appearing", () => {
		const { world, id, at, put, fly, staged } = port();
		put(5.5, 0);
		fly(1);
		put(6, SPEED_KMS);
		const { system, gameTime } = world;
		const [motion] = worldSolids(
			system,
			{ start: at(6), end: at(6), reachKm: 0.1 },
			worldStarts(system, gameTime, [staged]),
			{ fromTime: gameTime, toTime: gameTime + STEP_S },
		).motions.slice(-1);
		expect(fly(1, [{ id, motion }]).ghosts).toBe(1);
		expect([...world.rockPlacement.rocks]).toEqual([]);
	});

	test("a hull that takes on another shape lets out the ship it grew around", () => {
		const { put, fly, staged } = port();
		const grown = { ...staged, primitives: [...HULL, block(6.4), block(6.6)] };
		put(5.5, 0);
		fly(2, [staged]);
		put(6.42, SPEED_KMS);
		const out = fly(stepsFor(0.6), [grown]);
		expect(out.impacts).toBe(0);
		expect(out.ghosts).toBeGreaterThan(stepsFor(0.2));
		put(out.x, -SPEED_KMS);
		expect(fly(stepsFor(0.4), [grown]).impacts).toBe(1);
	});

	test("a hull that goes and comes back lets the ship out again", () => {
		const { put, fly, staged } = port();
		put(5.5, 0);
		fly(2, [staged]);
		fly(1);
		put(6, SPEED_KMS);
		expect(fly(stepsFor(0.6), [staged]).impacts).toBe(0);
	});
});

test("another ship in flight meets a staged hull too", () => {
	const { world, id, staged, at, put } = port();
	put(5, 0);
	const { across, up } = slotBasis({
		...stationApertureFrame(world.system, id, world.gameTime),
		phaseRad: 0,
	});
	const vel = bodyVelocity(world.system, id, world.gameTime);
	const drift = scale(vel, STEP_S);
	const { massT } = HULL_SPECS.courier;
	const flown = (x: number, speed: number): FleetShip => ({
		id: "raider",
		projected: false,
		motion: {
			massT,
			primitives: hullSolid("courier"),
			start: shipPose(at(x), across, up),
			end: shipPose(
				add(add(at(x), drift), scale(across, speed * STEP_S)),
				across,
				up,
			),
			velStart: add(vel, scale(across, speed)),
			velEnd: add(vel, scale(across, speed)),
		},
	});
	const { fleet } = stepWorld(
		world,
		{ nose: across, up, rates: { pitch: 0, yaw: 0, roll: 0 } },
		{
			stick: { pitch: 0, yaw: 0, roll: 0 },
			turnAssist: true,
			translation: {
				demand: speedDemand(0),
				assist: false,
				frame: { start: vel, end: vel },
			},
		},
		STEP_S,
		flightPerformance("courier"),
		hullSolid("courier"),
		[],
		[flown(5.85, 1)],
		[staged],
	);
	expect(fleet[0].impacts.map((impact) => impact.with)).toEqual([id]);
});

describe("the solids one step can reach", () => {
	test("hold no staged hull unless one is given", () => {
		const { system, gameTime } = makeWorld(1);
		expect(worldStarts(system, gameTime).extraSolids).toEqual([]);
	});

	const reach = (world: World, extra: ExtraSolid[], at: Vec3) => {
		const { system, gameTime } = world;
		const starts = worldStarts(system, gameTime, extra);
		return (centre = at) =>
			worldSolids(
				system,
				{ start: centre, end: centre, reachKm: 0.1 },
				starts,
				{
					fromTime: gameTime,
					toTime: gameTime,
				},
			);
	};

	test("hold a staged hull on its station's still frame, under the station's name", () => {
		const { world, id, staged, at } = port();
		const { owner, motions } = reach(world, [staged], at(6))();
		const index = motions.findIndex(
			(m) => "primitives" in m && m.primitives === HULL,
		);
		expect(owner[index]).toBe(id);
		const { start, end, velStart, velEnd } = motions[index];
		const { across, up, axis } = (() => {
			const frame = stationApertureFrame(world.system, id, world.gameTime);
			const still = apertureFrame(
				world.system.contents.stations.find((s) => s.id === id)!.type,
				frame.axis,
				0,
				frame.reference,
			);
			return { ...slotBasis(still), axis: frame.axis };
		})();
		for (const pose of [start, end]) {
			expect(pose.origin).toEqual(world.system.byId.get(id)!.pos);
			expect(dot(pose.x, across)).toBeCloseTo(1, 9);
			expect(dot(pose.y, up)).toBeCloseTo(1, 9);
			expect(dot(pose.z, axis)).toBeCloseTo(1, 9);
		}
		const vel = bodyVelocity(world.system, id, world.gameTime);
		expect(velStart).toEqual(vel);
		expect(velEnd).toEqual(vel);
	});

	test("leave out a hull at another station, a station that is gone, and one out of reach", () => {
		const { world, id, staged, at } = port();
		const held = (extra: BerthedSolid[], centre?: Vec3) =>
			reach(
				world,
				extra,
				at(6),
			)(centre).motions.filter(
				(m) => "primitives" in m && m.primitives === HULL,
			).length;
		expect(held([staged])).toBe(1);
		expect(held([{ ...staged, id: "nowhere" }])).toBe(0);
		expect(held([staged], at(600))).toBe(0);

		const collect = reach(world, [staged], at(6));
		world.system.byId.delete(id);
		expect(collect().owner).not.toContain(id);
	});

	test("keep a hull its owner has posed", () => {
		const { world, staged, at } = port();
		const { motions } = reach(world, [staged], at(6))();
		const motion = motions.at(-1)!;
		const posed = reach(world, [{ id: "wreck", motion }], at(6))();
		expect(posed.owner.at(-1)).toBe("wreck");
		expect(posed.motions.at(-1)).toBe(motion);
	});
});
