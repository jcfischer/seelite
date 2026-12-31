import { expect, test } from "bun:test";
import * as T from "three";
import { OBB } from "three/addons/math/OBB.js";
import { createHash } from "node:crypto";
import { readShippedCoriolisBuilder } from "./helpers/read-coriolis-glb";
import { reachKm } from "../src/collision";
import { stationProxy, proxySolids } from "../src/station-proxy";
import { updateStationVisuals } from "../src/station-mesh";
import { TriangleGrid } from "../scripts/lib/shipyard-proxies";
import { coriolisBraces } from "../src/coriolis-braces";

test("all eight bays match the approved Both study and connect to the shipped hull", async () => {
	const members = coriolisBraces();
	expect(members).toHaveLength(976);
	expect(
		createHash("sha256").update(JSON.stringify(members)).digest("hex"),
	).toEqual("bb59c60200eabef12b7d534481ee751846b3022fe60e31750c0071b67b86feb0");
	const { template } = await readShippedCoriolisBuilder();
	template.scale.setScalar(1);
	template.updateMatrixWorld(true);
	const triangles: [T.Vector3, T.Vector3, T.Vector3][] = [];
	template.traverse((o) => {
		if (!(o instanceof T.Mesh)) return;
		const pos = o.geometry.attributes.position,
			index = o.geometry.index!;
		const vertex = (i: number) =>
			new T.Vector3()
				.fromBufferAttribute(pos, index.getX(i))
				.applyMatrix4(o.matrixWorld);
		for (let i = 0; i < index.count; i += 3)
			triangles.push([vertex(i), vertex(i + 1), vertex(i + 2)]);
	});
	const grid = new TriangleGrid(triangles);
	const boxes = members.map(({ from, to, width }) => {
		const axis = to.clone().sub(from);
		const rotation = new T.Quaternion().setFromUnitVectors(
			new T.Vector3(0, 1, 0),
			axis.clone().normalize(),
		);
		return new OBB(
			from.clone().lerp(to, 0.5),
			new T.Vector3(width, axis.length(), width).multiplyScalar(0.5),
			new T.Matrix3().setFromMatrix4(
				new T.Matrix4().makeRotationFromQuaternion(rotation),
			),
		);
	});
	const supported = new Set<number>();
	members.forEach(({ from, to, width }, i) => {
		const inset = to
			.clone()
			.sub(from)
			.setLength(width / 2);
		if (
			[from.clone().add(inset), to.clone().sub(inset)].some((v) =>
				grid.within(v, width / 2),
			)
		)
			supported.add(i);
	});
	for (const i of supported)
		boxes.forEach((box, j) => {
			if (!supported.has(j) && box.intersectsOBB(boxes[i])) supported.add(j);
		});
	expect(members.map((_, i) => i).filter((i) => !supported.has(i))).toEqual([]);
});

test("every drawn beam stays in the spinning solid and outside the docking path", async () => {
	const { build } = await readShippedCoriolisBuilder();
	const station = build(47, 0xffffff);
	const supports = station.spinner.getObjectByName("coriolis-braces")!;
	expect(supports?.children).toHaveLength(4);
	const proxy = stationProxy("trade", "a", 0, 0)!;
	expect(Number.isFinite(reachKm(proxySolids(proxy).spinning))).toBe(true);
	const solid = proxy.spinning.flatMap((p) => {
		if (p.kind !== "box" || p.axes) return [];
		return [
			new T.Box3()
				.setFromCenterAndSize(
					new T.Vector3(p.cx, p.cy, p.cz),
					new T.Vector3(2 * p.hx, 2 * p.hy, 2 * p.hz),
				)
				.expandByScalar(1e-8),
		];
	});
	function contained(bounds: T.Box3): boolean {
		const overlapping = solid.filter((b) => b.intersectsBox(bounds));
		if (overlapping.some((b) => b.containsBox(bounds))) return true;
		for (const box of overlapping)
			for (const axis of ["x", "y", "z"] as const)
				for (const cut of [box.min[axis], box.max[axis]]) {
					if (cut <= bounds.min[axis] || cut >= bounds.max[axis]) continue;
					const left = bounds.clone(),
						right = bounds.clone();
					left.max[axis] = right.min[axis] = cut;
					return contained(left) && contained(right);
				}
		return false;
	}
	const covered = (points: T.Vector3[], depth = 0): boolean => {
		if (contained(new T.Box3().setFromPoints(points))) return true;
		if (depth === 10) return false;
		const a = points.slice(0, 4),
			b = points.slice(4);
		const middle = a.map((v, i) => v.clone().lerp(b[i], 0.5));
		return (
			covered([...a, ...middle], depth + 1) &&
			covered([...middle, ...b], depth + 1)
		);
	};
	station.spinner.updateWorldMatrix(true, true);
	const inverse = station.spinner.matrixWorld.clone().invert();
	let count = 0;
	for (const batch of supports.children) {
		if (!(batch instanceof T.Mesh)) throw Error("missing brace batch");
		expect(batch.castShadow && batch.receiveShadow).toBe(true);
		const matrix = inverse.clone().multiply(batch.matrixWorld);
		const pos = batch.geometry.attributes.position;
		for (let i = 0; i < pos.count; i += 24) {
			const points = [8, 9, 10, 11, 14, 15, 12, 13].map((k) =>
				new T.Vector3().fromBufferAttribute(pos, i + k).applyMatrix4(matrix),
			);
			expect(points.every((p) => p.length() < station.silhouetteKm)).toBe(true);
			expect(
				new T.Box3()
					.setFromPoints(points)
					.distanceToPoint(new T.Vector3(0, 0, points[0].z)),
			).toBeGreaterThan(0.14);
			expect(covered(points), JSON.stringify(points)).toBe(true);
			count++;
		}
	}
	expect(count).toBe(976);
	for (const quality of ["high", "low"] as const)
		for (const [range, level] of [
			[1, "full"],
			[50, "reduced"],
			[500, "outline"],
			[100, "reduced"],
			[1, "full"],
		] as const) {
			updateStationVisuals(station, 0, range * station.silhouetteKm, quality);
			expect(station.detail).toBe(level);
			expect(supports.visible).toBe(level === "full");
		}
	station.dispose();
});
