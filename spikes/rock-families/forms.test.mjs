import { expect, test } from "bun:test";
import { form } from "./forms.mjs";

test("six distinct deterministic shapes with finite normals and colour stay inside one rock radius", () => {
	const signatures = new Set();
	for (let i = 0; i < 6; i++) {
		const g = form(i, 32);
		const { position, normal, color } = g.attributes;
		expect(position.count).toBe(color.count);
		expect(normal.array.every(Number.isFinite)).toBe(true);
		expect(color.array.every((v) => v >= 0 && v <= 1)).toBe(true);
		const radii = Array.from({ length: position.count }, (_, j) =>
			Math.hypot(position.getX(j), position.getY(j), position.getZ(j)),
		);
		expect(Math.max(...radii)).toBeCloseTo(1, 5);
		expect(Math.min(...radii)).toBeGreaterThan(0.1);
		expect(form(i, 32).attributes.position.array).toEqual(position.array);
		signatures.add(radii.slice(0, 30).join());
	}
	expect(signatures.size).toBe(6);
});
