import type { CarrierKey } from "./carrier-key";
import { displayAmount } from "./commodity-pools";
import { money } from "./exact-amount";
import type { RefineryConsole, RefineryJobRow } from "./live-cockpit";
import { commodity } from "./market";
import { oreGood } from "./ore-goods";
import {
	productUnits,
	type RefineryQueue,
	type RefineryQuote,
	refineryCollectable,
	refineryFinished,
} from "./refinery";
import {
	collectRefineryEnvelope,
	refineryQuoteAt,
	submitRefineryEnvelope,
} from "./refinery-pricing";
import type { CommanderRecord, SaveEnvelope } from "./save-envelope";
import type { SaveStore } from "./save-store";
import {
	advanceTo,
	type stationServices,
	type WorldState,
	withRefineryQueue,
} from "./world-state";

/** The docked station, as far as the refinery desk reads it. */
export interface RefineryDock {
	station: { type: string };
	galaxyIndex: number;
	stationKey: CarrierKey;
}

/** What the refinery desk asks of the game it is docked in. */
export interface RefineryHost {
	dock(): RefineryDock | null;
	world(): WorldState;
	gameTime(): number;
	cargo(): Readonly<Record<string, number>>;
	commanderRecord(): CommanderRecord;
	saveStore(): Pick<SaveStore, "commit"> | null;
	txSeq(): number;
	setTxSeq(txSeq: number): void;
	adopt(world: WorldState, commander: CommanderRecord["state"]): void;
	refresh(): void;
}

/** A refinery tab's press. */
export type RefineryAction = "view-submit" | "view-jobs" | "quote" | "submit";

/** The docked refinery console: what the pilot picked, the quote it holds and the save it waits on. */
export class RefineryDesk {
	view: "submit" | "jobs" = "submit";
	good = "";
	tonnes = 1;
	quote: RefineryQuote | null = null;
	saving = false;
	notice: string | null = null;

	constructor(private readonly host: RefineryHost) {}

	get key(): string {
		return `${this.view}|${this.good}|${this.tonnes}|${this.quote?.signature ?? ""}|${this.saving ? "saving" : ""}|${this.notice ?? ""}`;
	}

	chooseGood(good: string): void {
		this.good = good;
		this.quote = null;
		this.notice = null;
		this.host.refresh();
	}

	setTonnes(tonnes: number): void {
		if (Number.isSafeInteger(tonnes) && tonnes >= 1) this.tonnes = tonnes;
	}

	console(
		context: RefineryDock,
		services: ReturnType<typeof stationServices> | undefined,
	): RefineryConsole | null {
		if (context.station.type !== "refinery") return null;
		const world = advanceTo(this.host.world(), this.host.gameTime());
		const queue =
			world.galaxies[context.galaxyIndex].refineries[context.stationKey];
		const ore = Object.entries(this.host.cargo())
			.filter(([name, tonnes]) => oreGood(name) !== undefined && tonnes > 0)
			.map(([good, tonnes]) => ({ good, tonnes }));
		const selected = ore.some((line) => line.good === this.good)
			? this.good
			: (ore[0]?.good ?? "");
		const held = this.quote?.station === context.stationKey ? this.quote : null;
		let stale =
			held !== null && (held.good !== selected || held.tonnes !== this.tonnes);
		if (held && !stale) {
			const fresh = refineryQuoteAt(
				{ world, commander: this.host.commanderRecord() },
				context.galaxyIndex,
				context.stationKey,
				held.good,
				held.tonnes,
			);
			stale = !fresh.ok
				? fresh.reason !== "processing-offline"
				: fresh.quote.signature !== held.signature;
		}
		const online = services?.exclusive !== false;
		const jobs: RefineryJobRow[] = (queue?.jobs ?? []).map((job) => {
			let status = "Paused";
			if (refineryFinished(job)) status = "Ready";
			else if (online) status = "Processing";
			return {
				id: job.id,
				good: job.good,
				tonnes: job.tonnes,
				product: job.product,
				output: productAmount(job.outputGrams, job.product),
				status,
				workLeft: job.work,
				percent: Math.round((1 - job.work / job.totalWork) * 100),
			};
		});
		return {
			view: this.view,
			online,
			saving: this.saving,
			notice: this.notice,
			ore,
			selected,
			tonnes: this.tonnes,
			quote: held
				? {
						good: held.good,
						tonnes: held.tonnes,
						product: held.product,
						output: productAmount(held.outputGrams, held.product),
						fee: `${displayAmount(money.parse(held.fee)).toLocaleString("en", { maximumFractionDigits: 3 })} Cr`,
						position: held.position,
						workS: held.workAhead,
						stale,
					}
				: null,
			jobs,
			queueCount: queue?.jobs.length ?? 0,
			collectable: collectables(queue),
			pooled: Object.entries(queue?.pool ?? {}).map(([product, balance]) => ({
				product,
				text: productAmount(balance.grams, product),
			})),
		};
	}

	action(action: RefineryAction): void {
		if (this.saving) return;
		if (action === "view-submit" || action === "view-jobs") {
			this.view = action === "view-jobs" ? "jobs" : "submit";
			this.host.refresh();
			return;
		}
		if (action === "quote") {
			this.reviewQuote();
			return;
		}
		void this.submit();
	}

	async collect(product: string): Promise<void> {
		if (this.saving) return;
		const context = this.host.dock();
		if (!context || context.station.type !== "refinery") return;
		const store = this.host.saveStore();
		if (!store) {
			this.notice = "Saving is unavailable here; nothing was committed.";
			this.host.refresh();
			return;
		}
		const galaxyIndex = context.galaxyIndex;
		const stationKey = context.stationKey;
		const txSeq = this.host.txSeq();
		const checkpoint = this.host.commanderRecord().dockedAt !== null;
		this.saving = true;
		this.notice = "Saving… the collection commits as one transaction.";
		this.host.refresh();
		let units = 0;
		try {
			const outcome = await store.commit({
				txSeq,
				checkpoint,
				apply: (envelope) => {
					const collected = collectRefineryEnvelope(
						envelope,
						galaxyIndex,
						stationKey,
						product,
					);
					if (!collected.ok) throw new Error(collected.sentence);
					units = collected.units;
					return collected.envelope;
				},
				adopt: (committed) =>
					this.adoptCommitted(committed, galaxyIndex, stationKey),
			});
			if (outcome === "committed")
				this.notice = `Collection saved. ${units} ${commodity(product).unit} ${product} aboard.`;
			else if (outcome === "stale")
				this.notice =
					"That transaction already succeeded or changed. Review the jobs again.";
			else if (outcome === "uncertain")
				this.notice =
					"The save is uncertain; reload before retrying. Nothing further is written.";
			else this.notice = "Save failed. Nothing committed. Retry when ready.";
		} catch (error) {
			this.notice = `${
				error instanceof Error ? error.message : String(error)
			} Nothing committed.`;
		} finally {
			this.saving = false;
			this.host.refresh();
		}
	}

	selectedGood(): string {
		const aboard = Object.entries(this.host.cargo())
			.filter(([name, tonnes]) => oreGood(name) !== undefined && tonnes > 0)
			.map(([good]) => good);
		return aboard.includes(this.good) ? this.good : (aboard[0] ?? "");
	}

	reviewQuote(): void {
		const context = this.host.dock();
		if (!context || context.station.type !== "refinery") return;
		const good = this.selectedGood();
		if (!good) {
			this.quote = null;
			this.notice = "No ore is aboard.";
		} else {
			const world = advanceTo(this.host.world(), this.host.gameTime());
			const result = refineryQuoteAt(
				{ world, commander: this.host.commanderRecord() },
				context.galaxyIndex,
				context.stationKey,
				good,
				this.tonnes,
			);
			if (result.ok) {
				this.quote = result.quote;
				this.notice = "Quote ready. Submission is final once saved.";
			} else {
				this.quote = null;
				this.notice = result.sentence;
			}
		}
		this.host.refresh();
	}

	async submit(): Promise<void> {
		const quote = this.quote;
		if (!quote || this.saving) return;
		const context = this.host.dock();
		if (!context || context.station.type !== "refinery") return;
		if (quote.good !== this.selectedGood() || quote.tonnes !== this.tonnes) {
			this.quote = null;
			this.notice =
				"The quote changed. Review the updated quote before confirming.";
			this.host.refresh();
			return;
		}
		const store = this.host.saveStore();
		if (!store) {
			this.notice = "Saving is unavailable here; nothing was committed.";
			this.host.refresh();
			return;
		}
		const galaxyIndex = context.galaxyIndex;
		const stationKey = context.stationKey;
		const txSeq = this.host.txSeq();
		const checkpoint = this.host.commanderRecord().dockedAt !== null;
		this.saving = true;
		this.notice = "Saving… ore, credits and the job commit together.";
		this.host.refresh();
		try {
			const outcome = await store.commit({
				txSeq,
				checkpoint,
				apply: (envelope) => {
					const submitted = submitRefineryEnvelope(
						envelope,
						galaxyIndex,
						quote,
						envelope.world.gameTime,
					);
					if (!submitted.ok) throw new Error(submitted.sentence);
					return submitted.envelope;
				},
				adopt: (committed) =>
					this.adoptCommitted(committed, galaxyIndex, stationKey),
			});
			if (outcome === "committed") {
				this.quote = null;
				this.view = "jobs";
				this.notice = "Submission saved. Your job is in the queue.";
			} else if (outcome === "stale") {
				this.quote = null;
				this.notice =
					"That transaction already succeeded or the quote changed. Review it again.";
			} else if (outcome === "uncertain") {
				this.notice =
					"The save is uncertain; reload before retrying. Nothing further is written.";
			} else {
				this.notice = "Save failed. Nothing committed. Retry when ready.";
			}
		} catch (error) {
			this.notice = `${
				error instanceof Error ? error.message : String(error)
			} Nothing committed.`;
		} finally {
			this.saving = false;
			this.host.refresh();
		}
	}

	private adoptCommitted(
		committed: SaveEnvelope,
		galaxyIndex: number,
		stationKey: CarrierKey,
	): void {
		const queue = committed.world.galaxies[galaxyIndex].refineries[stationKey];
		const world = queue
			? withRefineryQueue(
					advanceTo(this.host.world(), this.host.gameTime()),
					galaxyIndex,
					stationKey,
					queue,
				)
			: this.host.world();
		this.host.setTxSeq(committed.commander.txSeq);
		this.host.adopt(world, committed.commander.state);
	}
}

function productAmount(grams: number, product: string): string {
	const units = productUnits(grams, product);
	return `${units.toLocaleString("en", { maximumFractionDigits: 3 })} ${commodity(product).unit} ${product}`;
}

function collectables(
	queue: RefineryQueue | undefined,
): RefineryConsole["collectable"] {
	const products = [
		...new Set(
			(queue?.jobs ?? [])
				.filter((job) => refineryFinished(job))
				.map((job) => job.product),
		),
		...Object.keys(queue?.pool ?? {}),
	];
	return [...new Set(products)].map((product) => {
		const units = refineryCollectable(queue, product);
		const finished = (queue?.jobs ?? []).some(
			(job) => job.product === product && refineryFinished(job),
		);
		return {
			product,
			units,
			finished,
			text: `${units.toLocaleString("en")} ${commodity(product).unit} ${product}`,
		};
	});
}
