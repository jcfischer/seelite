import { expect, test } from "bun:test";
import { generateGalaxy, systemAt, clearLayoutCache } from "../src/galaxy";
import { generateContents } from "../src/system";
import { restoreWorld } from "../src/sim";

test("every galaxy keeps all eligible hosts or adds just the highest-tech system, with the system seed breaking ties", () => {
	let empty = 0,
		multiple = 0,
		tied = 0;
	for (const seed of [0, 1, 2, 3, 5, 0x5ee11e, 0xffffffff]) {
		for (let galaxy = 0; galaxy < 8; galaxy++) {
			const { systems } = generateGalaxy(seed, galaxy);
			const natural = systems.filter(
				(s) => s.displayTL >= 14 && s.population >= 55,
			);
			const ranked = [...systems].sort(
				(a, b) =>
					b.displayTL - a.displayTL || a.seed - b.seed || a.index - b.index,
			);
			if (!natural.length) {
				empty++;
				if (ranked[0].displayTL === ranked[1].displayTL) tied++;
			}
			if (natural.length > 1) multiple++;
			expect(systems.filter((s) => s.meridianFallback)).toEqual(
				natural.length ? [] : [ranked[0]],
			);
			const expected = natural.length ? natural : [ranked[0]];
			const actual = systems.filter((s) =>
				generateContents(s).stations.some((p) => p.meridian),
			);
			expect(actual).toEqual(expected);
			clearLayoutCache();
			for (const host of expected) {
				const alone = systemAt(seed, galaxy, host.index);
				expect(alone).toEqual(host);
				expect(
					generateContents(alone)
						.stations.filter((p) => p.meridian)
						.map((p) => p.id),
				).toEqual(["station-meridian-01", "station-meridian-02"]);
			}
		}
	}
	expect(empty).toBeGreaterThan(0);
	expect(multiple).toBeGreaterThan(0);
	expect(tied).toBeGreaterThan(0);
});

test("Dianeres gains only a pair of visitor ports while its old postcard preserves every body", () => {
	const current = restoreWorld(3, 0, 24, 200).system;
	expect(current.record.name).toBe("DIANERES");
	expect(current.record.displayTL).toBe(13);
	expect(current.contents.stations.filter((s) => s.meridian)).toHaveLength(2);
	expect(current.bodies.slice(0, -2)).toEqual(
		restoreWorld(3, 0, 24, 200, 11).system.bodies,
	);
});

test("a lower seed cannot displace a higher-technology fallback", () => {
	const { systems } = generateGalaxy(57, 1);
	const [winner, rival] = [systems[4], systems[202]];
	expect([winner.displayTL, winner.population]).toEqual([13, 54]);
	expect([rival.displayTL, rival.population]).toEqual([12, 52]);
	expect(rival.seed).toBeLessThan(winner.seed);
	expect(systems.filter((s) => s.meridianFallback)).toEqual([winner]);
});
