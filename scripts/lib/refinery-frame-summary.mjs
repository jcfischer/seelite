import { NAV_FRAME_BUDGET_MS, LATE_FRAME_MS } from "./mining-nav-budget.mjs";

export function summary(samples) {
	if (!samples.length || samples.some((x) => !Number.isFinite(x) || x < 0))
		throw Error("invalid timing samples");
	const sorted = samples.toSorted((a, b) => a - b);
	return {
		count: samples.length,
		p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
		p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
		maxMs: sorted.at(-1),
		overReference: samples.filter((x) => x > NAV_FRAME_BUDGET_MS).length,
		overLate: samples.filter((x) => x > LATE_FRAME_MS).length,
	};
}

export function summarizeBlock(prepared, result) {
	const production = result.steps.filter((s) => !s.done);
	return {
		...prepared,
		...result,
		frame: result.intervals.length ? summary(result.intervals) : null,
		callback: result.callbackIntervals.length
			? summary(result.callbackIntervals)
			: null,
		warmFrame: summary(prepared.warmIntervals),
		work: result.calls.length ? summary(result.calls.map((s) => s.ms)) : null,
		step: production.length ? summary(production.map((s) => s.ms)) : null,
		finalStep: result.steps.filter((s) => s.done),
		overruns: result.intervals.flatMap((ms, index) =>
			ms > NAV_FRAME_BUDGET_MS
				? [
						{
							index,
							ms,
							calls: result.frameCalls[index - 1] ?? [],
							setup: index === 0,
						},
					]
				: [],
		),
		callbackOverruns: result.callbackIntervals.flatMap((ms, index) =>
			ms > NAV_FRAME_BUDGET_MS
				? [{ index, ms, calls: result.frameCalls[index] }]
				: [],
		),
	};
}
