import { expect, test } from "bun:test";
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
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
import {
	yardProjectAt,
	yardProjectText,
	yardDecision,
} from "../src/yard-custody";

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
	action:
		| StationAction
		| { type: "yard-cancel" }
		| { type: "yard-reclaim"; good: string; quantity: number } = deposit,
): ConsoleInput => {
	const confirmed: StationAction =
		action.type === "yard-cancel" || action.type === "yard-reclaim"
			? {
					ticket: yardDecision(
						project(i),
						action.type === "yard-cancel" ? "cancel" : action.good,
					),
					...action,
				}
			: action;
	const out = act(i, confirmed);
	expect(out.accepted).toBe(true);
	return { ...i, commander: out.commander };
};
const project = (i: ConsoleInput) =>
	yardProjectAt(i.commander, i.yardLocation!.galaxyIndex, i.stationKey)!;
const envelope = (i: ConsoleInput): SaveEnvelope => ({
	world: newWorld(SEED),
	commander: {
		...newCommanderRecord("courier", {
			systemIndex: systemIndexOfKey(i.stationKey),
			galaxyIndex: i.yardLocation!.galaxyIndex,
		}),
		dockedAt: i.stationKey,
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
		act(next, {
			ticket: "expired",
			type: "yard-reclaim",
			good: "Alloys",
			quantity: 1,
		}).accepted,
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
	const out = act(i, {
		type: "buy-hull",
		hull: "freighter",
		ticket: offer.ticket,
	});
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
		act(other, {
			ticket: "expired",
			type: "yard-reclaim",
			good: "Alloys",
			quantity: 1,
		}).accepted,
	).toBe(false);
	i = {
		...i,
		commander: withAccount(
			i.commander,
			acquire(accountOf(i.commander), "Food", 15),
		),
	};
	const full = act(i, {
		type: "yard-reclaim",
		good: "Alloys",
		quantity: 1,
		ticket: yardDecision(project(i), "Alloys"),
	});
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
		{ action: deposit },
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

test("yard custody uses a new envelope version so older writers refuse reserved goods", async () => {
	const { SAVE_SCHEMA_VERSION } = await import("../src/save-envelope");
	const { fnv1a } = await import("../src/rng");
	expect(SAVE_SCHEMA_VERSION).toBe(26);
	const older = (record: ReturnType<typeof serializeSave>) => {
		const { integrity: _, ...body } = record;
		const b = { ...body, saveSchemaVersion: 25 };
		return { ...b, integrity: fnv1a(JSON.stringify(b)) };
	};
	const legacy = older(serializeSave(envelope(funded())));
	const bytes = JSON.stringify(legacy);
	expect(Object.hasOwn(parseSave(legacy).commander.state, "yardProjects")).toBe(
		false,
	);
	expect(JSON.stringify(legacy)).toBe(bytes);
	expect(() =>
		parseSave(older(serializeSave(envelope(moved(funded()))))),
	).toThrow("legacy commander contains yard projects");
});

test("each bill accepts its exact native limit and refuses one more owned unit", async () => {
	const { yardBill } = await import("../src/yard-terms");
	const bill = yardBill({ hull: "freighter" })!;
	let i = input();
	let a = accountOf({ credits: 200000, cargo: {} });
	for (const r of bill)
		a = acquire(a, r.good, r.tonnes + 1, money.fromNumber(10.1));
	i = { ...i, commander: withAccount(i.commander, a) };
	const original = accountOf(i.commander);
	for (const r of bill) {
		i = moved(i, { ...deposit, good: r.good, quantity: r.tonnes });
		expect(act(i, { ...deposit, good: r.good, quantity: 1 }).reason).toBe(
			"invalid-quantity",
		);
	}
	expect(Object.keys(project(i).deposited)).toEqual(bill.map((r) => r.good));
	expect(replay(i).commander.state).toEqual(i.commander);
	expect(yardProjectText(project(i))).toBe(
		`FREIGHTER · Project · Alloys: ${bill[0].tonnes} t deposited · Machinery: ${bill[1].tonnes} t deposited · Computers: 1 t deposited`,
	);
	i = moved(i, { type: "yard-cancel" });
	expect(yardProjectText(project(i))).toBe(
		`FREIGHTER · Returns · Alloys: ${bill[0].tonnes} t reclaimable · Machinery: ${bill[1].tonnes} t reclaimable · Computers: 1 t reclaimable`,
	);
	expect(act(i, { ticket: "expired", type: "yard-cancel" }).reason).toBe(
		"invalid-quantity",
	);
	for (const r of bill)
		i = moved(i, { type: "yard-reclaim", good: r.good, quantity: r.tonnes });
	expect(accountOf(i.commander)).toEqual(original);
});

test("refusals name the unavailable yard, conflicting project and invalid return", () => {
	const i = funded();
	expect(act({ ...i, manufacture: false }).reason).toBe("hull-unavailable");
	expect(act({ ...i, yardLocation: undefined }).reason).toBe(
		"hull-unavailable",
	);
	expect(
		act({ ...i, station: { ...i.station, phaseMin: i.station.phaseMin + 1 } })
			.reason,
	).toBe("hull-unavailable");
	expect(
		act(i, { ...deposit, hull: "bogus" as typeof i.commander.hull }).reason,
	).toBe("hull-unavailable");
	expect(act(i, { ticket: "expired", type: "yard-cancel" }).reason).toBe(
		"yard-project",
	);
	expect(
		act(i, {
			ticket: "expired",
			type: "yard-reclaim",
			good: "Alloys",
			quantity: 1,
		}).reason,
	).toBe("yard-project");
	expect(act(i, { ...deposit, quantity: 5 }).reason).toBe("invalid-quantity");
	const opened = moved(i);
	expect(act(opened, { ...deposit, hull: "miner" }).reason).toBe(
		"yard-project",
	);
	const cancelled = moved(opened, { type: "yard-cancel" });
	expect(act(cancelled).reason).toBe("yard-project");
	for (const quantity of [-1, 0, NaN, Infinity, 2])
		expect(
			act(cancelled, {
				type: "yard-reclaim",
				good: "Alloys",
				quantity,
				ticket: yardDecision(project(cancelled), "Alloys"),
			}).reason,
		).toBe("invalid-quantity");
	for (const good of ["Food", "Machinery"])
		expect(
			act(cancelled, {
				type: "yard-reclaim",
				good,
				quantity: 1,
				ticket: yardDecision(project(cancelled), good),
			}).reason,
		).toBe("invalid-quantity");
});

test("cash, a smaller hold and an occupied fitting berth do not prevent a material reservation", () => {
	const i = funded();
	const poor = withAccount(i.commander, {
		...accountOf(i.commander),
		cash: accountOf({ credits: 0, cargo: {} }).cash,
	});
	expect(hullOffer({ ...i, commander: poor }, "freighter").reason).toBe(
		"insufficient-credits",
	);
	expect(act({ ...i, commander: poor }).accepted).toBe(true);
	expect(hullOffer({ ...i, entrustedT: 12 }, "interceptor").reason).toBe(
		"hull-hold",
	);
	expect(
		act({ ...i, entrustedT: 12 }, { ...deposit, hull: "interceptor" }).accepted,
	).toBe(true);
	expect(
		hullOffer({ ...i, occupiedRescueBerths: ["i1"] }, "freighter").reason,
	).toBe("berth-occupied");
	expect(act({ ...i, occupiedRescueBerths: ["i1"] }).accepted).toBe(true);
});

test("only the selected open hull uses a deposit, while other materials and default play remain intact", async () => {
	const { manufactureQuote } = await import("../src/station-commerce");
	const { makeModule } = await import("../src/loadout");
	const i = moved(funded());
	const offer = hullOffer(i, "freighter");
	expect(offer.manufacture!.components.map((c) => c.suppliedT)).toEqual([
		4, 2, 0,
	]);
	expect(offer.commander.cargo).toEqual({ Alloys: 0.5 });
	const other = hullOffer(i, "miner");
	expect(other.commander.yardProjects).toEqual(i.commander.yardProjects);
	expect(other.manufacture!.components[0].suppliedT).toBe(3);
	const cancelled = moved(i, { type: "yard-cancel" });
	expect(
		hullOffer(cancelled, "freighter").manufacture!.components[0].suppliedT,
	).toBe(3);
	const off = hullOffer({ ...i, manufacture: false }, "freighter");
	expect(off.manufacture).toBeUndefined();
	expect(off.commander.yardProjects).toEqual(i.commander.yardProjects);
	expect(off.commander.cargo).toEqual(i.commander.cargo);
	expect(
		hullOffer({ ...funded(), yardLocation: undefined }, "freighter").accepted,
	).toBe(true);
	const module = { module: makeModule("pulse-laser", 1) };
	const prices = { listCr: 1000, resaleCr: 900 };
	expect(manufactureQuote(i, module, prices)).toEqual(
		manufactureQuote(
			{ ...i, commander: { ...i.commander, yardProjects: undefined } },
			module,
			prices,
		),
	);
	expect(
		manufactureQuote({ ...i, yardLocation: undefined }, module, prices),
	).toBeDefined();
});

test("a rounded full reclaim restores a sum with no binary64 preimage and preserves unknown shares", async () => {
	const { yardUnits } = await import("../src/yard-custody");
	const i = funded();
	let next = moved(moved(i, { ...deposit, quantity: 0.1 }), {
		...deposit,
		quantity: 0.2,
	});
	next = moved(next, { type: "yard-cancel" });
	next = moved(next, {
		type: "yard-reclaim",
		good: "Alloys",
		quantity: yardUnits(project(next).reclaimable.Alloys),
	});
	expect(accountOf(next.commander)).toEqual(accountOf(i.commander));
	let mixed = {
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
	mixed = moved(moved(mixed, { ...deposit, quantity: 2 }), {
		type: "yard-cancel",
	});
	const cost = project(mixed).reclaimable.Alloys!.cost;
	mixed = moved(mixed, {
		type: "yard-reclaim",
		good: "Alloys",
		quantity: 0.75,
	});
	expect(project(mixed).reclaimable.Alloys).toEqual({
		totalMass: massFromNative(1.25, 1000000),
		unknownMass: massFromNative(0.25, 1000000),
		knownMass: massFromNative(1, 1000000),
		cost,
	});
});

test("a fractional purchase surplus remains reclaimable and a missing zero basis is a valid save", async () => {
	const { depositYard } = await import("../src/yard-custody");
	let i = moved(funded(), { ...deposit, quantity: 4.5 });
	const a = accountOf(i.commander);
	const { Alloys: _, ...basis } = a.basis;
	i = { ...i, commander: withAccount(i.commander, { ...a, basis }) };
	expect(replay(i).commander.state.cargo.Alloys).toBeUndefined();
	const bought = act(i, {
		type: "buy-hull",
		hull: "freighter",
		ticket: hullOffer(i, "freighter").ticket,
	});
	expect(bought.accepted).toBe(true);
	const p = bought.commander.yardProjects![0];
	expect(p.status).toBe("returns");
	expect(p.reclaimable.Alloys!.totalMass).toBe(massFromNative(0.5, 1000000));
	expect(bought.commander.cargo.Alloys).toBeUndefined();
	expect(
		depositYard(funded().commander, {
			galaxyIndex: 0,
			station: i.stationKey,
			hull: "voyager",
			good: "Alloys",
			quantity: 1,
		}),
	).toBeNull();
});

test("the durable candidate checks its galaxy, seed, system and current market clock", () => {
	const i = moved(funded());
	const e = envelope(i);
	for (const location of [
		undefined,
		{ seed: SEED + 1, galaxyIndex: 0 },
		{ seed: SEED, galaxyIndex: 1 },
	])
		expect(() =>
			yardCommerceEnvelope(e, { ...i, yardLocation: location }, deposit),
		).toThrow("Yard station changed");
	expect(() =>
		yardCommerceEnvelope(
			{
				...e,
				commander: { ...e.commander, systemIndex: home.record.index + 1 },
			},
			i,
			deposit,
		),
	).toThrow("Yard station changed");
	let contrasts = 0;
	for (const seconds of [37, 75, 181, 499, 913, 7200]) {
		const at = { ...e, world: { ...e.world, gameTime: seconds } };
		const action = {
			type: "buy-hull",
			hull: "freighter",
			ticket: hullOffer({ ...i, gameTimeMin: seconds / 60 }, "freighter")
				.ticket,
		} as const;
		const expected = act({ ...i, gameTimeMin: seconds / 60 }, action);
		const wrongClock = hullOffer(
			{ ...i, gameTimeMin: seconds * 60 },
			"freighter",
		);
		if (expected.commander.credits !== wrongClock.commander.credits)
			contrasts++;
		expect(yardCommerceEnvelope(at, i, action).commander.state).toEqual(
			expected.commander,
		);
	}
	expect(contrasts).toBeGreaterThan(0);
});

test("real yard identity rejects out-of-range galaxies, malformed keys and non-yard stations", async () => {
	const { realYard } = await import("../src/yard-custody");
	for (const galaxyIndex of [-1, 8, 0.5, NaN])
		expect(
			realYard({ seed: SEED, galaxyIndex }, input().stationKey),
		).toBeNull();
	for (const key of [
		"broken",
		"-1:station-shipyard",
		"0.5:station-shipyard",
		"256:station-shipyard",
		"00:station-shipyard",
		`${home.record.index}:station-trade`,
	])
		expect(
			realYard(
				{ seed: SEED, galaxyIndex: 0 },
				key as ReturnType<typeof carrierKey>,
			),
		).toBeNull();
	expect(realYard(input().yardLocation!, input().stationKey)?.type).toBe(
		"shipyard",
	);
});

test("three yards keep their own shares in canonical galaxy and station order", () => {
	const first = yards()
		.slice(0, 2)
		.sort((a, b) => input(a).stationKey.localeCompare(input(b).stationKey));
	const common = yards(1).find((a) =>
		yards().some((b) => b.record.index === a.record.index),
	)!;
	expect(common).toBeDefined();
	let state = funded().commander;
	for (const yard of [common, first[1], first[0]])
		state = moved(
			{ ...input(yard), commander: state },
			{ ...deposit, quantity: 0.5 },
		).commander;
	expect(
		state.yardProjects!.map((p) => `${p.galaxyIndex}/${p.station}`),
	).toEqual([
		`0/${input(first[0]).stationKey}`,
		`0/${input(first[1]).stationKey}`,
		`1/${input(common).stationKey}`,
	]);
	const matching = yards().find((a) => a.record.index === common.record.index)!;
	state = moved(
		{ ...input(matching), commander: state },
		{ ...deposit, quantity: 0.25 },
	).commander;
	expect(
		yardProjectAt(state, 1, input(common).stationKey)!.deposited.Alloys!
			.totalMass,
	).toBe(massFromNative(0.5, 1000000));
	const at = { ...input(matching), commander: state };
	expect(replay(at).commander.state.yardProjects).toEqual(state.yardProjects);
});

test("balanced duplicate identities and malformed project shapes are refused independently of account sums", async () => {
	const { encodeYardProjects, parseYardProjects } = await import(
		"../src/yard-custody"
	);
	const { mass } = await import("../src/exact-amount");
	const i = moved(funded());
	const wire = encodeYardProjects(i.commander.yardProjects!);
	const check = (edit: (p: any[]) => void) => {
		const raw = structuredClone(wire);
		edit(raw);
		expect(() => parseYardProjects(raw, SEED, accountOf(i.commander))).toThrow(
			"yard custody",
		);
	};
	for (const raw of [null, {}, "project", [], [null], [3], [[]]])
		expect(() => parseYardProjects(raw, SEED, accountOf(i.commander))).toThrow(
			"yard custody",
		);
	check((p) => {
		const half = {
			...p[0].deposited.Alloys,
			totalMass: mass.encode(massFromNative(0.75, 1000000)),
			knownMass: mass.encode(massFromNative(0.75, 1000000)),
		};
		p[0].deposited.Alloys = half;
		p.push(structuredClone(p[0]));
	});
	check((p) => (p[0] = Object.assign([], p[0])));
	check((p) => (p[0].deposited = Object.assign([], p[0].deposited)));
	check((p) => (p[0].station = { toString: () => i.stationKey }));
	for (const value of [null, [], "materials"])
		check((p) => (p[0].deposited = value));
	check((p) => (p[0].deposited = {}));
	check((p) => (p[0].status = "returns"));
	check((p) => (p[0].extra = true));
	check(
		(p) =>
			(p[0].deposited.Alloys = {
				totalMass: "0",
				unknownMass: "0",
				knownMass: "0",
				cost: "0",
			}),
	);
	check((p) => (p[0].deposited.Alloys.knownMass = "0"));
});

test("only bill materials can enter custody and pending returns count toward the bill limit", async () => {
	const { encodeYardProjects, parseYardProjects, depositYard } = await import(
		"../src/yard-custody"
	);
	const { sendToCustody, encodeShare } = await import("../src/commodity-pools");
	const { yardBill } = await import("../src/yard-terms");
	const cap = yardBill({ hull: "freighter" })![0].tonnes;
	let i = funded();
	const a = acquire(
		accountOf({ credits: 200000, cargo: {} }),
		"Alloys",
		cap + 1,
		money.fromNumber(100),
	);
	i = moved(
		{ ...i, commander: withAccount(i.commander, a) },
		{ ...deposit, quantity: cap },
	);
	const extra = sendToCustody(
		accountOf(i.commander),
		"Alloys",
		massFromNative(1, 1000000),
	);
	const p = encodeYardProjects(i.commander.yardProjects!);
	p[0].reclaimable.Alloys = encodeShare(extra.share);
	expect(() => parseYardProjects(p, SEED, extra.account)).toThrow(
		"yard custody",
	);
	const food = sendToCustody(
		acquire(accountOf(i.commander), "Food", 1),
		"Food",
		massFromNative(1, 1000000),
	);
	const bad: any = encodeYardProjects(i.commander.yardProjects!);
	bad[0].deposited.Food = encodeShare(food.share);
	expect(() => parseYardProjects(bad, SEED, food.account)).toThrow(
		"yard custody",
	);
	expect(
		depositYard(funded().commander, {
			galaxyIndex: 0,
			station: i.stationKey,
			hull: "miner",
			good: "Food",
			quantity: 1,
		}),
	).toBeNull();
	const zero = {
		...funded().commander,
		cargo: {},
		accounting: accountOf({ credits: 100, cargo: {} }),
	};
	expect(
		depositYard(zero, {
			galaxyIndex: 0,
			station: i.stationKey,
			hull: "freighter",
			good: "Alloys",
			quantity: 1,
		}),
	).toBeNull();
	const pending = moved(moved(funded()), {
		...deposit,
		good: "Machinery",
		quantity: 1,
	});
	const original = project(pending);
	const mixed = {
		...original,
		reclaimable: { Machinery: original.deposited.Machinery },
		deposited: { Alloys: original.deposited.Alloys },
	};
	const cancelled = moved(
		{ ...pending, commander: { ...pending.commander, yardProjects: [mixed] } },
		{ type: "yard-cancel" },
	);
	expect(project(cancelled).reclaimable).toEqual(original.deposited);
});

test("held raw ore and pooled refinery output cannot be copied into yard shares", async () => {
	const { encodeYardProjects, parseYardProjects } = await import(
		"../src/yard-custody"
	);
	const { sendToCustody } = await import("../src/commodity-pools");
	const { mass } = await import("../src/exact-amount");
	const { withRefineryQueue } = await import("../src/world-state");
	const i = moved(funded());
	const rawAccount = acquire(
		accountOf(i.commander),
		"Metallic ore STD",
		5,
		money.fromNumber(3),
	);
	const duplicate = {
		...i.commander.yardProjects![0],
		station: input(yards()[1]).stationKey,
	};
	const encoded = encodeYardProjects([...i.commander.yardProjects!, duplicate]);
	expect(
		parseYardProjects(
			encodeYardProjects(i.commander.yardProjects!),
			SEED,
			rawAccount,
		),
	).toEqual(i.commander.yardProjects);
	expect(() => parseYardProjects(encoded, SEED, rawAccount)).toThrow(
		"yard custody",
	);
	const pooled = sendToCustody(
		acquire(accountOf(i.commander), "Alloys", 1),
		"Alloys",
		massFromNative(800000, 1),
	);
	const e = envelope({
		...i,
		commander: withAccount(i.commander, pooled.account),
	});
	const stations = generateGalaxy(SEED, 0)
		.systems.flatMap((r) =>
			generateContents(r)
				.stations.filter((s) => s.type === "refinery")
				.map((s) => carrierKey(r.index, s.localCarrierId)),
		)
		.slice(0, 2);
	for (const [index, station] of stations.entries())
		e.world = withRefineryQueue(e.world, 0, station, {
			accountedThrough: 0,
			nextJobId: 1,
			jobs: [],
			pool: {
				Alloys: {
					grams: 400000,
					basis: money.encode(
						index === 0
							? money.fromTicks(pooled.share.cost / 2n)
							: money.fromTicks(pooled.share.cost - pooled.share.cost / 2n),
					),
					unknownMass: mass.encode(massFromNative(0, 1)),
				},
			},
		});
	expect(parseSave(serializeSave(e)).commander.state.yardProjects).toEqual(
		i.commander.yardProjects,
	);
	const half = {
		...duplicate,
		deposited: {
			Alloys: {
				totalMass: massFromNative(0.5, 1000000),
				knownMass: massFromNative(0.5, 1000000),
				unknownMass: massFromNative(0, 1),
				cost: money.fromNumber(0),
			},
		},
	};
	e.commander.state = {
		...e.commander.state,
		yardProjects: [...i.commander.yardProjects!, half],
	};
	expect(() => parseSave(serializeSave(e))).toThrow("yard custody");
});

test("a legacy refinery job has no owned mass to reserve against until collection", async () => {
	const { refineryQuoteAt, submitRefineryEnvelope } = await import(
		"../src/refinery-pricing"
	);
	const { withRefineryQueue } = await import("../src/world-state");
	const i = moved(funded());
	const record = generateGalaxy(SEED, 0).systems.find((r) =>
		generateContents(r).stations.some((s) => s.type === "refinery"),
	)!;
	const station = generateContents(record).stations.find(
		(s) => s.type === "refinery",
	)!;
	const key = carrierKey(record.index, station.localCarrierId);
	const loaded = envelope({
		...i,
		commander: withAccount(
			i.commander,
			acquire(
				accountOf(i.commander),
				"Metallic ore STD",
				5,
				money.fromNumber(3),
			),
		),
	});
	const quote = refineryQuoteAt(loaded, 0, key, "Metallic ore STD", 5);
	if (!quote.ok) throw Error(quote.reason);
	const submitted = submitRefineryEnvelope(loaded, 0, quote.quote);
	if (!submitted.ok) throw Error(submitted.reason);
	const queue = submitted.envelope.world.galaxies[0].refineries[key];
	const { unknownMass: _, ...legacyJob } = queue.jobs[0];
	const e = envelope(i);
	e.world = withRefineryQueue(e.world, 0, key, { ...queue, jobs: [legacyJob] });
	expect(parseSave(serializeSave(e)).commander.state.yardProjects).toEqual(
		i.commander.yardProjects,
	);
});

test("custody entry itself refuses another hull and a closed project", async () => {
	const { depositYard, realYard, encodeYardProjects, parseYardProjects } =
		await import("../src/yard-custody");
	const i = moved(funded());
	const target = {
		galaxyIndex: 0,
		station: i.stationKey,
		hull: "miner" as const,
		good: "Alloys",
		quantity: 1,
	};
	expect(depositYard(i.commander, target)).toBeNull();
	const closed = moved(i, { type: "yard-cancel" });
	expect(
		depositYard(closed.commander, { ...target, hull: "freighter" }),
	).toBeNull();
	expect(
		depositYard(funded().commander, { ...target, hull: "voyager" }),
	).toBeNull();
	const negative = generateGalaxy(SEED, -1).systems.find((r) =>
		generateContents(r).stations.some((s) => s.type === "shipyard"),
	)!;
	expect(negative).toBeDefined();
	expect(
		realYard(
			{ seed: SEED, galaxyIndex: -1 },
			carrierKey(negative.index, "station-shipyard"),
		),
	).toBeNull();
	const raw = encodeYardProjects(i.commander.yardProjects!);
	const callable = Object.assign(() => undefined, raw[0]);
	expect(() =>
		parseYardProjects([callable], SEED, accountOf(i.commander)),
	).toThrow("yard custody");
});

test("death waits for an uncertain yard write and keeps its committed material", async () => {
	const i = funded();
	let live = envelope(i);
	const before = live;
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
	backend.hangNextWriteApplied();
	backend.failNextRead();
	const saved = store.commit({
		txSeq: 0,
		checkpoint: true,
		apply: (e) => yardCommerceEnvelope(e, input(), deposit),
		adopt: (e) => {
			live = e;
		},
	});
	await Bun.sleep(0);
	for (const fire of timers.splice(0)) fire();
	expect(await saved).toBe("uncertain");
	expect(live).toBe(before);
	const death = store.revertToLastDocked(live.commander, "destroyed");
	backend.release();
	const restored = await death;
	const expected = moved(i);
	expect(restored!.commander.state.yardProjects).toEqual(
		expected.commander.yardProjects,
	);
	expect(accountOf(restored!.commander.state).pools.Alloys.totalMass).toBe(
		project(expected).deposited.Alloys!.totalMass,
	);
	expect(accountOf(restored!.commander.state).cash).toBe(
		accountOf(i.commander).cash,
	);
	const reclaimed = moved(
		moved(
			{ ...input(), commander: restored!.commander.state },
			{ type: "yard-cancel" },
		),
		{ type: "yard-reclaim", good: "Alloys", quantity: 1.5 },
	);
	expect(accountOf(reclaimed.commander).basis.Alloys.cost).toBe(
		project(expected).deposited.Alloys!.cost,
	);
});

test("rounded deposit buttons complete fractional bills and drain non-binary64 cargo sums without dust", async () => {
	const { yardActionNamed, yardControls } = await import(
		"../src/yard-controls"
	);
	const press = (
		i: ConsoleInput,
		type: "yard-deposit" | "yard-reclaim",
		good: string,
	) => {
		const html = yardControls(i, [hullOffer(i, "freighter")]);
		const match = [
			...html.matchAll(
				/data-live-station-action="([^"]*)" data-live-station-name="([^"]*)"/g,
			),
		]
			.map((m) =>
				yardActionNamed(
					m[1],
					m[2].replaceAll("&quot;", '"').replaceAll("&amp;", "&"),
				),
			)
			.find(
				(a) =>
					a?.type === type &&
					(a.type === "yard-deposit" || a.type === "yard-reclaim") &&
					a.good === good,
			);
		expect(match).toBeDefined();
		return moved(i, match!);
	};

	let capCase = input();
	capCase = {
		...capCase,
		commander: withAccount(
			capCase.commander,
			acquire(
				accountOf({ credits: 200000, cargo: {} }),
				"Computers",
				1.5,
				money.fromNumber(30),
			),
		),
	};
	capCase = moved(capCase, { ...deposit, good: "Computers", quantity: 0.1 });
	capCase = press(capCase, "yard-deposit", "Computers");
	expect(project(capCase).deposited.Computers!.totalMass).toBe(
		massFromNative(1, 1000000),
	);
	expect(
		yardControls(capCase, [hullOffer(capCase, "freighter")]),
	).not.toContain("Computers · FREIGHTER");

	for (const [firstLot, secondLot] of [
		[0.3, 0.6],
		[0.1, 0.2],
	] as const) {
		let heldCase = input();
		let account = accountOf({ credits: 200000, cargo: {} });
		account = acquire(account, "Alloys", firstLot, money.fromNumber(5.1));
		account = acquire(account, "Alloys", secondLot, money.fromNumber(6.2));
		const before = account;
		heldCase = {
			...heldCase,
			commander: withAccount(heldCase.commander, account),
		};
		heldCase = press(heldCase, "yard-deposit", "Alloys");
		expect(heldCase.commander.cargo.Alloys).toBeUndefined();
		expect(accountOf(heldCase.commander).basis.Alloys.heldMass).toBe(
			massFromNative(0, 1),
		);
		heldCase = moved(heldCase, { type: "yard-cancel" });
		heldCase = press(heldCase, "yard-reclaim", "Alloys");
		expect(accountOf(heldCase.commander)).toEqual(before);
	}

	const pendingOpen = {
		...capCase,
		commander: {
			...capCase.commander,
			yardProjects: [
				{
					...project(capCase),
					deposited: {
						Computers: {
							totalMass: massFromNative(0.5, 1000000),
							knownMass: massFromNative(0.5, 1000000),
							unknownMass: massFromNative(0, 1),
							cost: money.fromNumber(10),
						},
					},
					reclaimable: {
						Computers: {
							totalMass: massFromNative(0.25, 1000000),
							knownMass: massFromNative(0.25, 1000000),
							unknownMass: massFromNative(0, 1),
							cost: money.fromNumber(5),
						},
					},
				},
			],
		},
	};
	expect(
		act(pendingOpen, { ...deposit, good: "Computers", quantity: 0.5 }).accepted,
	).toBe(false);
	expect(
		yardControls(pendingOpen, [hullOffer(pendingOpen, "freighter")]),
	).not.toContain("DEPOSIT");
	expect(
		act(pendingOpen, { ...deposit, good: "Computers", quantity: 0.25 })
			.accepted,
	).toBe(false);
	const collected = press(pendingOpen, "yard-reclaim", "Computers");
	const completedPending = press(collected, "yard-deposit", "Computers");
	expect(project(completedPending).deposited.Computers!.totalMass).toBe(
		massFromNative(1, 1000000),
	);
});
