import { expect, test } from "bun:test";
import { PerspectiveCamera, Raycaster, Vector3 } from "three";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { dragInput } from "../src/courier-deck/hands";
import { pages, pageSize, step } from "../src/courier-deck/layout";
import { adoptDeck, Dashboard } from "../src/courier-deck/model";
import { EMISSIVE_CEILING } from "../src/light-rig";
import {
	DeckMotion,
	deckPose,
	pan,
	screenMatrix,
} from "../src/courier-deck/motion";
import { Radar, type RadarData } from "../src/courier-deck/radar";
import { statusRows } from "../src/courier-deck/status";

test("the first softkey on each side returns to that instrument", () => {
	expect(pages.left.map((p) => p.title)).toEqual([
		"Flight",
		"Systems",
		"Drive",
		"Commander",
		"Tuning",
		"Controls",
		"Guide",
	]);
	expect(pages.right.map((p) => p.title)).toEqual([
		"Target",
		"Contacts",
		"Comms",
		"Sweep",
		"Galaxy Map",
		"Hold",
		"Journal",
	]);
	for (const side of ["left", "right"] as const) {
		for (const page of pages[side]) {
			expect(page.label.length).toBeGreaterThan(0);
			expect(pages[side].some((p) => p.title === page.next)).toBe(true);
		}
		expect(step(side, 0, -1, true)).toBe(6);
		expect(step(side, 6, 1, true)).toBe(0);
	}
	expect(pages.left.map((p) => p.right ?? p.left)).toEqual([
		"Flight",
		"Flight",
		"Drive",
		"Commander",
		"Tuning",
		"Controls",
		"First day",
	]);
	expect(pages.right.map((p) => p.left ?? p.right)).toEqual([
		"Navigation",
		"Navigation",
		"Communications",
		"Sweep",
		"Galaxy Map",
		"Hold",
		"Journal",
	]);
	expect(step("right", 2, 1, true)).toBe(3);
	expect(step("left", 1, 1, false)).toBe(2);
	expect(step("right", 2, 1, false)).toBe(4);
	expect(step("right", 4, -1, false)).toBe(2);
});
test("compact status prioritizes active warnings and Systems retains every original line", () => {
	const readings = new Map([
		["status", [{ text: "MODE NORMAL" }]],
		["prompt", [{ text: "REQUEST CLEARANCE" }]],
		["missiles", [{ text: "INCOMING", fill: "#ff8068" }]],
		["notices", [{ text: "HULL" }, { text: "EJECT" }]],
		["clearance", [{ text: "WAIT" }]],
		["ore", [{ text: "IRON" }]],
	]);
	expect(statusRows(readings, true).map((r) => r.text)).toEqual([
		"HULL",
		"EJECT",
		"INCOMING",
		"WAIT",
		"REQUEST CLEARANCE",
	]);
	expect(statusRows(readings, true, true).map((r) => r.text)).toContain("IRON");
	expect(statusRows(readings, false)).toHaveLength(7);
	readings.clear();
	expect(statusRows(readings, true)).toEqual([]);
});
const cabin = decodeShippedGlb("src/models/courier-deck.glb");
test("the flight export retains moving controls, screen anchors and clear sightline samples through eight degrees", async () => {
	const model = await cabin;
	model.updateMatrixWorld(true);
	for (const name of [
		"stick",
		"lever",
		"pedalL",
		"pedalR",
		"port",
		"scope",
		"starboard",
	])
		expect(model.getObjectByName(name)).toBeDefined();
	for (const side of ["left", "right", "radar"])
		for (let i = 0; i < 7; i++)
			expect(model.getObjectByName(side + i)).toBeDefined();
	const ray = new Raycaster();
	for (const degrees of [0, 2, 4, 6, 8])
		for (let a = 0; a < 360; a += degrees === 0 ? 360 : 7.5) {
			const theta = (a * Math.PI) / 180;
			const r = Math.tan((degrees * Math.PI) / 180);
			ray.set(
				new Vector3(),
				new Vector3(r * Math.cos(theta), r * Math.sin(theta), -1).normalize(),
			);
			expect(ray.intersectObject(model)).toHaveLength(0);
		}
	ray.set(new Vector3(), new Vector3(0, 0.95, -4.58).normalize());
	expect(ray.intersectObject(model).length).toBeGreaterThan(0);
});
test("each page and its physical keys remain inside the focused lens", async () => {
	const model = await cabin;
	for (const side of ["left", "right", "radar"] as const) {
		const pose = deckPose(side, 60, 1.6);
		const cam = new PerspectiveCamera(pose.fov, 1.6);
		cam.position.copy(pose.eye);
		cam.quaternion.copy(pose.rotation);
		cam.updateMatrixWorld();
		const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
		for (const id of [
			{ left: "port", right: "starboard", radar: "scope" }[side],
			side + 0,
			side + 6,
		]) {
			const matrix = screenMatrix(
				model.getObjectByName(id)!.userData.plane,
				m,
				1120,
				700,
			);
			for (const x of [0, 1])
				for (const y of [0, 1]) {
					const pt = new Vector3(x, y, 0).applyMatrix4(matrix);
					expect(pt.x).toBeGreaterThan(0);
					expect(pt.x).toBeLessThan(1120);
					expect(pt.y).toBeGreaterThan(0);
					expect(pt.y).toBeLessThan(700);
				}
		}
	}
	const a = deckPose("left", 60, 1.6),
		b = deckPose("right", 60, 1.6);
	expect(pan(a, b, 0.5).fov).toBeGreaterThan(a.fov);
	expect(pan(a, b, 1)).toEqual(b);
});
test("pilot inputs drive independent controls and release returns the stick", async () => {
	const mesh = (await cabin).clone();
	const dash = new Dashboard(mesh);
	const stick = mesh.getObjectByName("stick")!,
		lever = mesh.getObjectByName("lever")!,
		pedal = mesh.getObjectByName("pedalR")!;
	const idle = lever.position.z,
		rest = pedal.position.z;
	dash.drive(1, 1, 1, 0.5, 1 / 60);
	expect(stick.rotation.x).toBeLessThan(0.31);
	expect(pedal.position.z).toBeGreaterThan(rest - 0.046);
	expect(stick.rotation.x).not.toBe(0);
	expect(lever.position.z).toBeLessThan(idle);
	expect(pedal.position.z).toBeLessThan(rest);
	dash.drive(0, 0, 0, 0, 1 / 60);
	expect(stick.rotation.x).toBeGreaterThan(0);
	for (let i = 0; i < 120; i++) dash.drive(0, 0, 0, 0, 1 / 60);
	expect(stick.rotation.x).toBeCloseTo(0, 5);
	expect(lever.position.z).toBeCloseTo(idle);
});
test("dragging each grip only commands its own axes and clamps to full travel", () => {
	expect(dragInput("stick", 0.5, 2)).toEqual({
		pitch: 1,
		roll: 0.5,
		yaw: 0,
		trim: 0,
	});
	expect(dragInput("lever", 0.2, -2).trim).toBe(1);
	expect(dragInput("pedalL", 0, -1).yaw).toBe(-1);
	expect(dragInput("pedalR", 0, -1).yaw).toBe(1);
});
test("a pointer can reach each flight control without hitting trim", async () => {
	const mesh = await cabin;
	mesh.updateMatrixWorld(true);
	const pose = deckPose("controls", 60, 1.6);
	for (const name of ["lever", "stick", "pedalL", "pedalR"]) {
		const point = mesh.getObjectByName(name)!.position.clone();
		if (name === "stick") point.y += 0.17;
		const ray = new Raycaster(pose.eye, point.sub(pose.eye).normalize());
		expect(ray.intersectObject(mesh)[0].object.parent?.name).toBe(name);
	}
});

test("normal and wide lenses keep the radar centred and every display on the bezel", async () => {
	const model = await cabin;
	for (const [width, height] of [
		[1120, 700],
		[1920, 1080],
	]) {
		for (const fov of [60, 80]) {
			const cam = new PerspectiveCamera(fov, width / height);
			for (const id of ["port", "scope", "starboard"]) {
				const corners = model.getObjectByName(id)!.userData.plane;
				const m = screenMatrix(corners, cam.projectionMatrix, width, height);
				for (const [i, x, y] of [
					[0, 0, 0],
					[3, 1, 0],
					[6, 0, 1],
				]) {
					const q = new Vector3().fromArray(corners, i).project(cam);
					const point = new Vector3(x, y, 0).applyMatrix4(m);
					expect(point.x).toBeCloseTo(((1 + q.x) * width) / 2);
					expect(point.y).toBeCloseTo(((1 - q.y) * height) / 2);
				}
				if (id === "scope")
					expect(new Vector3(0.5, 0.5, 0).applyMatrix4(m).x).toBeCloseTo(
						width / 2,
					);
			}
		}
	}
});
test("outer selectors have clear faces and fixed stick screws stay in the housing", async () => {
	const mesh = (await cabin).clone();
	mesh.updateMatrixWorld(true);
	const stick = mesh.getObjectByName("stick")!;
	for (const x of [-0.077, 0.077])
		for (const z of [-0.145, 0.149]) {
			const ray = new Raycaster(
				stick.position.clone().add(new Vector3(x, 0.13, z)),
				new Vector3(0, -1, 0),
			);
			expect(ray.intersectObject(mesh)[0].object.parent?.name).toBe("shell");
		}
	for (const side of ["left", "right"] as const) {
		const eye = deckPose(side, 60, 1.6).eye;
		for (const key of [0, 6]) {
			const corners = mesh.getObjectByName(side + key)!.userData.plane;
			const a = new Vector3().fromArray(corners);
			const u = new Vector3().fromArray(corners, 3).sub(a);
			const v = new Vector3().fromArray(corners, 6).sub(a);
			for (const dx of [0.1, 0.9])
				for (const dy of [0.1, 0.9]) {
					const p = a.clone().addScaledVector(u, dx).addScaledVector(v, dy);
					const ray = new Raycaster(
						eye,
						p.clone().sub(eye).normalize(),
						0,
						p.distanceTo(eye) - 0.001,
					);
					expect(ray.intersectObject(mesh).length).toBe(0);
				}
		}
	}
});

test("the seat throttle is the only lever and stays reachable throughout travel", async () => {
	const model = (await cabin).clone();
	expect(model.getObjectByName("panelThrottle")).toBeUndefined();
	const dashboard = new Dashboard(model);
	model.scale.setScalar(1);
	const eye = deckPose("controls", 60, 1.6).eye;
	const lever = model.getObjectByName("lever")!;
	for (const level of [0, 0.25, 0.5, 0.75, 1]) {
		dashboard.drive(level, 0, 0, 0, 1 / 60);
		model.updateMatrixWorld(true);
		const ray = new Raycaster(eye, lever.position.clone().sub(eye).normalize());
		expect(ray.intersectObject(model)[0].object.parent?.name).toBe("lever");
	}
});

test("radar tracking chooses a useful scale without extending detection", () => {
	const radar = new Radar();
	radar.press(3);
	expect(radar.radius(10000, 2)).toBe(10);
	expect(radar.radius(10000, 9.5)).toBe(100);
	expect(radar.radius(10000)).toBe(10000);
	radar.press(1);
	expect(radar.tracking).toBe(false);
	expect(radar.radius(10000, 1)).toBe(1000);
	radar.press(2);
	expect(radar.radius(10000)).toBe(10000);
});

test("radar filters preserve selection and reset clears only plot settings", () => {
	const radar = new Radar();
	const data: RadarData = {
		range: 10000,
		project: () => {
			throw new Error("unexpected rescale");
		},
		traffic: [
			{ id: "one", kind: "ship", scannerClass: "hostile" },
			{ id: "two", kind: "ship", scannerClass: "civilian" },
		],
		contacts: ["one", "two", "base", "rock"].map((id) => ({
			id,
			selected: id === "base",
			distanceKm: 1,
			baseXPercent: 50,
			baseYPercent: 50,
			tipOffsetPx: 0,
		})),
	};
	const shown = () => radar.plot(data).rows.map((c) => c.id);
	radar.press(4);
	expect(shown()).toEqual(["one", "two", "base"]);
	radar.press(4);
	expect(shown()).toEqual(["one", "base"]);
	radar.press(4);
	expect(shown()).toEqual(["base", "rock"]);
	radar.press(5);
	expect(radar.top).toBe(true);
	radar.press(3);
	radar.press(6);
	expect(radar.top).toBe(false);
	expect(radar.tracking).toBe(false);
	expect(shown()).toHaveLength(4);
	expect(radar.plot(data).selected?.id).toBe("base");
});

test("a focused page has the proportions of its glass in the shipped model", async () => {
	const model = await cabin;
	for (const id of ["port", "starboard"]) {
		const plane = model.getObjectByName(id)!.userData.plane;
		const edge = (i: number) =>
			new Vector3()
				.fromArray(plane, i)
				.distanceTo(new Vector3().fromArray(plane));
		expect(pageSize.width / pageSize.height).toBeCloseTo(edge(3) / edge(6), 2);
	}
});

test("the adopted deck casts shadow everywhere and keeps its lamps inside the emissive ceiling", async () => {
	const model = (await decodeShippedGlb("src/models/courier-deck.glb")).clone();
	const lamp = (name: string) => {
		let found: { emissiveIntensity: number } | undefined;
		model.traverse((o) => {
			const m = (
				o as { material?: { name: string; emissiveIntensity: number } }
			).material;
			if (m?.name === name) found = m;
		});
		return found!;
	};
	const before =
		lamp("C2 lamp • saffron").emissiveIntensity /
		lamp("C2 lamp • cyan").emissiveIntensity;
	expect(lamp("C2 lamp • saffron").emissiveIntensity).toBeGreaterThan(
		EMISSIVE_CEILING,
	);
	adoptDeck(model);
	const peaks: number[] = [];
	let meshes = 0;
	model.traverse((o) => {
		const mesh = o as {
			isMesh?: boolean;
			castShadow?: boolean;
			receiveShadow?: boolean;
		};
		if (mesh.isMesh) {
			meshes++;
			expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
		}
		const m = (o as { material?: { emissiveIntensity?: number } }).material;
		if (m?.emissiveIntensity !== undefined) peaks.push(m.emissiveIntensity);
	});
	expect(meshes).toBeGreaterThan(0);
	expect(Math.max(...peaks)).toBeLessThanOrEqual(EMISSIVE_CEILING);
	expect(
		lamp("C2 lamp • saffron").emissiveIntensity /
			lamp("C2 lamp • cyan").emissiveIntensity,
	).toBeCloseTo(before, 6);
});

test("a newly fitted or resized deck needs a projection even without a pan", () => {
	const motion = new DeckMotion();
	for (const aspect of [1.6, 1.2]) {
		const forward = deckPose(null, 60, aspect);
		motion.aim(forward, true);
		expect(motion.needsProjection).toBe(true);
		expect(motion.step()).toBe(forward);
		expect(motion.needsProjection).toBe(false);
	}
});
