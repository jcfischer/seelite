import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as T from "three";
import { OBB } from "three/addons/math/OBB.js";
import { IDENTITY_AXES, sweepShip } from "../src/collision";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { SHIPPED_SHIPYARD_FILES } from "../scripts/lib/shipped-shipyards";
import { TriangleGrid } from "../scripts/lib/shipyard-proxies";
import {
	applyShipyardLightmap,
	createShipyardBuilder,
	shipyardFrame,
} from "../src/shipyard-flight";
import {
	proxyContains,
	resolverPrimitive,
	shipyardProxyBoxes,
	stationProxy,
} from "../src/station-proxy";
import { STATION_GEOMETRY } from "../src/station";
import { corridorRadiusKm } from "../src/station-interior";
import { YARD_STRUCTURE_TILE_M } from "../src/yard-structure";
import {
	yardMemberPose,
	yardStructureMembers,
	yardStructurePoint,
	type YardStructureForm,
} from "../src/yard-structure-members";
import { MAX_DT } from "../src/units";
import { add, scale, v3 } from "../src/vec3";

const vector = (v: { x: number; y: number; z: number }) =>
	new T.Vector3(v.x, v.y, v.z);
const forms = ["b", "c"] as const;

for (const form of forms) {
	test(`${form}: member coordinates, widths and finishes retain the approved 88eb0b37 study`, () => {
		const approved = {
			b: "796630872a162524591c91e92f1f00d6b9b1e91d1cdb89d84b04d9b5b217c8b2",
			c: "7d3beea57c0b4e96e9dc25b4e7a7018ed91ad438eff3b3ac803d2e148d05a298",
		};
		expect(
			createHash("sha256")
				.update(JSON.stringify(yardStructureMembers(form)))
				.digest("hex"),
		).toBe(approved[form]);
	});

	test(`${form}: a 200 m sweep hits every new member without changing collision tolerances`, () => {
		const boxes = shipyardProxyBoxes(form).yard.slice(
			-yardStructureMembers(form).length,
		);
		const origin = { origin: v3(), ...IDENTITY_AXES };
		for (const box of boxes) {
			const centre = v3(box.cx, box.cy, box.cz);
			const axis = box.axes![0];
			const velocity = scale(axis, 0.2 / MAX_DT);
			const swept = sweepShip(
				{
					start: { origin: add(centre, scale(axis, -0.1)), ...IDENTITY_AXES },
					end: { origin: add(centre, scale(axis, 0.1)), ...IDENTITY_AXES },
					velStart: velocity,
					velEnd: velocity,
					primitives: [
						{
							kind: "box",
							centre: v3(),
							axes: [IDENTITY_AXES.x, IDENTITY_AXES.y, IDENTITY_AXES.z],
							half: [0.001, 0.001, 0.001],
						},
					],
				},
				[
					{
						start: origin,
						end: origin,
						velStart: v3(),
						velEnd: v3(),
						primitives: [resolverPrimitive(box)],
					},
				],
				MAX_DT,
			);
			expect(swept.impacts).toHaveLength(1);
			expect(swept.impacts[0].timeS).toBeGreaterThan(0);
			expect(swept.impacts[0].timeS).toBeLessThan(MAX_DT);
			expect(swept.ghosts).toHaveLength(0);
		}
	});

	test(`${form}: approved members attach to the shipped yard without floating components`, async () => {
		const scene = await decodeShippedGlb(SHIPPED_SHIPYARD_FILES[form]);
		scene.updateMatrixWorld(true);
		const triangles: [T.Vector3, T.Vector3, T.Vector3][] = [];
		const capsule = scene.getObjectByName("life-capsule")!;
		scene.traverse((o) => {
			if (!(o instanceof T.Mesh)) return;
			for (let parent: T.Object3D | null = o; parent; parent = parent.parent)
				if (parent === capsule) return;
			const p = o.geometry.getAttribute("position"),
				index = o.geometry.index!;
			for (let i = 0; i < index.count; i += 3)
				triangles.push(
					[0, 1, 2].map((k) =>
						new T.Vector3()
							.fromBufferAttribute(p, index.getX(i + k))
							.applyMatrix4(o.matrixWorld),
					) as [T.Vector3, T.Vector3, T.Vector3],
				);
		});
		const grid = new TriangleGrid(triangles);
		const members = yardStructureMembers(form);
		expect(members.length).toBe(form === "b" ? 408 : 370);
		const boxes = members.map((p) => {
			const pose = yardMemberPose(p);
			return new OBB(
				vector(pose.centre),
				new T.Vector3(p.width / 2, pose.length / 2, p.width / 2),
				new T.Matrix3().setFromMatrix4(
					new T.Matrix4().makeRotationFromQuaternion(
						new T.Quaternion(...pose.rotation),
					),
				),
			);
		});
		const supported = new Set<number>();
		members.forEach((p, i) => {
			if ([p.from, p.to].some((end) => grid.within(vector(end), p.width / 2)))
				supported.add(i);
		});
		expect(supported.size).toBeGreaterThan(0);
		let previous = -1;
		while (previous !== supported.size) {
			previous = supported.size;
			for (let i = 0; i < boxes.length; i++) {
				if (supported.has(i)) continue;
				if ([...supported].some((j) => boxes[i].intersectsOBB(boxes[j], 1e-9)))
					supported.add(i);
			}
		}
		expect(members.filter((_, i) => !supported.has(i))).toEqual([]);
	});

	test(`${form}: production frame, material scale, work maps and planet lighting survive the static integration`, async () => {
		const scene = await decodeShippedGlb(SHIPPED_SHIPYARD_FILES[form]);
		const frame = shipyardFrame(scene).yardToStation;
		const map = new T.Texture();
		applyShipyardLightmap(scene, map);
		const old = new Map<T.MeshStandardMaterial, T.Texture | null>();
		scene.traverse((o) => {
			if (o instanceof T.Mesh)
				for (const m of [o.material].flat())
					if (m instanceof T.MeshStandardMaterial) old.set(m, m.lightMap);
		});
		const build = createShipyardBuilder(form, scene);
		const yard = build(7, 0);
		const second = createShipyardBuilder(form, scene)(8, 0);
		try {
			for (const name of [
				"staticpressurized-access-lining",
				"staticpressurized-access-rim",
				"staticpressurized-access-shell",
			]) {
				const original = scene.getObjectByName(name) as T.Mesh;
				const installed = yard.root.getObjectByName(name) as T.Mesh;
				expect(original).toBeDefined();
				expect(installed.geometry).toBe(original.geometry);
			}
			const group = yard.root.getObjectByName("yard-structure")!;
			expect(group.children).toHaveLength(4);
			expect(scene.getObjectsByProperty("name", "yard-structure")).toHaveLength(
				1,
			);
			expect(yard.spinner.getObjectByName("yard-structure")).toBeUndefined();
			expect(yard.planetshine).toBeDefined();
			for (const [material, lightMap] of old)
				expect(material.lightMap).toBe(lightMap);
			expect([...old.values()].filter((m) => m === map).length).toBeGreaterThan(
				0,
			);
			for (const p of yardStructureMembers(form))
				for (const end of [p.from, p.to])
					expect(
						vector(yardStructurePoint(form, end)).distanceTo(
							vector(end).applyMatrix4(frame),
						),
					).toBeLessThan(0.001);
			let triangles = 0,
				stretch = 0;
			for (const child of group.children) {
				const mesh = child as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
				expect(mesh.material.lightMap).toBeNull();
				if (mesh.material.map) {
					expect(mesh.material.map.wrapS).toBe(T.RepeatWrapping);
					expect(mesh.material.map.wrapT).toBe(T.RepeatWrapping);
				}
				if (mesh.material.name !== "service-ochre")
					expect(mesh.material.customProgramCacheKey()).toContain(
						"station-planetshine",
					);
				const g = mesh.geometry,
					p = g.getAttribute("position"),
					uv = g.getAttribute("uv"),
					idx = g.index!;
				triangles += idx.count / 3;
				for (let i = 0; i < idx.count; i++) {
					const a = idx.getX(i),
						b = idx.getX(i % 3 === 2 ? i - 2 : i + 1);
					const metres = new T.Vector3()
						.fromBufferAttribute(p, a)
						.distanceTo(new T.Vector3().fromBufferAttribute(p, b));
					const tiles = Math.hypot(
						uv.getX(a) - uv.getX(b),
						uv.getY(a) - uv.getY(b),
					);
					stretch = Math.max(
						stretch,
						Math.abs(metres - tiles * YARD_STRUCTURE_TILE_M),
					);
				}
			}
			expect(triangles).toBe(form === "b" ? 4896 : 4440);
			expect(stretch).toBeLessThan(0.001);
		} finally {
			yard.dispose();
			expect(second.root.getObjectByName("yard-structure")).toBeDefined();
			second.dispose();
		}
	});

	test(`${form}: every rendered member surface has an exact static proxy and leaves the swept docking approach clear`, async () => {
		const scene = await decodeShippedGlb(SHIPPED_SHIPYARD_FILES[form]);
		const yard = createShipyardBuilder(form, scene)(7, 0);
		yard.root.updateMatrixWorld(true);
		const rootInverse = yard.root.matrixWorld.clone().invert();
		const boxes = shipyardProxyBoxes(form).yard.slice(
			-yardStructureMembers(form).length,
		);
		let offset = 0;
		const radius = corridorRadiusKm(STATION_GEOMETRY.shipyard.aperture);
		try {
			const group = yard.root.getObjectByName("yard-structure")!;
			for (const child of group.children) {
				const g = (child as T.Mesh).geometry;
				const p = g.getAttribute("position");
				const finish = (
					child as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
				).material.name;
				const members = yardStructureMembers(form).filter(
					(m) => m.finish === finish,
				);
				for (let j = 0; j < members.length; j++) {
					const index = yardStructureMembers(form).findIndex(
						(m) => JSON.stringify(m) === JSON.stringify(members[j]),
					);
					const box = boxes[index];
					const points: T.Vector3[] = [];
					for (let k = 0; k < 24; k++) {
						const v = new T.Vector3()
							.fromBufferAttribute(p, j * 24 + k)
							.applyMatrix4(child.matrixWorld)
							.applyMatrix4(rootInverse)
							.multiplyScalar(STATION_GEOMETRY.shipyard.coreRadiusKm);
						points.push(v);
						expect(proxyContains([box], v.x, v.y, v.z, 0.000001)).toBe(true);
					}
					for (const [axis, half] of box.axes!.map(
						(a, i) => [vector(a), [box.hx, box.hy, box.hz][i]] as const,
					)) {
						const projected = points.map((p) =>
							p
								.clone()
								.sub(new T.Vector3(box.cx, box.cy, box.cz))
								.dot(axis),
						);
						expect(Math.abs(Math.min(...projected) + half)).toBeLessThan(
							0.000001,
						);
						expect(Math.abs(Math.max(...projected) - half)).toBeLessThan(
							0.000001,
						);
					}
					const extent = (axis: "x" | "y") =>
						box.axes!.reduce(
							(sum, a, i) =>
								sum + Math.abs(a[axis]) * [box.hx, box.hy, box.hz][i],
							0,
						);
					expect(
						Math.hypot(
							Math.max(0, Math.abs(box.cx) - extent("x")),
							Math.max(0, Math.abs(box.cy) - extent("y")),
						),
					).toBeGreaterThan(radius);
					offset++;
				}
			}
			expect(offset).toBe(boxes.length);
		} finally {
			yard.dispose();
		}
	});
}

function free(form: YardStructureForm, point: T.Vector3, radius: number) {
	const p = vector(yardStructurePoint(form, point)).multiplyScalar(0.001);
	return !proxyContains(
		stationProxy("shipyard", form, 0, 0)!.static,
		p.x,
		p.y,
		p.z,
		radius / 1000,
	);
}

test("Foundry roof bays and Slipway's interrupted arc keep usable gaps", () => {
	for (const z of [160, -121])
		for (const x of [-400, -240, 0, 240, 400])
			expect(free("b", new T.Vector3(x, 390, z), 16)).toBe(true);
	for (const side of [-1, 1])
		for (const z of [302, 18, -260]) {
			expect(free("b", new T.Vector3(side * 240, 470, z), 16)).toBe(true);
			expect(free("b", new T.Vector3(side * 240, 359, z), 0)).toBe(false);
		}
	for (const a of [157, 180, 203]) {
		const radians = (a * Math.PI) / 180;
		expect(
			free(
				"c",
				new T.Vector3(732 * Math.sin(radians), -90, 732 * Math.cos(radians)),
				16,
			),
		).toBe(true);
	}
	for (const a of [42, 88, 272, 318]) {
		const radians = (a * Math.PI) / 180;
		expect(
			free(
				"c",
				new T.Vector3(732 * Math.sin(radians), -68, 732 * Math.cos(radians)),
				0,
			),
		).toBe(false);
	}
});
