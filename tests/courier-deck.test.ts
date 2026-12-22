import { expect, test } from "bun:test";
import { pages, step } from "../src/courier-deck/layout";
import { NodeIO } from "@gltf-transform/core";
import { statusRows } from "../src/courier-deck/status";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { buildCanopy, canopyMount } from "../src/courier-deck/canopy";
import { Box3, Group, Mesh, Raycaster, Vector3 } from "three";
import {
	COCKPIT_MODEL_EYE_M,
	COCKPIT_MODEL_PITCH_RAD,
} from "../src/cockpit-model";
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
test("the shipped dashboard has a contoured rim and three recessed display wells", async () => {
	const doc = await new NodeIO().read(
		new URL("../src/models/courier-deck.glb", import.meta.url).pathname,
	);
	const root = doc.getRoot();
	expect(root.listTextures().length).toBe(1);
	expect(root.listNodes().map((n) => n.getName())).toEqual([
		"glare-shield",
		"port",
		"scope",
		"starboard",
	]);
	for (const node of root.listNodes()) {
		const p = node.getMesh()!.listPrimitives()[0].getAttribute("POSITION")!;
		expect(p.getMax([])[2] - p.getMin([])[2]).toBeGreaterThan(0.006);
	}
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
test("both original canopy hoops and the outboard ribs survive the dashboard swap", async () => {
	const source = await decodeShippedGlb("src/models/courier-cockpit.glb");
	const steel = source.getObjectByName("weathered-blue-steel") as Mesh;
	const count = steel.geometry.index!.count;
	const frame = buildCanopy(source);
	const hoops = frame.getObjectByName(steel.name) as Mesh;
	frame.updateMatrixWorld(true);
	const eye = new Vector3(...COCKPIT_MODEL_EYE_M);
	const forward = new Vector3(0, 0, -1).applyAxisAngle(
		new Vector3(1, 0, 0),
		-COCKPIT_MODEL_PITCH_RAD,
	);
	expect(new Raycaster(eye, forward).intersectObject(frame)).toHaveLength(0);
	for (const sign of [-1, 1]) {
		const throughHoop = new Vector3(sign * 2.5, -1.02, -3.02)
			.sub(eye)
			.normalize();
		const throughRib = new Vector3(sign * 3.05, -0.55, -2.55)
			.sub(eye)
			.normalize();
		expect(
			new Raycaster(eye, throughHoop).intersectObject(hoops).length,
		).toBeGreaterThan(0);
		expect(
			new Raycaster(eye, throughRib).intersectObject(
				frame.getObjectByName("graphite-housings")!,
			).length,
		).toBeGreaterThan(0);
	}
	expect(hoops.material).toBe(steel.material);
	expect(steel.geometry.index!.count).toBe(count);
	expect(frame.children.some((o) => o.name.startsWith("screen-"))).toBe(false);
	const box = new Box3().setFromObject(frame);
	expect(box.min.x).toBeLessThan(-3.5);
	expect(box.max.x).toBeGreaterThan(3.5);
	expect(box.min.z).toBeLessThan(-4.2);
	expect(box.min.y).toBeGreaterThan(-2.3);
});

test("switching between the deck and the original cabin restores its hardware and keeps one frame", async () => {
	const space = new Group(),
		instruments = new Group();
	const original = await decodeShippedGlb("src/models/courier-cockpit.glb");
	original.name = "authored-cockpit";
	space.add(original);
	const switchFrame = canopyMount(space, instruments);
	switchFrame(false);
	expect(space.children.length).toBe(1);
	switchFrame(true);
	const frame = space.getObjectByName("courier-canopy")!;
	expect(frame.visible).toBe(true);
	expect(original.visible).toBe(false);
	expect(instruments.visible).toBe(false);
	switchFrame(false);
	expect(frame.visible).toBe(false);
	expect(original.visible).toBe(true);
	expect(instruments.visible).toBe(true);
	switchFrame(true);
	expect(space.children.length).toBe(2);
	expect(frame.visible).toBe(true);
});
