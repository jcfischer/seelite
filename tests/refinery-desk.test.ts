import { describe, expect, test } from "bun:test";
import { type CarrierKey, carrierKey } from "../src/carrier-key";
import { emptyAccount } from "../src/commodity-pools";
import { systemAt } from "../src/galaxy";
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
import { generateContents } from "../src/system";
import { newWorld, type WorldState } from "../src/world-state";

const SEED = 47;
const GALAXY = 0;
const ORE = "Silicate ore STD";

const refineryKey = (): CarrierKey => {
	for (let index = 0; index < 256; index++) {
		const station = generateContents(
			systemAt(SEED, GALAXY, index),
		).stations.find((s) => s.type === "refinery");
		if (station) return carrierKey(index, station.localCarrierId);
	}
	throw new Error("the seed has no refinery");
};

const KEY = refineryKey();
const REFINERY: RefineryDock = {
	station: { type: "refinery" },
	galaxyIndex: GALAXY,
	stationKey: KEY,
};

const minedRecord = (tonnes: number): CommanderRecord => {
	const base = { ...newCommander("courier"), accounting: emptyAccount(10_000) };
	if (tonnes === 0) return { ...newCommanderRecord("courier"), state: base };
	const scooped = scoopCargo(base, ORE, tonnes, 0);
	if (!scooped.accepted) throw new Error("the ore does not fit");
	return { ...newCommanderRecord("courier"), state: scooped.commander };
};

type Store = { commit(op: SaveCommitOp): Promise<SaveCommitOutcome> };

const committing = (outcome: SaveCommitOutcome = "committed") => {
	const ops: SaveCommitOp[] = [];
	const store: Store & { live: SaveEnvelope | null } = {
		live: null,
		async commit(op) {
			ops.push(op);
			if (outcome !== "committed" || !store.live) return outcome;
			const applied = op.apply(store.live);
			const stamped = {
				world: applied.world,
				commander: { ...applied.commander, txSeq: op.txSeq + 1 },
			};
			op.adopt?.(stamped);
			return outcome;
		},
	};
	return { store, ops };
};

const fixture = (
	options: {
		tonnes?: number;
		dock?: RefineryDock | null;
		store?: Store & { live?: SaveEnvelope | null };
	} = {},
) => {
	const state = {
		world: newWorld(SEED) as WorldState,
		commander: minedRecord(options.tonnes ?? 10),
		txSeq: 0,
		refreshes: 0,
		adopted: 0,
	};
	if (options.store && "live" in options.store)
		options.store.live = { world: state.world, commander: state.commander };
	const host: RefineryHost = {
		dock: () => (options.dock === undefined ? REFINERY : options.dock),
		world: () => state.world,
		gameTime: () => 0,
		cargo: () => state.commander.state.cargo,
		commanderRecord: () => state.commander,
		saveStore: () => options.store ?? null,
		txSeq: () => state.txSeq,
		setTxSeq: (txSeq) => {
			state.txSeq = txSeq;
		},
		adopt: (world, commander) => {
			state.world = world;
			state.commander = { ...state.commander, state: commander };
			state.adopted++;
		},
		refresh: () => {
			state.refreshes++;
		},
	};
	return { desk: new RefineryDesk(host), state };
};

describe("the refinery desk's console", () => {
	test("is absent at a station that is not a refinery", () => {
		const { desk } = fixture();
		expect(
			desk.console({ ...REFINERY, station: { type: "trade" } }, undefined),
		).toBeNull();
	});

	test("lists the ore aboard and selects the first line with no quote", () => {
		const { desk } = fixture();
		const view = desk.console(REFINERY, undefined);
		expect(view?.view).toBe("submit");
		expect(view?.ore).toEqual([{ good: ORE, tonnes: 10 }]);
		expect(view?.selected).toBe(ORE);
		expect(view?.quote).toBeNull();
		expect(view?.jobs).toEqual([]);
		expect(view?.online).toBe(true);
	});

	test("a reviewed quote is shown, and goes stale when the tonnes change", () => {
		const { desk, state } = fixture();
		desk.tonnes = 4;
		desk.reviewQuote();
		expect(desk.notice).toBe("Quote ready. Submission is final once saved.");
		expect(state.refreshes).toBe(1);
		expect(desk.console(REFINERY, undefined)?.quote).toMatchObject({
			good: ORE,
			tonnes: 4,
			stale: false,
		});
		desk.setTonnes(5);
		expect(desk.console(REFINERY, undefined)?.quote?.stale).toBe(true);
	});

	test("its cache key changes with every value it prints", () => {
		const { desk } = fixture();
		const keys = new Set([desk.key]);
		desk.view = "jobs";
		keys.add(desk.key);
		desk.setTonnes(3);
		keys.add(desk.key);
		desk.reviewQuote();
		keys.add(desk.key);
		desk.chooseGood("Food");
		keys.add(desk.key);
		expect(keys.size).toBe(5);
	});
});

describe("the refinery desk's presses", () => {
	test("a tonnage that is not a whole positive number is ignored", () => {
		const { desk } = fixture();
		for (const bad of [0, -2, 1.5, Number.NaN]) desk.setTonnes(bad);
		expect(desk.tonnes).toBe(1);
	});

	test("choosing a good drops the quote and the notice", () => {
		const { desk, state } = fixture();
		desk.reviewQuote();
		desk.chooseGood(ORE);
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

	test("the view presses switch the view, and nothing answers while saving", () => {
		const { desk } = fixture();
		desk.action("view-jobs");
		expect(desk.view).toBe("jobs");
		desk.saving = true;
		desk.action("view-submit");
		expect(desk.view).toBe("jobs");
	});

	test("a submission saves the job, adopts the commit and shows the jobs", async () => {
		const { store, ops } = committing();
		const { desk, state } = fixture({ store });
		desk.tonnes = 10;
		desk.reviewQuote();
		await desk.submit();
		expect(ops).toHaveLength(1);
		expect(ops[0].txSeq).toBe(0);
		expect(desk.notice).toBe("Submission saved. Your job is in the queue.");
		expect(desk.view).toBe("jobs");
		expect(desk.quote).toBeNull();
		expect(desk.saving).toBe(false);
		expect(state.txSeq).toBe(1);
		expect(state.adopted).toBe(1);
		expect(state.commander.state.cargo[ORE] ?? 0).toBe(0);
		expect(desk.console(REFINERY, undefined)?.queueCount).toBe(1);
	});

	test("a quote for other tonnes is refused before anything is written", async () => {
		const { store, ops } = committing();
		const { desk } = fixture({ store });
		desk.reviewQuote();
		desk.setTonnes(2);
		await desk.submit();
		expect(ops).toHaveLength(0);
		expect(desk.quote).toBeNull();
		expect(desk.notice).toBe(
			"The quote changed. Review the updated quote before confirming.",
		);
	});

	test("without a save store nothing is committed", async () => {
		const { desk } = fixture();
		desk.reviewQuote();
		await desk.submit();
		expect(desk.notice).toBe(
			"Saving is unavailable here; nothing was committed.",
		);
		await desk.collect("Minerals");
		expect(desk.notice).toBe(
			"Saving is unavailable here; nothing was committed.",
		);
	});

	test("each commit outcome that is not a success has its own sentence", async () => {
		const sentences: Record<string, string> = {
			stale:
				"That transaction already succeeded or the quote changed. Review it again.",
			uncertain:
				"The save is uncertain; reload before retrying. Nothing further is written.",
			failed: "Save failed. Nothing committed. Retry when ready.",
		};
		for (const [outcome, sentence] of Object.entries(sentences)) {
			const { store } = committing(outcome as SaveCommitOutcome);
			const { desk } = fixture({ store });
			desk.reviewQuote();
			await desk.submit();
			expect(desk.notice).toBe(sentence);
			expect(desk.saving).toBe(false);
		}
	});

	test("a collection with nothing to collect names the refusal and commits nothing", async () => {
		const { store } = committing();
		const { desk, state } = fixture({ store });
		await desk.collect("Minerals");
		expect(desk.notice).toEndWith(" Nothing committed.");
		expect(desk.saving).toBe(false);
		expect(state.adopted).toBe(0);
	});

	test("a press away from a refinery does nothing", async () => {
		const { store, ops } = committing();
		const { desk } = fixture({ store, dock: null });
		desk.reviewQuote();
		await desk.collect("Minerals");
		expect(desk.notice).toBeNull();
		expect(ops).toHaveLength(0);
	});
});
