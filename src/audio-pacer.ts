/** A piece of held-back work: `step` does one unit and says whether more
 *  remain. */
export interface PacedJob {
	step(): boolean;
}

/** How long one task may spend on held-back work before it yields. */
export const PACER_BUDGET_MS = 1.5;

/** Runs jobs held back from the frame that queued them, a few units per task,
 *  so building a sound's later voices does not lengthen that frame (#1663). */
export class Pacer {
	private readonly jobs: PacedJob[] = [];
	private waiting = false;

	constructor(
		private readonly wake: (run: () => void) => void = (run) =>
			setTimeout(run, 0),
		private readonly now: () => number = () => performance.now(),
	) {}

	add(job: PacedJob) {
		this.jobs.push(job);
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
		if (this.jobs.length === 0 || this.waiting) return;
		this.waiting = true;
		this.wake(() => this.run());
	}
}
