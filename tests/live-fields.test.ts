import { test, expect } from "bun:test";
import {
	fieldCentre,
	fieldCentreVelocity,
	fieldFingerprintRow,
	fieldRocks,
	systemFields,
} from "../src/asteroid-field";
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
test("a fixed sector offset moves rocks and pins without changing orbital velocity", () => {
	const record = records[0];
	const base = systemFields(record, generateContents(record))[0];
	const rock = fieldRocks(record, base)[0];
	const plan = { ...base, offsetKm: v3(6, 11, 17) };
	for (const t of [0, 1e6]) {
		expect(fieldCentre(plan, t)).toEqual(
			add(fieldCentre(base, t), plan.offsetKm),
		);
		expect(fieldCentreVelocity(plan, t)).toEqual(fieldCentreVelocity(base, t));
	}
	expect(fieldFingerprintRow(0, base, rock)).not.toEqual(
		fieldFingerprintRow(0, plan, rock),
	);
});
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
