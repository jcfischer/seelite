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

test("the lattice extends across the planet without aliasing the original cells", async () => {
	const {
		ringPoint,
		RingStream,
		ringRockAt,
		ringSweep,
		ringDistance,
		ringCapacity,
	} = await import("../src/ring-field");
	const { fieldCameraLocal } = await import("../src/field-lod");
	const { add, v3 } = await import("../src/vec3");
	const plan = ringFields(record, contents)[0];
	const p = ringPoint(plan, 0, 0.45, Math.PI);
	const a = fieldCameraLocal(plan, 0, p);
	expect(a.x).toBeCloseTo(104528.47004646761, 5);
	expect(a.z).toBeCloseTo(-22292.52967832009, 5);
	expect(ringDistance(plan, p, 0)).toBeCloseTo(0, 6);
	expect(ringDistance(plan, ringPoint(plan, 0, -0.1, 1, 4), 0)).toBeCloseTo(
		Math.hypot(4, 0.095 * plan.ring!.radiusKm),
		5,
	);
	expect(ringDistance(plan, ringPoint(plan, 0, 1.1, 2, 8), 0)).toBeCloseTo(
		Math.hypot(8, 0.095 * plan.ring!.radiusKm),
		5,
	);
	expect(ringCapacity).toBe(4900);
	const s = new RingStream(record, plan);
	const far = s.at(a);
	expect(s.at(a)).toBe(far);
	expect(far.length).toBe(2747);
	expect(far[0].slot).toBe(2597525089408);
	expect(far.at(-1)!.slot).toBe(2597669792963);
	expect(ringRockAt(record, plan, far[0].slot)).toEqual(far[0]);
	expect(ringRockAt(record, plan, 5)).toEqual(ringRocks(record, plan)[0]);
	for (const slot of [
		-1,
		0.5,
		2809,
		2 ** 42 + 2809,
		2809 + (2 ** 20 - 26) * 2 ** 21 + 2 ** 20 - 21,
		Number.MAX_SAFE_INTEGER,
	])
		expect(ringRockAt(record, plan, slot)).toBeUndefined();
	const middle = far[1300];
	expect(s.at(add(a, v3(6))).find((r) => r.slot === middle.slot)).toBe(middle);
	expect(
		s.at(fieldCameraLocal(plan, 0, ringPoint(plan, 0, 0.67))),
	).toHaveLength(0);
	const sweep = (from: typeof a, to: typeof a) =>
		ringSweep(record, plan, from, to, 0.04)
			.map((r) => r.slot)
			.sort();
	const b = add(a, v3(4, 1, 3));
	expect(sweep(a, b)).toEqual([
		2597590101157, 2597592198308, 2597592198309, 2597594295461, 2597594295463,
		2597596392614, 2597598489766, 2597598489767,
	]);
	expect(sweep(b, a)).toEqual(sweep(a, b));
	expect(sweep(a, a)).toEqual([2597590101157, 2597592198308, 2597592198309]);
	expect(sweep(add(a, v3(0, 1)), add(a, v3(0, 2)))).toEqual([]);
	expect(sweep(add(a, v3(0, -1)), add(a, v3(0, -2)))).toEqual([]);
});

test("crossing the old square along either axis preserves the other coordinate and the annular fill", async () => {
	const { RingStream, ringPoint } = await import("../src/ring-field");
	const { fieldCameraLocal } = await import("../src/field-lod");
	const { v3 } = await import("../src/vec3");
	const plan = ringFields(record, contents)[0];
	const stream = new RingStream(record, plan);
	expect(length(plan.arrivalOffsetKm!)).toBeCloseTo(55, 8);
	const sample = fieldCameraLocal(plan, 0, ringPoint(plan, 0, 0.23, 1.2, 5));
	expect(sample.x).toBeCloseTo(26385.436307001357, 5);
	expect(sample.y).toBeCloseTo(5, 5);
	expect(sample.z).toBeCloseTo(-50566.90487025413, 5);
	const pin = (p: typeof sample) =>
		fnv1a(
			stream
				.at(p)
				.map((r) => r.slot)
				.join(),
		);
	expect(pin(v3())).toBe(3452761929);
	expect(pin(v3(60))).toBe(3621442646);
	expect(pin(v3(0, 0, 60))).toBe(1390694220);
	expect(pin(sample)).toBe(630737225);
});

test("touching the slab includes both faces, and beyond either rim never rolls rock shapes", async () => {
	const { ringSweep } = await import("../src/ring-field");
	const { v3 } = await import("../src/vec3");
	const plan = ringFields(record, contents)[0];
	const pad = 0.04 + 0.11,
		slab = 0.31 + pad;
	for (const sign of [-1, 1]) {
		const p = v3(0, sign * slab);
		expect(ringSweep(record, plan, p, p, 0.04).map((r) => r.slot)).toEqual([
			1351, 1404,
		]);
		const q = v3(0, sign * (slab + 1e-6));
		expect(ringSweep(record, plan, q, q, 0.04)).toHaveLength(0);
	}
	const tiny = { ...plan, ring: { ...plan.ring!, radial: v3(), radiusKm: 10 } };
	const stream = spyOn(random, "stream");
	try {
		const count = (x: number) => {
			const p = v3(x);
			stream.mockClear();
			ringSweep(record, tiny, p, p, 0.04);
			return stream.mock.calls.length;
		};
		expect(count(13.5 - pad - 0.001)).toBe(0);
		expect(count(13.5 - pad)).toBeGreaterThan(0);
		expect(count(23 + pad)).toBeGreaterThan(0);
		expect(count(23 + pad + 0.001)).toBe(0);
	} finally {
		stream.mockRestore();
	}
});

test("invalid and aliased deposit keys stop before terrain generation", async () => {
	const { ringRockAt } = await import("../src/ring-field");
	const plan = ringFields(record, contents)[0];
	const stream = spyOn(random, "stream");
	try {
		for (const slot of [
			-1,
			0.5,
			NaN,
			Infinity,
			2 ** 42 + 2809,
			2809 + (2 ** 20 - 26) * 2 ** 21 + 2 ** 20 - 21,
		]) {
			expect(ringRockAt(record, plan, slot)).toBeUndefined();
		}
		expect(stream).not.toHaveBeenCalled();
		for (const slot of [0, 2808, 2809, 2 ** 42 + 2808]) {
			stream.mockClear();
			ringRockAt(record, plan, slot);
			expect(stream).toHaveBeenCalled();
		}
	} finally {
		stream.mockRestore();
	}
});

test("oblique sweeps enter from below or above and clip both ends to the ice slab", async () => {
	const { ringSweep } = await import("../src/ring-field");
	const { v3 } = await import("../src/vec3");
	const plan = ringFields(record, contents)[0];
	const a = v3(-7, -2, -1),
		b = v3(5, 1, 3);
	const candidates = [
		1299, 1300, 1352, 1353, 1354, 1405, 1406, 1407, 1566, 1567, 1673,
	];
	for (const [start, end] of [
		[a, b],
		[b, a],
	]) {
		expect(
			ringSweep(record, plan, start, end, 0.04)
				.map((r) => r.slot)
				.sort(),
		).toEqual(candidates);
	}
	const small = {
		...plan,
		ring: { ...plan.ring!, radial: v3(), radiusKm: 10 },
	};
	for (const x of [9, 25]) {
		expect(ringSweep(record, small, v3(x), v3(x), 0.04)).toHaveLength(0);
		expect(
			ringSweep(record, small, v3(x), v3(18), 0.04).length,
		).toBeGreaterThan(0);
	}
});

test("ring fades finish inside the retained grid and the horizon follows the physical wake", async () => {
	const {
		RING_FADE_START_KM,
		RING_FADE_END_KM,
		RING_CELL_KM,
		RING_WAKE,
		RING_TILE_CELLS,
	} = await import("../src/ring-field");
	expect(RING_WAKE).toEqual([2.25, 1.1, 0.8]);
	expect(RING_FADE_START_KM).toBe(12);
	expect(RING_FADE_END_KM).toBe(16);
	expect(RING_FADE_END_KM * 1.025).toBeLessThan(
		3 * RING_TILE_CELLS * RING_CELL_KM,
	);
});
