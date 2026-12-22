import { expect, test } from "bun:test";
import { pages, step } from "../src/courier-deck/layout";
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
import { NodeIO } from "@gltf-transform/core";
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
import { statusRows } from "../src/courier-deck/status";
test("the strip keeps active warnings across zoom and Systems retains every original line", () => {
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
