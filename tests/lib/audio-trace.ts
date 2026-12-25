import { expect } from "bun:test";
import APPROVED from "../fixtures/music-traces.json";

const POINTS = 40;

/** Forty samples spread over a render. Their spacing is odd, so they fall on
 *  every phase of what repeats in it. */
export function trace(x: Float32Array): number[] {
	const every = 2 * Math.floor(x.length / POINTS / 2) - 1;
	return Array.from({ length: POINTS }, (_, i) =>
		Number(x[(i + 1) * every].toPrecision(7)),
	);
}

/** The render is the approved one, to a ten-thousandth of its peak: machines
 *  differ in the last bits of a sine or an exponential, and in no more. */
export function expectApproved(name: string, x: Float32Array) {
	const want = (APPROVED as Record<string, number[]>)[name];
	const got = trace(x);
	expect(want, `${name}: ${JSON.stringify(got)}`).toBeDefined();
	const peak = Math.max(...want.map(Math.abs));
	expect(peak).toBeGreaterThan(0);
	for (let i = 0; i < POINTS; i++)
		expect(Math.abs(got[i] - want[i]), `${name} at ${i}`).toBeLessThan(
			peak * 1e-4,
		);
}
