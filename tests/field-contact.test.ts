import { liveFields } from "../src/live-fields";
import { expect, test } from "bun:test";
import {
	fieldCentre,
	fieldCentreVelocity,
	FIELD_EXTENT_KM,
	fieldRocks,
	rockPose,
	systemFields,
} from "../src/asteroid-field";
import {
	fieldContactsAt,
	nearestFieldPlan,
	nearestIndexWithin,
} from "../src/field-contact";
import { projectScannerContacts } from "../src/cockpit";
import { targetDesignation, isDisplayContact } from "../src/display-contact";
import {
	DEFAULT_CRUISE,
	advanceCruise,
	chargeAfterTravel,
	closestApproachKm,
	exitVelocity,
} from "../src/cruise";
import {
	advanceWorldClock,
	bodyAccelerationBound,
	bodyVelocity,
	jumpWorldTo,
	makeSystem,
	makeWorldAtSystem,
	markShipPlaced,
	stationHostIdOf,
} from "../src/sim";
import { isRockTargetId } from "../src/rock-target";
import { arrivalPoint } from "../src/system";
import { MAX_DT } from "../src/units";
import { add, length, normalizeOr, scale, sub, v3 } from "../src/vec3";
import { gameMethods } from "./lib/game-methods";
import { newWorld, discoverNearbyFields } from "../src/world-state";

function subjectAt(index: number) {
	const world = makeWorldAtSystem(47, index);
	const commerceWorld = newWorld(47);
	commerceWorld.galaxies[0].fieldDiscoveries = Array.from(
		{ length: 256 },
		(_, i) => `${i}:field-01` as const,
	);
	return Object.assign(
		Object.create(
			gameMethods(
				[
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
				],
				{
					fieldContactsAt,
					discoverNearbyFields,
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
					scale,
					v3,
				},
			),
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
			proximityFrameBodyId: null,
			legStartedAtS: 0,
			stepDetour: () => true,
			advanceShipmentClock() {},
			saveDirty: () => {},
			nose(this: any) {
				return normalizeOr(
					sub(this.targetBody().pos, this.world.ship.pos),
					v3(1, 0, 0),
				);
			},
		},
	);
}

// Cover both profiles and every rare placement present in one real galaxy.
const fixture = makeWorldAtSystem(47, 0);
const systems = fixture.galaxy.systems.filter(
	(record) => systemFields(record, makeSystem(record, 0).contents).length > 0,
);

test("discovering during real cruise invalidates cached selection and permits targeting", () => {
	const record = systems.find((r) =>
		systemFields(r, makeSystem(r, 0).contents).some(
			(p) => p.profile === "rare",
		),
	)!;
	const g = subjectAt(record.index);
	g.commerceWorld.galaxies[0].fieldDiscoveries = [];
	const plan = systemFields(record, g.world.system.contents).find(
		(p) => p.profile === "rare",
	)!;
	const before = g.selectable();
	expect(before.some((c: any) => c.id === plan.id)).toBe(false);
	g.world.ship.pos = add(fieldCentre(plan, 0), v3(0, 0, -2000));
	g.nose = () => v3(0, 0, 1);
	g.cruiseParams = {
		...DEFAULT_CRUISE,
		vMinKms: 100000,
		vMaxKms: 100000,
		vicinityKm: 0,
		dropSpeedKms: 100000,
	};
	g.stepCruise(MAX_DT, null);
	expect(g.commerceWorld.galaxies[0].fieldDiscoveries).toContain(
		`${record.index}:${plan.id}`,
	);
	const after = g.selectable();
	expect(after).not.toBe(before);
	expect(after.some((c: any) => c.id === plan.id)).toBe(true);
	g.targetId = plan.id;
	expect(g.targetBody().id).toBe(plan.id);
});

test("each generated field is selectable at its current centre, never a body or mass", () => {
	expect(systems.length).toBeGreaterThan(0);
	for (const record of systems) {
		const g = subjectAt(record.index);
		const before = [...g.world.system.bodies];
		const plans = liveFields(record, g.world.system.contents).filter(
			(p) => !p.hidden && p.kind !== "belt-site",
		);
		const selected = g.selectable();
		const contacts = selected.filter(
			(c: { kind: string }) => c.kind === "field",
		);
		expect(contacts.map((c: { id: string }) => c.id)).toEqual(
			plans.map((p) => p.id),
		);
		for (const time of [0, 12345.6]) {
			g.world.gameTime = time;
			// Selection membership is cached, but the same objects must move.
			expect(g.selectable()).toBe(selected);
			for (const plan of plans) {
				const c = contacts.find((c: { id: string }) => c.id === plan.id);
				expect(c.pos).toEqual(
					add(fieldCentre(plan, time), plan.arrivalOffsetKm ?? v3()),
				);
				expect(c.velocity).toEqual(fieldCentreVelocity(plan, time));
				expect(c.radiusKm).toBe(0);
				expect(targetDesignation(c)).toBe("FIELD");
				g.targetId = c.id;
				expect(g.targetBody()).toBe(c);
				expect(g.targetVelocity()).toEqual(c.velocity);
				expect(g.targetParentId()).toBeNull();
				expect(g.masses().some((m: { id: string }) => m.id === c.id)).toBe(
					false,
				);
				expect(g.world.system.byId.has(c.id)).toBe(false);
			}
		}
		expect(g.world.system.bodies).toEqual(before);
	}
});

test("real cruise arrivals to both field profiles drop at 50 km outside every rock", () => {
	const covered = new Set<string>();
	const profiles = new Set<string>();
	for (const record of systems) {
		for (const plan of systemFields(record, makeSystem(record, 0).contents)) {
			if (covered.has(plan.kind)) continue;
			covered.add(plan.kind);
			profiles.add(plan.profile);
			const g = subjectAt(record.index);
			g.targetId = plan.id;
			// Off the orbital plane: no unrelated body can occlude this short leg.
			g.world.ship.pos = add(fieldCentre(plan, 0), v3(0, 0, 2000));
			for (let i = 0; i < 100 / MAX_DT && g.regime === "cruise"; i++)
				g.stepCruise(MAX_DT, null);
			expect(g.lastExit).toBe(`arrived at ${plan.id}`);
			expect(
				length(sub(g.world.ship.pos, fieldCentre(plan, g.world.gameTime))),
			).toBeCloseTo(50, 2);
			const rocks = fieldRocks(record, plan);
			expect(rocks.length).toBeGreaterThan(0);
			for (const rock of rocks)
				expect(
					length(
						sub(g.world.ship.pos, rockPose(plan, rock, g.world.gameTime).pos),
					),
				).toBeGreaterThan(rock.radiusKm);
		}
	}
	expect(covered.size).toBeGreaterThanOrEqual(2);
	expect([...profiles].sort()).toEqual(["charted", "rare"]);
});

test("the 50 km drop radius clears the whole field at every rock drift phase", () => {
	for (const record of systems) {
		for (const plan of systemFields(record, makeSystem(record, 0).contents)) {
			const extentKm = FIELD_EXTENT_KM[plan.profile];
			expect(DEFAULT_CRUISE.dropRadiusKm).toBeGreaterThan(extentKm);
			for (const rock of fieldRocks(record, plan))
				expect(
					length(rock.anchor) + rock.driftKm + rock.radiusKm,
				).toBeLessThanOrEqual(extentKm);
		}
	}
});

test("cruise past a field toward another target crosses it without guarding or dropping there", () => {
	const g = subjectAt(systems[0].index);
	const field = g
		.selectable()
		.find((c: { kind: string }) => c.kind === "field");
	const start = add(field.pos, v3(0, 0, -1000));
	const target = { pos: add(field.pos, v3(0, 0, 1000)), radiusKm: 0 };
	// One fast tick crosses the whole field. The target is beyond it; adding
	// fields to the guard masses would stop this leg at the field instead.
	const step = advanceCruise({
		pos: start,
		nose: v3(0, 0, 1),
		throttle: 1,
		dt: MAX_DT,
		masses: g.masses(),
		target,
		targetParentId: null,
		params: {
			...DEFAULT_CRUISE,
			vMinKms: 20000,
			vMaxKms: 20000,
			vicinityKm: 0,
			dropSpeedKms: 20000,
		},
	});
	expect(step.exit).toBe("arrival");
	expect(
		closestApproachKm(
			start,
			v3(0, 0, 1),
			length(sub(step.pos, start)),
			field.pos,
		),
	).toBe(0);
	expect(length(sub(step.pos, target.pos))).toBeCloseTo(50, 4);
	expect(length(sub(step.pos, field.pos))).toBeGreaterThan(50);
});

test("the scanner reads the same field contacts at the current clock", () => {
	const g = subjectAt(systems[0].index);
	const prototype = gameMethods(["refreshScannerContacts"], {
		projectScannerContacts,
		fieldContactsAt,
	});
	g.refreshScannerContacts = prototype.refreshScannerContacts;
	g.scannerContactBuffer = [];
	g.orientation = { x: 0, y: 0, z: 0, w: 1 };
	g.world.gameTime = 23456;
	const field = fieldContactsAt(
		g.world.system,
		g.world.gameTime,
		g.commerceWorld.galaxies[0].fieldDiscoveries,
	)[0];
	g.world.ship.pos = add(field.pos, v3(0, 0, 50));
	g.targetId = field.id;
	g.refreshScannerContacts();
	expect(
		g.scannerContactBuffer.some(
			(c: { id: string; selected: boolean }) => c.id === field.id && c.selected,
		),
	).toBe(true);
	expect(g.contacts).toHaveLength(0);
});

test("a jump replaces field contacts without changing the canonical arrival position", () => {
	const g = subjectAt(systems[0].index);
	const departed = g
		.selectable()
		.filter((c: { kind: string }) => c.kind === "field");
	const origin = g.world.system.record.pos;
	g.world.gameTime = 12345;
	const to = systems[1];
	jumpWorldTo(g.world, to);
	const arrival = { ...g.world.ship.pos };
	expect(arrival).toEqual(
		arrivalPoint(to, g.world.system.contents, origin, g.world.gameTime),
	);
	// rebuildSystem already invalidates the selection cache on a jump.
	g.selectableCache = null;
	const arrived = g
		.selectable()
		.filter((c: { kind: string }) => c.kind === "field");
	expect(arrived.length).toBeGreaterThan(0);
	expect(arrived.every((c: unknown) => !departed.includes(c))).toBe(true);
	expect(g.world.ship.pos).toEqual(arrival);
});

test("the nearest point within range wins: not first, not last, first on a tie, none at the bound", () => {
	const points = [v3(0, 0, 30), v3(0, 0, 10), v3(0, 0, -20), v3(0, 0, 40)];
	expect(nearestIndexWithin(points, v3(), 100)).toBe(1);
	expect(nearestIndexWithin(points, v3(0, 0, -15), 100)).toBe(2);
	expect(nearestIndexWithin(points, v3(0, 0, 35), 100)).toBe(0);
	expect(nearestIndexWithin([v3(0, 0, 5), v3(0, 0, -5)], v3(), 100)).toBe(0);
	expect(nearestIndexWithin(points, v3(), 10)).toBe(-1);
	expect(nearestIndexWithin(points, v3(), 10 + 1e-9)).toBe(1);
	expect(nearestIndexWithin([], v3(), 100)).toBe(-1);
});

test("the nearest field plan is the one whose centre is nearest the ship, within the range", () => {
	const record = systems.find(
		(r) => systemFields(r, makeSystem(r, 0).contents).length === 2,
	);
	if (!record) throw new Error("no system with two fields");
	const world = makeWorldAtSystem(47, record.index);
	const plans = systemFields(record, world.system.contents);
	const time = 4321;
	for (const plan of plans) {
		const at = add(fieldCentre(plan, time), v3(0, 0, 40));
		expect(nearestFieldPlan(world.system, at, time, 100)?.id).toBe(plan.id);
		expect(nearestFieldPlan(world.system, at, time, 30)).toBeNull();
		expect(nearestFieldPlan(world.system, at, time, 40)).toBeNull();
	}
});

test("navigation preserves both legacy field names alongside a charted belt site", () => {
	const seen = new Map<string, string>();
	for (let i = 0; i < 256; i++) {
		const s = makeWorldAtSystem(47, i).system;
		for (const c of fieldContactsAt(s, 0, [`${i}:field-01`, `${i}:field-02`]))
			seen.set(c.id, c.name);
		if (["field-00", "field-01", "field-02"].every((id) => seen.has(id))) break;
	}
	expect(seen.get("field-00")).toBe("Asteroid field");
	expect(seen.get("field-01")).toBe("Rare asteroid field");
	expect(seen.get("field-02")).toBe("Kiln · Belt cluster");
});

test("the cruise endpoint clears the ring on every bearing while the frame follows the whole annulus", async () => {
	const { ringPoint } = await import("../src/ring-field");
	const record = fixture.galaxy.systems[3];
	const system = makeSystem(record, 0);
	const plan = liveFields(record, system.contents).find((p) => p.ring)!;
	expect(length(plan.arrivalOffsetKm!)).toBeGreaterThan(
		DEFAULT_CRUISE.dropRadiusKm + 1,
	);
	expect(
		nearestFieldPlan(system, ringPoint(plan, 0, 0.45, Math.PI), 0, 1)?.id,
	).toBe(plan.id);
	expect(
		nearestFieldPlan(system, ringPoint(plan, 0, 0.45, Math.PI, 10), 0, 1),
	).toBeNull();
});
