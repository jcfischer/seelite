import { expect, test } from "bun:test";
import { RING_INNER, RING_OUTER, RING_RADIUS } from "../src/ring-frame";

test("a ring mining wake sits 45 percent of the way across the visible annulus", () => {
	expect((RING_RADIUS - RING_INNER) / (RING_OUTER - RING_INNER)).toBeCloseTo(
		0.45,
		12,
	);
});
