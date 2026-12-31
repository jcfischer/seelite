import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import {
	accountOf,
	acquire,
	removeMass,
	withAccount,
} from "../src/commodity-pools";
import { money, massFromNative } from "../src/exact-amount";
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
	SaveStore,
} from "../src/save-store";
import {
	commanderHold,
	switchTicket,
	type ConsoleInput,
	type StationAction,
	hullOffer,
	transactAtStation,
} from "../src/station-commerce";
import { generateContents } from "../src/system";
import { newWorld } from "../src/world-state";
import {
	parseYardProjects,
	encodeYardProjects,
	planYardChange,
	yardUnits,
	yardDecision,
	depositYard,
} from "../src/yard-custody";
import { yardActionNamed, yardControls } from "../src/yard-controls";

const seed = 47;
const yards = generateGalaxy(seed, 0).systems.flatMap((r) =>
	generateContents(r)
		.stations.filter((s) => s.type === "shipyard")
		.map((s) => ({ r, s })),
);
function dock(which = 0): SaveEnvelope {
	const { r, s } = yards[which];
	return {
		world: newWorld(seed),
		commander: {
			...newCommanderRecord("courier", { systemIndex: r.index }),
			dockedAt: carrierKey(r.index, s.localCarrierId),
		},
	};
}
function input(e: SaveEnvelope): ConsoleInput {
	const { r, s } = yards.find(({ r }) => r.index === e.commander.systemIndex)!;
	return {
		manufacture: true,
		yardLocation: { seed, galaxyIndex: 0 },
		commander: e.commander.state,
		station: marketStationOf(s, seed),
		stationKey: e.commander.dockedAt!,
		deficits: {},
		economy: r.economy,
		displayTL: r.displayTL,
		gameTimeMin: 0,
		entrustedT: 0,
		rungs: TOP_RUNGS,
		hullReach: () => ({ ok: true, systems: 5 }),
	};
}
function funded(e: SaveEnvelope, quantity: number, good = "Alloys") {
	const state = e.commander.state;
	return {
		...e,
		commander: {
			...e.commander,
			state: withAccount(
				state,
				acquire(accountOf(state), good, quantity, money.fromNumber(31.25)),
			),
		},
	};
}
function html(e: SaveEnvelope) {
	const i = input(e);
	return yardControls(i, [hullOffer(i, "miner"), hullOffer(i, "freighter")]);
}
function click(e: SaveEnvelope, label: string) {
	const match = [
		...html(e).matchAll(
			/data-live-station-action="([^"]*)" data-live-station-name="([^"]*)">([^<]*)<\/button>/g,
		),
	].find((m) => m[3] === label);
	if (!match) throw Error("missing action: " + label);
	return yardActionNamed(match[1], match[2].replaceAll("&quot;", '"'))!;
}
const act = (e: SaveEnvelope, a: StationAction) =>
	yardCommerceEnvelope(e, input(e), a);
const press = (e: SaveEnvelope, label: string) => act(e, click(e, label));
const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));
const project = (e: SaveEnvelope) => e.commander.state.yardProjects![0];
function ready() {
	const open = press(funded(dock(), 16), "START PROJECT · MINER");
	return funded(press(open, "DEPOSIT 16 t Alloys · MINER"), 19, "Food");
}

test("changing a Miner project keeps the Freighter bill and hands back just the tonne that fits", () => {
	const e = ready();
	expect(html(e)).toContain("CHANGE TO FREIGHTER");
	expect(html(e)).not.toContain("Collect returns here");
	const next = reload(press(e, "CONFIRM FREIGHTER"));
	expect(project(next).hull).toBe("freighter");
	expect(yardUnits(project(next).deposited.Alloys)).toBe(10);
	expect(yardUnits(project(next).reclaimable.Alloys)).toBe(5);
	expect(next.commander.state.cargo.Alloys).toBe(1);
});

function unload(e: SaveEnvelope, tonnes: number) {
	const state = e.commander.state;
	const { account } = removeMass(
		accountOf(state),
		"Food",
		massFromNative(tonnes, 1000000),
	);
	return {
		...e,
		commander: { ...e.commander, state: withAccount(state, account) },
	};
}
const collect = "RECLAIM 1 t Alloys";

test("switch preview and settlement fit only whole tonnes and keep the rest reserved at this yard", () => {
	const e = ready();
	for (const [amount, expected] of [
		[19.5, 0],
		[18.5, 1],
		[14, 6],
		[0, 6],
	]) {
		const before = unload(e, 19);
		const state = amount ? funded(before, amount, "Food") : before;
		expect(html(state)).toContain(
			`Alloys · Keep 10 t · Return now ${expected} t · Collect here ${6 - expected} t`,
		);
		const after = reload(press(state, "CONFIRM FREIGHTER"));
		expect(after.commander.state.cargo.Alloys ?? 0).toBe(expected);
		expect(yardUnits(project(after).reclaimable.Alloys)).toBe(6 - expected);
		expect(project(after).returnFrom).toBe(
			expected === 6 ? undefined : "miner",
		);
	}
	const next = press(e, "CONFIRM FREIGHTER");
	expect(html(next)).toContain("5 t reclaimable");
	expect(
		yardControls(input(next), [hullOffer(input(e), "miner")]),
	).not.toContain("CHANGE TO");
	expect(html(next)).toContain("Make room for 1 t Alloys.");
	expect(html(next)).toContain(
		"Collect returns here before changing the project, depositing or buying a hull.",
	);
	for (const label of ["DEPOSIT", "RECLAIM", "CHANGE TO", "CANCEL PROJECT"])
		expect(html(next)).not.toContain(label);
});

test("only collection is allowed until the last share is back, with no cash, surplus use or trade credit", () => {
	const e = ready();
	const original = accountOf(e.commander.state);
	const change = click(e, "CONFIRM FREIGHTER");
	let next = reload(press(e, "CONFIRM FREIGHTER"));
	expect(() => act(next, change)).toThrow("yard-project");
	const own = project(next);
	const i = input(next);
	for (const h of ["miner", "freighter"] as const)
		expect(hullOffer(i, h).reason).toBe("yard-project");
	expect(() =>
		act(next, {
			type: "yard-switch",
			hull: "miner",
			ticket: switchTicket(i, own, "miner"),
		}),
	).toThrow("yard-project");
	expect(() =>
		act(next, { type: "yard-cancel", ticket: yardDecision(own, "cancel") }),
	).toThrow("yard-project");
	expect(() =>
		act(next, {
			type: "yard-deposit",
			good: "Machinery",
			hull: "freighter",
			quantity: 1,
		}),
	).toThrow("yard-project");
	const supplied = funded(unload(next, 1), 1, "Machinery");
	expect(
		depositYard(supplied.commander.state, {
			station: i.stationKey,
			galaxyIndex: 0,
			hull: "freighter",
			good: "Machinery",
			quantity: 1,
			ticket: "0/" + i.stationKey + "/freighter/Machinery/0",
		}),
	).toBeNull();
	expect(() =>
		act(next, {
			type: "yard-reclaim",
			good: "Alloys",
			quantity: 1,
			ticket: yardDecision(own, "Alloys"),
		}),
	).toThrow("cargo-full");
	next = unload(next, 2);
	const retry = click(next, collect);
	if (retry.type !== "yard-reclaim") throw Error("collect");
	expect(() => act(next, { ...retry, quantity: 2 })).toThrow(
		"invalid-quantity",
	);
	expect(() => act(next, { ...retry, ticket: undefined })).toThrow(
		"invalid-quantity",
	);
	next = reload(act(next, retry));
	expect(() => act(next, retry)).toThrow("invalid-quantity");
	expect(yardUnits(project(next).reclaimable.Alloys)).toBe(4);
	next = press(next, collect);
	expect(html(next)).not.toContain(collect);
	next = unload(reload(next), 17);
	for (let n = 0; n < 3; n++) next = press(next, collect);
	expect(project(next).returnFrom).toBeUndefined();
	expect(html(next)).toContain("CHANGE TO MINER");
	const cancel = click(next, "CONFIRM CANCELLATION");
	expect(html(next)).toContain(
		"All deposits become available for collection here. No fee.",
	);
	const cancelled = reload(act(next, cancel));
	expect(project(cancelled).status).toBe("returns");
	expect(() => act(cancelled, cancel)).toThrow();
	expect(html(cancelled)).not.toContain("CANCEL PROJECT");
	next = cancelled;
	for (let n = 0; n < 10; n++) next = press(next, collect);
	expect(next.commander.state.yardProjects).toBeUndefined();
	expect(next.commander.state.cargo.Alloys).toBe(16);
	const final = accountOf(next.commander.state);
	expect(final.basis.Alloys.cost).toBe(money.fromNumber(31.25));
	expect(final.pools.Alloys).toEqual(original.pools.Alloys);
	expect(final.cash).toBe(original.cash);
	expect(final.bankedTrade).toBe(original.bankedTrade);
	expect(next.world).toEqual(e.world);
});

test("tickets bind the switch to the available space, project, target and station", () => {
	const e = ready();
	const a = click(e, "CONFIRM FREIGHTER");
	if (a.type !== "yard-switch") throw Error();
	const i = input(e);
	expect(() => act(e, { type: "yard-cancel" })).toThrow("yard-project");
	expect(() => act(e, { ...a, ticket: "" })).toThrow("yard-project");
	expect(() => act(e, { ...a, hull: "explorer" })).toThrow("yard-project");
	expect(() => act(unload(e, 1), a)).toThrow("yard-project");
	expect(() => act(dock(), a)).toThrow("yard-project");
	expect(() => yardCommerceEnvelope(e, input(dock(1)), a)).toThrow(
		"station changed",
	);
	expect(() =>
		act(e, {
			...a,
			hull: "miner",
			ticket: switchTicket(i, project(e), "miner"),
		}),
	).toThrow("yard-project");
	expect(() =>
		act(e, {
			...a,
			hull: "voyager",
			ticket: switchTicket(i, project(e), "voyager"),
		}),
	).toThrow("yard-project");
	const locked = { ...i, rungs: { trade: 0, combat: 0, exploration: 0 } };
	expect(transactAtStation({ ...locked, action: a }).reason).toBe(
		"hull-locked",
	);
	expect(yardControls(locked, [hullOffer(locked, "freighter")])).not.toContain(
		"CHANGE TO",
	);
	expect(
		transactAtStation({ ...i, manufacture: false, action: a }).reason,
	).toBe("hull-unavailable");
	expect(
		yardActionNamed(a.type, JSON.stringify({ ...a, ticket: 1 })),
	).toBeNull();
	expect(
		yardActionNamed(a.type, JSON.stringify({ ...a, hull: "voyager" })),
	).toBeNull();
	expect(yardActionNamed(a.type, JSON.stringify(a))).toEqual(a);
});

test("a failed save preserves the old plan, and a repeated sequence cannot return cargo twice", async () => {
	let live = ready();
	const original = live;
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		current: () => live,
		schedule: () => () => {},
	});
	await backend.writeMany(
		"default",
		["live", "lastDocked"],
		serializeSave(live),
	);
	const a = click(live, "CONFIRM FREIGHTER");
	const op = {
		txSeq: 0,
		checkpoint: true,
		apply: (e: SaveEnvelope) => act(e, a),
		adopt: (v: SaveEnvelope) => {
			live = v;
		},
	};
	backend.failNextWrite();
	expect(await store.commit(op)).toBe("failed");
	expect(live).toBe(original);
	expect(project(await store.load("default"))).toEqual(project(original));
	expect(await store.commit(op)).toBe("committed");
	expect(await store.commit(op)).toBe("stale");
	expect(project(await store.load("default"))).toEqual(project(live));
	expect(live.commander.state.cargo.Alloys).toBe(1);
});

test("earlier fractional reservations release their last exact share after a smaller hull", () => {
	const e = funded(dock(), 12.25);
	const deposited = act(e, {
		type: "yard-deposit",
		hull: "miner",
		good: "Alloys",
		quantity: 12.25,
	});
	let next = reload(press(funded(deposited, 19, "Food"), "CONFIRM FREIGHTER"));
	expect(yardUnits(project(next).reclaimable.Alloys)).toBe(1.25);
	expect(() =>
		parseYardProjects(
			encodeYardProjects([{ ...project(next), wholeTonnes: true }]),
			seed,
			accountOf(next.commander.state),
		),
	).toThrow();
	next = press(unload(next, 19), collect);
	next = reload(press(next, "RECLAIM 0.25 t Alloys"));
	expect(project(next).returnFrom).toBeUndefined();
	next = press(next, "CONFIRM CANCELLATION");
	for (let n = 0; n < 10; n++) next = press(next, collect);
	expect(accountOf(next.commander.state).basis.Alloys).toEqual(
		accountOf(e.commander.state).basis.Alloys,
	);
});

test("switch saves are bounded by both real bills even when the surplus exceeds the new bill", () => {
	const open = press(funded(dock(), 20), "START PROJECT · MINER");
	const before = funded(press(open, "DEPOSIT 20 t Alloys · MINER"), 20, "Food");
	const switched = reload(press(before, "CONFIRM FREIGHTER"));
	const state = switched.commander.state;
	const [encoded] = encodeYardProjects(state.yardProjects!);
	const parse = (data: unknown) =>
		parseYardProjects([data], seed, accountOf(state));
	expect(parse(encoded)).toEqual(state.yardProjects);
	for (const returnFrom of ["bogus", "freighter", "tug", null, undefined])
		expect(() => parse({ ...encoded, returnFrom })).toThrow();
	expect(() =>
		parse({ ...encoded, status: "returns", deposited: {} }),
	).toThrow();
	expect(() => parse({ ...encoded, reclaimable: {} })).toThrow();
	expect(() => parse({ ...encoded, deposited: {} })).toThrow();
});

test("a dedicated ore bay cannot take returns when the cargo hold is full", () => {
	const e = press(ready(), "CONFIRM FREIGHTER");
	const p = project(e);
	const commander = { ...newCommanderRecord("miner").state, yardProjects: [p] };
	const action = {
		type: "yard-reclaim" as const,
		good: "Alloys",
		quantity: 1,
		ticket: yardDecision(p, "Alloys"),
	};
	const i = { ...input(e), commander, action };
	expect(
		transactAtStation({
			...i,
			entrustedT: commanderHold(commander, 0).capacityT,
		}).reason,
	).toBe("cargo-full");
});

test("a single transfer divides the available space across all bill materials in order", () => {
	let e = press(dock(), "START PROJECT · MINER");
	for (const [good, q] of [
		["Alloys", 12],
		["Machinery", 4],
		["Computers", 1],
	] as const) {
		e = press(funded(e, q, good), `DEPOSIT ${q} t ${good} · MINER`);
	}
	e = funded(e, 17, "Food");
	expect(yardDecision(project(e), "cancel")).toStartWith(
		`0/${e.commander.dockedAt}/miner/cancel/`,
	);
	const lines = [
		"Alloys · Keep 10 t · Return now 2 t · Collect here 0 t",
		"Machinery · Keep 2 t · Return now 1 t · Collect here 1 t",
		"Computers · Keep 1 t · Return now 0 t · Collect here 0 t",
	];
	expect(planYardChange(project(e), "freighter", 3).lines).toEqual(lines);
	expect(html(e)).toContain(lines.join("<br>"));
	const next = reload(press(e, "CONFIRM FREIGHTER"));
	expect(next.commander.state.cargo.Alloys).toBe(2);
	expect(next.commander.state.cargo.Machinery).toBe(1);
	expect(yardUnits(project(next).reclaimable.Machinery)).toBe(1);
	const parse = (p: ReturnType<typeof project>) =>
		parseYardProjects(
			encodeYardProjects([p]),
			seed,
			accountOf(e.commander.state),
		);
	const switched = project(next);
	expect(() =>
		parse({
			...project(e),
			hull: "freighter",
			status: "returns",
			deposited: {},
			reclaimable: { Machinery: project(e).deposited.Machinery },
		}),
	).toThrow();
	expect(() =>
		parse({
			...switched,
			deposited: { ...switched.deposited, Alloys: project(e).deposited.Alloys },
		}),
	).toThrow();
	const free = unload(next, 1);
	expect(html(free)).not.toContain("Make room");
	expect(
		project(reload(press(free, "RECLAIM 1 t Machinery"))).returnFrom,
	).toBeUndefined();
});
test("older whole projects with a fractional outstanding return still load and finish", () => {
	const old = act(funded(dock(), 0.25), {
		type: "yard-deposit",
		hull: "miner",
		good: "Alloys",
		quantity: 0.25,
	});
	const e = press(old, "CONFIRM CANCELLATION");
	const state = {
		...e.commander.state,
		yardProjects: [{ ...project(e), wholeTonnes: true as const }],
	};
	const loaded = reload({ ...e, commander: { ...e.commander, state } });
	const last = press(loaded, "RECLAIM 0.25 t Alloys");
	expect(last.commander.state.cargo.Alloys).toBe(0.25);
	expect(last.commander.state.yardProjects).toBeUndefined();
});
