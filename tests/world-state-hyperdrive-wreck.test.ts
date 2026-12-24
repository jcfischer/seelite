import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fnv1a } from "../src/rng";
import { parseWorld } from "../src/world-state";

const wreckNaming = (id: string) => {
	const save = JSON.parse(
		readFileSync(
			new URL("./fixtures/save-v12-galactic-hyperdrive.json", import.meta.url),
			"utf8",
		),
	);
	const { integrity: _, ...world } = save.world;
	const { containers } = world.galaxies[0].deathWreck;
	for (const key of Object.keys(containers)) containers[key].id = id;
	return { ...world, integrity: fnv1a(JSON.stringify(world)) };
};

test("an old wreck may hold the retired hyperdrive or a fitting still sold", () => {
	for (const id of ["Galactic Hyperdrive", "Fuel Scoops"])
		expect(
			parseWorld(wreckNaming(id)).galaxies[0].deathWreck?.containers.map(
				(c) => c.id,
			),
		).toEqual([id, id]);
});

test("a wreck may not hold an escape pod or an unknown fitting", () => {
	for (const id of ["Escape Pod", "Unknown Fitting"])
		expect(() => parseWorld(wreckNaming(id))).toThrow(
			/is not a fitting a death wreck can hold/,
		);
});
