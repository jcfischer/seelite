import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fieldRocks, rockPose, systemFields } from "../../src/asteroid-field";
import type { DepositRow } from "../../src/deposit-state";
import { orthonormalise } from "../../src/docking";
import { rockArchetype } from "../../src/field-lod";
import { generateGalaxy } from "../../src/galaxy";
import { HULL_SPECS } from "../../src/hull";
import { oreCargoName } from "../../src/ore-goods";
import type { FineFrame, MiningRig } from "../../src/mining-rig";
import { ANCHOR, drillFaceKm, seatPose } from "../../src/rock-drill";
import { beamHit, type Fragment } from "../../src/rock-extraction";
import { radiusAt } from "../../src/rock-heightfields";
import { rockContents } from "../../src/rock-survey";
import {
	rockDirectionNow,
	rockLocalVector,
	type RockRef,
	rockTargetId,
} from "../../src/rock-target";
import { generateContents } from "../../src/system";
import { add, normalizeOr, scale, sub, type Vec3, v3 } from "../../src/vec3";
import { rockHeightfields } from "../setup/rock-shapes";

export const record = generateGalaxy(0x5ee11e, 0).systems[173];
export const plan = systemFields(record, generateContents(record))[0];
export const rocks = fieldRocks(record, plan);
export const cutter = HULL_SPECS.miner.cutter!;

export const rockBySlot = (slot: number) => {
	const rock = rocks.find((r) => r.slot === slot);
	if (!rock) throw new Error(`no fixture rock ${slot}`);
	return rock;
};

export const contentsOfSlot = (slot: number) =>
	rockContents(record.seed, plan.slot, plan.profile, rockBySlot(slot));

export function refAt(slot: number, t: number): RockRef {
	const rock = rockBySlot(slot);
	const { pos, vel } = rockPose(plan, rock, t);
	return { id: rockTargetId(plan, slot), plan, rock, pos, vel, distKm: 0 };
}

export function targetAt(slot: number, t: number) {
	const ref = refAt(slot, t);
	const field = rockHeightfields().fields[rockArchetype(ref.rock)];
	return {
		id: ref.id,
		pos: ref.pos,
		vel: ref.vel,
		radiusKm: ref.rock.radiusKm,
		shape: {
			toLocal: (v: Vec3) => rockLocalVector(ref, v, t),
			toWorld: (v: Vec3) => rockDirectionNow(ref, v, t),
			radiusAt: (d: Vec3) => radiusAt(field, [d.x, d.y, d.z]),
		},
	};
}

/** The seat over the surface point that `local` (a direction in the rock's frame) names, backed off by `offKm`. */
export function seatOver(slot: number, local: Vec3, t: number, offKm: number) {
	const ref = refAt(slot, t);
	const out = rockDirectionNow(ref, local, t);
	const hit = beamHit(
		add(ref.pos, scale(out, ref.rock.radiusKm * 2)),
		scale(out, -1),
		[targetAt(slot, t)],
		ref.rock.radiusKm * 3,
	);
	if (!hit) throw new Error("no surface under the seat");
	const seat = seatPose(hit.point, hit.normal, v3(0, 1, 0), cutter);
	return {
		pos: add(seat.pos, scale(hit.normal, offKm)),
		vel: ref.vel,
		nose: seat.nose,
		up: seat.up,
	};
}

export interface RigRun {
	now(): number;
	advance(dt: number): void;
	laser(dt: number, firing: boolean): void;
	drill(dt: number): void;
	key4(): void;
	place(pose: { pos: Vec3; vel: Vec3; nose: Vec3; up: Vec3 }): void;
	set(facts: {
		armed?: boolean;
		trigger?: boolean;
		powered?: boolean;
		flying?: boolean;
		heatLocked?: boolean;
		energy?: number;
		scoop?: boolean;
		cargo?: Record<string, number>;
	}): void;
	setRow(slot: number, row: DepositRow): void;
	fragments(): readonly Fragment[];
	fragmentAt(id: string): { pos: Vec3; vel: Vec3 } | null;
	shipPose(): { pos: Vec3; vel: Vec3; nose: Vec3; up: Vec3 };
	snapshot(): Record<string, unknown>;
	log(): readonly unknown[];
}

function seededRandom() {
	let s = 0x1604;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 0x100000000;
	};
}

const FULL_SKIPS = { [oreCargoName("gold", "standard")]: 3000 };
const DEEP = 21;
const SMALL = 4;
const OTHER = 20;

/** Drives the laser and the drill from first cut to a stowed and redeployed drill, and returns what each phase left behind. */
export function runRigScenario(run: RigRun) {
	const random = Math.random;
	Math.random = seededRandom();
	const phases: Record<string, unknown> = {};
	const frames: unknown[] = [];
	const mark = (name: string) => {
		phases[name] = run.snapshot();
	};
	const tick = (seconds: number, firing = false, dt = 0.05) => {
		const steps = Math.round(seconds / dt);
		for (let i = 0; i < steps; i++) {
			run.advance(dt);
			run.laser(dt, firing);
			run.drill(dt);
			frames.push(run.snapshot());
		}
	};
	const ahead = (slot: number, km: number) => {
		const ref = refAt(slot, run.now());
		const back = v3(0, 0, 1);
		return {
			pos: add(ref.pos, scale(back, ref.rock.radiusKm + km)),
			vel: ref.vel,
			nose: scale(back, -1),
			up: v3(0, 1, 0),
		};
	};
	const onto = (id: string) => {
		const at = run.fragmentAt(id);
		if (!at) throw new Error(`no fragment ${id}`);
		run.place({ ...run.shipPose(), ...at });
	};
	const oreFragment = () => {
		const f = run.fragments().find((f) => f.ore);
		if (!f) throw new Error("no ore fragment to scoop");
		return f.id;
	};
	try {
		run.place(ahead(SMALL, 2));
		tick(0.2);
		mark("idle");
		tick(24, true);
		mark("laser cut");
		run.setRow(SMALL, {
			surface: contentsOfSlot(SMALL).surfaceT - 1,
			at: run.now(),
		});
		tick(12, true);
		mark("laser depleted");
		run.place({ ...ahead(SMALL, 2), nose: v3(0, 1, 0), up: v3(0, 0, 1) });
		tick(0.2, true);
		mark("laser miss");
		run.set({ scoop: false });
		onto(oreFragment());
		tick(0.05);
		mark("no scoop");
		run.set({ scoop: true, energy: 1 });
		onto(oreFragment());
		tick(0.05);
		mark("low bank");
		run.set({ energy: 50, cargo: FULL_SKIPS });
		onto(oreFragment());
		tick(0.05);
		mark("hold full");
		run.set({ cargo: {} });
		onto(oreFragment());
		tick(0.05);
		mark("scooped");
		run.place(ahead(SMALL, 60));
		tick(0.1);
		mark("out of reach");
		run.place(ahead(SMALL, 5));
		run.advance(130);
		tick(0.1);
		mark("expired");

		run.key4();
		mark("key 4 with no rock");
		const mouth = contentsOfSlot(DEEP).deepDir!;
		run.place(seatOver(DEEP, mouth, run.now(), ANCHOR.reachKm * 0.5));
		run.set({ armed: true });
		tick(3);
		mark("deploying");
		tick(3.2);
		mark("deployed");
		run.key4();
		tick(2);
		mark("drawing in");
		tick(2.3);
		mark("anchored");
		run.set({ trigger: true, powered: true });
		tick(3);
		mark("deep cut");
		run.set({ cargo: FULL_SKIPS });
		tick(0.2);
		mark("drill hold full");
		run.set({ cargo: {}, powered: false });
		tick(0.2);
		mark("drill no energy");
		run.set({ heatLocked: true });
		tick(0.2);
		mark("drill heat locked");
		run.set({ heatLocked: false, powered: true });
		run.setRow(DEEP, { deep: contentsOfSlot(DEEP).deepT, at: run.now() });
		tick(0.5);
		mark("deep exhausted");
		run.key4();
		mark("released");
		run.set({ trigger: false, powered: false });
		tick(0.2);

		const side = normalizeOr(
			sub(v3(0, 0, 1), scale(mouth, mouth.z)),
			v3(1, 0, 0),
		);
		run.place(seatOver(DEEP, side, run.now(), 0));
		tick(0.1);
		run.key4();
		run.set({ trigger: true, powered: true });
		tick(6);
		mark("surface cut");
		run.setRow(DEEP, { surface: contentsOfSlot(DEEP).surfaceT, at: run.now() });
		tick(1);
		mark("surface exhausted");
		run.set({ trigger: false, powered: false, flying: false });
		tick(0.1);
		mark("held while docking");
		run.set({ flying: true });
		tick(6.2);

		run.place(seatOver(DEEP, side, run.now(), 0.02));
		tick(0.1);
		mark("out of drill reach");
		const drifting = seatOver(DEEP, side, run.now(), 0);
		run.place({
			...drifting,
			vel: add(drifting.vel, scale(drifting.nose, 0.02)),
		});
		tick(0.05);
		mark("closing");
		const sliding = seatOver(DEEP, side, run.now(), 0);
		run.place({ ...sliding, vel: add(sliding.vel, scale(sliding.up, 0.1)) });
		tick(0.005, false, 0.005);
		mark("shoved sideways");
		run.key4();
		mark("key 4 too fast");

		run.place(
			seatOver(SMALL, contentsOfSlot(SMALL).deepDir!, run.now(), 0.005),
		);
		tick(0.5);
		mark("small rock grip");
		run.key4();
		tick(4.5);
		mark("small rock anchored");
		run.set({ armed: false });
		tick(3);
		mark("stowing");
		tick(4);
		mark("stowed");
		run.place(seatOver(OTHER, v3(0, 0, 1), run.now(), -cutter.feedTravelKm));
		run.set({ armed: true });
		tick(6.5);
		mark("no room ahead");
		run.place(ahead(OTHER, 30));
		tick(6.5);
		mark("no rock");
		const square = seatOver(DEEP, side, run.now(), 0);
		run.place({ ...square, vel: add(square.vel, scale(square.up, 0.005)) });
		tick(0.005, false, 0.005);
		mark("sliding");
		const level = seatOver(DEEP, side, run.now(), 0);
		const tilted = orthonormalise(
			add(level.nose, scale(level.up, 0.5)),
			level.up,
		)!;
		const face = (nose: Vec3, up: Vec3) =>
			drillFaceKm(level.pos, nose, up, cutter, 1);
		run.place({
			...level,
			...tilted,
			pos: add(
				level.pos,
				sub(face(level.nose, level.up), face(tilted.nose, tilted.up)),
			),
		});
		tick(0.005, false, 0.005);
		mark("misaligned");
		return { phases, log: run.log(), frames };
	} finally {
		Math.random = random;
	}
}

const GOLDEN = "tests/fixtures/mining-rig-pin.json";

export function rigSnapshot(
	rig: MiningRig,
	host: {
		ship: { pos: Vec3; vel: Vec3 };
		nose: Vec3;
		up: Vec3;
		now: number;
		leg: { throttle: number; rates: unknown };
		energy: number;
		cargo: Record<string, number>;
		rows: Record<string, DepositRow>;
		sound: number[];
		line: unknown;
		fine: FineFrame | null;
	},
): Record<string, unknown> {
	const { ship, fine, now } = host;
	const rel = (p: Vec3 | null) => p && sub(p, ship.pos);
	const { face, contactPoint, held, ...drill } = rig.drill;
	const beside = refAt(DEEP, now);
	return structuredClone({
		ship: {
			off: sub(ship.pos, beside.pos),
			vel: sub(ship.vel, beside.vel),
		},
		nose: host.nose,
		up: host.up,
		leg: { throttle: host.leg.throttle, rates: host.leg.rates },
		energy: host.energy,
		cargo: host.cargo,
		rows: Object.entries(host.rows),
		sound: host.sound,
		beam: rig.beam,
		sparks: { n: rig.sparks.length, last: rig.sparks.at(-1) },
		heat: [...rig.heatSpots],
		fragments: { n: rig.fragments.length, last: rig.fragments.at(-1) },
		notice: rig.notice,
		log: rig.log,
		drill: {
			...drill,
			face: rel(face),
			contactPoint: rel(contactPoint),
			held,
		},
		line: host.line,
		fine: fine && {
			frameId: fine.frameId,
			label: fine.label,
			rangeKm: fine.rangeKm,
			vel: sub(fine.velocityAt(now), beside.vel),
		},
	});
}

function near(actual: any, golden: any, path: string) {
	if (typeof golden === "number") {
		if (!(Math.abs(actual - golden) <= 1e-5))
			throw new Error(`${path}: ${actual} is not ${golden}`);
	} else if (golden && typeof golden === "object") {
		expect(Object.keys(actual ?? {}), path).toEqual(Object.keys(golden));
		for (const key of Object.keys(golden))
			near(actual[key], golden[key], `${path}.${key}`);
	} else expect(actual, path).toBe(golden);
}

/** Compares a run with the state `Game`'s own steps left in each phase before the rig moved out. */
export function expectRecorded(run: ReturnType<typeof runRigScenario>) {
	const golden: Record<string, string> = JSON.parse(
		readFileSync(GOLDEN, "utf8"),
	);
	const actual: Record<string, unknown> = { ...run.phases, log: run.log };
	expect(Object.keys(actual)).toEqual(Object.keys(golden));
	for (const [phase, state] of Object.entries(golden))
		near(JSON.parse(JSON.stringify(actual[phase])), JSON.parse(state), phase);
}
