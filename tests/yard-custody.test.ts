import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import {
	accountOf,
	acquire,
	encodeAccount,
	removeMass,
	withAccount,
} from "../src/commodity-pools";
import { massFromNative, money } from "../src/exact-amount";
import { generateGalaxy } from "../src/galaxy";
import { yardCommerceEnvelope } from "../src/holdings";
import { TOP_RUNGS } from "../src/ladder";
import { marketStationOf } from "../src/market";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SAVE_COMMIT_TIMEOUT_MS,
	SaveStore,
} from "../src/save-store";
import {
	type ConsoleInput,
	type StationAction,
	hullOffer,
	transactAtStation,
} from "../src/station-commerce";
import { generateContents } from "../src/system";
import { newWorld } from "../src/world-state";
import { yardProjectAt, yardProjectText } from "../src/yard-custody";

const SEED = 47;
const yards = (galaxyIndex = 0) =>
	generateGalaxy(SEED, galaxyIndex).systems.flatMap((record) =>
		generateContents(record)
			.stations.filter((s) => s.type === "shipyard")
			.map((station) => ({ record, station })),
	);
const home = yards()[0];
const input = (yard = home): ConsoleInput => ({
	manufacture: true,
	yardLocation: { seed: SEED, galaxyIndex: yard.record.galaxy },
	commander: newCommanderRecord("courier").state,
	deficits: {},
	station: marketStationOf(yard.station, SEED),
	stationKey: carrierKey(yard.record.index, yard.station.localCarrierId),
	economy: yard.record.economy,
	displayTL: yard.record.displayTL,
	gameTimeMin: 0,
	entrustedT: 0,
	rungs: TOP_RUNGS,
	hullReach: () => ({ ok: true, systems: 5 }),
});
const funded = () => {
	const i = input();
	let a = accountOf({ ...i.commander, credits: 200000 });
	a = acquire(a, "Alloys", 4.5, money.fromNumber(17.3));
	a = acquire(a, "Machinery", 2, money.fromNumber(9.7));
	return { ...i, commander: withAccount(i.commander, a) };
};
const deposit: StationAction = {
	type: "yard-deposit",
	hull: "freighter",
	good: "Alloys",
	quantity: 1.5,
};
const act = (i: ConsoleInput, action: StationAction = deposit) =>
	transactAtStation({ ...i, action });
const moved = (
	i: ConsoleInput,
	action: StationAction = deposit,
): ConsoleInput => {
	const out = act(i, action);
	expect(out.accepted).toBe(true);
	return { ...i, commander: out.commander };
};
const project = (i: ConsoleInput) =>
	yardProjectAt(i.commander, i.yardLocation!.galaxyIndex, i.stationKey)!;
const envelope = (i: ConsoleInput): SaveEnvelope => ({
	world: newWorld(SEED),
	commander: {
		...newCommanderRecord("courier", { systemIndex: home.record.index }),
		dockedAt: input().stationKey,
		state: i.commander,
	},
});
const replay = (i: ConsoleInput) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(envelope(i)))));

test("partial native deliveries leave the hold and exact basis, never the ownership pools", () => {
	const i = funded();
	const before = accountOf(i.commander);
	const first = moved(i);
	expect(first.commander.cargo.Alloys).toBe(3);
	expect(project(first).deposited.Alloys!.totalMass).toBe(
		massFromNative(1.5, 1000000),
	);
	expect(accountOf(first.commander).pools).toEqual(before.pools);
	expect(accountOf(first.commander).cash).toBe(before.cash);
	expect(yardProjectText(project(first))).toContain("Alloys: 1.5 t deposited");
	const second = moved(first);
	const saved = replay(second);
	expect(saved.commander.state).toEqual(second.commander);
	expect(
		project(second).deposited.Alloys!.cost +
			accountOf(second.commander).basis.Alloys.cost,
	).toBe(before.basis.Alloys.cost);
});

test("two real yards in separate galaxies retain separate shares across trips", () => {
	let i = moved(funded());
	const other = input(yards(1)[0]);
	const away = moved(
		{ ...other, commander: i.commander },
		{ ...deposit, quantity: 1 },
	);
	expect(away.commander.yardProjects).toHaveLength(2);
	const saved = replay(away);
	i = { ...i, commander: saved.commander.state };
	expect(project(i).deposited.Alloys!.totalMass).toBe(
		massFromNative(1.5, 1000000),
	);
	expect(
		project({ ...other, commander: i.commander }).deposited.Alloys!.totalMass,
	).toBe(massFromNative(1, 1000000));
	expect(i.commander.cargo.Alloys).toBe(2);
});

test("cancellation keeps a return-only project, and partial reclaim restores basis without acquisition or profit", () => {
	const i = funded();
	let next = moved(moved(i), { type: "yard-cancel" });
	expect(project(next).status).toBe("returns");
	expect(act(next).accepted).toBe(false);
	next = moved(next, { type: "yard-reclaim", good: "Alloys", quantity: 0.5 });
	expect(next.commander.cargo.Alloys).toBe(3.5);
	expect(project(next).reclaimable.Alloys!.totalMass).toBe(
		massFromNative(1, 1000000),
	);
	next = { ...next, commander: replay(next).commander.state };
	next = moved(next, { type: "yard-reclaim", good: "Alloys", quantity: 1 });
	expect(next.commander.yardProjects).toBeUndefined();
	expect(accountOf(next.commander)).toEqual(accountOf(i.commander));
	expect(
		act(next, { type: "yard-reclaim", good: "Alloys", quantity: 1 }).accepted,
	).toBe(false);
});

test("default play, wrong identities, locked hulls and bad quantities refuse without changing state", () => {
	const i = funded();
	const cases: ConsoleInput[] = [
		{ ...i, manufacture: undefined },
		{ ...i, yardLocation: undefined },
		{ ...i, stationKey: carrierKey(home.record.index, "station-trade") },
		{ ...i, stationKey: carrierKey(999, "station-shipyard") },
		{ ...i, rungs: { combat: 0, trade: 0, exploration: 0 } },
		{ ...i, commitPending: true },
		{ ...i, services: { exclusive: false } },
	];
	for (const c of cases) {
		const out = act(c);
		expect(out.accepted).toBe(false);
		expect(out.commander).toBe(c.commander);
	}
	for (const quantity of [-1, 0, NaN, Infinity, 10000]) {
		const out = act(i, { ...deposit, quantity });
		expect(out.accepted).toBe(false);
		expect(out.commander).toBe(i.commander);
	}
	expect(act(i, { ...deposit, hull: "voyager" }).accepted).toBe(false);
	expect(act(i, { ...deposit, good: "Food" }).accepted).toBe(false);
	const opened = moved(i);
	expect(act(opened, { ...deposit, hull: "miner" }).accepted).toBe(false);
});

test("a failed hull purchase preserves every deposited share; success consumes once and saves no price", () => {
	const i = moved(funded());
	const poor = {
		...i,
		commander: withAccount(i.commander, {
			...accountOf(i.commander),
			cash: accountOf({ credits: 0, cargo: {} }).cash,
		}),
	};
	const refused = act(poor, { type: "buy-hull", hull: "freighter" });
	expect(refused.reason).toBe("insufficient-credits");
	expect(refused.commander).toBe(poor.commander);
	const offer = hullOffer(i, "freighter");
	expect(offer.manufacture!.components[0].suppliedT).toBe(4);
	const out = act(i, { type: "buy-hull", hull: "freighter" });
	expect(out.accepted).toBe(true);
	expect(out.commander.cargo.Alloys).toBe(0.5);
	expect(out.commander.yardProjects).toBeUndefined();
	expect(replay({ ...i, commander: out.commander }).commander.state).toEqual(
		out.commander,
	);
	expect(
		act(
			{ ...i, commander: out.commander },
			{ type: "buy-hull", hull: "freighter" },
		).reason,
	).toBe("hull-owned");
	expect(JSON.stringify(serializeSave(envelope(i)))).not.toContain("payCr");
});

test("old saves load without creating projects, writing, or changing their source bytes", () => {
	const raw = serializeSave(envelope(funded()));
	const bytes = JSON.stringify(raw);
	const save = parseSave(raw);
	expect(save.commander.state.yardProjects).toBeUndefined();
	expect(JSON.stringify(raw)).toBe(bytes);
	expect(serializeSave(save)).toEqual(raw);
});

test("the save parser refuses replicated shares, fabricated yards, excess bills and malformed sums", () => {
	const i = moved(funded());
	const wire = serializeSave(envelope(i));
	const mutate = (edit: (raw: any) => void) => {
		const raw = JSON.parse(JSON.stringify(wire));
		edit(raw.commander.state);
		const { integrity: _, ...body } = raw;
		return import("../src/rng").then(({ fnv1a }) => {
			raw.integrity = fnv1a(JSON.stringify(body));
			expect(() => parseSave(raw)).toThrow();
		});
	};
	return Promise.all([
		mutate((s) => s.yardProjects.push(s.yardProjects[0])),
		mutate(
			(s) => (s.yardProjects[0].station = carrierKey(999, "station-shipyard")),
		),
		mutate((s) => (s.yardProjects[0].hull = "voyager")),
		mutate((s) => (s.yardProjects[0].deposited.Alloys.totalMass = "-1")),
		mutate(
			(s) =>
				(s.yardProjects[0].deposited.Alloys.knownMass =
					s.accounting.pools.Alloys.totalMass),
		),
		mutate(
			(s) =>
				(s.yardProjects[0].deposited.Alloys.totalMass =
					s.accounting.pools.Alloys.totalMass),
		),
		mutate(
			(s) => (s.yardProjects[0].reclaimable = s.yardProjects[0].deposited),
		),
		mutate((s) => (s.yardProjects[0].price = 100)),
	]);
});

test("durable retries, uncertain writes and death restore conserve yard goods, cash and basis", async () => {
	let live = envelope(funded());
	const original = encodeAccount(accountOf(live.commander.state));
	const backend = memorySaveBackend();
	const timers: (() => void)[] = [];
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		current: () => live,
		schedule: (fn, ms) => {
			if (ms === SAVE_COMMIT_TIMEOUT_MS) timers.push(fn);
			return () => {};
		},
	});
	await store.flush("dock");
	const op = (txSeq: number) => ({
		txSeq,
		checkpoint: true,
		apply: (e: SaveEnvelope) => {
			return yardCommerceEnvelope(e, input(), deposit);
		},
		adopt: (e: SaveEnvelope) => {
			live = e;
		},
	});
	backend.failNextWrite();
	expect(await store.commit(op(0))).toBe("failed");
	expect(encodeAccount(accountOf(live.commander.state))).toEqual(original);
	expect(await store.commit(op(0))).toBe("committed");
	const once = live;
	expect(await store.commit(op(0))).toBe("stale");
	expect(live).toBe(once);
	backend.hangNextWriteApplied();
	backend.failNextRead();
	const uncertain = store.commit(op(1));
	await Bun.sleep(0);
	for (const fire of timers.splice(0)) fire();
	expect(await uncertain).toBe("uncertain");
	expect(
		act({
			...input(),
			commander: live.commander.state,
			commitPending: store.commitUnsettled,
		}).reason,
	).toBe("commit-pending");
	expect(live).toBe(once);
	backend.release();
	await store.settled();
	const durable = await store.load("default");
	live = durable;
	let afterLoss = accountOf(live.commander.state);
	for (const [g, b] of Object.entries(afterLoss.basis))
		if (b.heldMass > 0n)
			afterLoss = removeMass(afterLoss, g, b.heldMass).account;
	const saved = encodeAccount(afterLoss);
	const restored = await store.revertToLastDocked(live.commander, "eject");
	expect(restored!.commander.state.yardProjects).toEqual(
		durable.commander.state.yardProjects,
	);
	expect(encodeAccount(accountOf(restored!.commander.state))).toEqual(saved);
	const reclaimed = moved(
		moved(
			{ ...input(), commander: durable.commander.state },
			{ type: "yard-cancel" },
		),
		{ type: "yard-reclaim", good: "Alloys", quantity: 3 },
	);
	expect(encodeAccount(accountOf(reclaimed.commander))).toEqual(original);
});

test("the checkpoint model retains exact yard shares across failed and lost-ack commits", async () => {
	const { checkSaveRestoreTrace, UNIT_PROFILES, describeViolation } =
		await import("./helpers/save-restore-model");
	for (const middle of [
		["write-fail"],
		["write-lands-ack-lost", "commit-timeout", "read-back", "write-ok"],
	]) {
		const result = await checkSaveRestoreTrace(
			UNIT_PROFILES.commit,
			[
				"dock",
				"write-ok",
				"commit",
				...middle,
				"commit",
				"write-ok",
				"undock",
				"write-ok",
				"cross",
				"death",
				"read-back",
				"write-ok",
			],
			{
				initial: () => {
					const i = moved(funded());
					const state = withAccount(i.commander, {
						...accountOf(i.commander),
						cash: accountOf({ credits: 100, cargo: {} }).cash,
					});
					return envelope({ ...i, commander: state });
				},
				commitWorld: (world) => world,
			},
		);
		expect(result.violations.map(describeViolation)).toEqual([]);
		expect(result.observed.launchRestores).toBeGreaterThan(0);
	}
});

test("mixed known and unknown cargo returns with its original exact basis", () => {
	let i = funded();
	i = {
		...i,
		commander: withAccount(
			i.commander,
			acquire(
				accountOf({ credits: 100, cargo: { Alloys: 1 } }),
				"Alloys",
				1.25,
				money.fromNumber(0.1),
			),
		),
	};
	const original = accountOf(i.commander);
	i = moved(i, { ...deposit, quantity: 2 });
	i = moved(i, { type: "yard-cancel" });
	i = moved(i, { type: "yard-reclaim", good: "Alloys", quantity: 0.75 });
	i = moved(i, { type: "yard-reclaim", good: "Alloys", quantity: 1.25 });
	expect(accountOf(i.commander)).toEqual(original);
});

test("a zero-allocation purchase leaves surplus reclaimable at its original yard", () => {
	const i = moved(funded());
	const offer = hullOffer(i, "freighter", () => ({ buyCr: 0, sellCr: 0 }));
	expect(offer.accepted).toBe(true);
	expect(offer.commander.yardProjects![0].status).toBe("returns");
	expect(offer.commander.yardProjects![0].reclaimable).toEqual(
		project(i).deposited,
	);
	expect(offer.commander.cargo).toEqual(i.commander.cargo);
	const reloaded = replay({ ...i, commander: offer.commander });
	const out = moved(
		{ ...i, commander: reloaded.commander.state },
		{ type: "yard-reclaim", good: "Alloys", quantity: 1.5 },
	);
	expect(accountOf(out.commander).basis).toEqual(
		accountOf(funded().commander).basis,
	);
	expect(accountOf(out.commander).bankedTrade).toBe(
		accountOf(i.commander).bankedTrade,
	);
});

test("a full hold refuses reclaim and another yard cannot release this yard's material", () => {
	let i = moved(moved(funded()), { type: "yard-cancel" });
	const other = { ...input(yards()[1]), commander: i.commander };
	expect(
		act(other, { type: "yard-reclaim", good: "Alloys", quantity: 1 }).accepted,
	).toBe(false);
	i = {
		...i,
		commander: withAccount(
			i.commander,
			acquire(accountOf(i.commander), "Food", 15),
		),
	};
	const full = act(i, { type: "yard-reclaim", good: "Alloys", quantity: 1 });
	expect(full.reason).toBe("cargo-full");
	expect(full.commander).toBe(i.commander);
});

test("destroyed ships keep deposited goods out of the loss and return them with exact basis", async () => {
	const { commanderAfterDeath, adoptYardCommerce } = await import(
		"../src/holdings"
	);
	const { emptyPending } = await import("../src/ladder");
	const i = moved(funded());
	const e = replay(i);
	const restored = commanderAfterDeath(e.commander, e.commander, "destroyed");
	expect(restored.state.yardProjects).toEqual(i.commander.yardProjects);
	expect(restored.state.cargo).toEqual({});
	const released = moved(
		moved({ ...i, commander: restored.state }, { type: "yard-cancel" }),
		{ type: "yard-reclaim", good: "Alloys", quantity: 1.5 },
	);
	expect(released.commander.cargo).toEqual({ Alloys: 1.5 });
	expect(accountOf(released.commander).basis.Alloys.cost).toBe(
		project(i).deposited.Alloys!.cost,
	);
	const base = envelope(funded());
	const committed = yardCommerceEnvelope(base, input(), deposit);
	const adopted = adoptYardCommerce(
		{
			commander: base.commander.state,
			requests: base.commander.requests,
			ladders: base.commander.ladders,
			ladderPending: emptyPending(),
		},
		base.world,
		committed,
		0,
		deposit,
	);
	expect(adopted.holdings.commander).toBe(committed.commander.state);
	expect(adopted.holdings.ladders).toBe(committed.commander.ladders);
	expect(adopted.world.galaxies[0].deficits).toEqual(
		committed.world.galaxies[0].deficits,
	);
	expect(() =>
		yardCommerceEnvelope(
			{ ...base, commander: { ...base.commander, dockedAt: null } },
			input(),
			deposit,
		),
	).toThrow("Yard station changed");
	expect(() =>
		yardCommerceEnvelope(base, input(), { ...deposit, quantity: 100 }),
	).toThrow();
});

test("refinery custody cannot be replicated into another yard reservation", async () => {
	const { refineryQuoteAt, submitRefineryEnvelope } = await import(
		"../src/refinery-pricing"
	);
	const i = moved(funded());
	let e = envelope(i);
	e.commander.state = withAccount(
		e.commander.state,
		acquire(
			accountOf(e.commander.state),
			"Metallic ore STD",
			5,
			money.fromNumber(3),
		),
	);
	const record = generateGalaxy(SEED, 0).systems.find((r) =>
		generateContents(r).stations.some((s) => s.type === "refinery"),
	)!;
	const station = generateContents(record).stations.find(
		(s) => s.type === "refinery",
	)!;
	const key = carrierKey(record.index, station.localCarrierId);
	const quote = refineryQuoteAt(e, 0, key, "Metallic ore STD", 5);
	expect(quote.ok).toBe(true);
	if (!quote.ok) throw Error(quote.reason);
	const submitted = submitRefineryEnvelope(e, 0, quote.quote);
	expect(submitted.ok).toBe(true);
	if (!submitted.ok) throw Error(submitted.reason);
	e = submitted.envelope;
	expect(parseSave(serializeSave(e)).commander.state.yardProjects).toEqual(
		i.commander.yardProjects,
	);
	const original = e.commander.state.yardProjects![0];
	const duplicated = { ...original, station: input(yards()[1]).stationKey };
	e.commander.state = {
		...e.commander.state,
		yardProjects: [original, duplicated],
	};
	expect(() => parseSave(serializeSave(e))).toThrow("yard custody");
});
