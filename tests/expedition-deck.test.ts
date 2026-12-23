import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { addExpeditionPage, pages } from "../src/courier-deck/layout";

test("the expedition log has a key plane on the deck model and a way back", () => {
	const before = structuredClone(pages);
	addExpeditionPage();
	addExpeditionPage();
	const glb = readFileSync(
		new URL("../src/models/courier-deck.glb", import.meta.url),
	);
	const json = JSON.parse(
		glb.subarray(20, 20 + glb.readUInt32LE(12)).toString(),
	);
	const planes = json.nodes
		.filter((node: { extras?: { plane?: unknown } }) => node.extras?.plane)
		.map((node: { name: string }) => node.name);
	pages.right.forEach((page, slot) => {
		expect(planes).toContain(`right${slot}`);
		expect(pages.right.map((p) => p.title)).toContain(page.next);
	});
	expect(pages.right.filter((p) => p.title === "Expedition")).toHaveLength(1);
	pages.right.splice(0, pages.right.length, ...before.right);
});
