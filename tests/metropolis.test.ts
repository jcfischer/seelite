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
