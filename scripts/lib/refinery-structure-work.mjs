import { strictEqual } from "node:assert";

/** Require the complete approved structure's additional submitted work. */
export function assertRefineryStructureWork(form, before, after) {
	const triangles = { a: 1692, b: 8400, c: 2328, d: 1656 }[form];
	strictEqual(after.calls - before.calls, 4, `${form}: added draw calls`);
	strictEqual(
		after.triangles - before.triangles,
		triangles,
		`${form}: added triangles`,
	);
}
