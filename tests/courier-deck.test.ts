import { expect, test } from "bun:test";
import { pages, step } from "../src/courier-deck/layout";
import { statusRows } from "../src/courier-deck/status";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { PerspectiveCamera, Raycaster, Vector3 } from "three";
import { deckPose, pan, screenMatrix } from "../src/courier-deck/motion";
import { Dashboard } from "../src/courier-deck/model";
import { dragInput } from "../src/courier-deck/hands";
test("the first softkey on each side returns to that instrument", () => {
	expect(pages.left.map((p) => p.title)).toEqual([
		"Flight",
		"Systems",
		"Drive",
		"Tuning",
		"Commander",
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
		expect(step(side, 0, -1, true)).toBe(6);
		expect(step(side, 6, 1, true)).toBe(0);
	}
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
test("the flight export retains moving controls, screen anchors and a clear eight-degree cone", async () => {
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
	for (const side of ["left", "right"])
		for (let i = 0; i < 7; i++)
			expect(model.getObjectByName(side + i)).toBeDefined();
	const ray = new Raycaster();
	for (let a = 0; a < 360; a += 15) {
		const theta = (a * Math.PI) / 180;
		const r = Math.tan((8 * Math.PI) / 180);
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
	for (const side of ["left", "right"] as const) {
		const pose = deckPose(side, 60, 1.6);
		const cam = new PerspectiveCamera(pose.fov, 1.6);
		cam.position.copy(pose.eye);
		cam.quaternion.copy(pose.rotation);
		cam.updateMatrixWorld();
		const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
		for (const id of [
			side === "left" ? "port" : "starboard",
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
	dash.drive(1, 1, 1, 0.5);
	expect(stick.rotation.x).not.toBe(0);
	expect(lever.position.z).toBeLessThan(idle);
	expect(pedal.position.z).toBeLessThan(rest);
	dash.drive(0, 0, 0, 0);
	expect(stick.rotation.x).toEqual(0);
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
