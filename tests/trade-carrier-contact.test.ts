import { afterAll, describe, expect, test } from "bun:test";
import { impactDamage } from "../src/collision";
import { installAuthoredHull } from "../src/ship-mesh";
import { formsInPlay } from "../src/station";
import { add, length, scale, sub, type Vec3, v3 } from "../src/vec3";
import {
	berthOf,
	coast,
	type StagedPort,
	STEP_S,
	stagedPort,
} from "./helpers/staged-yard";

const FORMS = formsInPlay("trade");
const CLOSING_KMS = 0.12;
const RUN_IN_KM = 0.3;
const APPROACHES: readonly Vec3[] = [
	v3(1, 0, 0),
	v3(-1, 0, 0),
	v3(0, 1, 0),
	v3(0, -1, 0),
	v3(0, 0, 1),
	v3(0, 0, -1),
];

afterAll(() => {
	for (const hull of ["dreadnought", "carrier", "interceptor"] as const)
		installAuthoredHull(hull, undefined);
});

const flyAt = (port: StagedPort, target: Vec3, from: Vec3, solid = true) =>
	coast(
		port,
		add(target, scale(from, RUN_IN_KM)),
		scale(from, -CLOSING_KMS),
		RUN_IN_KM / CLOSING_KMS,
		{ solid },
	);

describe("a pilot who flies into the trade carrier staged at a trade station", () => {
	test.each([...FORMS])(
		"form %s: hits its hull from every side, with the station's own damage",
		async (form) => {
			const port = await stagedPort("trade", form);
			const berth = berthOf("trade", form);
			for (const from of APPROACHES) {
				expect(flyAt(port, berth, from, false).impacts).toEqual([]);
				const { impacts, end } = flyAt(port, berth, from);
				expect({ from, met: impacts.map((i) => i.bodyId) }).toEqual({
					from,
					met: [port.id],
				});
				const [{ closingKms, damage }] = impacts;
				expect(closingKms).toBeCloseTo(CLOSING_KMS, 2);
				expect(damage).toBe(impactDamage(closingKms));
				expect(length(sub(end, berth))).toBeGreaterThan(0.03);
			}
		},
	);

	test.each([...FORMS])(
		"form %s: does not pass through it between two ticks",
		async (form) => {
			const port = await stagedPort("trade", form);
			const berth = berthOf("trade", form);
			const out = v3(1, 0, 0);
			const tickKm = 0.3;
			const speed = tickKm / STEP_S;
			for (const phase of [0, 0.25, 0.5, 0.75]) {
				const { impacts, end } = coast(
					port,
					add(berth, scale(out, (4 + phase) * tickKm)),
					scale(out, -speed),
					5 * STEP_S,
				);
				expect({ phase, met: impacts.length }).toEqual({ phase, met: 1 });
				expect(impacts[0].damage).toBe(impactDamage(impacts[0].closingKms));
				expect(impacts[0].closingKms).toBeCloseTo(speed, 1);
				expect(sub(end, berth).x).toBeGreaterThan(0);
			}
		},
	);
});
