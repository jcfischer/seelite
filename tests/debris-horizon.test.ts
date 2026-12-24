import { expect, test } from "bun:test";
import { fieldCentre } from "../src/asteroid-field";
import { debrisFields, debrisRocks } from "../src/debris-field";
import { DebrisHorizon } from "../src/debris-horizon";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { add, v3 } from "../src/vec3";

test("the full debris lane is visible on the far side of the cruise arrival and defers to nearby draws", () => {
	const record = generateGalaxy(0x5ee11e, 0).systems[3];
	const plans = debrisFields(record, generateContents(record));
	const view = new DebrisHorizon(record, plans);
	view.update(v3(), 0, 1000, []);
	expect(view.points.visible).toBe(false);
	const at = add(fieldCentre(plans[0], 0), v3(0, 0, -112));
	for (let i = 0; i < plans.length; i++) view.update(at, 0, 1000, []);
	expect(view.points.visible).toBe(true);
	expect(view.points.isMesh).toBe(true);
	expect(view.points.geometry.index!.count).toBe(24);
	const pos = view.points.geometry.getAttribute("anchor");
	let index = 0;
	for (const plan of plans) {
		const rocks = debrisRocks(record, plan);
		expect(pos.getZ(index)).toBeCloseTo(
			rocks[0].anchor.z + plan.offsetKm!.z,
			3,
		);
		index += rocks.length;
	}
	expect(view.points.geometry.instanceCount).toBe(index);
	view.update(at, 0, 1000, [
		{ plan: plans[0], meshesInstalled: true },
		{ plan: plans[1], meshesInstalled: false },
	]);
	expect(view.points.material.uniforms.mounted.value[0]).toBe(1);
	expect(view.points.material.uniforms.mounted.value[1]).toBe(0);
	view.update(at, 0, 1000, []);
	expect(view.points.material.uniforms.mounted.value[0]).toBe(0);
	view.dispose();
});
