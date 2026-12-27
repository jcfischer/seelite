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

const PERIOD_S = 10;
const WELD_FROM_S = 2.42;
const WELD_TO_S = 7.9;
const SEAM_Y_M = 1.305;
const DRONES = { "Mite 03": 3.36, "Builder 12": 6.72 } as const;
const ARMS = ["Port clamp arm", "Starboard clamp arm", "Welding boom"] as const;
const LINKS = ["Upper link", "Forearm", "Tool", "Barrel", "Rod"] as const;
const CALLS_BEFORE = 40;
const TRIANGLE_BUDGET = 24_000;

const { root, animate } = activityModel("yard");
const shop = root.getObjectByName("Plating") as Group;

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

function inShop(object: Object3D): Vector3[] {
	const points: Vector3[] = [];
	const toShop = shop.matrixWorld.clone().invert();
	object.traverseVisible((part) => {
		if (!(part instanceof Mesh)) return;
		const matrix = toShop.clone().multiply(part.matrixWorld);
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
			.setFromPoints(inShop(arm(name)))
			.getSize(new Vector3());
		expect(size.x).toBeCloseTo(span, 3);
	}
});

function silhouette(name: string, across: "y" | "z") {
	const cells = new Set<number>();
	const GRID = 48;
	const triangle = [new Vector3(), new Vector3(), new Vector3()];
	const drone = arm(name);
	const toShop = shop.matrixWorld.clone().invert();
	const points = inShop(drone);
	const middle = new Box3().setFromPoints(points).getCenter(new Vector3());
	const span = DRONES[name as keyof typeof DRONES];
	drone.traverseVisible((mesh) => {
		if (!(mesh instanceof Mesh) || mesh.material.transparent) return;
		const { index } = mesh.geometry;
		const at = mesh.geometry.attributes.position;
		const matrix = toShop.clone().multiply(mesh.matrixWorld);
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

test("the inspection line stays on the plating under the scan head", () => {
	for (const time of [0, 1.7, 4.2, 8.8]) {
		pose(time);
		const line = part(arm("Mite 03"), "Inspection line");
		const head = part(arm("Mite 03"), "Scan head");
		const at = shop.worldToLocal(line.getWorldPosition(new Vector3()));
		const from = shop.worldToLocal(head.getWorldPosition(new Vector3()));
		expect(at.z).toBeCloseTo(0.03, 5);
		expect(Math.hypot(at.x - from.x, at.y - from.y)).toBeLessThan(1e-6);
		expect(head.rotation.z).toBeCloseTo(line.rotation.z, 6);
	}
});

test("the clamps hold the plate through the whole cycle", () => {
	for (const time of times(0.25)) {
		pose(time);
		const plate = new Box3().setFromPoints(inShop(arm("Hull plate")));
		for (const name of ["Port clamp arm", "Starboard clamp arm"]) {
			const pads = inShop(part(arm(name), "Tool")).filter(
				(p) =>
					Math.abs(p.z - plate.max.z) < 0.004 &&
					p.x > plate.min.x &&
					p.x < plate.max.x &&
					Math.abs(p.y) < plate.max.y,
			);
			if (pads.length < 8) throw Error(`${name} at ${time}`);
		}
	}
});

test("the torch meets the seam while it welds and lifts clear of the plate after", () => {
	for (const time of times(0.1)) {
		pose(time);
		const tip = inShop(part(arm("Welding boom"), "Tool")).reduce((a, b) =>
			b.z < a.z ? b : a,
		);
		const plate = new Box3().setFromPoints(inShop(arm("Hull plate")));
		const arc = arm("Weld arc");
		expect(arc.visible).toBe(time >= WELD_FROM_S && time < WELD_TO_S);
		if (arc.visible) {
			expect(tip.distanceTo(arc.position)).toBeLessThan(0.1);
			expect(Math.abs(arc.position.y - SEAM_Y_M)).toBeLessThan(1e-6);
		}
		if (tip.z < plate.max.z) throw Error(`torch in the plate at ${time}`);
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

test("no arm jumps, and the cycle closes on itself", () => {
	const STEP_S = 1 / 30;
	const watched = ARMS.flatMap((name) =>
		LINKS.map((link) => part(arm(name), link)),
	);
	const before = watched.map(() => new Vector3());
	for (let time = -STEP_S; time < PERIOD_S + 0.5; time += STEP_S) {
		pose(time + PERIOD_S);
		watched.forEach((link, i) => {
			const now = link.localToWorld(new Vector3(0, 0, 0.5));
			if (time > 0 && now.distanceTo(before[i]) * 1000 > 0.25)
				throw Error(`${link.parent?.name} ${link.name} at ${time}`);
			before[i].copy(now);
		});
	}
});

test("the tools keep out of the deck and inside the bay's working box", () => {
	for (const time of times(0.25)) {
		pose(time);
		for (const drone of Object.keys(DRONES)) {
			const box = new Box3().setFromPoints(inShop(arm(drone)));
			expect(box.min.z).toBeGreaterThan(0);
			expect(box.max.z).toBeLessThan(6);
			expect(box.min.y).toBeGreaterThan(-6);
			expect(box.max.y).toBeLessThan(6);
		}
	}
});

test("the two drones keep clear air between them for the whole inspection sweep", () => {
	const reach = (name: string) => new Box3().setFromPoints(inShop(arm(name)));
	let nearest = Number.POSITIVE_INFINITY;
	for (let time = 0; time < 60; time += 0.2) {
		pose(time);
		nearest = Math.min(
			nearest,
			reach("Builder 12").min.x - reach("Mite 03").max.x,
		);
	}
	expect(nearest).toBeGreaterThan(0.5);
	expect(nearest).toBeLessThan(1);
});

test("the work bay draws no more calls than the plain drones did", () => {
	pose(5);
	let calls = 0;
	let triangles = 0;
	shop.traverse((mesh) => {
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
	expect(lit).toContain("Work deck");
	expect(lit).toContain("Hull plate");
});

test("the deck keeps its footprint and working height", () => {
	const deck = new Box3().setFromPoints(inShop(arm("Work deck")));
	expect(deck.max.z).toBeCloseTo(0, 6);
	expect(deck.getSize(new Vector3()).x).toBeCloseTo(37, 6);
	expect(deck.getSize(new Vector3()).y).toBeCloseTo(12, 6);
});
