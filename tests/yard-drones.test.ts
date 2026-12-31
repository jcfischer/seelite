import { expect, test } from "bun:test";
import {
	Box3,
	type BufferGeometry,
	type Group,
	Mesh,
	MeshStandardMaterial,
	type Object3D,
	Vector3,
} from "three";
import { activityModel } from "../src/station-crews";

import { useShippedSevenShips } from "./setup/seven-ships-hull";
await useShippedSevenShips();
const PERIOD_S = 32;
const DRONES = { "Mite 03": 3.36, "Builder 12": 6.72 } as const;
const ARMS = ["Port clamp arm", "Starboard clamp arm", "Welding boom"] as const;
const LINKS = ["Upper link", "Forearm", "Tool", "Barrel", "Rod"] as const;
const CALLS_BEFORE = 40;
const TRIANGLE_BUDGET = 26_000;

const { root, animate } = activityModel("yard");
animate(0, 0.05, "high");
const shop = root.getObjectByName("Refit machinery") as Group;

function pose(time: number) {
	animate(time, 0.05, "high");
	root.updateMatrixWorld(true);
}

const corners = new Map<BufferGeometry, Vector3[]>();
function cornersOf(geometry: BufferGeometry) {
	let known = corners.get(geometry);
	if (known) return known;
	const at = geometry.attributes.position;
	const unique = new Map<string, Vector3>();
	for (let i = 0; i < at.count; i++) {
		const p = new Vector3().fromBufferAttribute(at, i);
		unique.set(
			p
				.toArray()
				.map((v) => Math.round(v * 1000))
				.join(),
			p,
		);
	}
	known = [...unique.values()];
	corners.set(geometry, known);
	return known;
}

function inLocalFrame(object: Object3D): Vector3[] {
	const points: Vector3[] = [];
	const toLocal = object.matrixWorld.clone().invert();
	object.traverseVisible((part) => {
		if (!(part instanceof Mesh)) return;
		const matrix = toLocal.clone().multiply(part.matrixWorld);
		for (const p of cornersOf(part.geometry))
			points.push(p.clone().applyMatrix4(matrix));
	});
	return points;
}

const part = (parent: Object3D, name: string) => {
	const found = parent.getObjectByName(name);
	if (!found) throw Error(`no ${name}`);
	return found;
};
const arm = (name: string) => part(shop, name);
const times = (step: number) =>
	Array.from({ length: Math.round(PERIOD_S / step) }, (_, i) => i * step);

test.each(Object.entries(DRONES))("%s is %f m across", (name, span) => {
	for (const time of [0, 3.3, 7.8]) {
		pose(time);
		const size = new Box3()
			.setFromPoints(inLocalFrame(arm(name)))
			.getSize(new Vector3());
		expect(size.x).toBeCloseTo(span, 3);
	}
});

function silhouette(name: string, across: "y" | "z") {
	const cells = new Set<number>();
	const GRID = 48;
	const triangle = [new Vector3(), new Vector3(), new Vector3()];
	const drone = arm(name);
	const toLocal = drone.matrixWorld.clone().invert();
	const points = inLocalFrame(drone);
	const middle = new Box3().setFromPoints(points).getCenter(new Vector3());
	const span = DRONES[name as keyof typeof DRONES];
	drone.traverseVisible((mesh) => {
		if (!(mesh instanceof Mesh) || mesh.material.transparent) return;
		const { index } = mesh.geometry;
		const at = mesh.geometry.attributes.position;
		const matrix = toLocal.clone().multiply(mesh.matrixWorld);
		for (let i = 0; i < (index?.count ?? at.count); i += 3) {
			triangle.forEach((v, k) =>
				v
					.fromBufferAttribute(at, index ? index.getX(i + k) : i + k)
					.applyMatrix4(matrix)
					.sub(middle)
					.multiplyScalar(GRID / span),
			);
			const [a, b, c] = triangle;
			const n = Math.ceil(
				2 * Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) + 1,
			);
			for (let u = 0; u <= n; u++)
				for (let v = 0; v <= n - u; v++) {
					const w = n - u - v;
					const x = (a.x * u + b.x * v + c.x * w) / n;
					const y = (a[across] * u + b[across] * v + c[across] * w) / n;
					cells.add(Math.round(x) * 1000 + Math.round(y));
				}
		}
	});
	return cells;
}

test.each(["y", "z"] as const)(
	"the two drones cannot be scaled onto each other, seen across %s",
	(across) => {
		pose(5);
		const mite = silhouette("Mite 03", across);
		const builder = silhouette("Builder 12", across);
		let shared = 0;
		for (const cell of mite) if (builder.has(cell)) shared++;
		expect(shared / (mite.size + builder.size - shared)).toBeLessThan(0.6);
	},
);

test("the inspection line follows the scan head across the front ribs", () => {
	for (const time of [0, 1.7, 4.2, 8.8]) {
		pose(time);
		const line = arm("Inspection line"),
			head = arm("Scan head");
		const at = shop.worldToLocal(line.getWorldPosition(new Vector3()));
		const from = shop.worldToLocal(head.getWorldPosition(new Vector3()));
		expect(at.x).toBeCloseTo(46.42, 5);
		expect(Math.hypot(at.y - from.y, at.z - from.z)).toBeLessThan(1e-6);
		expect(
			line.parent!.quaternion.angleTo(
				head.parent!.quaternion.clone().multiply(head.quaternion),
			),
		).toBeLessThan(1e-6);
	}
});
test("every arm is a jointed arm: rigid links, met joints and rods inside their barrels", () => {
	const end = new Vector3();
	for (const time of times(0.2)) {
		pose(time);
		for (const name of ARMS) {
			const [upper, fore, tool, barrel, rod] = LINKS.map((link) =>
				part(arm(name), link),
			);
			const at = (o: Object3D, z: number) =>
				o.localToWorld(end.set(0, 0, z)).clone();
			const gapM = (a: Vector3, b: Vector3) => a.distanceTo(b) * 1000;
			for (const link of [upper, fore, tool, barrel, rod])
				expect(link.scale.toArray()).toEqual([1, 1, 1]);
			const elbow = at(upper, upper.userData.lengthM);
			if (gapM(elbow, at(fore, 0)) > 0.005) throw Error(`${name} elbow`);
			const wrist = at(fore, fore.userData.lengthM);
			if (gapM(wrist, at(tool, tool.userData.wristM)) > 0.005)
				throw Error(`${name} wrist ${time}`);
			const strokeM = gapM(at(barrel, 0), at(rod, 0));
			if (
				strokeM < barrel.userData.lengthM ||
				strokeM > barrel.userData.lengthM + rod.userData.lengthM - 0.05
			)
				throw Error(`${name} actuator ${strokeM} at ${time}`);
		}
	}
});

test("Builder's clamps stay on the spreader through delivery and withdrawal", () => {
	for (const time of times(0.25)) {
		pose(time);
		const yoke = arm("Spreader");
		for (const name of ["Port clamp arm", "Starboard clamp arm"]) {
			const tool = part(arm(name), "Tool");
			const pads = inLocalFrame(tool)
				.map((p) => yoke.worldToLocal(tool.localToWorld(p)))
				.filter(
					(p) =>
						Math.abs(p.x - 3.075) < 0.005 &&
						Math.abs(p.y) < 0.9 &&
						Math.abs(Math.abs(p.z) - 1.75) < 0.79,
				);
			expect(pads.length).toBeGreaterThan(3);
		}
	}
});
test("the two production drones keep their original geometry budget", () => {
	pose(5);
	let calls = 0;
	let triangles = 0;
	for (const name of Object.keys(DRONES))
		arm(name).traverse((mesh) => {
			if (!(mesh instanceof Mesh)) return;
			calls++;
			const { index } = mesh.geometry;
			triangles += (index ?? mesh.geometry.attributes.position).count / 3;
		});
	expect(calls).toBeLessThanOrEqual(CALLS_BEFORE);
	expect(triangles).toBeLessThan(TRIANGLE_BUDGET);
});

test("the bay hides the hull under it from the occlusion pass, and its lights do not", () => {
	pose(5);
	const lit: string[] = [];
	shop.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		const solid =
			mesh.material instanceof MeshStandardMaterial &&
			!mesh.material.transparent;
		if (solid) lit.push(mesh.name);
		expect([mesh.name, mesh.castShadow, mesh.receiveShadow]).toEqual([
			mesh.name,
			solid,
			solid,
		]);
	});
	expect(lit.length).toBeGreaterThan(10);
});

test("the static deck keeps its supported footprint without a second job", () => {
	pose(5);
	const mesh = part(root, "Work deck");
	const deck = new Box3().setFromPoints(inLocalFrame(mesh));
	expect(deck.max.z).toBeCloseTo(0, 6);
	expect(deck.getSize(new Vector3()).x).toBeCloseTo(37, 6);
	expect(deck.getSize(new Vector3()).y).toBeCloseTo(12, 6);
	expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
	expect(root.getObjectByName("Hull plate")).toBeUndefined();
});
