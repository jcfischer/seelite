import { expect, test } from "bun:test";
import * as THREE from "three";
import { fieldCentre, rockPose } from "../src/asteroid-field";
import { mayMeet, solidReach } from "../src/collision";
import { fieldRockSolids, rockSolid } from "../src/field-collision";
import { FieldDraw } from "../src/field-draw";
import { generateGalaxy } from "../src/galaxy";
import { appearanceOf } from "../src/planet-appearance";
import { buildBodyVisual, surfaceSphere } from "../src/planet-surface";
import { ringFields, ringRocks } from "../src/ring-field";
import { iceFamilies, ringHeightfield } from "../src/ring-ice";
import { ringGeometry, ringSunlight } from "../src/ring-model";
import { radiusAt } from "../src/rock-heightfields";
import { buildRockPieces, envelopeAt } from "../src/rock-pieces";
import type { System } from "../src/sim";
import { generateContents, positionOnOrbit } from "../src/system";
import { length, sub } from "../src/vec3";

const galaxy = generateGalaxy(0x5ee11e, 0);
const record = galaxy.systems[3];
const contents = generateContents(record);
test("the ice patch follows the actual tilted ring, outside the giant and inside the bright core", () => {
	const plan = ringFields(record, contents)[0];
	expect(plan.id).toBe("field-24");
	const host = contents.planets.find((p) => p.id === plan.hostId)!;
	const body = buildBodyVisual(
		appearanceOf({ kind: "planet", id: host.id }, contents)!,
		surfaceSphere("far"),
	);
	const disc = body.group.getObjectByName("decor")!;
	const n = disc.getWorldDirection(new THREE.Vector3());
	const up = new THREE.Vector3(0, 1, 0).applyQuaternion(
		new THREE.Quaternion().copy(plan.rotation),
	);
	expect(Math.abs(n.dot(up))).toBeCloseTo(1, 10);
	for (const time of [0, 12345, host.orbit.periodS / 2]) {
		const offset = sub(
			fieldCentre(plan, time),
			positionOnOrbit(host.orbit, time),
		);
		expect(Math.abs(n.dot(new THREE.Vector3().copy(offset)))).toBeLessThan(
			0.001,
		);
		const lo = body.uniforms.innerR.value,
			hi = body.uniforms.outerR.value;
		const fraction = (length(offset) / host.radiusKm - lo) / (hi - lo);
		expect(fraction).toBeGreaterThan(0.27);
		expect(fraction).toBeLessThan(0.58);
		expect(length(offset) - plan.extentKm!).toBeGreaterThan(host.radiusKm);
	}
});
test("the five rendered ice forms follow their own drill and collision surfaces", () => {
	const fields = new Set();
	for (let k = 0; k < iceFamilies; k++) {
		const field = ringHeightfield({ shapeSeed: k });
		fields.add(field);
		const pieces = buildRockPieces(field);
		let minGap = Infinity,
			maxGap = -Infinity;
		const pos = ringGeometry(k, 0).attributes.position;
		let error = 0;
		for (let i = 0; i < pos.count; i++) {
			const a = new THREE.Vector3().fromBufferAttribute(pos, i);
			const r = a.length();
			a.normalize();
			const gap = envelopeAt(pieces, a) - r;
			minGap = Math.min(minGap, gap);
			maxGap = Math.max(maxGap, gap);
			error = Math.max(error, Math.abs(r - radiusAt(field, [a.x, a.y, a.z])));
		}
		expect(error).toBeLessThan(1e-5);
		expect(minGap).toBeGreaterThanOrEqual(0);
		expect(maxGap).toBeLessThan(0.02);
	}
	expect(fields.size).toBe(5);
}, 20000);

test("live drawing installs ice batches even when the asteroid mesh bank is empty", async () => {
	const plan = ringFields(record, contents)[0],
		rocks = ringRocks(record, plan);
	const draw = new FieldDraw(plan, rocks);
	const ok = await draw.install(
		{ levels: [], material: new THREE.MeshLambertMaterial(), textures: [] },
		"standin",
		async () => {},
		() => true,
		async () => {},
	);
	expect(ok).toBeTrue();
	draw.update({
		gameTime: 100,
		camera: fieldCentre(plan, 100),
		pxPerRadian: 1300,
		quality: "high",
		shadows: true,
	});
	expect(draw.batches.length).toBe(2);
	expect(draw.perLevel[0]).toBeGreaterThan(0);
	expect(draw.perLevel[0]).toBeLessThanOrEqual(5);
	for (const mesh of draw.batches) {
		expect(mesh.material).toBeInstanceOf(THREE.ShaderMaterial);
		expect(mesh.geometry.getAttribute("fault").count).toBeGreaterThan(0);
	}
	draw.dispose();
});
test("the live broad phase finds the ice solid without any authored shape source", () => {
	const plan = ringFields(record, contents)[0],
		rock = ringRocks(record, plan)[0];
	const start = rockPose(plan, rock, 0).pos;
	const clock = { fromTime: 0, toTime: 0 };
	const hit = fieldRockSolids(
		{ record, contents } as System,
		{ start, end: start, reachKm: 0.005 },
		clock,
	);
	const expected = rockSolid(plan, rock, clock);
	expect(hit.owner).toContain(plan.id + ":rock-" + rock.slot);
	expect(hit.motions[0].pieces).toBe(expected.pieces);
});

test("local ice darkens with the ring on the night side and brightens as the star clears the giant", () => {
	const plan = ringFields(record, contents)[0];
	const offset = plan.offsetKm!;
	const direction = new THREE.Vector3().copy(offset).normalize();
	expect(ringSunlight(offset, direction)).toBe(1);
	expect(ringSunlight(offset, direction.negate())).toBe(0);
	const north = new THREE.Vector3(0, 1, 0).applyQuaternion(
		new THREE.Quaternion().copy(plan.rotation),
	);
	expect(ringSunlight(offset, north)).toBe(1);
});
test("the field-local sweep includes each ice body a crossing ship can touch", () => {
	const plan = ringFields(record, contents)[0];
	const rocks = ringRocks(record, plan);
	const system = { record, contents } as System;
	const clock = { fromTime: 20, toTime: 20.1 };
	const a = rockPose(plan, rocks[10], clock.fromTime);
	const b = rockPose(plan, rocks[rocks.length - 10], clock.toTime);
	const hit = fieldRockSolids(
		system,
		{ start: a.pos, end: b.pos, reachKm: 0.01 },
		clock,
	);
	const expected = rocks.filter((r) => {
		const solid = rockSolid(plan, r, clock);
		return mayMeet(
			{ start: a.pos, end: b.pos, reachKm: 0.01 },
			{
				start: solid.start.origin,
				end: solid.end.origin,
				reachKm: solidReach(solid),
			},
		);
	});
	expect(hit.owner).toEqual(expected.map((r) => plan.id + ":rock-" + r.slot));
	expect(hit.owner.length).toBeGreaterThanOrEqual(2);
});

test("the same batches stream far-side ice at metre precision and empty across the gap", async () => {
	const { ringPoint } = await import("../src/ring-field");
	const { resolveRock, rockTargetId } = await import("../src/rock-target");
	const plan = ringFields(record, contents)[0];
	const draw = new FieldDraw(plan, [], record);
	const ok = await draw.install(
		{ levels: [], material: new THREE.MeshLambertMaterial(), textures: [] },
		"standin",
		async () => {},
		() => true,
		async () => {},
	);
	expect(ok).toBeTrue();
	const batches = draw.batches;
	const render = (fraction: number, longitude: number) => {
		const camera = ringPoint(plan, 100, fraction, longitude);
		draw.update({
			gameTime: 100,
			camera,
			pxPerRadian: 1300,
			quality: "high",
			shadows: true,
		});
		return camera;
	};
	const camera = render(0.45, Math.PI);
	const rock = draw.rocks.find(
		(r) => length(sub(rockPose(plan, r, 100).pos, camera)) < 3,
	)!;
	expect(rock).toBeDefined();
	expect(draw.root.visible).toBeTrue();
	expect(draw.root.getObjectByName("ring-horizon")).toBeDefined();
	const idx = draw.rocks.indexOf(rock);
	const matrix = new THREE.Matrix4();
	batches[draw.levels[idx] === 0 ? 0 : 1].getMatrixAt(idx, matrix);
	const relative = new THREE.Vector3()
		.setFromMatrixPosition(matrix)
		.applyMatrix4(draw.root.matrixWorld);
	expect(
		length(sub(relative, sub(rockPose(plan, rock, 100).pos, camera))),
	).toBeLessThan(1e-5);
	const shifted = render(0.45, Math.PI + 30 / length(plan.offsetKm!));
	expect(draw.rocks).not.toContain(rock);
	expect(
		resolveRock([draw], rockTargetId(plan, rock.slot), shifted, 100)?.rock,
	).toEqual(rock);
	render(0.67, Math.PI);
	expect(draw.rocks).toHaveLength(0);
	expect(draw.perLevel).toEqual([0, 0, 0, 0]);
	render(0.45, Math.PI);
	expect(draw.batches[0]).toBe(batches[0]);
	expect(draw.rocks[idx]).toEqual(rock);
	draw.dispose();
});
