import { installMetropolisSurface } from "../src/metropolis-plating";

import { createGrowthPlan } from "../src/metropolis-plan";
import {
	Texture,
	Mesh,
	type BufferGeometry,
	type MeshStandardMaterial,
	LinearFilter,
} from "three";
import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { stationForms } from "../src/station-form";
import { buildStationForm, updateStationVisuals } from "../src/station-mesh";
import { stationProxy } from "../src/station-proxy";
import { generateContents } from "../src/system";

test("only rich industrial Assemblies at TL13 and above become a Metropolis", () => {
	const seen = [];
	for (const record of generateGalaxy(1, 0).systems) {
		const trade = generateContents(record).stations.find(
			(s) => s.type === "trade",
		);
		if (!trade) continue;
		if (trade.formId === "f") seen.push(record.name);
		else expect(stationForms(record.seed).trade).toBe(trade.formId);
	}
	expect(seen.sort()).toEqual(["ALAQU"]);
});

test("a fixed spine carries two independently turning wheels and a separate trade dock", () => {
	const m = buildStationForm("trade", "f", 0x969696, 1, 47);
	const wheels = ["left", "right"].map(
		(side) =>
			m.root
				.getObjectByName("outward-wheel-" + side)!
				.getObjectByName("rotor")!,
	);
	updateStationVisuals(m, 10, 2, "high");
	expect(wheels[0].rotation.z).toBeCloseTo(0.25);
	expect(wheels[1].rotation.z).toBeCloseTo(-0.35);
	const spine = m.root.getObjectByName("fixed-spine")!;
	expect(spine.children.length).toBeGreaterThan(0);
	expect(spine.children.every((mesh) => mesh.receiveShadow)).toBe(true);
	m.root.updateMatrixWorld(true);
	const before = spine.children[0].matrixWorld.clone();
	m.spinner.rotation.z = 1;
	updateStationVisuals(m, 20, 2, "high");
	m.root.updateMatrixWorld(true);
	expect(spine.children[0].matrixWorld.equals(before)).toBe(true);
	expect(m.root.getObjectByName("windows")?.children.length).toBeGreaterThan(0);
	expect(stationProxy("trade", "f", 1, 47)?.static.length).toBeGreaterThan(2);
	m.dispose();
});

test("each rotating drum has just one skin at its inner and outer radius", () => {
	const m = buildStationForm("trade", "f", 0x969696, 1, 47);
	for (const [side, radius] of [
		["left", 1480],
		["right", 870],
	] as const) {
		const rotor = m.root
			.getObjectByName("outward-wheel-" + side)!
			.getObjectByName("rotor")!;
		for (const r of [radius, radius - 195]) {
			let faces = 0;
			rotor.traverse((mesh) => {
				if (!(mesh instanceof Mesh)) return;
				const g = mesh.geometry,
					pos = g.attributes.position;
				for (let i = 0; i < g.index.count; i += 3) {
					const indices = [0, 1, 2].map((j) => g.index.getX(i + j));
					if (
						indices.every(
							(j) => Math.abs(Math.hypot(pos.getX(j), pos.getY(j)) - r) < 0.001,
						) &&
						indices.some((j) => pos.getZ(j) < 0) &&
						indices.some((j) => pos.getZ(j) > 0)
					)
						faces++;
				}
			});
			expect(faces).toBe(96);
		}
	}
	m.dispose();
});

test("the city reuses its own filtered plating and the trade wear map", () => {
	const city = buildStationForm("trade", "f", 0x969696, 1, 47);
	const skin = (side: string) => {
		const rotor = city.root
			.getObjectByName("outward-wheel-" + side)!
			.getObjectByName("rotor")!;
		return (rotor.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>)
			.material;
	};
	const hull = skin("left");
	expect(hull.map!.name).toBe("metropolis-plating");
	expect(hull.map).toBe(skin("right").map);
	expect(hull.map!.magFilter).toBe(LinearFilter);
	expect(hull.map!.image.width).toBe(hull.roughnessMap!.image.width * 2);
	expect(hull.metalnessMap).toBe(hull.roughnessMap);
	expect(hull.normalMap).toBeTruthy();
	city.dispose();
});

test("a turned district keeps its upright annex inside the fixed box", () => {
	const seed = 47;
	const boxes = stationProxy("trade", "f", 1, seed)!.static;
	const turned = createGrowthPlan(seed).modules.filter(
		(m) => m.angle !== 0 && m.tier === 0 && m.kind !== "utilities",
	);
	expect(turned.length).toBeGreaterThan(0);
	for (const m of turned) {
		expect(boxes).toContainEqual({
			kind: "box",
			cx: (m.x + 0.6 * m.radius) / 1000,
			cy: (m.y + 105) / 1000,
			cz: (m.z + 45 - 240) / 1000,
			hx: 0.082,
			hy: 0.12,
			hz: 0.082,
		});
	}
});

test("the Blender surface replaces city paint without changing lights or the dock", () => {
	const industrial = new Texture();
	installMetropolisSurface(industrial);
	try {
		const m = buildStationForm("trade", "f", 0x969696, 1, 47);
		const left = m.root.getObjectByName("outward-wheel-left")!;
		const skin = (
			left.getObjectByName("rotor")!.children[0] as Mesh<
				BufferGeometry,
				MeshStandardMaterial
			>
		).material;
		expect(skin.map).toBe(industrial);
		expect(skin.roughnessMap).toBeTruthy();
		expect(skin.normalMap).toBeTruthy();
		m.spinner.traverse((o) => {
			if (o instanceof Mesh) expect(o.material.map).not.toBe(industrial);
		});
		m.dispose();
	} finally {
		installMetropolisSurface(null);
	}
});

test("rim plating crosses the end face in metres and keeps the armour darker than white", () => {
	const m = buildStationForm("trade", "f", 0x969696, 1, 47);
	const rotor = m.root
		.getObjectByName("outward-wheel-left")!
		.getObjectByName("rotor")!;
	const skin = rotor.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>;
	const uv = skin.geometry.getAttribute("uv");
	expect(uv.getY(49) - uv.getY(0)).toBeCloseTo(195 / 200);
	expect(uv.getX(48)).toBeCloseTo(uv.getX(97));
	expect(skin.material.color.r).toBeLessThan(0.45);
	m.dispose();
});
