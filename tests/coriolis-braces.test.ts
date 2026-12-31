import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as T from "three";
import { OBB } from "three/addons/math/OBB.js";
import { reachKm } from "../src/collision";
import { updateStationVisuals } from "../src/station-mesh";
import { proxySolids, stationProxy } from "../src/station-proxy";
import { readShippedCoriolisBuilder } from "./helpers/read-coriolis-glb";

test("all eight bays match the approved inspection bridge and connect to the shipped hull", async () => {
	const { template, detail, build } = await readShippedCoriolisBuilder();
	const station = build(47, 0xffffff);
	const braces = station.spinner.getObjectByName("coriolis-braces")!;
	const boxes: OBB[] = [];
	let minRadius = Infinity;
	const fingerprint = braces.children.map((batch) => {
		if (!(batch instanceof T.Mesh)) throw Error("missing brace batch");
		const pos = batch.geometry.attributes.position;
		for (let i = 0; i < pos.count; i += 24) {
			const at = (j: number) => new T.Vector3().fromBufferAttribute(pos, i + j);
			const corner = at(8);
			for (let k = 8; k < 16; k++)
				minRadius = Math.min(minRadius, at(k).manhattanLength());
			const normal = (j: number) =>
				new T.Vector3()
					.fromBufferAttribute(batch.geometry.attributes.normal, i + j)
					.normalize();
			const x = at(9).sub(corner),
				y = at(10).sub(corner),
				z = at(14).sub(corner);
			boxes.push(
				new OBB(
					at(13).lerp(corner, 0.5),
					new T.Vector3(x.length(), y.length(), z.length()).multiplyScalar(0.5),
					new T.Matrix3().setFromMatrix4(
						new T.Matrix4().makeBasis(normal(0), normal(16), normal(12)),
					),
				),
			);
		}
		return Array.from(pos.array, (v: number) => Math.round(v * 1000));
	});
	expect(boxes).toHaveLength(1760);
	expect(
		createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex"),
	).toEqual("30cc9cb1e1f6dc5b4b7c3ae3ce4597894d122863e1eb3037cbdb62d2920e7498");

	const supported = new Set<number>();
	const limits = boxes.map(({ center, halfSize, rotation }) => {
		const transform = new T.Matrix4()
			.setFromMatrix3(rotation)
			.setPosition(center);
		const local = new T.Box3(halfSize.clone().negate(), halfSize);
		return {
			bounds: local.clone().applyMatrix4(transform),
			inverse: transform.invert(),
			local,
		};
	});
	expect(
		limits.every(
			({ bounds: { min, max } }) =>
				min.x * max.x > 0 && min.y * max.y > 0 && min.z * max.z > 0,
		),
	).toBe(true);
	for (const group of [template, detail]) {
		group.scale.setScalar(1);
		group.updateMatrixWorld(true);
		group.traverse((o) => {
			if (!(o instanceof T.Mesh)) return;
			const pos = o.geometry.attributes.position,
				index = o.geometry.index!;
			const vertex = (i: number) =>
				new T.Vector3()
					.fromBufferAttribute(pos, index.getX(i))
					.applyMatrix4(o.matrixWorld);
			const triangles: { points: T.Vector3[]; bounds: T.Box3 }[] = [];
			for (let i = 0; i < index.count; i += 3) {
				const points = [vertex(i), vertex(i + 1), vertex(i + 2)];
				if (points.every((p) => p.manhattanLength() < minRadius - 0.001))
					continue;
				triangles.push({ points, bounds: new T.Box3().setFromPoints(points) });
			}
			limits.forEach(({ bounds, inverse, local }, i) => {
				if (supported.has(i)) return;
				for (const tri of triangles) {
					if (!bounds.intersectsBox(tri.bounds)) continue;
					const [a, b, c] = tri.points.map((p) =>
						p.clone().applyMatrix4(inverse),
					);
					if (local.intersectsTriangle(new T.Triangle(a, b, c))) {
						supported.add(i);
						break;
					}
				}
			});
		});
	}
	const seats = boxes.flatMap(({ halfSize: h }, i) =>
		Math.abs(h.z - 0.25) < 0.001 && h.x > 0.74 ? [i] : [],
	);
	expect(seats).toHaveLength(288);
	expect(supported).toEqual(new Set(seats));
	for (const i of supported)
		boxes.forEach((box, j) => {
			if (!supported.has(j) && box.intersectsOBB(boxes[i], 1e-6))
				supported.add(j);
		});
	expect(boxes.map((_, i) => i).filter((i) => !supported.has(i))).toEqual([]);
	station.dispose();
});

test("every drawn beam stays in the spinning solid and outside the docking path", async () => {
	const { build } = await readShippedCoriolisBuilder();
	const station = build(47, 0xffffff);
	const supports = station.spinner.getObjectByName("coriolis-braces")!;
	expect(supports?.children).toHaveLength(4);
	const proxy = stationProxy("trade", "a", 0, 0)!;
	expect(proxy.spinning).toHaveLength(57);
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
	expect(count).toBe(1760);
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
