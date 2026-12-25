import { test, expect } from "bun:test";
import { rockPose } from "../src/asteroid-field";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { ringFields, ringRockAt, ringRocks } from "../src/ring-field";
import { resolveRock, rockTargetId } from "../src/rock-target";

test("a selected ring rock can leave the draw window without changing identity", () => {
	const record = generateGalaxy(0x5ee11e, 0).systems[3];
	const plan = ringFields(record, generateContents(record))[0];
	const rocks = ringRocks(record, plan).slice(0, 2);
	const target = rocks[1],
		id = rockTargetId(plan, target.slot);
	const pos = rockPose(plan, target, 500).pos;
	const lookups: number[] = [];
	const rockAt = (slot: number) => {
		lookups.push(slot);
		return ringRockAt(record, plan, slot);
	};
	expect(resolveRock([{ plan, rocks, rockAt }], id, pos, 500)?.rock).toBe(
		target,
	);
	expect(lookups).toEqual([]);
	expect(
		resolveRock([{ plan, rocks: [rocks[0]], rockAt }], id, pos, 500)?.rock,
	).toEqual(target);
	expect(lookups).toEqual([target.slot]);
	expect(resolveRock([{ plan, rocks: [] }], id, pos, 500)).toBeNull();
	expect(resolveRock([], id, pos, 500)).toBeNull();
});
