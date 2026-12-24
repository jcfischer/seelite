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
	const sill = (9 * Math.PI) / 180;
	const atSill = v3(0, -Math.sin(sill), -Math.cos(sill));
	expect(canopyTransmission(atSill, upright)).toBeGreaterThan(0);
	expect(canopyTransmission(atSill, upright)).toBeLessThan(1);
	expect(canopyTransmission(v3(0, 0, -1), upright)).toBe(1);
	expect(canopyTransmission(v3(0, -0.3, -1), upright)).toBe(0);
	expect(canopyTransmission(v3(0, 1, 1), upright)).toBe(0);
	expect(canopyTransmission(v3(), upright)).toBe(0);
});

test("the Courier A side housings close the beam and the glass above them opens", () => {
	const upright = new Quaternion();
	const at = (elevationDeg: number) => {
		const e = (elevationDeg * Math.PI) / 180;
		return v3(Math.cos(e), Math.sin(e), 0);
	};
	expect(canopyTransmission(at(10), upright)).toBe(0);
	expect(canopyTransmission(at(25), upright)).toBe(0);
	expect(canopyTransmission(at(45), upright)).toBeGreaterThan(0.9);
});
