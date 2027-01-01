import { describe, expect, test } from "bun:test";
import { GALAXY_RADIUS_LY, generateGalaxy } from "../src/galaxy";
import { equirectEnvironment } from "../src/light-rig";
import { prepareSky, systemSky, takeSky } from "../src/sky-bake";
import { generateContents } from "../src/system";

const galaxy = generateGalaxy(1, 0);
const [a, b] = galaxy.systems;
const skyOf = (record: typeof a, nebula = false) =>
	systemSky(record, generateContents(record).star.color, nebula).sky;

describe("the sky baked during the jump charge (#1663)", () => {
	test("a system's sky parameters depend only on its record", () => {
		expect(skyOf(a)).toEqual(skyOf(a));
		expect(skyOf(a)).not.toEqual(skyOf(b));
	});

	test("the haze grows with the system's distance from the cluster centre", () => {
		const inside = galaxy.systems.filter(
			(s) => Math.hypot(s.pos.x, s.pos.y, s.pos.z) < GALAXY_RADIUS_LY,
		);
		expect(inside.length).toBeGreaterThan(0);
		for (const record of inside.slice(0, 20)) {
			const rLy = Math.hypot(record.pos.x, record.pos.y, record.pos.z);
			const haze = skyOf(record).haze;
			if (!haze) continue;
			expect(haze.strength).toBeCloseTo(rLy / GALAXY_RADIUS_LY, 12);
			expect(haze.strength).toBeLessThan(1);
		}
	});

	test("the arrival takes the image the charge prepared for its system", () => {
		const prepared = prepareSky(skyOf(a));
		expect(takeSky(prepared, skyOf(a))).toBe(prepared.image);
	});

	test("an arrival somewhere else bakes its own sky", () => {
		const prepared = prepareSky(skyOf(a));
		const taken = takeSky(prepared, skyOf(b));
		expect(taken).not.toBe(prepared.image);
		expect(taken.data).toEqual(equirectEnvironment(skyOf(b)).data);
	});

	test("a nebula switch between charge and arrival bakes the sky again", () => {
		const prepared = prepareSky(skyOf(a, false));
		expect(takeSky(prepared, skyOf(a, true))).not.toBe(prepared.image);
	});

	test("with nothing prepared the arrival bakes the sky itself", () => {
		expect(takeSky(null, skyOf(a)).data).toEqual(
			equirectEnvironment(skyOf(a)).data,
		);
	});
});
