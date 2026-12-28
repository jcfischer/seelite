/** A piece of held-back work: `step` does one unit and says whether more
 *  remain. */
export interface PacedJob {
	step(): boolean;
}

/** How long one task may spend on held-back work before it yields. */
export const PACER_BUDGET_MS = 1.5;

/** How long the pacer waits before each task: about one 60 Hz frame, so the
 *  work lands after the next frame starts and not in the gap before it, which
 *  would stretch the frame that queued it. */
export const PACER_GAP_MS = 17;

/** Runs jobs held back from the frame that queued them, a few units per task,
 *  so building a sound's later voices does not lengthen that frame (#1663). */
export class Pacer {
	private readonly jobs: PacedJob[] = [];
	private waiting = false;

	constructor(
		private readonly wake: (run: () => void) => void = (run) =>
			setTimeout(run, PACER_GAP_MS),
		private readonly now: () => number = () => performance.now(),
	) {}

	get idle(): boolean {
		return this.jobs.length === 0;
	}

	add(job: PacedJob) {
		this.jobs.push(job);
		this.schedule();
	}

	private schedule() {
		if (this.waiting) return;
		this.waiting = true;
		this.wake(() => this.run());
	}

	run() {
		this.waiting = false;
		const start = this.now();
		while (this.jobs.length > 0) {
			if (!this.jobs[0].step()) this.jobs.shift();
			if (this.now() - start >= PACER_BUDGET_MS) break;
		}
		if (this.jobs.length > 0) this.schedule();
	}
}
