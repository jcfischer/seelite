import { expect, test } from "bun:test";
import { type Galaxy, generateGalaxy } from "../src/galaxy";
import {
	buildHaulerPlans,
	haulerBoundsCached,
	inboundCandidates,
	warmInboundBounds,
} from "../src/inter-system-traffic";
import { generateContents } from "../src/system";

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
	expect(warmed).toBeGreaterThan(before);
	buildHaulerPlans(galaxy, 49, contentsOf(galaxy));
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
