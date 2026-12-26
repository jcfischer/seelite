import { expect, test } from "bun:test";
import { type Galaxy, generateGalaxy } from "../src/galaxy";
import {
	buildHaulerPlans,
	haulerBoundsCached,
	inboundCandidates,
	TRAFFIC_TANK_LY,
	warmInboundBounds,
} from "../src/inter-system-traffic";
import { generateContents } from "../src/system";
import { AU_KM } from "../src/units";

const contentsOf = (galaxy: Galaxy) => (index: number) =>
	generateContents(galaxy.systems.find((r) => r.index === index)!);

function warm(galaxy: Galaxy, index: number) {
	let steps = 0;
	for (const _ of warmInboundBounds(galaxy, index, contentsOf(galaxy))) steps++;
	return steps;
}

test("warming a destination during the charge leaves its arrival no bounds to compute (#1663)", () => {
	const galaxy = generateGalaxy(91_731, 0);
	const before = haulerBoundsCached(galaxy);
	expect(warm(galaxy, 49)).toBeGreaterThan(1);
	const warmed = haulerBoundsCached(galaxy);
	const destinationAlone = new Map();
	buildHaulerPlans(galaxy, 49, contentsOf(galaxy), destinationAlone);
	expect(warmed - before).toBeGreaterThan(destinationAlone.size);
	buildHaulerPlans(galaxy, 49, contentsOf(galaxy));
	expect(haulerBoundsCached(galaxy)).toBe(warmed);
	inboundCandidates(galaxy, 49, contentsOf(galaxy));
	expect(haulerBoundsCached(galaxy)).toBe(warmed);
});

test("two worlds whose galaxies share a number keep their own bounds, and plans equal plans built cold", () => {
	const ours = generateGalaxy(47, 0);
	const theirs = generateGalaxy(48, 0);
	warm(theirs, 49);
	warm(ours, 49);
	for (const galaxy of [ours, theirs])
		expect(buildHaulerPlans(galaxy, 49, contentsOf(galaxy))).toEqual(
			buildHaulerPlans(galaxy, 49, contentsOf(galaxy), new Map()),
		);
});

test("bounds answer for the contents they were asked about, whichever were asked about first", () => {
	const galaxy = generateGalaxy(47, 0);
	const generated = contentsOf(galaxy);
	const distant = (index: number) => {
		const contents = generated(index);
		for (const station of contents.stations) {
			station.parentId = null;
			station.orbit.radiusKm = 9 * AU_KM;
		}
		return contents;
	};
	for (const contentsFor of [distant, generated, distant])
		expect(buildHaulerPlans(galaxy, 49, contentsFor)).toEqual(
			buildHaulerPlans(galaxy, 49, contentsFor, new Map()),
		);
});

test("the warm-up visits the destination, then each same-galaxy system within a tank, the tank's edge included", () => {
	const real = generateGalaxy(91_731, 0);
	const at = (i: number, x: number, galaxy = real.index) => ({
		...real.systems[i],
		galaxy,
		pos: { x, y: 0, z: 0 },
	});
	const fixture: Galaxy = {
		...real,
		systems: [
			at(0, 0),
			at(1, 1),
			at(2, TRAFFIC_TANK_LY),
			at(3, TRAFFIC_TANK_LY + 0.5),
			at(4, 2, real.index + 1),
		],
	};
	expect(warm(fixture, fixture.systems[0].index)).toBe(3);
});
