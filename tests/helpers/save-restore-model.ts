import { encodeYardProjects } from "../../src/yard-custody";
import { carrierKey } from "../../src/carrier-key";
import {
	type CommanderRecord,
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
} from "../../src/save-envelope";
import {
	memorySlotLocks,
	type SaveBackend,
	type SaveCommitOp,
	type SaveMetaKey,
	type SaveRecordKind,
	SaveStore,
	type Scheduler,
} from "../../src/save-store";
import { TOP_RUNGS } from "../../src/ladder";
import { marketStationOf } from "../../src/market";
import { LOCAL_CARRIER_ID } from "../../src/station";
import * as stationConsole from "../../src/station-console";
import {
	STARTING_CREDITS,
	type StationCommerceInput,
	transactAtStation,
} from "../../src/station-commerce";
import { newWorld, visit } from "../../src/world-state";
import { exploreBreadthFirst } from "./model-check";

type CommanderState = CommanderRecord["state"];
type CashModule = {
	changeCash: (state: CommanderState, delta: number) => CommanderState;
};

const pools = (await import("../../src/commodity-pools").catch(
	() => null,
)) as CashModule | null;

const { requestCommitRefusal }: Partial<typeof stationConsole> = stationConsole;

const SEED = 0x5ee11e;
const SLOT = "model";
const KEY = carrierKey(3, LOCAL_CARRIER_ID.trade);
const DEBOUNCE_MS = 400;
const COMMIT_TIMEOUT_MS = 10_000;
const START_CREDITS = STARTING_CREDITS;
const BUY_PRICE = 2;
const COMMIT_FEE = 20;
const SETTLE_REWARD = 1;
const TILL: Omit<StationCommerceInput, "commander" | "commitPending"> = {
	deficits: {},
	station: marketStationOf(
		{
			type: "trade",
			localCarrierId: LOCAL_CARRIER_ID.trade,
			blackMarket: false,
		},
		SEED,
	),
	stationKey: KEY,
	economy: 3,
	gameTimeMin: 0,
	displayTL: 8,
	entrustedT: 0,
	rungs: TOP_RUNGS,
	hullReach: () => ({ ok: true, systems: 1 }) as const,
	action: { type: "buy-commodity", commodity: "Food" },
};

/**
 * How far the checker explores: each counter caps how often its event may happen
 * on one path. `settles` is at most one because a record carries no journal: fees
 * and purchases are even, so an odd balance is how the checker reads that the one
 * request was paid.
 */
export interface ModelBounds {
	readonly docks: number;
	readonly buys: number;
	readonly settles: 0 | 1;
	readonly commits: number;
	readonly reloads: number;
	readonly writeFailures: number;
	readonly readFailures: number;
	readonly lostAcks: number;
}

/** The unit tier's five profiles, each a few seconds: a purchase carried to the launch, two commits racing timeouts and failures, a commit across a reload, a purchase or a request report tried while a commit is unsettled or uncertain. */
export const UNIT_PROFILES: Readonly<Record<string, ModelBounds>> = {
	launch: {
		docks: 1,
		buys: 1,
		settles: 0,
		commits: 0,
		reloads: 1,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 0,
	},
	commit: {
		docks: 1,
		buys: 0,
		settles: 0,
		commits: 2,
		reloads: 0,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 1,
	},
	reload: {
		docks: 1,
		buys: 0,
		settles: 0,
		commits: 1,
		reloads: 1,
		writeFailures: 0,
		readFailures: 1,
		lostAcks: 1,
	},
	"buy-during-commit": {
		docks: 1,
		buys: 1,
		settles: 0,
		commits: 1,
		reloads: 0,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 1,
	},
	"report-during-commit": {
		docks: 1,
		buys: 0,
		settles: 1,
		commits: 1,
		reloads: 0,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 1,
	},
};

/** Wider bounds for a change to the save path, run by hand with SAVE_MODEL_DEEP=1; about five minutes. */
export const DEEP_PROFILES: Readonly<Record<string, ModelBounds>> = {
	launch: {
		docks: 2,
		buys: 1,
		settles: 0,
		commits: 0,
		reloads: 1,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 0,
	},
	commit: {
		docks: 1,
		buys: 1,
		settles: 0,
		commits: 2,
		reloads: 0,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 1,
	},
	reload: {
		docks: 1,
		buys: 1,
		settles: 0,
		commits: 1,
		reloads: 1,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 1,
	},
	"report-during-commit": {
		docks: 1,
		buys: 1,
		settles: 1,
		commits: 2,
		reloads: 0,
		writeFailures: 1,
		readFailures: 1,
		lostAcks: 1,
	},
};

/** The six promises the save path makes; a violation names one of them. */
export type InvariantName =
	| "death-restores-launch"
	| "committed-once"
	| "purchase-kept"
	| "settlement-kept"
	| "uncertain-blocks-commits"
	| "never-docked-checkpoint";

/** One broken promise and the shortest event sequence the checker found that breaks it. */
export interface Violation {
	readonly invariant: InvariantName;
	readonly detail: string;
	readonly trace: readonly string[];
}

/** How often the explored paths reached each case an invariant guards; a zero means the check never ran there. */
export interface Observed {
	launchRestores: number;
	firstLifeRestores: number;
	committed: number;
	uncertain: number;
	refusalsTried: number;
	refused: number;
	reloads: number;
	buysHeld: number;
	settlesHeld: number;
}

/** What a run of the checker saw. */
export interface ModelResult {
	readonly observed: Observed;
	readonly states: number;
	readonly transitions: number;
	readonly maxDepth: number;
	readonly violations: readonly Violation[];
}

type Summary = {
	credits: number;
	txSeq: number;
	dockedAt: string | null;
	shipment?: string;
	yard?: string;
};

export interface SaveModelScenario {
	initial: () => SaveEnvelope;
	commitWorld: (world: SaveEnvelope["world"]) => SaveEnvelope["world"];
}

type PendingWrite = {
	kinds: SaveRecordKind[];
	rows: Map<SaveRecordKind, unknown>;
	applied: boolean;
	resolve: () => void;
	reject: (error: Error) => void;
};

type PendingRead = {
	kind: SaveRecordKind;
	captured: unknown;
	resolve: (value: unknown) => void;
	reject: (error: Error) => void;
};

type Op = {
	kind: "dock" | "undock" | "commit" | "death";
	issuedSummary: Summary;
	issuedEdits: number;
	refusalExpected: boolean;
	settled: boolean;
	checked: boolean;
	value?: unknown;
	error?: unknown;
};

type StoreInternals = {
	dirty?: boolean;
	failures?: number;
	retired?: boolean;
	edits?: number;
	inFlight?: unknown;
	cancel?: unknown;
	outstandingCheckpoints?: number;
	uncertainCommit?: { candidateTxSeq: number } | null;
	faultsHeld?: Map<SaveRecordKind, unknown>;
	hasUncertainCommit?: boolean;
	unsettledCommitWrites?: number;
};

const summarize = (record: SaveEnvelope): Summary => ({
	...(record.commander.state.yardProjects
		? {
				yard: JSON.stringify(
					encodeYardProjects(record.commander.state.yardProjects),
				),
			}
		: {}),
	...(record.world.galaxies.some((g) => g.missingShipments?.length)
		? {
				shipment: JSON.stringify(
					record.world.galaxies.map((g) =>
						g.missingShipments.map(({ items, memory }) => ({ items, memory })),
					),
				),
			}
		: {}),
	credits: record.commander.state.credits,
	txSeq: record.commander.txSeq ?? 0,
	dockedAt: record.commander.dockedAt,
});

const summaries = new WeakMap<object, Summary>();

const rowSummary = (raw: unknown): Summary | null => {
	if (raw === null || raw === undefined) return null;
	if (typeof raw !== "object") return summarize(parseSave(raw));
	const known = summaries.get(raw);
	if (known) return known;
	const summary = summarize(parseSave(raw));
	summaries.set(raw, summary);
	return summary;
};

const pay = (state: CommanderState, amount: number): CommanderState =>
	pools
		? pools.changeCash(state, -amount)
		: { ...state, credits: state.credits - amount };

const rewardIn = (credits: number): number =>
	(START_CREDITS - credits) % BUY_PRICE === 0 ? 0 : SETTLE_REWARD;

const startEnvelope = (): SaveEnvelope => {
	const record = newCommanderRecord("courier");
	return {
		world: visit(newWorld(SEED), 0, 3),
		commander: {
			...record,
			state: { ...record.state, credits: START_CREDITS },
		},
	};
};

const banked = (commander: CommanderRecord): CommanderRecord => {
	const ladders = commander.ladders as CommanderRecord["ladders"] | undefined;
	if (!ladders || !("visited" in ladders))
		return { ...commander, dockedAt: KEY };
	const here = ladders.visited[0] ?? { systems: [], stations: [] };
	return {
		...commander,
		dockedAt: KEY,
		ladders: {
			...ladders,
			visited: {
				...ladders.visited,
				0: {
					systems: [...new Set([...here.systems, 3])].sort((a, b) => a - b),
					stations: [...new Set([...here.stations, KEY])].sort(),
				},
			},
		},
	};
};

const drain = async () => {
	await new Promise<void>((resolve) => setImmediate(resolve));
};

const failure = (what: string) =>
	new Error("fake-idb: the " + what + " failed");

class Run {
	readonly bounds: ModelBounds;
	readonly rows = new Map<SaveRecordKind, unknown>();
	readonly meta = new Map<SaveMetaKey, unknown>();
	readonly writes: PendingWrite[] = [];
	readonly reads: PendingRead[] = [];
	readonly timers = new Map<number, { fn: () => void; ms: number }>();
	readonly ops: Op[] = [];
	readonly found: { invariant: InvariantName; detail: string }[] = [];
	readonly count = {
		docks: 0,
		buys: 0,
		settles: 0,
		commits: 0,
		reloads: 0,
		writeFailures: 0,
		readFailures: 0,
		lostAcks: 0,
	};
	nextTimer = 1;
	state = startEnvelope();
	phase: "flying" | "docked" | "launching" = "flying";
	store: SaveStore;
	everDocked = false;
	launch: Summary | null = null;
	launchKnown = true;
	toldCommitted = 0;
	restored: Summary | null = null;
	readonly observed: Observed = {
		launchRestores: 0,
		firstLifeRestores: 0,
		committed: 0,
		uncertain: 0,
		refusalsTried: 0,
		refused: 0,
		reloads: 0,
		buysHeld: 0,
		settlesHeld: 0,
	};

	constructor(
		bounds: ModelBounds,
		readonly scenario?: SaveModelScenario,
	) {
		if (scenario) this.state = scenario.initial();
		this.bounds = bounds;
		this.store = this.openStore();
	}

	get internals(): StoreInternals {
		return this.store as unknown as StoreInternals;
	}

	get dying(): boolean {
		return this.ops.some((op) => op.kind === "death");
	}

	get commitPending(): boolean {
		return this.ops.some((op) => op.kind === "commit" && !op.settled);
	}

	get stationCommitPending(): boolean {
		return this.commitPending || this.store.commitUnsettled === true;
	}

	violate(invariant: InvariantName, detail: string) {
		this.found.push({ invariant, detail });
	}

	openStore(): SaveStore {
		const scheduler: Scheduler = (fn, ms) => {
			const id = this.nextTimer;
			this.nextTimer += 1;
			this.timers.set(id, { fn, ms });
			return () => {
				this.timers.delete(id);
			};
		};
		return new SaveStore({
			backend: this.backend(),
			locks: memorySlotLocks(),
			slot: SLOT,
			schedule: scheduler,
			current: () => this.state,
		});
	}

	backend(): SaveBackend {
		const run = this;
		const writeMany = (
			_slot: string,
			kinds: readonly SaveRecordKind[],
			blob: unknown,
			replacements?: Partial<Record<SaveRecordKind, unknown>>,
		) =>
			new Promise<void>((resolve, reject) => {
				const rows = new Map<SaveRecordKind, unknown>();
				for (const kind of kinds) rows.set(kind, replacements?.[kind] ?? blob);
				run.onIssue(rows);
				run.writes.push({
					kinds: [...kinds],
					rows,
					applied: false,
					resolve,
					reject,
				});
			});
		return {
			read: (_slot, kind) =>
				new Promise((resolve, reject) => {
					const captured = run.rows.get(kind) ?? null;
					run.reads.push({ kind, captured, resolve, reject });
				}),
			write: (slot, kind, blob) => writeMany(slot, [kind], blob),
			writeMany,
			slots: async () => (run.rows.size > 0 ? [SLOT] : []),
			deleteSlot: async () => {
				run.rows.clear();
			},
			copySlot: async () => {
				throw failure("copy");
			},
			readMeta: async (key) => structuredClone(run.meta.get(key) ?? null),
			writeMeta: async (entries) => {
				for (const [key, value] of Object.entries(entries) as [
					SaveMetaKey,
					unknown,
				][])
					if (value === null || value === undefined) run.meta.delete(key);
					else run.meta.set(key, structuredClone(value));
			},
			takeMeta: async (key) => {
				const value = structuredClone(run.meta.get(key) ?? null);
				run.meta.delete(key);
				return value;
			},
		};
	}

	onIssue(rows: Map<SaveRecordKind, unknown>) {
		if (this.store.hasUncertainCommit !== true) return;
		const candidate = this.internals.uncertainCommit?.candidateTxSeq;
		if (candidate === undefined) {
			this.violate(
				"uncertain-blocks-commits",
				"the store reports an uncertain commit but the model cannot read its candidate txSeq",
			);
			return;
		}
		for (const [kind, raw] of rows) {
			const row = rowSummary(raw);
			if (row && row.txSeq >= candidate)
				this.violate(
					"uncertain-blocks-commits",
					`${kind} write issued with txSeq ${row.txSeq} while tx ${candidate} is uncertain`,
				);
		}
	}

	land(write: PendingWrite) {
		if (write.applied) return;
		write.applied = true;
		const adopted = this.state.commander.txSeq ?? 0;
		for (const [kind, raw] of write.rows) {
			this.rows.set(kind, raw);
			const row = rowSummary(raw);
			if (!row) continue;
			const spent = START_CREDITS - row.credits + rewardIn(row.credits);
			const commits = Math.floor(spent / COMMIT_FEE);
			const buys = (spent % COMMIT_FEE) / BUY_PRICE;
			if (spent < 0 || commits !== row.txSeq || buys > this.bounds.buys)
				this.violate(
					"committed-once",
					kind +
						" landed with " +
						row.credits +
						" credits beside txSeq " +
						row.txSeq +
						": the fees paid do not match the transactions stamped",
				);
			if (row.txSeq < adopted)
				this.violate(
					"committed-once",
					kind +
						" landed with txSeq " +
						row.txSeq +
						" after tx " +
						adopted +
						" was adopted: a committed transaction was written away",
				);
		}
	}

	track(kind: Op["kind"], promise: Promise<unknown>): Op {
		const op: Op = {
			kind,
			issuedSummary: summarize(this.state),
			issuedEdits: this.internals.edits ?? 0,
			refusalExpected: false,
			settled: false,
			checked: false,
		};
		this.ops.push(op);
		promise.then(
			(value) => {
				op.settled = true;
				op.value = value;
			},
			(error) => {
				op.settled = true;
				op.error = error;
			},
		);
		return op;
	}

	commitOp(): SaveCommitOp {
		return {
			txSeq: this.state.commander.txSeq,
			checkpoint: this.state.commander.dockedAt !== null,
			apply: (envelope) => ({
				world: this.scenario
					? this.scenario.commitWorld(envelope.world)
					: envelope.world,
				commander: {
					...envelope.commander,
					state: pay(envelope.commander.state, COMMIT_FEE),
				},
			}),
			adopt: (committed) => {
				const docked = this.phase === "docked";
				const before = this.state.commander.txSeq ?? 0;
				const kept = this.state.commander.state.credits - COMMIT_FEE;
				if (rewardIn(committed.commander.state.credits) !== rewardIn(kept))
					this.violate(
						"settlement-kept",
						"the adoption set credits to " +
							committed.commander.state.credits +
							", but live less the fee is " +
							kept +
							": the reward of a request reported after the commit's candidate was undone",
					);
				else if (committed.commander.state.credits !== kept)
					this.violate(
						"purchase-kept",
						"the adoption set credits to " +
							committed.commander.state.credits +
							", but live less the fee is " +
							kept +
							": a purchase made after the commit's candidate was undone",
					);
				if (committed.commander.txSeq !== before + 1)
					this.violate(
						"committed-once",
						"adopted txSeq " +
							committed.commander.txSeq +
							" onto live txSeq " +
							before,
					);
				this.state = {
					...this.state,
					...(this.scenario ? { world: committed.world } : {}),
					commander: {
						...this.state.commander,
						txSeq: committed.commander.txSeq,
						state: committed.commander.state,
					},
				};
				if (docked) this.launch = summarize(committed);
				else if (this.launch)
					this.launch = {
						...this.launch,
						credits: this.launch.credits - COMMIT_FEE,
						txSeq: committed.commander.txSeq,
					};
			},
		};
	}

	fire(ms: number) {
		for (const [id, timer] of [...this.timers])
			if (timer.ms === ms) {
				this.timers.delete(id);
				timer.fn();
			}
	}

	settle() {
		for (const op of this.ops) {
			if (!op.settled || op.checked) continue;
			op.checked = true;
			if (op.kind === "dock" || op.kind === "undock") {
				if (op.error === undefined) continue;
				if (this.store.faultKinds.has("lastDocked")) this.launchKnown = false;
				else
					this.violate(
						"death-restores-launch",
						`the ${op.kind} flush failed and no lastDocked fault is held for the badge`,
					);
			} else if (op.kind === "commit") {
				if (op.value === "committed") {
					this.observed.committed += 1;
					this.toldCommitted = Math.max(
						this.toldCommitted,
						this.state.commander.txSeq ?? 0,
					);
				}
			} else this.settleDeath(op);
		}
	}

	settleDeath(op: Op) {
		const why = op.error instanceof Error ? op.error.message : String(op.error);
		if (op.error !== undefined) {
			if (why.startsWith("fake-idb:")) return;
			if (!this.everDocked)
				this.violate(
					"never-docked-checkpoint",
					"a death before the first dock threw: " + why,
				);
			else if (this.launchKnown)
				this.violate("death-restores-launch", "the death was refused: " + why);
			return;
		}
		const restored = summarize(op.value as SaveEnvelope);
		this.restored = restored;
		if (!this.everDocked) {
			this.observed.firstLifeRestores += 1;
			if (restored.dockedAt === null)
				this.violate(
					"never-docked-checkpoint",
					"a death before the first dock restored a commander docked nowhere",
				);
			return;
		}
		const want = this.launch;
		if (this.launchKnown && want) this.observed.launchRestores += 1;
		if (
			this.launchKnown &&
			want &&
			JSON.stringify(restored) !== JSON.stringify(want)
		)
			this.violate(
				"death-restores-launch",
				"the death restored " +
					JSON.stringify(restored) +
					" but the commander launched as " +
					JSON.stringify(want),
			);
	}

	reload() {
		this.count.reloads += 1;
		this.observed.reloads += 1;
		this.timers.clear();
		this.ops.length = 0;
		const live = this.rows.get("live");
		let booted: SaveEnvelope;
		try {
			booted =
				live === undefined
					? (this.scenario?.initial() ?? startEnvelope())
					: parseSave(live);
		} catch (error) {
			this.violate(
				"committed-once",
				"live does not parse on reload: " + String(error),
			);
			return;
		}
		const at = summarize(booted);
		if (at.txSeq < this.toldCommitted)
			this.violate(
				"committed-once",
				"the reload booted txSeq " +
					at.txSeq +
					" after tx " +
					this.toldCommitted +
					" was reported committed",
			);
		if (this.restored && JSON.stringify(at) !== JSON.stringify(this.restored))
			this.violate(
				"death-restores-launch",
				"the reload booted " +
					JSON.stringify(at) +
					", not the restored " +
					JSON.stringify(this.restored),
			);
		this.restored = null;
		this.state = booted;
		this.phase = booted.commander.dockedAt === null ? "flying" : "docked";
		const checkpoint = this.rows.get("lastDocked");
		this.launch = checkpoint === undefined ? null : rowSummary(checkpoint);
		if (checkpoint !== undefined) this.launchKnown = true;
		if (checkpoint !== undefined || booted.commander.dockedAt !== null)
			this.everDocked = true;
		this.store = this.openStore();
	}

	fingerprint(): string {
		const s = this.internals;
		return JSON.stringify([
			summarize(this.state),
			this.phase,
			this.count,
			this.everDocked,
			this.launch,
			this.launchKnown,
			this.toldCommitted,
			this.restored,
			[...this.rows].map(([kind, raw]) => [kind, rowSummary(raw)]),
			this.writes.map((w) => [
				w.applied,
				[...w.rows].map(([kind, raw]) => [kind, rowSummary(raw)]),
			]),
			this.reads.map((r) => [r.kind, rowSummary(r.captured)]),
			[...this.timers.values()].map((t) => t.ms).sort(),
			this.dying,
			this.ops
				.filter((op) => !op.checked)
				.map((op) => [
					op.kind,
					op.issuedSummary,
					(s.edits ?? 0) - op.issuedEdits,
					op.refusalExpected,
					op.settled,
					String(op.value ?? op.error ?? ""),
				]),
			[
				s.dirty,
				s.failures,
				s.retired,
				s.inFlight != null,
				s.cancel != null,
				s.outstandingCheckpoints,
				s.unsettledCommitWrites,
				s.uncertainCommit?.candidateTxSeq ?? null,
				[...(s.faultsHeld?.keys() ?? [])].sort(),
			],
		]);
	}
}

type Event = {
	readonly name: string;
	readonly enabled: (run: Run) => boolean;
	readonly apply: (run: Run) => void;
};

const alive = (run: Run) => !run.dying;

/** Every event the checker interleaves, named as the trace prints them. */
export const EVENTS: readonly Event[] = [
	{
		name: "dock",
		enabled: (run) =>
			alive(run) &&
			run.phase === "flying" &&
			run.count.docks < run.bounds.docks,
		apply: (run) => {
			run.count.docks += 1;
			run.phase = "docked";
			run.everDocked = true;
			run.state = { ...run.state, commander: banked(run.state.commander) };
			run.launch = summarize(run.state);
			run.launchKnown = true;
			run.store.markDirty();
			run.track("dock", run.store.flush("dock"));
		},
	},
	{
		name: "buy",
		enabled: (run) =>
			alive(run) && run.phase === "docked" && run.count.buys < run.bounds.buys,
		apply: (run) => {
			run.count.buys += 1;
			const sale = transactAtStation({
				...TILL,
				commander: run.state.commander.state,
				commitPending: run.stationCommitPending,
			});
			if (!sale.accepted) {
				run.observed.buysHeld += 1;
				return;
			}
			run.state = {
				...run.state,
				commander: {
					...run.state.commander,
					state: pay(run.state.commander.state, BUY_PRICE),
				},
			};
			run.store.markDirty();
		},
	},
	{
		name: "settle",
		enabled: (run) =>
			alive(run) &&
			run.phase === "docked" &&
			run.count.settles < run.bounds.settles,
		apply: (run) => {
			run.count.settles += 1;
			if (requestCommitRefusal?.("report", run.stationCommitPending)) {
				run.observed.settlesHeld += 1;
				return;
			}
			run.state = {
				...run.state,
				commander: {
					...run.state.commander,
					state: pay(run.state.commander.state, -SETTLE_REWARD),
				},
			};
			run.store.markDirty();
		},
	},
	{
		name: "commit",
		enabled: (run) =>
			alive(run) &&
			run.phase === "docked" &&
			!run.commitPending &&
			run.count.commits < run.bounds.commits &&
			typeof run.store.commit === "function",
		apply: (run) => {
			run.count.commits += 1;
			const refusing = run.store.hasUncertainCommit === true;
			const op = run.track("commit", run.store.commit(run.commitOp()));
			op.refusalExpected = refusing;
			if (refusing) run.observed.refusalsTried += 1;
		},
	},
	{
		name: "undock",
		enabled: (run) =>
			alive(run) && run.phase === "docked" && !run.stationCommitPending,
		apply: (run) => {
			run.phase = "launching";
			run.launch = summarize(run.state);
			run.launchKnown = true;
			run.store.markDirty();
			run.track("undock", run.store.flush("undock"));
		},
	},
	{
		name: "cross",
		enabled: (run) => alive(run) && run.phase === "launching",
		apply: (run) => {
			run.phase = "flying";
			run.state = {
				...run.state,
				commander: { ...run.state.commander, dockedAt: null },
			};
			run.store.markDirty();
		},
	},
	{
		name: "debounce-fire",
		enabled: (run) =>
			[...run.timers.values()].some((t) => t.ms === DEBOUNCE_MS),
		apply: (run) => run.fire(DEBOUNCE_MS),
	},
	{
		name: "commit-timeout",
		enabled: (run) =>
			[...run.timers.values()].some((t) => t.ms === COMMIT_TIMEOUT_MS),
		apply: (run) => run.fire(COMMIT_TIMEOUT_MS),
	},
	{
		name: "write-ok",
		enabled: (run) => run.writes.length > 0,
		apply: (run) => {
			const write = run.writes.shift() as PendingWrite;
			run.land(write);
			write.resolve();
		},
	},
	{
		name: "write-fail",
		enabled: (run) =>
			run.writes.length > 0 &&
			!run.writes[0].applied &&
			run.count.writeFailures < run.bounds.writeFailures,
		apply: (run) => {
			run.count.writeFailures += 1;
			(run.writes.shift() as PendingWrite).reject(failure("write"));
		},
	},
	{
		name: "write-lands-ack-lost",
		enabled: (run) =>
			run.writes.length > 0 &&
			!run.writes[0].applied &&
			run.count.lostAcks < run.bounds.lostAcks,
		apply: (run) => {
			run.count.lostAcks += 1;
			run.land(run.writes[0]);
		},
	},
	{
		name: "read-back",
		enabled: (run) => run.reads.length > 0,
		apply: (run) => {
			const read = run.reads.shift() as PendingRead;
			read.resolve(read.captured);
		},
	},
	{
		name: "read-fail",
		enabled: (run) =>
			run.reads.length > 0 && run.count.readFailures < run.bounds.readFailures,
		apply: (run) => {
			run.count.readFailures += 1;
			(run.reads.shift() as PendingRead).reject(failure("read"));
		},
	},
	{
		name: "death",
		enabled: (run) => !run.dying && run.phase !== "docked",
		apply: (run) => {
			run.track(
				"death",
				run.store.revertToLastDocked({ permadeath: false }, "destroyed"),
			);
		},
	},
	{
		name: "reload",
		enabled: (run) =>
			run.count.reloads < run.bounds.reloads &&
			run.writes.length === 0 &&
			run.reads.length === 0,
		apply: (run) => run.reload(),
	},
];

const checkRefusals = (run: Run) => {
	for (const op of run.ops) {
		if (
			op.refusalExpected &&
			op.settled &&
			op.error !== undefined &&
			!op.checked
		)
			run.observed.refused += 1;
		if (
			op.kind === "commit" &&
			op.refusalExpected &&
			op.settled &&
			op.error === undefined &&
			!op.checked
		)
			run.violate(
				"uncertain-blocks-commits",
				"a commit made while another was uncertain resolved " +
					String(op.value) +
					" instead of being refused",
			);
	}
};

const step = async (run: Run, event: Event) => {
	event.apply(run);
	await drain();
	if (run.store.hasUncertainCommit === true) run.observed.uncertain += 1;
	checkRefusals(run);
	run.settle();
};

const enabledIn = (run: Run) =>
	EVENTS.filter((e) => e.enabled(run)).map((e) => e.name);

const replay = async (
	bounds: ModelBounds,
	trace: readonly string[],
	scenario?: SaveModelScenario,
) => {
	const run = new Run(bounds, scenario);
	for (const name of trace) {
		const event = EVENTS.find((e) => e.name === name) as Event;
		await step(run, event);
	}
	return run;
};

/**
 * Breadth-first over every interleaving of EVENTS within the bounds, driving the real
 * SaveStore through `exploreBreadthFirst`. Each state is rebuilt by replaying its path,
 * because a store's promises cannot be cloned; states are merged on what the store, the
 * disk and the game hold.
 */
export async function checkSaveRestoreModel(
	bounds: ModelBounds,
): Promise<ModelResult> {
	return exploreBreadthFirst({
		replay: (path) => replay(bounds, path),
		enabled: enabledIn,
		fingerprint: (run) => run.fingerprint(),
		found: (run) => run.found,
		observed: (run) => run.observed,
	});
}

/** A violation as the sentence and numbered steps a reader needs, in the code's words. */
export function describeViolation(v: Violation): string {
	return [
		v.invariant + ": " + v.detail,
		...v.trace.map((name, i) => "  " + (i + 1) + ". " + name),
	].join("\n");
}

/** Runs a named failure or restore trace through the same model events. */
export async function checkSaveRestoreTrace(
	bounds: ModelBounds,
	trace: readonly string[],
	scenario: SaveModelScenario,
) {
	const run = await replay(bounds, trace, scenario);
	return {
		violations: run.found.map((v) => ({ ...v, trace })),
		observed: run.observed,
	};
}
