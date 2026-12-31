import { HULL_SPECS } from "../src/hull";
import { createHash } from "node:crypto";
import * as T from "three";
import { OBB } from "three/addons/math/OBB.js";
import { IDENTITY_AXES, sweepShip, shipPose, hullBox } from "../src/collision";
import { TriangleGrid } from "../scripts/lib/shipyard-proxies";
import {
	proxyContains,
	resolverPrimitive,
	refineryProxyBoxes,
	stationProxy,
	type ProxyPrimitive,
} from "../src/station-proxy";
import { MAX_DT } from "../src/units";
import { add, scale, v3, sub, normalizeOr } from "../src/vec3";
import {
	type RefineryMember,
	refineryMemberPose,
} from "../src/refinery-structure-members";
import { STATION_GEOMETRY } from "../src/station";
import { corridorRadiusKm, stationInterior } from "../src/station-interior";
import { REFINERY_STRUCTURE_TILE_M } from "../src/refinery-structure";

import { expect, test } from "bun:test";
import { refineryStructureMembers } from "../src/refinery-structure-members";
import { createRefineryBuilder } from "../src/refinery-flight";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { SHIPPED_REFINERY_FILES } from "../scripts/lib/shipped-refineries";

const vector = (v: { x: number; y: number; z: number }) =>
	new T.Vector3(v.x, v.y, v.z);

function memberVertexCount(member: RefineryMember) {
	return member.pipe
		? new T.CylinderGeometry(1, 1, 1, 12).getAttribute("position").count
		: 24;
}

for (const form of ["a", "b", "c", "d"] as const) {
	test(
		form +
			": coordinates widths finishes and shapes retain the independently checked study",
		() => {
			const approved = {
				a: "6ca7a298774fae1a5286ac7c3b6b3e289cc79bd576b124e7e504dcb86590a5fa",
				b: "d30dc116352a7f3c5714a05dc3e1303e063e2d0e537f7e3a3bbe63b57de4b179",
				c: "4c31d7c13964a172fea3857e29e0ce25788867707db3ed03ec5a13a798b5d6b9",
				d: "2bbb5be12eacafc8cc130f8438dd87983739ff1ef2c8cf4941ee3d56db1e68c5",
			};
			expect(
				createHash("sha256")
					.update(
						JSON.stringify(refineryStructureMembers(form), (_, v) =>
							typeof v === "number" ? Math.round(v * 1e6) : v,
						),
					)
					.digest("hex"),
			).toBe(approved[form]);
		},
	);
	test(`${form}: approved members attach to the shipped refinery without floating components`, async () => {
		const scene = await decodeShippedGlb(SHIPPED_REFINERY_FILES[form]);
		scene.updateMatrixWorld(true);
		const triangles: [T.Vector3, T.Vector3, T.Vector3][] = [];

		scene.traverse((o) => {
			if (!(o instanceof T.Mesh)) return;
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
		const members = refineryStructureMembers(form);
		expect(members.length).toBe({ a: 141, b: 700, c: 194, d: 111 }[form]);
		const boxes = members.map((p) => {
			const pose = refineryMemberPose(p);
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

	test(`${form}: a 200 m sweep hits every new member without changing collision tolerances`, () => {
		const boxes = refineryProxyBoxes(form).plant.slice(
			-refineryStructureMembers(form).length,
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

	test(`${form}: every rendered member surface has an matching station proxy and leaves the swept docking approach clear`, async () => {
		const scene = await decodeShippedGlb(SHIPPED_REFINERY_FILES[form]);
		const yard = createRefineryBuilder(form, scene)(7, 0);
		yard.root.updateMatrixWorld(true);
		const rootInverse = yard.root.matrixWorld.clone().invert();
		const boxes = refineryProxyBoxes(form).plant.slice(
			-refineryStructureMembers(form).length,
		);
		const paired = refineryStructureMembers(form).map((member, i) => ({
			member,
			box: boxes[i],
		}));
		let checkedMembers = 0;
		const radius = corridorRadiusKm(STATION_GEOMETRY.refinery.aperture);
		const pad = stationInterior(
			"refinery",
			STATION_GEOMETRY.refinery.aperturePlaneKm,
		);
		expect(pad.endAxialKm).toBe(pad.mouthAxialKm);
		try {
			const group = yard.root.getObjectByName("refinery-structure")!;
			for (const child of group.children) {
				const g = (child as T.Mesh).geometry;
				const p = g.getAttribute("position");
				const finish = child.name;
				const members = paired.filter(({ member }) => member.finish === finish);
				let cursor = 0;
				for (let j = 0; j < members.length; j++) {
					const { box, member } = members[j];
					const vertexCount = memberVertexCount(member);
					const points: T.Vector3[] = [];
					for (let k = 0; k < vertexCount; k++) {
						const v = new T.Vector3()
							.fromBufferAttribute(p, cursor + k)
							.applyMatrix4(child.matrixWorld)
							.applyMatrix4(rootInverse)
							.multiplyScalar(STATION_GEOMETRY.refinery.coreRadiusKm);
						points.push(v);
						expect(proxyContains([box], v.x, v.y, v.z, 0.000001)).toBe(true);
					}
					cursor += vertexCount;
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
					const extent = (axis: "x" | "y" | "z") =>
						box.axes!.reduce(
							(sum, a, i) =>
								sum + Math.abs(a[axis]) * [box.hx, box.hy, box.hz][i],
							0,
						);
					if (
						box.cz + extent("z") >=
						Math.min(pad.mouthAxialKm, pad.endAxialKm)
					)
						expect(
							Math.hypot(
								Math.max(0, Math.abs(box.cx) - extent("x")),
								Math.max(0, Math.abs(box.cy) - extent("y")),
							),
						).toBeGreaterThan(radius);
					checkedMembers++;
				}
			}
			expect(checkedMembers).toBe(boxes.length);
		} finally {
			yard.dispose();
		}
	});
	test(
		form +
			": original rock, materials and fixtures remain intact; new UVs use metres",
		async () => {
			const scene = await decodeShippedGlb(SHIPPED_REFINERY_FILES[form]);
			const original = new Map<
				T.Mesh,
				{ geometry: T.BufferGeometry; material: T.Material | T.Material[] }
			>();
			scene.traverse((o) => {
				if (o instanceof T.Mesh)
					original.set(o, { geometry: o.geometry, material: o.material });
			});
			const refinery = createRefineryBuilder(form, scene)(7, 0);
			try {
				for (const [mesh, before] of original) {
					expect(mesh.geometry).toBe(before.geometry);
					expect(mesh.material).toBe(before.material);
				}
				const structure = refinery.root.getObjectByName("refinery-structure")!;
				let triangles = 0,
					stretch = 0;
				for (const child of structure.children) {
					const mesh = child as T.Mesh<
						T.BufferGeometry,
						T.MeshStandardMaterial
					>;
					expect(mesh.material.lightMap).toBeNull();
					expect(mesh.material.customProgramCacheKey()).not.toContain(
						"station-planetshine",
					);
					if (mesh.material.map) {
						expect(mesh.material.map.repeat.toArray()).toEqual([1, 1]);
						expect(mesh.material.map.offset.toArray()).toEqual([0, 0]);
						expect(mesh.material.map.wrapS).toBe(T.RepeatWrapping);
						expect(mesh.material.map.wrapT).toBe(T.RepeatWrapping);
					}
					const g = mesh.geometry,
						p = g.getAttribute("position"),
						uv = g.getAttribute("uv"),
						idx = g.index!;
					triangles += idx.count / 3;
					const squareVertex = new Set<number>();
					let cursor = 0;
					for (const member of refineryStructureMembers(form).filter(
						(m) => m.finish === child.name,
					)) {
						const count = memberVertexCount(member);
						if (member.pipe) {
							const sideVertices = 26;
							const circumference =
								(member.width * Math.PI) / REFINERY_STRUCTURE_TILE_M;
							expect(
								Math.abs(uv.getX(cursor + 12) - uv.getX(cursor)),
							).toBeCloseTo(circumference, 6);
							expect(
								Math.abs(uv.getY(cursor + 13) - uv.getY(cursor)),
							).toBeCloseTo(
								refineryMemberPose(member).length / REFINERY_STRUCTURE_TILE_M,
								5,
							);
							for (let k = sideVertices; k < count; k++) {
								expect(uv.getX(cursor + k)).toBeLessThanOrEqual(
									member.width / REFINERY_STRUCTURE_TILE_M + 1e-6,
								);
								expect(uv.getY(cursor + k)).toBeLessThanOrEqual(
									member.width / REFINERY_STRUCTURE_TILE_M + 1e-6,
								);
							}
						}
						if (!member.pipe)
							for (let k = 0; k < count; k++) squareVertex.add(cursor + k);
						cursor += count;
					}
					for (let i = 0; i < idx.count; i++) {
						const a = idx.getX(i),
							b = idx.getX(i % 3 === 2 ? i - 2 : i + 1);
						if (!squareVertex.has(a) || !squareVertex.has(b)) continue;
						const metres = new T.Vector3()
							.fromBufferAttribute(p, a)
							.distanceTo(new T.Vector3().fromBufferAttribute(p, b));
						const tiles = Math.hypot(
							uv.getX(a) - uv.getX(b),
							uv.getY(a) - uv.getY(b),
						);
						stretch = Math.max(
							stretch,
							Math.abs(metres - tiles * REFINERY_STRUCTURE_TILE_M),
						);
					}
				}
				expect(triangles).toBe({ a: 1692, b: 8400, c: 2328, d: 1656 }[form]);
				expect(stretch).toBeLessThan(0.001);
			} finally {
				refinery.dispose();
			}
		},
	);

	test(`${form}: approved supports install once in the static exterior`, async () => {
		const template = await decodeShippedGlb(SHIPPED_REFINERY_FILES[form]);
		const first = createRefineryBuilder(form, template)(7, 0);
		const second = createRefineryBuilder(form, template)(8, 0);
		try {
			expect(
				first.root.getObjectByName("refinery-structure")?.children,
			).toHaveLength(4);
			expect(
				template.getObjectsByProperty("name", "refinery-structure"),
			).toHaveLength(1);
			expect(first.spinner.children).toHaveLength(0);
			expect(first.planetshine).toBeUndefined();
			expect(refineryStructureMembers(form).length).toBeGreaterThan(100);
		} finally {
			first.dispose();
			second.dispose();
		}
	});
}

function clearPath(
	primitives: readonly ProxyPrimitive[],
	from: T.Vector3,
	to: T.Vector3,
	radius: number,
) {
	const steps = Math.max(1, Math.ceil(from.distanceTo(to) / 0.001));
	const coveringRadius = radius + from.distanceTo(to) / steps / 2;
	for (let i = 0; i <= steps; i++) {
		const p = from.clone().lerp(to, i / steps);
		if (proxyContains(primitives, p.x, p.y, p.z, coveringRadius)) return false;
	}
	return true;
}
function passage(form: "a" | "b" | "c" | "d", from: number[], to: number[]) {
	const proxy = stationProxy("refinery", form, 0, 0)!;
	const a = scale(v3(...from), 0.001),
		b = scale(v3(...to), 0.001);
	const velocity = scale(sub(b, a), 1 / MAX_DT),
		nose = normalizeOr(velocity, v3(0, 0, -1));
	const pose = { origin: v3(), ...IDENTITY_AXES },
		hull = HULL_SPECS.courier;
	const swept = sweepShip(
		{
			start: shipPose(a, nose, v3(0, 1, 0)),
			end: shipPose(b, nose, v3(0, 1, 0)),
			velStart: velocity,
			velEnd: velocity,
			primitives: [hullBox(hull.env, hull.envCentre)],
		},
		[
			{
				start: pose,
				end: pose,
				velStart: v3(),
				velEnd: v3(),
				primitives: [...proxy.spinning, ...proxy.static].map(resolverPrimitive),
			},
		],
		MAX_DT,
	);
	expect(swept.impacts).toHaveLength(0);
	expect(swept.ghosts).toHaveLength(0);
	expect(swept.pos).toEqual(b);
	expect(stationProxy("refinery", form, 0, 0)!.spinning.length).toBeGreaterThan(
		refineryStructureMembers(form).length,
	);
	return clearPath(
		[
			...stationProxy("refinery", form, 0, 0)!.spinning,
			...stationProxy("refinery", form, 0, 0)!.static,
		],
		new T.Vector3(...from).multiplyScalar(0.001),
		new T.Vector3(...to).multiplyScalar(0.001),
		0.016,
	);
}
test("continuous gap checks detect an obstruction off the centreline and between samples", () => {
	const box: ProxyPrimitive = {
		kind: "box",
		cx: 0.0045,
		cy: 0.0009,
		cz: 0,
		hx: 0.00001,
		hy: 0.00001,
		hz: 0.00001,
	};
	expect(clearPath([], new T.Vector3(), new T.Vector3(0.01, 0, 0), 0.001)).toBe(
		true,
	);
	expect(
		clearPath([box], new T.Vector3(), new T.Vector3(0.01, 0, 0), 0.001),
	).toBe(false);
});
test("Warren hopper crossing, Collar stay gaps, Spar interruption and Works rack retain 16 m radius passages", () => {
	expect(passage("a", [-80, 400, -50], [-80, 400, 180])).toBe(true);
	for (const sign of [-1, 1]) {
		for (const [i, start] of [
			[9, 560],
			[11, 560],
		]) {
			const a = (i * 2 * Math.PI) / 22;
			const p = (r: number) => [
				Math.sin(a) * r,
				sign * 150,
				Math.cos(a) * r - 230,
			];
			const chordRadii = refineryStructureMembers("b")
				.filter(
					(member) =>
						member.width === 6 &&
						(member.from.y - sign * 150) * (member.to.y - sign * 150) < 0,
				)
				.map((member) => {
					const t =
						(sign * 150 - member.from.y) / (member.to.y - member.from.y);
					const point = vector(member.from).lerp(vector(member.to), t);
					return Math.hypot(point.x, point.z + 230);
				});
			expect(chordRadii).toHaveLength(40);
			expect(start).toBeLessThan(Math.min(...chordRadii) - 6);
			expect(850).toBeGreaterThan(Math.max(...chordRadii) + 6);
			expect(passage("b", p(start), p(850))).toBe(true);
			const routeFrom = new T.Vector3(...p(start)).multiplyScalar(0.001),
				routeTo = new T.Vector3(...p(850)).multiplyScalar(0.001);
			const obstruction = routeFrom.clone().lerp(routeTo, 0.5);
			expect(
				clearPath(
					[
						...stationProxy("refinery", "b", 0, 0)!.spinning,
						{
							kind: "box",
							cx: obstruction.x,
							cy: obstruction.y,
							cz: obstruction.z,
							hx: 0.001,
							hy: 0.001,
							hz: 0.001,
						},
					],
					routeFrom,
					routeTo,
					0.016,
				),
			).toBe(false);
		}
		expect(passage("c", [sign * 350, 0, -190], [sign * 410, 0, -190])).toBe(
			true,
		);
	}
	expect(passage("d", [-30, 290, -110], [-30, 290, 10])).toBe(true);
});
