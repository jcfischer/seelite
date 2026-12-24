import { expect, spyOn, test } from "bun:test";
import { fieldFingerprintRow, rockLocal } from "../src/asteroid-field";
import { DOMAIN } from "../src/domains";
import * as random from "../src/galaxy";
import * as appearance from "../src/planet-appearance";
import { appearanceOf } from "../src/planet-appearance";
import { ringFields, ringRocks } from "../src/ring-field";
import { fnv1a } from "../src/rng";
import { generateContents } from "../src/system";
import { length } from "../src/vec3";

const galaxy = random.generateGalaxy(0x5ee11e, 0);
const record = galaxy.systems[3];
const contents = generateContents(record);
test("each ringed planet gets one distinct stable ice site", () => {
	let count = 0;
	for (const row of galaxy.systems) {
		const c = generateContents(row);
		const sites = ringFields(row, c);
		const hosts = c.planets.filter(
			(p) => appearanceOf({ kind: "planet", id: p.id }, c)?.hasRings,
		);
		expect(sites.map((p) => p.hostId)).toEqual(hosts.map((p) => p.id));
		expect(
			sites.every(
				(p) => p.slot >= 20 && p.slot < 40 && p.profile === "charted",
			),
		).toBeTrue();
		expect(new Set(sites.map((p) => p.id)).size).toBe(sites.length);
		count += sites.length;
	}
	expect(count).toBeGreaterThan(0);
});
test("the ice wake has stable slots and every chunk stays inside its own cell", () => {
	const plan = ringFields(record, contents)[0];
	const rocks = ringRocks(record, plan);
	expect(rocks).toEqual(ringRocks(record, plan));
	expect(rocks.length).toBeGreaterThan(1000);
	expect(rocks.length).toBeLessThan(3000);
	expect(new Set(rocks.map((r) => r.slot)).size).toBe(rocks.length);
	expect(
		rocks.every(
			(r) => length(r.anchor) + r.radiusKm + r.driftKm < plan.extentKm!,
		),
	).toBeTrue();
	const cells = new Set<string>();
	for (const r of rocks) {
		const { x, z } = rockLocal(r, 0);
		for (const a of [x, z])
			expect(Math.abs(a / 0.55 - Math.round(a / 0.55)) * 0.55).toBeGreaterThan(
				r.radiusKm + r.driftKm,
			);
		cells.add([Math.floor(x / 0.55), Math.floor(z / 0.55)].join());
	}
	expect(cells.size).toBe(rocks.length);
});
test("ALASO III keeps its chart name, location and exact deposit identities", () => {
	const [plan] = ringFields(record, contents);
	expect(plan).toMatchObject({
		id: "field-24",
		slot: 24,
		profile: "charted",
		kind: "ring-ice",
		label: "ALASO III · Ring ice",
		hostId: "planet-4",
		extentKm: 21,
	});
	const rows = ringRocks(record, plan).map((r) =>
		fieldFingerprintRow(record.index, plan, r),
	);
	expect(rows.length).toBe(1562);
	expect(fnv1a(rows.join("\n"))).toBe(1940298646);
});
test("the reserved host range includes its endpoints and rejects malformed or overflowing slots", () => {
	const giant = contents.planets.find((p) => p.id === "planet-4")!;
	const sites = (id: string) =>
		ringFields(record, { ...contents, planets: [{ ...giant, id }] });
	expect(sites("planet-00")[0].slot).toBe(20);
	expect(sites("planet-000019")[0].slot).toBe(39);
	for (const id of ["planet--01", "planet-0020", "planet-01.25", "planet-0X"]) {
		expect(() => sites(id)).toThrow("Invalid ring host " + id);
	}
});
test("rocky planets bypass ring appearance lookup", () => {
	const classify = spyOn(appearance, "appearanceOf");
	try {
		const planets = contents.planets.filter((p) => !p.isGasGiant);
		expect(planets.length).toBeGreaterThan(0);
		expect(ringFields(record, { ...contents, planets })).toEqual([]);
		expect(classify).not.toHaveBeenCalled();
	} finally {
		classify.mockRestore();
	}
});
test("a roll at the local filling fraction leaves the cell empty and the last slot has no successor", () => {
	const [plan] = ringFields(record, contents);
	const original = random.stream;
	let draws = 0;
	const s = spyOn(random, "stream").mockImplementation((seed, domain) => {
		if (domain !== DOMAIN.ASTEROID_ROCKS) return original(seed, domain);
		draws++;
		const x = (-26 + 0.2) * 0.55;
		const roll = 0.56 + 0.42 * Math.sin(x * 2.25 + x * 1.1 + Math.sin(0.8 * x));
		const values = [0, 0, draws === 1 ? roll : 0];
		return () => values.shift() ?? 0.5;
	});
	try {
		const rocks = ringRocks(record, plan);
		expect(draws).toBe(53 * 53);
		expect(rocks[0].slot).toBe(1);
		expect(rocks.at(-1)?.slot).toBe(53 * 53 - 1);
	} finally {
		s.mockRestore();
	}
});
test("an unclassified giant cannot advertise a ring", () => {
	const classify = spyOn(appearance, "appearanceOf").mockReturnValue(undefined);
	try {
		expect(ringFields(record, contents)).toEqual([]);
	} finally {
		classify.mockRestore();
	}
});
