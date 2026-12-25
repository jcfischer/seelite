import { nextInstallFrame, runInstallSlices } from "./install-slices";

const yieldFrame =
	typeof document === "undefined" ? () => Promise.resolve() : nextInstallFrame;

/** The shared four-ms install scheduler, applied to hull preparation.
 * Each geometry/ray operation is indivisible; the budget is checked between
 * them. Headless tools drain the same work without waiting for a browser.
 */
export function runHullSlices<T>(work: Generator<void, T>): Promise<T> {
	return runInstallSlices(work, { yieldFrame });
}

/** `runHullSlices` for work that is dropped once `live` is false. */
export function runHullSlicesWhile<T>(
	live: () => boolean,
	work: Generator<void, T>,
): Promise<T | undefined> {
	return runInstallSlices(work, { live, yieldFrame });
}

/** Synchronous consumers retain exactly the same geometry calculations. */
export function finishHullWork<T>(work: Generator<void, T>): T {
	let step = work.next();
	while (!step.done) step = work.next();
	return step.value;
}
