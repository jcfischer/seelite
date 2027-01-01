import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { reachableSurface } from "../src/throat-ray";
import {
	awaitReload,
	shootClip,
	warningClip,
} from "../scripts/lib/death-recovery.mjs";
import {
	warningIsPainted,
	warningPaintDiff,
} from "../scripts/lib/death-warning-paint.mjs";

const { PNG } = require("pngjs");

const mulberry = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function hull(rand: () => number): THREE.Mesh[] {
	const sides = [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide];
	const meshes = sides.map((side, i) => {
		let geometry: THREE.BufferGeometry = new THREE.TorusKnotGeometry(
			1,
			0.3,
			96,
			12,
		);
		if (i === 1) geometry = geometry.toNonIndexed();
		if (i === 2) geometry.setDrawRange(300, 3000);
		const mesh = new THREE.Mesh(
			geometry,
			new THREE.MeshBasicMaterial({ side }),
		);
		mesh.position.set(rand() - 0.5, rand() - 0.5, rand() - 0.5);
		mesh.rotation.set(rand() * 3, rand() * 3, rand() * 3);
		mesh.scale.setScalar(0.5 + rand());
		mesh.updateMatrixWorld(true);
		return mesh;
	});
	const instanced = new THREE.InstancedMesh(
		new THREE.BoxGeometry(0.4, 0.4, 0.4),
		new THREE.MeshBasicMaterial(),
		2,
	);
	instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(2, 0, 0));
	instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 2, 0));
	instanced.updateMatrixWorld(true);
	return [...meshes, instanced];
}

const triangles = (meshes: readonly THREE.Object3D[]) =>
	(meshes as THREE.Mesh[]).reduce((sum, { geometry }) => {
		const count = geometry.index?.count ?? geometry.attributes.position.count;
		return sum + count / 3;
	}, 0);

describe("the boot's throat rays", () => {
	test("meet the surface a raycast of every triangle meets, on far fewer", () => {
		const rand = mulberry(1808);
		const meshes = hull(rand);
		const caster = new THREE.Raycaster();
		const axes = [0, 1, 2].flatMap((k) =>
			[1, -1].map((s) => new THREE.Vector3().setComponent(k, s)),
		);
		let hits = 0;
		let handed = 0;
		let rays = 0;
		for (let i = 0; i < 300; i++) {
			const dir =
				i % 2
					? axes[Math.floor(i / 2) % 6]
					: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
			dir.normalize();
			const from = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5)
				.multiplyScalar(2)
				.addScaledVector(dir, -8);
			caster.set(from, dir);
			const whole = caster.intersectObjects(meshes, false).find((h) => h.face);
			const reached = reachableSurface(caster.ray, meshes);
			const near = caster.intersectObjects(reached, false).find((h) => h.face);
			expect(near?.distance).toBe(whole?.distance);
			expect(near?.point.toArray()).toEqual(whole?.point.toArray());
			if (whole) hits++;
			handed += triangles(reached);
			rays++;
		}
		expect(hits).toBeGreaterThan(50);
		expect(handed).toBeLessThan((triangles(meshes) * rays) / 10);
	});

	test("read no vertex of a mesh whose bounding sphere they miss", () => {
		const mesh = new THREE.Mesh(
			new THREE.BoxGeometry(1, 1, 1),
			new THREE.MeshBasicMaterial(),
		);
		mesh.updateMatrixWorld(true);
		mesh.geometry.computeBoundingSphere();
		const position = mesh.geometry.getAttribute("position");
		const getX = position.getX.bind(position);
		let reads = 0;
		position.getX = (i: number) => {
			reads++;
			return getX(i);
		};
		const away = new THREE.Ray(
			new THREE.Vector3(0, 0, 5),
			new THREE.Vector3(0, 0, 1),
		);
		expect(reachableSurface(away, [mesh])).toEqual([]);
		expect(reads).toBe(0);
	});
});

const page = (loads: boolean) => {
	const asked: unknown[] = [];
	return {
		asked,
		waitForEvent: (name: string, options: { timeout: number }) => {
			asked.push([name, options]);
			return loads
				? Promise.resolve()
				: Promise.reject(Error("Timeout 20000ms exceeded"));
		},
	};
};

describe("the probe's recovery wait", () => {
	test("passes on the reload, having listened before the death", async () => {
		const target = page(true);
		let listening = 0;
		const result = await awaitReload(
			target,
			async () => {
				listening = target.asked.length;
				return "Raider 01";
			},
			() => {},
		);
		expect(listening).toBe(1);
		expect(result).toBe("Raider 01");
		expect(target.asked).toEqual([["load", { timeout: 20000 }]]);
	});

	test("fails, and says how long it waited, when no recovery comes", async () => {
		const said: string[] = [];
		const result = await awaitReload(
			page(false),
			async () => "Raider 01",
			(line) => said.push(line),
		);
		expect(result).toBeNull();
		expect(said).toHaveLength(2);
		expect(said[1]).toContain("no reload after the death within 20000 ms");
	});
});

const glass = (rgb: number[]) => {
	const png = new PNG({ width: 30, height: 30 });
	for (let i = 0; i < png.data.length; i += 4) png.data.set([...rgb, 255], i);
	return PNG.sync.write(png);
};

const deck = (row: number[] | null) => ({
	locator: () => ({
		first: () => ({
			count: async () => (row ? 1 : 0),
			boundingBox: async () => ({ x: 0, y: 0, width: 30, height: 30 }),
		}),
	}),
	screenshot: async () => glass(row ?? [2, 9, 13]),
});

describe("the warning row's paint gate", () => {
	const gate = async (shown: number[] | null) => {
		const clip = await warningClip(deck(shown));
		const control = await shootClip(deck(null), clip);
		const warning = await shootClip(deck(shown), clip);
		return warningIsPainted(
			warningPaintDiff(control, warning),
			warningPaintDiff(warning, warning),
		);
	};

	test("passes on an amber row over the bare glass", async () => {
		expect(await gate([255, 196, 110])).toBe(true);
	});

	test("fails on a missing row, and on a red one", async () => {
		expect(await gate(null)).toBe(false);
		expect(await gate([255, 110, 96])).toBe(false);
	});
});
