import { expect, test } from "bun:test";
import {
	fieldCentre,
	fieldCentreVelocity,
	rotateByQuat,
	FIELD_EXTENT_KM,
} from "../src/asteroid-field";
import { beltFields } from "../src/belt-field";
import {
	beltGantrySolids,
	gantryParts,
	gantryOffset,
} from "../src/belt-gantry";
import { reachKm, sweepShip } from "../src/collision";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { add, sub, v3, length, scale } from "../src/vec3";

test("the ore gantry travels with Kiln and leaves both the mining envelope and the 50 km approach clear", () => {
	const r = generateGalaxy(6218014, 0).systems[37];
	const [kiln, needle] = beltFields(r, generateContents(r));
	const at = (time: number) => fieldCentre(kiln, time);
	expect(beltGantrySolids([kiln], fieldCentre(needle, 1), 1, 4)).toEqual([]);
	const [solid] = beltGantrySolids([kiln], at(1), 1, 4);
	expect(solid.id).toBe("gantry:field-02");
	const m = solid.motion;
	expect(m.primitives).toBe(gantryParts);
	const offset = rotateByQuat(kiln.rotation, v3(-42, 4, -1));
	expect(m.start.origin).toEqual(add(at(1), offset));
	expect(m.end.origin).toEqual(add(at(5), offset));
	expect(m.start.x).toEqual(rotateByQuat(kiln.rotation, v3(1, 0, 0)));
	expect(m.start.y).toEqual(rotateByQuat(kiln.rotation, v3(0, 1, 0)));
	expect(m.start.z).toEqual(rotateByQuat(kiln.rotation, v3(0, 0, 1)));
	expect(m.velStart).toEqual(fieldCentreVelocity(kiln, 1));
	expect(m.velEnd).toEqual(fieldCentreVelocity(kiln, 5));
	expect(length(gantryOffset) - reachKm(m.primitives)).toBeGreaterThan(
		FIELD_EXTENT_KM.rare,
	);
	expect(length(gantryOffset) + reachKm(m.primitives)).toBeLessThan(50);
	expect(beltGantrySolids([kiln], sub(at(1), v3(2500)), 1, 0)).toHaveLength(1);
	expect(beltGantrySolids([kiln], sub(at(1), v3(2501)), 1, 0)).toHaveLength(0);
});

test("the ore wheel has six spokes and two illuminated tracks built from the same hull blocks", () => {
	expect(gantryParts.filter((p) => p.finish === "hazard")).toHaveLength(8);
	expect(gantryParts.filter((p) => p.finish === "lamp")).toHaveLength(50);
	expect(gantryParts).toHaveLength(133);
	expect(gantryParts[7]).toMatchObject({
		centre: v3(0.68),
		half: [0.68, 0.07, 0.08],
		finish: "steel",
	});
	for (let i = 0; i < 24; i++) {
		const a = (i * Math.PI) / 12;
		const section = gantryParts[8 + 5 * i + Math.floor(i / 4)];
		expect(section.finish).toBe(i % 4 ? "cargo" : "hazard");
		expect(section.centre.x).toBeCloseTo(1.4 * Math.cos(a), 8);
		expect(section.centre.z).toBeCloseTo(1.4 * Math.sin(a), 8);
		expect(section.axes[0]).toEqual(v3(Math.cos(a), 0, Math.sin(a)));
		expect(section.axes[2]).toEqual(v3(-Math.sin(a), 0, Math.cos(a)));
	}
});

test("a ship can fly through a gap between spokes but strikes the adjacent lit track", () => {
	const record = generateGalaxy(6218014, 0).systems[37];
	const kiln = beltFields(record, generateContents(record))[0];
	const dt = 0.1;
	const [{ motion }] = beltGantrySolids([kiln], fieldCentre(kiln, 0), 0, dt);
	const pass = (r: number) => {
		const angle = Math.PI / 6;
		const offset = rotateByQuat(
			kiln.rotation,
			v3(r * Math.cos(angle), 0, r * Math.sin(angle)),
		);
		const step = scale(motion.start.y, 0.6);
		const speed = scale(step, -2 / dt);
		return sweepShip(
			{
				primitives: [
					{
						kind: "box",
						centre: v3(),
						half: [0.01, 0.01, 0.01],
						axes: [v3(1), v3(0, 1), v3(0, 0, 1)],
					},
				],
				start: {
					...motion.start,
					origin: add(motion.start.origin, add(offset, step)),
				},
				end: {
					...motion.end,
					origin: add(motion.end.origin, sub(offset, step)),
				},
				velStart: add(motion.velStart, speed),
				velEnd: add(motion.velEnd, speed),
			},
			[motion],
			dt,
		);
	};
	expect(pass(0.85).impacts).toHaveLength(0);
	expect(pass(1.4).impacts.length).toBeGreaterThan(0);
});
