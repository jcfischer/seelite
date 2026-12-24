import { describe, expect, test } from "bun:test";
import { type CarrierKey, carrierKey } from "../src/carrier-key";
import { emptyAccount } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import { systemAt } from "../src/galaxy";
import { ORE_GOODS, oreGood } from "../src/ore-goods";
import type { RefineryJob, RefineryQueue } from "../src/refinery";
import { collectRefineryEnvelope } from "../src/refinery-pricing";
import {
	type RefineryDock,
	RefineryDesk,
	type RefineryHost,
} from "../src/refinery-desk";
import {
	type CommanderRecord,
	newCommanderRecord,
	type SaveEnvelope,
} from "../src/save-envelope";
import type { SaveCommitOp, SaveCommitOutcome } from "../src/save-store";
import { newCommander, scoopCargo } from "../src/station-commerce";
import { StationCommits } from "../src/station-commit";
import { generateContents } from "../src/system";
import {
	advanceTo,
	newWorld,
	stationServices,
	visit,
	type WorldState,
	withRefineryQueue,
} from "../src/world-state";

const SEED = 47;
const GALAXY = 0;
const ORE = "Silicate ore STD";
const OTHER_ORE = ORE_GOODS.find(
	(ore) => ore.product !== oreGood(ORE)?.product,
)!.name;

const refinery = (): { key: CarrierKey; systemIndex: number } => {
	for (let index = 0; index < 256; index++) {
		const station = generateContents(
			systemAt(SEED, GALAXY, index),
		).stations.find((s) => s.type === "refinery");
		if (station)
			return {
				key: carrierKey(index, station.localCarrierId),
				systemIndex: index,
			};
	}
	throw new Error("the seed has no refinery");
};

const { key: KEY, systemIndex: SYSTEM } = refinery();
const REFINERY: RefineryDock = {
	station: { type: "refinery" },
	galaxyIndex: GALAXY,
	stationKey: KEY,
};
const TRADE: RefineryDock = { ...REFINERY, station: { type: "trade" } };

const minedRecord = (tonnes: number, other = 0): CommanderRecord => {
	let state: CommanderRecord["state"] = {
		...newCommander("courier"),
		accounting: emptyAccount(10_000),
	};
	for (const [good, amount] of [
		[ORE, tonnes],
		[OTHER_ORE, other],
	] as const) {
		if (amount === 0) continue;
		const scooped = scoopCargo(state, good, amount, 0);
		if (!scooped.accepted) throw new Error("the ore does not fit");
		state = scooped.commander;
	}
	return { ...newCommanderRecord("courier"), state };
};

const job = (
	id: number,
	work: number,
	total: number,
	good = ORE,
): RefineryJob => {
	const ore = oreGood(good)!;
	return {
		id,
		good,
		tonnes: total,
		product: ore.product,
		outputGrams: ore.yieldGPerT * total,
		fee: money.encode(money.fromNumber(total * 2.5)),
		basis: money.encode(money.fromNumber(total * 2.5)),
		work,
		totalWork: total,
	};
};

const QUEUE: RefineryQueue = {
	accountedThrough: 0,
	nextJobId: 4,
	jobs: [job(1, 0, 4), job(2, 3, 12), job(3, 6, 8, OTHER_ORE)],
	pool: { Alloys: { grams: 2_500_000, basis: "0", unknownMass: "0" } },
};

type Store = {
	live: SaveEnvelope | null;
	ops: SaveCommitOp[];
	seen: { notice: string | null; saving: boolean; refreshes: number }[];
	readonly commitUnsettled: boolean;
	commit(op: SaveCommitOp): Promise<SaveCommitOutcome>;
};

const fixture = (
	options: {
		tonnes?: number;
		otherOre?: number;
		dock?: RefineryDock | null;
		outcome?: SaveCommitOutcome | null;
		world?: WorldState;
		gameTime?: number;
		dockedAt?: CarrierKey | null;
		cargo?: Record<string, number>;
	} = {},
) => {
	const commander = {
		...minedRecord(options.tonnes ?? 10, options.otherOre ?? 0),
		dockedAt: options.dockedAt ?? null,
	};
	const state = {
		world: options.world ?? newWorld(SEED),
		gameTime: options.gameTime ?? 0,
		commander,
		refreshes: 0,
		adopted: 0,
	};
	let desk: RefineryDesk;
	const store: Store = {
		live: { world: state.world, commander },
		ops: [],
		seen: [],
		commitUnsettled: false,
		async commit(op) {
			store.ops.push(op);
			store.seen.push({
				notice: desk.notice,
				saving: desk.saving,
				refreshes: state.refreshes,
			});
			const outcome = options.outcome ?? "committed";
			if (outcome !== "committed" || !store.live) return outcome;
			const applied = op.apply(store.live);
			const stamped = {
				world: applied.world,
				commander: { ...applied.commander, txSeq: op.txSeq + 1 },
			};
			store.live = stamped;
			op.adopt?.(stamped);
			return outcome;
		},
	};
	const host: RefineryHost = {
		dock: () => (options.dock === undefined ? REFINERY : options.dock),
		world: () => state.world,
		gameTime: () => state.gameTime,
		cargo: () => options.cargo ?? state.commander.state.cargo,
		commanderRecord: () => state.commander,
		adopt: (world, next) => {
			state.world = world;
			state.commander = { ...state.commander, state: next };
			state.adopted++;
		},
		refresh: () => {
			state.refreshes++;
		},
	};
	const commits = new StationCommits({
		saveStore: () => (options.outcome === null ? null : store),
		docked: () => state.commander.dockedAt !== null,
	});
	desk = new RefineryDesk(commits, host);
	return { desk, state, store, commits };
};

const settled = () => Bun.sleep(5);

const holdOpen = (store: Store, commits: StationCommits) => {
	const { commit } = store;
	store.commit = () => new Promise(() => {});
	void commits.run("refinery", { apply: (envelope) => envelope, adopt() {} });
	store.commit = commit;
};

describe("the refinery desk's console", () => {
	test("is absent at a station that is not a refinery", () => {
		const { desk } = fixture();
		expect(desk.console(TRADE, undefined)).toBeNull();
	});

	test("lists only ore that is aboard and selects the first line", () => {
		const { desk } = fixture({
			cargo: { Food: 3, [ORE]: 10, [OTHER_ORE]: 0 },
		});
		const view = desk.console(REFINERY, undefined);
		expect(view).toEqual({
			view: "submit",
			online: true,
			saving: false,
			notice: null,
			ore: [{ good: ORE, tonnes: 10 }],
			selected: ORE,
			tonnes: 1,
			quote: null,
			jobs: [],
			queueCount: 0,
			collectable: [],
			pooled: [],
		});
	});

	test("selects the chosen ore when it is aboard", () => {
		const { desk } = fixture({ otherOre: 5 });
		desk.chooseGood(OTHER_ORE);
		expect(desk.console(REFINERY, undefined)?.selected).toBe(OTHER_ORE);
		expect(desk.selectedGood()).toBe(OTHER_ORE);
	});

	test("prints every job, the pool and what can be collected", () => {
		const world = withRefineryQueue(newWorld(SEED), GALAXY, KEY, QUEUE);
		const { desk } = fixture({ world });
		const view = desk.console(REFINERY, { exclusive: true });
		expect(view?.online).toBe(true);
		expect(view?.queueCount).toBe(3);
		expect(view?.jobs).toEqual([
			{
				id: 1,
				good: ORE,
				tonnes: 4,
				product: "Minerals",
				output: "1.6 t Minerals",
				status: "Ready",
				workLeft: 0,
				percent: 100,
			},
			{
				id: 2,
				good: ORE,
				tonnes: 12,
				product: "Minerals",
				output: "4.8 t Minerals",
				status: "Processing",
				workLeft: 3,
				percent: 75,
			},
			{
				id: 3,
				good: OTHER_ORE,
				tonnes: 8,
				product: "Alloys",
				output: "1.6 t Alloys",
				status: "Processing",
				workLeft: 6,
				percent: 25,
			},
		]);
		expect(view?.collectable).toEqual([
			{ product: "Minerals", units: 1, finished: true, text: "1 t Minerals" },
			{ product: "Alloys", units: 2, finished: false, text: "2 t Alloys" },
		]);
		expect(view?.pooled).toEqual([{ product: "Alloys", text: "2.5 t Alloys" }]);
	});

	test("an unfinished job offers nothing to collect", () => {
		const unfinished = ORE_GOODS.find(
			(ore) => ore.product !== "Minerals" && ore.product !== "Alloys",
		)!.name;
		const world = withRefineryQueue(newWorld(SEED), GALAXY, KEY, {
			accountedThrough: 0,
			nextJobId: 2,
			jobs: [job(1, 2, 2, unfinished)],
		});
		const { desk } = fixture({ world });
		expect(desk.console(REFINERY, undefined)?.collectable).toEqual([]);
	});

	test("an exclusive service that is down pauses the unfinished jobs", () => {
		const world = withRefineryQueue(newWorld(SEED), GALAXY, KEY, QUEUE);
		const { desk } = fixture({ world });
		const view = desk.console(REFINERY, { exclusive: false });
		expect(view?.online).toBe(false);
		expect(view?.jobs.map((row) => row.status)).toEqual([
			"Ready",
			"Paused",
			"Paused",
		]);
	});

	test("a reviewed quote is printed with its fee, place and work ahead", () => {
		const { desk } = fixture();
		desk.setTonnes(4);
		desk.reviewQuote();
		expect(desk.console(REFINERY, undefined)?.quote).toEqual({
			good: ORE,
			tonnes: 4,
			product: "Minerals",
			output: "1.6 t Minerals",
			fee: "4.704 Cr",
			position: 1,
			workS: 4,
			stale: false,
		});
	});

	test("a quote another refinery gave is not shown", () => {
		const { desk } = fixture();
		desk.reviewQuote();
		desk.quote = {
			...desk.quote!,
			station: carrierKey(SYSTEM + 1, "station-trade"),
		};
		expect(desk.console(REFINERY, undefined)?.quote).toBeNull();
	});

	test("a quote goes stale when the tonnes or the selected ore change", () => {
		const { desk } = fixture({ otherOre: 5 });
		desk.setTonnes(4);
		desk.reviewQuote();
		desk.setTonnes(5);
		expect(desk.console(REFINERY, undefined)?.quote?.stale).toBe(true);
		desk.setTonnes(4);
		desk.good = OTHER_ORE;
		expect(desk.console(REFINERY, undefined)?.quote?.stale).toBe(true);
	});

	test("a quote goes stale when the refinery would now price it differently", () => {
		const { desk, state } = fixture();
		desk.reviewQuote();
		state.world = withRefineryQueue(newWorld(SEED), GALAXY, KEY, QUEUE);
		expect(desk.console(REFINERY, undefined)?.quote?.stale).toBe(true);
	});

	test("a quote the hold can no longer cover is stale", () => {
		const { desk, state } = fixture({ cargo: { [ORE]: 10 } });
		desk.setTonnes(10);
		desk.reviewQuote();
		state.commander = minedRecord(6);
		expect(desk.console(REFINERY, undefined)?.quote?.stale).toBe(true);
	});

	test("a quote is not stale only because the refinery is offline", () => {
		const base = visit(newWorld(SEED), GALAXY, SYSTEM);
		let up = 0;
		let down = 0;
		for (let at = 0; at < 12_000; at += 10) {
			const exclusive = stationServices(
				advanceTo(base, at),
				GALAXY,
				KEY,
				at,
			).exclusive;
			if (exclusive !== false && !up) up = at || 1;
			if (exclusive === false && !down) down = at;
		}
		expect(down).toBeGreaterThan(0);
		const { desk, state } = fixture({ world: base, gameTime: up - 1 });
		desk.reviewQuote();
		expect(desk.quote).not.toBeNull();
		state.gameTime = down;
		expect(desk.console(REFINERY, undefined)?.quote?.stale).toBe(false);
	});

	test("its cache key holds every value it prints", () => {
		const { desk, store, commits } = fixture();
		expect(desk.key).toBe("submit||1|||");
		desk.chooseGood(ORE);
		desk.setTonnes(4);
		desk.reviewQuote();
		desk.view = "jobs";
		holdOpen(store, commits);
		expect(desk.key).toBe(
			`jobs|${ORE}|4|${desk.quote!.signature}|saving|Quote ready. Submission is final once saved.`,
		);
	});
});

describe("the refinery desk's presses", () => {
	test("a tonnage is taken only as a whole number of at least one", () => {
		const { desk } = fixture();
		for (const bad of [0, -2, 1.5, Number.NaN]) desk.setTonnes(bad);
		expect(desk.tonnes).toBe(1);
		desk.setTonnes(3);
		desk.setTonnes(1);
		expect(desk.tonnes).toBe(1);
	});

	test("choosing a good drops the quote and the notice", () => {
		const { desk, state } = fixture();
		desk.reviewQuote();
		desk.chooseGood(ORE);
		expect(desk.good).toBe(ORE);
		expect(desk.quote).toBeNull();
		expect(desk.notice).toBeNull();
		expect(state.refreshes).toBe(2);
	});

	test("with no ore aboard the quote says so", () => {
		const { desk } = fixture({ tonnes: 0 });
		desk.reviewQuote();
		expect(desk.quote).toBeNull();
		expect(desk.notice).toBe("No ore is aboard.");
	});

	test("a refused quote names the refusal and drops the last quote", () => {
		const { desk, state } = fixture();
		desk.reviewQuote();
		desk.setTonnes(50);
		desk.reviewQuote();
		expect(desk.quote).toBeNull();
		expect(desk.notice).not.toBeNull();
		expect(desk.notice).not.toBe(
			"Quote ready. Submission is final once saved.",
		);
		expect(state.refreshes).toBe(2);
	});

	test("the view presses switch the view and redraw", () => {
		const { desk, state } = fixture();
		desk.action("view-jobs");
		expect(desk.view).toBe("jobs");
		desk.action("view-submit");
		expect(desk.view).toBe("submit");
		expect(state.refreshes).toBe(2);
		expect(desk.quote).toBeNull();
	});

	test("the quote press reviews a quote and the submit press commits it", async () => {
		const { desk, store } = fixture();
		desk.action("quote");
		expect(desk.quote).not.toBeNull();
		expect(store.ops).toHaveLength(0);
		desk.action("submit");
		await settled();
		expect(store.ops).toHaveLength(1);
		expect(desk.view).toBe("jobs");
	});

	test("nothing answers a press while a save is pending", async () => {
		const { desk, store, state, commits } = fixture();
		desk.reviewQuote();
		holdOpen(store, commits);
		desk.action("view-jobs");
		desk.action("submit");
		await desk.submit();
		await desk.collect("Minerals");
		await settled();
		expect(desk.view).toBe("submit");
		expect(store.ops).toHaveLength(0);
		expect(state.refreshes).toBe(1);
	});

	test("a press away from a refinery does nothing", async () => {
		for (const dock of [null, TRADE]) {
			const { desk, store, state } = fixture({ dock });
			desk.reviewQuote();
			expect(desk.quote).toBeNull();
			expect(desk.notice).toBeNull();
			expect(state.refreshes).toBe(0);
			const quoted = fixture();
			quoted.desk.reviewQuote();
			desk.quote = quoted.desk.quote;
			expect(desk.quote).not.toBeNull();
			await desk.submit();
			await desk.collect("Minerals");
			expect(desk.notice).toBeNull();
			expect(store.ops).toHaveLength(0);
		}
	});

	test("submitting with no quote writes nothing", async () => {
		const { desk, store, state } = fixture();
		await desk.submit();
		expect(store.ops).toHaveLength(0);
		expect(state.refreshes).toBe(0);
	});

	test("a submission saves the job, adopts the commit and shows the jobs", async () => {
		const { desk, state, store, commits } = fixture();
		desk.setTonnes(10);
		desk.reviewQuote();
		await desk.submit();
		expect(store.ops).toHaveLength(1);
		expect(store.ops[0].txSeq).toBe(0);
		expect(store.ops[0].checkpoint).toBe(false);
		expect(store.seen).toEqual([
			{
				notice: "Saving… ore, credits and the job commit together.",
				saving: true,
				refreshes: 2,
			},
		]);
		expect(desk.notice).toBe("Submission saved. Your job is in the queue.");
		expect(desk.view).toBe("jobs");
		expect(desk.quote).toBeNull();
		expect(desk.saving).toBe(false);
		expect(state.refreshes).toBe(3);
		expect(commits.txSeq).toBe(1);
		expect(state.adopted).toBe(1);
		expect(state.commander.state.cargo[ORE] ?? 0).toBe(0);
		expect(desk.console(REFINERY, undefined)?.queueCount).toBe(1);
	});

	test("a docked commander's commit is also the dock checkpoint", async () => {
		const { desk, store } = fixture({ dockedAt: KEY });
		desk.reviewQuote();
		await desk.submit();
		expect(store.ops[0].checkpoint).toBe(true);
	});

	test("a quote for other tonnes or another ore is refused before anything is written", async () => {
		for (const change of ["tonnes", "ore"] as const) {
			const { desk, store, state } = fixture({ otherOre: 5 });
			desk.reviewQuote();
			if (change === "tonnes") desk.setTonnes(2);
			else desk.good = OTHER_ORE;
			await desk.submit();
			expect(store.ops).toHaveLength(0);
			expect(desk.quote).toBeNull();
			expect(desk.notice).toBe(
				"The quote changed. Review the updated quote before confirming.",
			);
			expect(state.refreshes).toBe(2);
		}
	});

	test("a quote the refinery no longer gives is refused inside the commit", async () => {
		const { desk, state } = fixture();
		desk.reviewQuote();
		desk.quote = { ...desk.quote!, signature: "changed" };
		await desk.submit();
		expect(desk.notice).toBe(
			"The quote changed. Review the updated quote before confirming. Nothing committed.",
		);
		expect(desk.saving).toBe(false);
		expect(state.adopted).toBe(0);
	});

	test("without a save store nothing is committed", async () => {
		const { desk, state } = fixture({ outcome: null });
		desk.reviewQuote();
		await desk.submit();
		expect(desk.notice).toBe(
			"Saving is unavailable here; nothing was committed.",
		);
		expect(state.refreshes).toBe(2);
		await desk.collect("Minerals");
		expect(desk.notice).toBe(
			"Saving is unavailable here; nothing was committed.",
		);
		expect(state.refreshes).toBe(3);
		expect(desk.saving).toBe(false);
	});

	test("each submission outcome that is not a success has its own sentence", async () => {
		const sentences: Record<string, string> = {
			stale:
				"That transaction already succeeded or the quote changed. Review it again.",
			uncertain:
				"The save is uncertain; reload before retrying. Nothing further is written.",
			failed: "Save failed. Nothing committed. Retry when ready.",
		};
		for (const [outcome, sentence] of Object.entries(sentences)) {
			const { desk } = fixture({ outcome: outcome as SaveCommitOutcome });
			desk.reviewQuote();
			await desk.submit();
			expect(desk.notice).toBe(sentence);
			expect(desk.quote === null).toBe(outcome === "stale");
			expect(desk.view).toBe("submit");
			expect(desk.saving).toBe(false);
		}
	});

	test("a collection takes the finished output aboard", async () => {
		const world = withRefineryQueue(newWorld(SEED), GALAXY, KEY, QUEUE);
		const { desk, state, store, commits } = fixture({ world });
		await desk.collect("Minerals");
		expect(store.seen).toEqual([
			{
				notice: "Saving… the collection commits as one transaction.",
				saving: true,
				refreshes: 1,
			},
		]);
		expect(desk.notice).toBe("Collection saved. 1 t Minerals aboard.");
		expect(desk.saving).toBe(false);
		expect(state.refreshes).toBe(2);
		expect(commits.txSeq).toBe(1);
		expect(state.adopted).toBe(1);
		expect(state.commander.state.cargo.Minerals).toBe(1);
		expect(
			state.world.galaxies[GALAXY].refineries[KEY]?.jobs.map((j) => j.id),
		).not.toContain(1);
	});

	test("a collection with nothing to collect names the refusal and commits nothing", async () => {
		const { desk, state } = fixture();
		const refusal = collectRefineryEnvelope(
			{ world: state.world, commander: state.commander },
			GALAXY,
			KEY,
			"Minerals",
		);
		if (refusal.ok) throw new Error("expected a refusal");
		await desk.collect("Minerals");
		expect(desk.notice).toBe(`${refusal.sentence} Nothing committed.`);
		expect(desk.saving).toBe(false);
		expect(state.adopted).toBe(0);
	});

	test("each collection outcome that is not a success has its own sentence", async () => {
		const sentences: Record<string, string> = {
			stale:
				"That transaction already succeeded or changed. Review the jobs again.",
			uncertain:
				"The save is uncertain; reload before retrying. Nothing further is written.",
			failed: "Save failed. Nothing committed. Retry when ready.",
		};
		for (const [outcome, sentence] of Object.entries(sentences)) {
			const { desk } = fixture({ outcome: outcome as SaveCommitOutcome });
			await desk.collect("Minerals");
			expect(desk.notice).toBe(sentence);
			expect(desk.saving).toBe(false);
		}
	});
});
