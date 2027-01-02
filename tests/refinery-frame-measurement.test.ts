import { expect, test } from "bun:test";
import { summarizeBlock } from "../scripts/lib/refinery-frame-summary.mjs";

function failedBlock(intervals = [17, 26]) {
	return {
		intervals,
		callbackIntervals: intervals,
		frameCalls: intervals.map(() => []),
		calls: [],
		steps: [],
		failures: ["replay did not complete and resume in sample window"],
	};
}

for (const intervals of [[17, 26], []]) {
	test(`a failed block with ${intervals.length} intervals and no authority calls keeps its raw evidence`, () => {
		const prepared = { warmIntervals: [16, 17] };
		const result = failedBlock(intervals);
		const saved = JSON.parse(JSON.stringify(summarizeBlock(prepared, result)));
		expect(saved.calls).toEqual([]);
		expect(saved.work).toBeNull();
		expect(saved.step).toBeNull();
		expect(saved.failures).toEqual(result.failures);
		expect(saved.intervals).toEqual(intervals);
		expect(saved.callbackIntervals).toEqual(intervals);
		expect(saved.frameCalls).toEqual(result.frameCalls);
		expect(saved.overruns.map((s: { ms: number }) => s.ms)).toEqual(intervals);
		if (!intervals.length) {
			expect(saved.frame).toBeNull();
			expect(saved.callback).toBeNull();
		}
	});
}

test("a valid block keeps work percentiles, finalization and preceding-callback overrun attribution", () => {
	const calls = [{ ms: 2 }, { ms: 5 }];
	const result = {
		...failedBlock(),
		intervals: [16, 17, 26],
		callbackIntervals: [17, 16, 26],
		calls,
		frameCalls: [[calls[0]], [calls[1]], []],
		steps: [
			{ ms: 1, done: false },
			{ ms: 2, done: true },
		],
		failures: [],
	};
	const saved = summarizeBlock({ warmIntervals: [16, 17] }, result);
	expect(saved.work).toEqual({
		count: 2,
		p50Ms: 2,
		p95Ms: 5,
		maxMs: 5,
		overReference: 0,
		overLate: 0,
	});
	expect(saved.frame).toEqual({
		count: 3,
		p50Ms: 17,
		p95Ms: 26,
		maxMs: 26,
		overReference: 2,
		overLate: 1,
	});
	expect(saved.step?.count).toBe(1);
	expect(saved.finalStep).toEqual([{ ms: 2, done: true }]);
	expect(saved.overruns).toEqual([
		{ index: 1, ms: 17, calls: [calls[0]], setup: false },
		{ index: 2, ms: 26, calls: [calls[1]], setup: false },
	]);
	expect(saved.callbackOverruns).toEqual([
		{ index: 0, ms: 17, calls: [calls[0]] },
		{ index: 2, ms: 26, calls: [] },
	]);
});
