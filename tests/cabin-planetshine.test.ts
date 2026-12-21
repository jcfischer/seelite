import { expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { canopyTransmission } from "../src/cabin-planetshine";
import { v3 } from "../src/vec3";

test("the same world ray enters one roll and falls below the opposite sill", () => {
	const axis = new Vector3(0, 0, 1);
	const ray = v3(1, 0, -1);
	expect(
		canopyTransmission(
			ray,
			new Quaternion().setFromAxisAngle(axis, -Math.PI / 2),
		),
	).toBe(1);
	expect(
		canopyTransmission(
			ray,
			new Quaternion().setFromAxisAngle(axis, Math.PI / 2),
		),
	).toBe(0);
});

test("the sill feathers and the rear bulkhead blocks", () => {
	const upright = new Quaternion();
	expect(canopyTransmission(v3(0, 0, -1), upright)).toBeGreaterThan(0);
	expect(canopyTransmission(v3(0, 0, -1), upright)).toBeLessThan(1);
	expect(canopyTransmission(v3(0, 1, 1), upright)).toBe(0);
	expect(canopyTransmission(v3(), upright)).toBe(0);
});
