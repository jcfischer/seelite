import { test, expect } from "bun:test";
import { fieldCentre, systemFields } from "../src/asteroid-field";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { add, sub, length, v3 } from "../src/vec3";
import { liveFields, liveRocks, fieldInWindow } from "../src/live-fields";
import {
	canonicalDeposits,
	parseDeposits,
	depositKey,
	emptyDeposits,
} from "../src/deposit-state";
import { makeSystem } from "../src/sim";
import { fieldContactsAt } from "../src/field-contact";
const seed = 0x5ee11e;
const records = generateGalaxy(seed, 0).systems;
test("live plans preserve the legacy fields and save touched slots independently", () => {
	const kinds = new Set<string>();
	const deposits = emptyDeposits();
	for (const record of records) {
		const c = generateContents(record),
			plans = liveFields(record, c);
		expect(new Set(plans.map((p) => p.id)).size).toBe(plans.length);
		expect(plans.filter((p) => p.slot < 2)).toEqual(systemFields(record, c));
		for (const p of plans) {
			if (kinds.has(p.kind) && p.slot !== 87) continue;
			kinds.add(p.kind);
			const rocks = liveRocks(record, p);
			expect(rocks.length).toBeGreaterThan(0);
			deposits.rows[depositKey(record.index, p.id, rocks[0].slot)] = {
				surface: 1,
				at: 20,
			};
		}
	}
	for (const kind of ["ring-ice", "belt-site", "debris-sector"])
		expect(kinds.has(kind)).toBe(true);
	const saved = canonicalDeposits(deposits, seed, 0);
	expect(parseDeposits(saved, seed, 0, 20)).toEqual(deposits);
});

test("Kiln's flanks stream and save without adding survey sites or contacts", () => {
	const r = records[37],
		s = makeSystem(r, 0);
	const plans = liveFields(r, s.contents).filter((p) => p.kind === "belt-site");
	expect(plans.filter((p) => p.profile === "rare")).toHaveLength(12);
	const kiln = plans[0];
	const mounted = plans.filter((p) =>
		fieldInWindow(p, fieldCentre(kiln, 0), 0, false),
	);
	expect(mounted.map((p) => p.id)).toEqual([
		"field-02",
		"field-100",
		"field-101",
	]);
	const contacts = fieldContactsAt(s, 0, []);
	const deposits = emptyDeposits();
	for (const p of mounted.slice(1)) {
		expect(contacts.some((c) => c.id === p.id)).toBe(false);
		const rock = liveRocks(r, p)[0];
		deposits.rows[depositKey(r.index, p.id, rock.slot)] = {
			surface: 1,
			at: 20,
		};
	}
	expect(
		parseDeposits(canonicalDeposits(deposits, seed, 0), seed, 0, 20),
	).toEqual(deposits);
});

test("one safe debris entry leads into a bounded moving window", () => {
	for (const r of records) {
		const s = makeSystem(r, 0);
		const sectors = liveFields(r, s.contents).filter(
			(p) => p.kind === "debris-sector",
		);
		if (!sectors.length) continue;
		expect(sectors).toHaveLength(48);
		const entries = fieldContactsAt(s, 0, []).filter((c) =>
			sectors.some((p) => p.id === c.id),
		);
		expect(entries).toHaveLength(1);
		for (const p of sectors) {
			const centre = fieldCentre(p, 0);
			const active = sectors.filter((q) => fieldInWindow(q, centre, 0, false));
			expect(active).toContain(p);
			expect(active.length).toBeLessThanOrEqual(11);
			for (const rock of liveRocks(r, p)) {
				expect(
					length(sub(centre, entries[0].pos)) -
						Math.abs(rock.anchor.z) -
						rock.radiusKm -
						rock.driftKm,
				).toBeGreaterThan(50);
			}
		}
		return;
	}
	throw Error("No debris in the galaxy");
});

test("ring ice and belt sites mount through 2500 km and release beyond 3000 km", () => {
	const r = records[0];
	const base = systemFields(r, generateContents(r))[0];
	const at = fieldCentre(base, 0);
	for (const kind of ["ring-ice", "belt-site"] as const) {
		const plan = { ...base, kind };
		for (const mounted of [false, true]) {
			const edge = mounted ? 3000 : 2500;
			expect(fieldInWindow(plan, add(at, v3(0, edge)), 0, mounted)).toBe(true);
			expect(fieldInWindow(plan, add(at, v3(0, edge + 1)), 0, mounted)).toBe(
				false,
			);
		}
	}
	expect(fieldInWindow(base, add(at, v3(1e6)), 0, false)).toBe(true);
});

test("the debris window includes its axial and radial bounds and releases with a 12 km buffer", () => {
	const r = records[0];
	const plan = {
		...systemFields(r, generateContents(r))[0],
		kind: "debris-sector" as const,
		extentKm: 32,
	};
	const at = fieldCentre(plan, 0);
	for (const mounted of [false, true]) {
		const z = mounted ? 76 : 64,
			x = mounted ? 84 : 72;
		const inside = (x: number, z: number) =>
			fieldInWindow(plan, add(at, v3(x, 0, z)), 0, mounted);
		expect(inside(x, -z)).toBe(true);
		expect(inside(x + 1, 0)).toBe(false);
		expect(inside(0, -z - 1)).toBe(false);
	}
});

test("specialized fields select the ice generator and lone giant instead of ordinary rubble", () => {
	const seen = new Set<string>();
	for (const r of records) {
		for (const p of liveFields(r, generateContents(r))) {
			if (p.kind === "ring-ice" && !seen.has(p.kind)) {
				const rocks = liveRocks(r, p);
				expect(rocks.length).toBeGreaterThan(1000);
				expect(rocks.every((rock) => rock.driftKm === 0)).toBe(true);
				seen.add(p.kind);
			}
			if (p.kind === "belt-site" && p.slot === 3) {
				expect(liveRocks(r, p)).toHaveLength(1);
				seen.add(p.kind);
			}
		}
		if (seen.size === 2) return;
	}
	throw Error("missing site");
});

test("a ring mounts above the far-side plane before the last horizon layer enters view", async () => {
	const { ringPoint } = await import("../src/ring-field");
	const r = records[3];
	const p = liveFields(r, generateContents(r)).find((q) => q.ring)!;
	for (const mounted of [false, true]) {
		const edge = mounted ? 4000 : 3600;
		const flat = { ...p, rotation: { x: 0, y: 0, z: 0, w: 1 } };
		expect(
			fieldInWindow(flat, add(fieldCentre(flat, 0), v3(0, edge)), 0, mounted),
		).toBeTrue();
		expect(
			fieldInWindow(p, ringPoint(p, 0, 0.45, Math.PI, edge - 0.01), 0, mounted),
		).toBeTrue();
		expect(
			fieldInWindow(p, ringPoint(p, 0, 0.45, Math.PI, edge + 0.01), 0, mounted),
		).toBeFalse();
	}
});

test("only the disrupted source gets the extended 400 km rendering window and its release buffer", () => {
	const r = records[37];
	const [head, next] = liveFields(r, generateContents(r)).filter(
		(p) => p.kind === "debris-sector",
	);
	for (const mounted of [false, true]) {
		const edge = mounted ? 412 : 400;
		const at = add(fieldCentre(head, 0), v3(0, 0, -edge));
		expect(fieldInWindow(head, at, 0, mounted)).toBe(true);
		expect(fieldInWindow(head, add(at, v3(0, 0, -0.001)), 0, mounted)).toBe(
			false,
		);
		expect(fieldInWindow(next, at, 0, mounted)).toBe(false);
		expect(
			fieldInWindow(
				{ ...head, satelliteOrbit: undefined },
				add(
					fieldCentre({ ...head, satelliteOrbit: undefined }, 0),
					v3(0, 0, -edge),
				),
				0,
				mounted,
			),
		).toBe(false);
	}
});
