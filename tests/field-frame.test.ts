import { describe, expect, test } from "bun:test";
import {
	type FieldPlan,
	type PlacementKind,
	fieldCentre,
	fieldCentreVelocity,
	FIELD_PROFILE,
	fieldRocks,
	systemFields,
} from "../src/asteroid-field";
import {
	DEFAULT_CRUISE,
	advanceCruise,
	chargeAfterTravel,
	exitVelocity,
} from "../src/cruise";
import { isDisplayContact } from "../src/display-contact";
import { fieldContactsAt, nearestFieldPlan } from "../src/field-contact";
import { PLAYER_BASELINE_HULL } from "../src/hull";
import { relayFrameHolds } from "../src/pirate-relay";
import { RelayVisit } from "../src/relay-visit";
import { RELAY_LOCAL_CARRIER_ID } from "../src/relay-slot";
import { isRockTargetId } from "../src/rock-target";
import {
	ASSIST_CAP_KMS,
	advanceWorldClock,
	bodyAccelerationBound,
	bodyVelocity,
	flightPerformance,
	markShipPlaced,
	restoreWorld,
	stationHostIdOf,
	stepHull,
} from "../src/sim";
import { MAX_DT, NEAR_FAR_KM } from "../src/units";
import {
	type Vec3,
	add,
	length,
	normalizeOr,
	scale,
	sub,
	v3,
} from "../src/vec3";
import { liveFields, liveRocks } from "../src/live-fields";
import { rockId } from "../src/field-collision";
import { biggest, fly, placeOnFace } from "./lib/field-rock-fixtures";
import { gameMethods } from "./lib/game-methods";
import { newWorld, discoverNearbyFields } from "../src/world-state";

const WORLD_SEED = 47;
const PERF = flightPerformance(PLAYER_BASELINE_HULL);
const IDLE = { surge: 0, sway: 0, heave: 0 };
const STILL = { pitch: 0, yaw: 0, roll: 0 };
const ASSIST_IDLE_TOLERANCE_KMS = 1e-3;

const FIXTURES: Record<PlacementKind, { galaxy: number; system: number }> = {
	"refinery-orbit": { galaxy: 0, system: 0 },
	belt: { galaxy: 0, system: 4 },
	trojan: { galaxy: 0, system: 10 },
	"outer-orbit": { galaxy: 0, system: 14 },
	"outer-trojan": { galaxy: 1, system: 97 },
};

const METHODS = [
	"selectable",
	"masses",
	"targetBody",
	"bodyFor",
	"targetVelocity",
	"velocityOf",
	"targetParentId",
	"stepCruise",
	"stepFieldDiscovery",
	"dropOut",
	"updateLocalFrameBody",
	"nearestBody",
	"assistFrameSource",
	"relayPlace",
	"currentRelayPlan",
	"assistFrame",
	"assistFrameMotion",
	"frameMotion",
	"localFrame",
	"localFrameSource",
	"bodyFrameSource",
	"setLocalFrame",
];

function subjectAt(galaxy: number, system: number) {
	const world = restoreWorld(WORLD_SEED, galaxy, system, 0);
	const commerceWorld = newWorld(WORLD_SEED);
	commerceWorld.galaxies[galaxy].fieldDiscoveries = [`${system}:field-01`];
	return Object.assign(
		Object.create(
			gameMethods(METHODS, {
				fieldContactsAt,
				discoverNearbyFields,
				nearestFieldPlan,
				fieldCentreVelocity,
				isRockTargetId,
				bodyVelocity,
				bodyAccelerationBound,
				isDisplayContact,
				stationHostIdOf,
				advanceCruise,
				advanceWorldClock,
				chargeAfterTravel,
				exitVelocity,
				markShipPlaced,
				relayFrameHolds,
				RELAY_LOCAL_CARRIER_ID,
				NEAR_FAR_KM,
				length,
				sub,
				scale,
				v3,
			}),
		),
		{
			world,
			commerceWorld,
			adoptWorld(this: any, world: any) {
				this.commerceWorld = world;
			},
			contacts: [],
			selectableCache: null,
			massesCache: null,
			massesAt: NaN,
			targetId: null,
			cruiseParams: DEFAULT_CRUISE,
			chargeAu: 12,
			throttle: 1,
			regime: "cruise",
			detour: null,
			pirateRelay: new RelayVisit(),
			frameBody: null,
			frameField: null,
			proximityFrameBodyId: null,
			legStartedAtS: 0,
			stepDetour: () => true,
			advanceShipmentClock() {},
			saveDirty: () => {},
			fineFrame: () => null,
			nose(this: any) {
				return normalizeOr(
					sub(this.targetBody().pos, this.world.ship.pos),
					v3(1, 0, 0),
				);
			},
		},
	);
}

function planOf(g: any, kind: PlacementKind): FieldPlan {
	const { record, contents } = g.world.system;
	const plan = systemFields(record, contents).find((p) => p.kind === kind);
	if (!plan) throw new Error(`no ${kind} field in the fixture`);
	return plan;
}

function idleStepInOwnFrame(g: any, assist: boolean, nose: Vec3) {
	stepHull(
		g.world.ship,
		{ nose, up: v3(0, 1, 0), rates: STILL },
		{
			stick: STILL,
			turnAssist: true,
			translation: {
				demand: IDLE,
				assist,
				frame: g.assistFrameMotion(MAX_DT),
			},
		},
		MAX_DT,
		PERF,
	);
}

function idleWithAssistInOwnFrame(g: any, seconds: number, nose = v3(0, 0, 1)) {
	g.regime = "normal";
	g.throttle = 0;
	for (let t = 0; t < seconds; t += MAX_DT) {
		g.updateLocalFrameBody();
		idleStepInOwnFrame(g, true, nose);
		advanceWorldClock(g.world, MAX_DT);
	}
	g.updateLocalFrameBody();
}

function dropAt(kind: PlacementKind) {
	const { galaxy, system } = FIXTURES[kind];
	const g = subjectAt(galaxy, system);
	const plan = planOf(g, kind);
	g.targetId = plan.id;
	g.world.ship.pos = add(fieldCentre(plan, 0), v3(0, 0, 2000));
	g.world.ship.vel = fieldCentreVelocity(plan, 0);
	for (let i = 0; i < 100 / MAX_DT && g.regime === "cruise"; i++)
		g.stepCruise(MAX_DT, null);
	expect(g.lastExit).toBe(`arrived at ${plan.id}`);
	return { g, plan };
}

const offset = (g: any, plan: FieldPlan) =>
	sub(g.world.ship.pos, fieldCentre(plan, g.world.gameTime));
const relativeSpeed = (g: any, plan: FieldPlan) =>
	length(sub(g.world.ship.vel, fieldCentreVelocity(plan, g.world.gameTime)));

describe("a ship dropped at a field flies in the field's frame (#1139)", () => {
	for (const kind of Object.keys(FIXTURES) as PlacementKind[]) {
		test(`${kind}: the assist holds station on the field centre for 60 s`, () => {
			const { g, plan } = dropAt(kind);
			const before = offset(g, plan);
			idleWithAssistInOwnFrame(g, 60);
			expect(relativeSpeed(g, plan)).toBeLessThan(ASSIST_IDLE_TOLERANCE_KMS);
			const smallestSemiKm = Math.min(...FIELD_PROFILE[plan.profile].semiKm);
			expect(length(sub(offset(g, plan), before))).toBeLessThan(smallestSemiKm);
			expect(g.assistFrame().label).toBe("FIELD FRAME");
		});
	}
});

function placedAt(g: any, pos: Vec3, vel: Vec3) {
	g.world.ship.pos = pos;
	g.world.ship.vel = vel;
	g.regime = "normal";
	g.updateLocalFrameBody();
}

describe("which frame wins beside a field (#1139)", () => {
	test("by nearest centre: the charted field inside it, its refinery at the refinery, under 1 m/s apart", () => {
		const g0 = subjectAt(0, 0);
		let covered = 0;
		for (const record of g0.world.galaxy.systems) {
			const g = subjectAt(0, record.index);
			const plan = systemFields(record, g.world.system.contents).find(
				(p) => p.kind === "refinery-orbit",
			);
			if (!plan) continue;
			covered++;
			const refinery = g.world.system.byId.get(plan.hostId);
			const centre = fieldCentre(plan, 0);
			placedAt(g, centre, fieldCentreVelocity(plan, 0));
			expect(g.assistFrame().label).toBe("FIELD FRAME");
			expect(g.frameBody?.id).toBe(refinery.id);
			const fieldVel = g.localFrame();
			placedAt(g, refinery.pos, fieldVel);
			expect(g.assistFrame().label).toBe("STATION FRAME");
			expect(g.frameField).toBeNull();
			expect(length(sub(g.localFrame(), fieldVel))).toBeLessThan(1e-3);
		}
		expect(covered).toBeGreaterThan(50);
	});

	test("away from every field, the frame is the nearest body's as before", () => {
		for (const { galaxy, system } of Object.values(FIXTURES)) {
			const g = subjectAt(galaxy, system);
			for (const body of g.world.system.bodies) {
				if (nearestFieldPlan(g.world.system, body.pos, 0, NEAR_FAR_KM))
					continue;
				placedAt(g, body.pos, v3());
				expect(g.frameField).toBeNull();
				expect(g.assistFrame().label).toBe(`${body.kind.toUpperCase()} FRAME`);
			}
		}
	});
});

describe("leaving a field's frame (#1139)", () => {
	const nose = v3(0, 0, 1);
	const coastingStepKms = (g: any) => {
		const before = { ...g.world.ship.vel };
		idleStepInOwnFrame(g, false, nose);
		return length(sub(g.world.ship.vel, before));
	};

	test("a rare field hands over to the star at the near layer's reach: the switch adds no impulse, and the assist then holds the star, as past a station", () => {
		for (const kind of [
			"belt",
			"trojan",
			"outer-orbit",
			"outer-trojan",
		] as const) {
			const { galaxy, system } = FIXTURES[kind];
			const g = subjectAt(galaxy, system);
			const plan = planOf(g, kind);
			const centre = fieldCentre(plan, 0);
			const vel = fieldCentreVelocity(plan, 0);
			placedAt(g, add(centre, scale(nose, NEAR_FAR_KM - 1)), vel);
			expect(g.assistFrame().label).toBe("FIELD FRAME");
			placedAt(g, add(centre, scale(nose, NEAR_FAR_KM + 1)), vel);
			expect(g.frameField).toBeNull();
			expect(g.assistFrame().label).toBe(
				g.frameBody ? `${g.frameBody.kind.toUpperCase()} FRAME` : "STAR FRAME",
			);
			expect(coastingStepKms(g)).toBeLessThan(1e-5);
			expect(length(sub(g.localFrame(), vel))).toBeGreaterThan(ASSIST_CAP_KMS);
		}
	});

	test("a charted field hands over to its refinery with no velocity to make up", () => {
		const { galaxy, system } = FIXTURES["refinery-orbit"];
		const g = subjectAt(galaxy, system);
		const plan = planOf(g, "refinery-orbit");
		const refinery = g.world.system.byId.get(plan.hostId);
		const centre = fieldCentre(plan, 0);
		const toward = normalizeOr(sub(refinery.pos, centre), nose);
		const midKm = length(sub(refinery.pos, centre)) / 2;
		const vel = fieldCentreVelocity(plan, 0);
		placedAt(g, add(centre, scale(toward, midKm - 0.01)), vel);
		expect(g.assistFrame().label).toBe("FIELD FRAME");
		const fieldVel = g.localFrame();
		placedAt(g, add(centre, scale(toward, midKm + 0.01)), vel);
		expect(g.assistFrame().label).toBe("STATION FRAME");
		expect(length(sub(g.localFrame(), fieldVel))).toBeLessThan(1e-3);
	});
});

const outerExtentKm = (g: any, plan: FieldPlan) =>
	Math.max(
		...fieldRocks(g.world.system.record, plan).map(
			(r) => length(r.anchor) + r.driftKm + r.radiusKm,
		),
	);

describe("the field frame reaches past the cruise arrival point (#1139, principal)", () => {
	for (const kind of Object.keys(FIXTURES) as PlacementKind[]) {
		test(`${kind}: the ship at the 50 km arrival point is in the field frame at once`, () => {
			const { g, plan } = dropAt(kind);
			expect(length(offset(g, plan))).toBeCloseTo(
				DEFAULT_CRUISE.dropRadiusKm,
				2,
			);
			expect(DEFAULT_CRUISE.dropRadiusKm).toBeGreaterThan(
				outerExtentKm(g, plan),
			);
			g.regime = "normal";
			g.updateLocalFrameBody();
			expect(g.frameField?.id).toBe(plan.id);
			expect(g.assistFrame().label).toBe("FIELD FRAME");
		});

		test(`${kind}: 100 km outside the extent the frame is still the field's, so an idle ship at rest in it keeps that rest`, () => {
			const { galaxy, system } = FIXTURES[kind];
			const g = subjectAt(galaxy, system);
			const plan = planOf(g, kind);
			const edgeKm = outerExtentKm(g, plan) + 100;
			const nose = v3(0, 0, 1);
			placedAt(
				g,
				add(fieldCentre(plan, 0), scale(nose, edgeKm)),
				fieldCentreVelocity(plan, 0),
			);
			expect(g.assistFrame().label).toBe("FIELD FRAME");
			idleWithAssistInOwnFrame(g, 1, nose);
			expect(g.assistFrame().label).toBe("FIELD FRAME");
			expect(relativeSpeed(g, plan)).toBeLessThan(ASSIST_IDLE_TOLERANCE_KMS);
		});
	}
});

test("the assist keeps Kiln's velocity across both hidden banks and each bank's rock owns its impact", () => {
	for (const id of ["field-100", "field-101"]) {
		const g = subjectAt(0, 0);
		const { world } = g;
		const { record, contents } = world.system;
		const plans = liveFields(record, contents);
		const kiln = plans.find((p) => p.id === "field-02")!;
		const bank = plans.find((p) => p.id === id)!;
		g.commerceWorld.galaxies[0].fieldDiscoveries.push("0:field-02");
		g.targetId = kiln.id;
		const centre = fieldCentre(kiln, 0);
		const travel = sub(fieldCentre(bank, 0), centre);
		const velocity = fieldCentreVelocity(kiln, 0);
		for (const f of [0.49, 0.51, 1]) {
			placedAt(g, add(centre, scale(travel, f)), velocity);
			expect(g.targetBody()?.id).toBe(kiln.id);
			expect(g.frameField.id).toBe(f < 0.5 ? kiln.id : bank.id);
			expect(g.assistFrame().label).toBe("FIELD FRAME");
			expect(g.assistFrameMotion(MAX_DT)).toEqual({
				start: velocity,
				end: fieldCentreVelocity(kiln, MAX_DT),
			});
		}
		idleWithAssistInOwnFrame(g, 1);
		expect(g.frameField.id).toBe(bank.id);
		expect(relativeSpeed(g, kiln)).toBeLessThan(ASSIST_IDLE_TOLERANCE_KMS);
		const rock = biggest(liveRocks(record, bank));
		placeOnFace(world, bank, rock, 0.15, 0.5);
		world.rockPlacement = { placed: false, rocks: new Set() };
		let hit: ReturnType<typeof fly>["impacts"][number] | undefined;
		for (let i = 0; i < 12 && !hit; i++) hit = fly(world).impacts[0];
		expect(hit?.bodyId).toBe(rockId(bank, rock));
		expect(hit!.closingKms).toBeGreaterThan(0.2);
		expect(hit!.closingKms).toBeLessThan(0.6);
	}
});
