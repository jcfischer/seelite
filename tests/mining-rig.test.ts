import { describe, expect, test } from "bun:test";
import type { DepositRow } from "../src/deposit-state";
import { orthonormalise } from "../src/docking";
import { HULL_SPECS } from "../src/hull";
import { makeModule, moduleRow } from "../src/loadout";
import {
	type DrillStepFacts,
	type HeldPose,
	type LaserFacts,
	MiningRig,
} from "../src/mining-rig";
import { oreTonnes } from "../src/ore-goods";
import { type Rock, rockPose, rotateByQuat } from "../src/asteroid-field";
import { ANCHOR, type DrillContact } from "../src/rock-drill";
import { type Fragment, fragmentAt } from "../src/rock-extraction";
import { type RockSite, rockInReach, siteDepositKey } from "../src/rock-site";
import { resolveRock, type RockRef, rockTargetId } from "../src/rock-target";
import { CANISTER_SCOOP_CHARGE_E } from "../src/scoop-window";
import { shipMuzzlesKm } from "../src/ship-mesh";
import {
	add,
	cross,
	length,
	normalizeOr,
	scale,
	sub,
	type Vec3,
	v3,
} from "../src/vec3";
import {
	cutter,
	expectRecorded,
	plan,
	record,
	refAt,
	rockBySlot,
	seatOver,
	rigSnapshot,
	type RigRun,
	rocks,
	runRigScenario,
} from "./lib/mining-rig-scenario";
import { rockHeightfields } from "./setup/rock-shapes";

const muzzles = shipMuzzlesKm("miner", HULL_SPECS.miner.variant);
const lasers = (["E", "D"] as const).map((grade, muzzleIndex) => ({
	muzzleIndex,
	grade,
	extractionTPerS: moduleRow(makeModule("mining-laser", 3, grade)).output
		.extractionTPerS as number,
}));

function bench(field: readonly Rock[] = rocks) {
	const rig = new MiningRig(rockHeightfields);
	const log: unknown[] = [];
	const ship = { pos: v3(), vel: v3() };
	const state = {
		now: 1000,
		nose: v3(0, 0, -1),
		up: v3(0, 1, 0),
		rows: {} as Record<string, DepositRow>,
		cargo: {} as Record<string, number>,
		leg: { throttle: 0.5, rates: null as unknown },
		energy: 50,
		sound: [] as number[],
		armed: false,
		trigger: false,
		flying: true,
		cruising: false,
		heatLocked: false,
		scoop: true,
		capacityT: 3000,
		scans: 0,
	};
	const site = (): RockSite => ({
		get fields() {
			state.scans++;
			return [{ plan, rocks: field }];
		},
		system: record,
		rows: state.rows,
	});
	const hold = () => ({
		usedT: oreTonnes(state.cargo),
		capacityT: state.capacityT,
	});
	const load = (name: string, tonnes: number) => {
		state.cargo = {
			...state.cargo,
			[name]: (state.cargo[name] ?? 0) + tonnes,
		};
		log.push(["cargo", state.cargo]);
	};
	const face = (nose: Vec3, up: Vec3) => {
		const basis = orthonormalise(nose, up);
		if (!basis) throw new Error("no attitude");
		state.nose = basis.nose;
		state.up = basis.up;
	};
	const setRow = (slot: number, row: DepositRow) => {
		const key = siteDepositKey(site(), refAt(slot, state.now));
		state.rows = { ...state.rows, [key]: row };
		log.push(["save", state.now]);
	};
	const place = (pose: HeldPose) => {
		ship.pos = pose.pos;
		ship.vel = pose.vel;
		face(pose.nose, pose.up);
	};
	const drillFacts = (): DrillStepFacts => ({
		now: state.now,
		ship,
		site: site(),
		cutter,
		nose: state.nose,
		up: state.up,
		armed: state.armed,
		flying: state.flying,
		cruising: state.cruising,
		hold: hold(),
		triggerHeld: state.trigger,
		heatLocked: state.heatLocked,
	});
	const laserFacts = (firing: boolean): LaserFacts => ({
		now: state.now,
		ship,
		site: site(),
		fired: firing
			? muzzlesFor(ship.pos, state.nose, state.up).map((origin, i) => ({
					...lasers[i],
					origin,
					aim: state.nose,
				}))
			: [],
		hold: hold(),
		gear: state.scoop
			? { scoopRadiusKm: 0.2, scoopSpeedKms: 0.1 }
			: { scoopRadiusKm: 0, scoopSpeedKms: 0 },
		energyE: state.energy,
	});
	const run: RigRun = {
		now: () => state.now,
		advance: (dt) => {
			state.now += dt;
			ship.pos = add(ship.pos, scale(ship.vel, dt));
		},
		laser: (dt, firing) => {
			const { deposit, scoopedNames } = rig.stepLaser(dt, laserFacts(firing));
			if (deposit) setRow(deposit.rock.rock.slot, deposit.row);
			for (const name of scoopedNames) {
				state.energy = Math.max(0, state.energy - CANISTER_SCOOP_CHARGE_E);
				load(name, 1);
			}
		},
		drill: (dt) => {
			const pose = rig.holdPose(drillFacts());
			if (pose) {
				place(pose);
				state.leg = { throttle: 0, rates: { pitch: 0, yaw: 0, roll: 0 } };
			}
			const { deposit, ore, sound } = rig.stepDrill(dt, drillFacts());
			if (deposit) setRow(deposit.rock.rock.slot, deposit.row);
			if (ore) load(ore.name, ore.tonnes);
			state.sound = [sound.spin, sound.cut];
		},
		key4: () => rig.toggleHold(drillFacts()),
		place,
		set: ({ powered, ...facts }) => {
			if (powered !== undefined) rig.drill.powered = powered;
			Object.assign(state, facts);
		},
		setRow,
		fragments: () => rig.fragments,
		fragmentAt: (id) => {
			const f = rig.fragments.find((f) => f.id === id) as Fragment;
			const rock = rockInReach(site(), f.rockId, ship.pos, state.now);
			return rock && fragmentAt(f, rock, state.now);
		},
		shipPose: () => ({ ...ship, nose: state.nose, up: state.up }),
		snapshot: () =>
			rigSnapshot(rig, {
				...state,
				ship,
				line: rig.line(drillFacts(), true),
				fine: rig.fineFrame(drillFacts()),
			}),
		log: () => log,
	};
	return { rig, run, state, ship, drillFacts, laserFacts };
}

function muzzlesFor(pos: Vec3, nose: Vec3, up: Vec3): Vec3[] {
	const right = cross(nose, up);
	return muzzles
		.slice(0, lasers.length)
		.map((m) =>
			add(pos, add(scale(right, m.x), add(scale(up, m.y), scale(nose, -m.z)))),
		);
}

test("a run on plain facts leaves the state recorded before the move, phase by phase", () => {
	expectRecorded(runRigScenario(bench().run));
});

describe("what a step looks at", () => {
	test("a stowed idle drill is silent and inspects no rock", () => {
		const { rig, drillFacts } = bench();
		const facts = {
			...drillFacts(),
			get site(): RockSite {
				throw new Error("the stowed drill read the rocks");
			},
		};
		expect(rig.stepDrill(1 / 60, facts)).toEqual({
			deposit: null,
			ore: null,
			sound: { spin: 0, cut: 0 },
		});
	});
});

const BIG = rockBySlot(21);
const DRY = rockBySlot(5);
const SMALL = rockBySlot(4);

function facing(b: ReturnType<typeof bench>, target: Vec3, from: Vec3) {
	const nose = normalizeOr(sub(target, from), v3(0, 0, -1));
	b.run.place({
		pos: from,
		vel: refAt(BIG.slot, b.state.now).vel,
		nose,
		up: Math.abs(nose.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0),
	});
}

function overSurface(b: ReturnType<typeof bench>, rock: Rock, gapKm: number) {
	b.run.place(seatOver(rock.slot, v3(0, 0, 1), b.state.now, gapKm));
}

const deployed = (b: ReturnType<typeof bench>) => {
	b.state.armed = true;
	b.rig.drill.extension = 1;
	return b;
};

describe("rock lookups are shared within a tick", () => {
	test("the drill scans once per time and place, and again when either changes", () => {
		const b = bench([]);
		b.state.armed = true;
		const scans = () => {
			b.state.scans = 0;
			b.rig.stepDrill(0, b.drillFacts());
			return b.state.scans;
		};
		expect(scans()).toBe(1);
		expect(scans()).toBe(0);
		b.ship.pos.x++;
		expect(scans()).toBe(1);
		b.ship.pos.y++;
		expect(scans()).toBe(1);
		b.ship.pos.z++;
		expect(scans()).toBe(1);
		expect(scans()).toBe(0);
		b.state.now++;
		expect(scans()).toBeGreaterThan(0);
	});
});

describe("scooping", () => {
	const twoAboard = (capacityT: number, energy: number) => {
		const b = bench();
		b.state.energy = energy;
		b.state.capacityT = capacityT;
		b.run.place(seatOver(SMALL.slot, v3(0, 0, 1), b.state.now, 0.05));
		const ref = refAt(SMALL.slot, b.state.now);
		b.rig.fragments = ["a", "b"].map((id) => ({
			id,
			rockId: ref.id,
			ore: { family: "gold", grade: "standard" },
			offset: sub(b.ship.pos, ref.pos),
			ejectVel: v3(),
			bornAt: b.state.now,
			expiresAt: b.state.now + 60,
		}));
		b.rig.stepLaser(0, b.laserFacts(false));
		return b.rig.log;
	};

	test("two tonnes in one frame both fit when the hold has exactly that room", () => {
		expect(twoAboard(2, 50)).toMatchObject({ taken: 2, refused: 0 });
	});

	test("the second tonne is refused when the first filled the hold", () => {
		expect(twoAboard(1, 50)).toMatchObject({ taken: 1, refused: 1 });
	});

	test("the second tonne is refused when the first spent the charge", () => {
		expect(twoAboard(3000, 3)).toMatchObject({ taken: 1, refused: 1 });
	});
});

test("a new rig shows no sparks", () => {
	expect(bench().rig.sparks).toEqual([]);
});

test("a spark is gone at the end of its life, not one frame later", () => {
	const b = bench();
	b.state.now = 0.6;
	const spark = { rockId: "rock", offset: v3(), vel: v3() };
	b.rig.sparks = [
		{ ...spark, bornAt: 0 },
		{ ...spark, bornAt: 0.1 },
	];
	b.rig.stepLaser(0, b.laserFacts(false));
	expect(b.rig.sparks.map((k) => k.bornAt)).toEqual([0.1]);
});

describe("the frame fine control holds", () => {
	const twin = (): Rock => ({
		...BIG,
		slot: 9001,
		anchor: add(BIG.anchor, v3(0.5, 0, 0)),
	});
	const beside = () => {
		const b = bench([BIG, twin()]);
		b.state.armed = true;
		const { fields } = b.drillFacts().site;
		const at = (slot: number) =>
			resolveRock(
				fields,
				rockTargetId(plan, slot),
				b.ship.pos,
				b.state.now,
			) as RockRef;
		const big = at(BIG.slot);
		const u = normalizeOr(sub(at(9001).pos, big.pos), v3(1, 0, 0));
		const v = normalizeOr(cross(u, v3(0, 1, 0)), v3(0, 0, 1));
		const from = add(big.pos, add(scale(u, 0.3), scale(v, 0.25)));
		return { b, big, near: at(9001), from };
	};

	test("the rock ahead of the face wins over a nearer one to the side", () => {
		const { b, big, from } = beside();
		facing(b, big.pos, from);
		expect(b.rig.fineFrame(b.drillFacts())).toMatchObject({
			frameId: big.id,
			label: "ROCK SURFACE FRAME",
		});
	});

	test("with nothing ahead it is the nearest rock's own velocity, without a range", () => {
		const { b, big, near, from } = beside();
		facing(b, add(from, sub(from, big.pos)), from);
		const fine = b.rig.fineFrame(b.drillFacts());
		expect(fine).toMatchObject({
			frameId: near.id,
			label: "ROCK FRAME",
			rangeKm: null,
		});
		expect(fine?.velocityAt(b.state.now)).toEqual(near.vel);
	});
});

describe("deploying", () => {
	test("a rock just past the feed's travel stops the feed short of it", () => {
		const b = bench();
		b.state.armed = true;
		const seat = seatOver(BIG.slot, v3(0, 0, 1), b.state.now, 0);
		b.run.place({
			...seat,
			pos: add(seat.pos, scale(seat.nose, cutter.feedTravelKm / 2)),
		});
		b.rig.stepDrill(60, b.drillFacts());
		expect(b.rig.drill.extension).toBeGreaterThan(0.3);
		expect(b.rig.drill.extension).toBeLessThan(0.7);
	});

	test("a spinning or half-out drill keeps stepping after it is disarmed", () => {
		const spinning = bench();
		spinning.rig.drill.spin = 0.5;
		const { sound } = spinning.rig.stepDrill(0.1, spinning.drillFacts());
		expect(sound.spin).toBeGreaterThan(0);
		const halfOut = bench();
		halfOut.rig.drill.extension = 0.5;
		halfOut.rig.stepDrill(0.6, halfOut.drillFacts());
		expect(halfOut.rig.drill.extension).toBeCloseTo(0.4, 9);
		const arming = bench();
		arming.state.armed = true;
		arming.rig.stepDrill(0.6, arming.drillFacts());
		expect(arming.rig.drill.extension).toBeCloseTo(0.1, 9);
	});
});

describe("struts", () => {
	test("the face alone in reach may anchor, with no foot on the rock", () => {
		const b = deployed(bench());
		overSurface(b, BIG, 0.029);
		b.rig.stepDrill(0, b.drillFacts());
		expect(b.rig.drill.feet.filter((f) => f.onRock)).toHaveLength(0);
		expect(b.rig.drill.contact?.gapKm).toBeGreaterThan(0.02);
		expect(b.rig.drill.anchorWhy).toBe("OK");
	});

	test("a foot sees rock past its reach and does not stand on it, and sees none far off", () => {
		const b = deployed(bench());
		overSurface(b, BIG, 0.029);
		b.rig.stepDrill(0, b.drillFacts());
		const past = b.rig.drill.feet.filter((f) => f.rockM !== null);
		expect(past.length).toBeGreaterThan(0);
		for (const foot of past) {
			expect(foot.rockM).toBeGreaterThan(foot.reachM);
			expect(foot.rockId).toBeNull();
		}
		overSurface(b, BIG, 0.2);
		b.rig.stepDrill(0, b.drillFacts());
		expect(b.rig.drill.feet.map((f) => f.rockM)).toEqual([
			null,
			null,
			null,
			null,
		]);
	});

	const besideSmall = (radiusKm: number, driftKms: number) => {
		const rock = { ...SMALL, slot: 9002, radiusKm };
		const b = deployed(bench([rock]));
		const [{ rocks: only }] = b.drillFacts().site.fields;
		const { pos, vel } = rockPose(plan, only[0], b.state.now);
		b.run.place({
			pos: add(pos, v3(0, 0, radiusKm + 0.02)),
			vel: add(vel, v3(driftKms, 0, 0)),
			nose: v3(1, 0, 0),
			up: v3(0, 1, 0),
		});
		b.rig.stepDrill(0, b.drillFacts());
		return b.rig.drill;
	};

	test("the largest rock the struts grip is gripped, and a larger one is not", () => {
		expect(besideSmall(ANCHOR.gripRadiusKm, 0).grip).toBe(true);
		expect(besideSmall(ANCHOR.gripRadiusKm + 0.001, 0).grip).toBe(false);
	});

	test("feet hold a rock the face does not see, unless the ship slides past it", () => {
		const still = besideSmall(0.04, 0);
		expect(still.contact?.block).toBe("NO ROCK");
		expect(still.holdRockId).toBe(rockTargetId(plan, 9002));
		expect(still.anchorWhy).toBe("OK");
		expect(besideSmall(0.04, 0.2).anchorWhy).toBe("TOO FAST");
	});

	test("the feet's own rock sets the speed limit, not a nearer one racing past", () => {
		const held = { ...SMALL, slot: 9003, radiusKm: 0.061 };
		const { x, y, z, w } = plan.rotation;
		const behind = rotateByQuat({ x: -x, y: -y, z: -z, w }, v3(0, 0, 0.16));
		const racing = {
			...held,
			slot: 9004,
			anchor: add(held.anchor, behind),
			driftPeriodS: 1,
		};
		const b = deployed(bench([held, racing]));
		b.state.now = 0;
		const { pos, vel } = rockPose(plan, held, 0);
		b.run.place({
			pos: add(pos, v3(0.01, 0.06, 0.08)),
			vel,
			nose: v3(0, 0, -1),
			up: v3(0, 1, 0),
		});
		b.rig.stepDrill(0, b.drillFacts());
		const near = b.rig.fineFrame(b.drillFacts());
		expect(near?.frameId).toBe(rockTargetId(plan, racing.slot));
		expect(b.rig.drill.contact?.block).toBe("NO ROCK");
		expect(b.rig.drill.holdRockId).toBe(rockTargetId(plan, held.slot));
		expect(b.rig.drill.anchorWhy).toBe("OK");
	});

	test("with no surface to seat on, the struts hold the ship where it is", () => {
		const point = { ...SMALL, slot: 9005, radiusKm: 0 };
		const b = deployed(bench([point]));
		const { pos, vel } = rockPose(plan, point, b.state.now);
		b.run.place({
			pos: add(pos, v3(0.01, 0.02, 0.1)),
			vel,
			nose: v3(0, 0, -1),
			up: v3(0, 1, 0),
		});
		b.rig.drill.anchorWhy = "OK";
		b.rig.drill.holdRockId = rockTargetId(plan, point.slot);
		b.run.key4();
		expect(b.rig.notice.text).toBe("STRUTS ANCHORED · HOLDING");
		expect(b.rig.line(b.drillFacts(), false).readout).toBe(
			"ANCHORED · PRESS 4 TO RELEASE",
		);
		const pose = b.rig.holdPose(b.drillFacts());
		expect(length(sub(pose?.pos ?? v3(), b.ship.pos))).toBeLessThan(1e-6);
	});

	test("the draw-in ends when its time is up", () => {
		const b = deployed(bench());
		const at = b.state.now;
		const pose = { pos: v3(), nose: v3(0, 0, -1), up: v3(0, 1, 0) };
		b.rig.drill.held = { rockId: "rock", from: pose, to: { ...pose }, at };
		const readout = (now: number) =>
			b.rig.line({ ...b.drillFacts(), now }, false).readout;
		expect(readout(at + ANCHOR.seatS / 2)).toBe("STRUTS DRAWING IN 50%");
		expect(readout(at + ANCHOR.seatS)).toBe("ANCHORED · PRESS 4 TO RELEASE");
	});
});

test("the drill's trigger counts only armed, fully out and held", () => {
	const { rig } = bench();
	rig.drill.extension = 1;
	expect(rig.triggered({ armed: true, triggerHeld: true })).toBe(true);
	expect(rig.triggered({ armed: false, triggerHeld: true })).toBe(false);
	expect(rig.triggered({ armed: true, triggerHeld: false })).toBe(false);
	rig.drill.extension = 0.99;
	expect(rig.triggered({ armed: true, triggerHeld: true })).toBe(false);
});

describe("cutting", () => {
	const inContact = () => {
		const b = deployed(bench());
		overSurface(b, BIG, 0);
		b.state.trigger = true;
		return b;
	};

	test("a drill that has not spun up throws no sparks and makes no cutting sound", () => {
		const b = inContact();
		b.rig.drill.powered = true;
		const { sound } = b.rig.stepDrill(0, b.drillFacts());
		expect(b.rig.drill.contact?.block).toBeNull();
		expect(sound).toEqual({ spin: 0, cut: 0 });
		expect(b.rig.heatSpots.size).toBe(0);
	});

	test("a drill winding down without power does not cut", () => {
		const b = inContact();
		b.rig.drill.spin = 1;
		const { sound } = b.rig.stepDrill(0, b.drillFacts());
		expect(sound).toEqual({ spin: 1, cut: 0 });
		expect(b.rig.heatSpots.size).toBe(0);
	});

	test("a stop shows only while the drill is armed and the trigger is held", () => {
		const stop = (armed: boolean, trigger: boolean) => {
			const b = inContact();
			Object.assign(b.state, { armed, trigger });
			b.rig.stepDrill(0, b.drillFacts());
			return b.rig.drill.stop;
		};
		expect(stop(true, true)).toBe("NO POWER");
		expect(stop(true, false)).toBeNull();
		expect(stop(false, true)).toBeNull();
	});
});

describe("the status line", () => {
	const contact: DrillContact = {
		block: null,
		gapKm: 0.0012,
		alignDeg: 21.4,
		closingKms: 0.0041,
		slideKms: 0.0052,
		mouthDeg: null,
		deposit: "surface",
	};
	const shown = (c: DrillContact | null, spin = 0) => {
		const b = deployed(bench());
		b.rig.drill.contact = c;
		b.rig.drill.spin = spin;
		b.rig.drill.powered = spin > 0;
		return b.rig.line(b.drillFacts(), false);
	};

	test("each block carries the figure to fix it by", () => {
		const text = (block: DrillContact["block"]) =>
			shown({ ...contact, block }).line;
		expect(text("OUT OF REACH")).toBe("DRILL DEPLOYED · OUT OF REACH 1.2 M");
		expect(text("ALIGN")).toBe("DRILL DEPLOYED · ALIGN 21°");
		expect(text("CLOSING")).toBe("DRILL DEPLOYED · CLOSING 4.1 M/S");
		expect(text("SLIDING")).toBe("DRILL DEPLOYED · SLIDING 5.2 M/S");
		expect(text("NO ROCK")).toBe("DRILL DEPLOYED · NO ROCK");
		expect(shown(null).line).toBe("DRILL DEPLOYED · NO ROCK");
	});

	test("the cutting rate follows the spin", () => {
		expect(shown(contact, 0.5).line).toContain("CUTTING 18.75 T/S");
	});

	test("a rock without a deep deposit shows no mouth angle", () => {
		const b = deployed(bench());
		overSurface(b, DRY, 0);
		b.rig.stepDrill(0, b.drillFacts());
		expect(b.rig.drill.contact?.mouthDeg).toBeNull();
		expect(b.rig.line(b.drillFacts(), false).readout).toMatch(
			/^GAP 0\.3 M · \d+° · (GRIP|FEET)/,
		);
	});

	test("fine control without a rock ahead shows no range", () => {
		const b = deployed(bench());
		b.rig.drill.fine = { rangeKm: null, closingKms: 0.001, slideKms: 0.002 };
		expect(b.rig.line(b.drillFacts(), true).readout).toMatch(
			/^FINE · CLOSE 1\.0 · SLIDE 2\.0 M\/S · /,
		);
	});
});
