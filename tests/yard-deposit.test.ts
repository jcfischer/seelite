import {
	shipmentHeldItems,
	shipmentHeldTonnes,
} from "../src/missing-shipment-hold";
import { incident } from "./helpers/shipment-incident";
import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { accountOf, acquire, withAccount } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import { generateGalaxy } from "../src/galaxy";
import { yardCommerceEnvelope } from "../src/holdings";
import { TOP_RUNGS } from "../src/ladder";
import {
	marketStationOf,
	marketRow,
	commodity,
	shelfQuantity,
} from "../src/market";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import {
	type ConsoleInput,
	type StationAction,
	hullOffer,
	transactAtStation,
} from "../src/station-commerce";
import { generateContents } from "../src/system";
import { newWorld } from "../src/world-state";
import { parseYardProjects, encodeYardProjects } from "../src/yard-custody";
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
const html = (e: SaveEnvelope) =>
	yardControls(input(e), [hullOffer(input(e), "freighter")]);
function press(e: SaveEnvelope, label: string) {
	const m = [
		...html(e).matchAll(
			/data-live-station-action="([^"]*)" data-live-station-name="([^"]*)">([^<]*)<\/button>/g,
		),
	].find((m) => m[3] === label);
	expect(m).toBeDefined();
	return yardActionNamed(m![1], m![2].replaceAll("&quot;", '"'))!;
}
const open = (e: SaveEnvelope) =>
	yardCommerceEnvelope(e, input(e), press(e, "START PROJECT · FREIGHTER"));
const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));
test("the yard opens an empty project without buying anything and cancels it after reload", () => {
	const e = dock();
	expect(html(e)).toContain("START PROJECT · FREIGHTER");
	const opened = open(e);
	expect(opened.world).toEqual(e.world);
	expect(opened.commander.state).toEqual({
		...e.commander.state,
		yardProjects: [
			expect.objectContaining({ hull: "freighter", deposited: {} }),
		],
	});
	const saved = reload(opened);
	expect(html(saved)).toContain("FREIGHTER · Project");
	const cleared = yardCommerceEnvelope(saved, input(saved), {
		type: "yard-cancel",
	});
	expect(cleared.commander.state.yardProjects).toBeUndefined();
});
function loaded(e: SaveEnvelope, tonnes: number, good = "Alloys") {
	const c = e.commander.state;
	const account = acquire(accountOf(c), good, tonnes, money.fromNumber(15));
	return {
		...e,
		commander: { ...e.commander, state: withAccount(c, account) },
	};
}
const act = (e: SaveEnvelope, a: StationAction) =>
	yardCommerceEnvelope(e, input(e), a);
test("project buttons move whole tonnes once at the selected yard and show the open bill", () => {
	const e = loaded(open(dock()), 4.5);
	expect(html(e)).toContain(
		"Alloys · Required 10 t · Deposited 0 t · Eligible aboard 4 t · Outstanding 10 t · Yard supply ",
	);
	const a = press(e, "DEPOSIT 1 t Alloys · FREIGHTER");
	const partial = reload(act(e, a));
	expect(partial.commander.state.cargo.Alloys).toBe(3.5);
	expect(html(partial)).toContain(
		"Alloys · Required 10 t · Deposited 1 t · Eligible aboard 3 t · Outstanding 9 t",
	);
	expect(() => act(partial, a)).toThrow();
	const next = press(partial, "DEPOSIT 3 t Alloys · FREIGHTER");
	const saved = act(partial, next);
	expect(saved.commander.state.cargo.Alloys).toBe(0.5);
	expect(saved.commander.state.hull).toBe("courier");
	expect(html(saved)).not.toContain("DEPOSIT ");
	expect(accountOf(saved.commander.state).cash).toBe(
		accountOf(e.commander.state).cash,
	);
	expect(accountOf(saved.commander.state).bankedTrade).toBe(
		accountOf(e.commander.state).bankedTrade,
	);
	expect(saved.world).toEqual(e.world);
	expect(() => yardCommerceEnvelope(saved, input(dock(1)), a)).toThrow(
		"station changed",
	);
});
test("an active project refuses shortcut deposits, fractional, excessive or absent tonnes and repeat reservations", () => {
	const first = loaded(dock(), 2.5);
	const a = press(first, "START PROJECT · FREIGHTER");
	const e = act(first, a);
	expect(() => act(e, a)).toThrow("yard-project");
	const payload = press(e, "DEPOSIT 1 t Alloys · FREIGHTER");
	if (payload.type !== "yard-deposit") throw Error("not a deposit");
	for (const quantity of [0, 0.5, 3, NaN, -1])
		expect(() => act(e, { ...payload, quantity })).toThrow();
	expect(() =>
		act(e, {
			type: "yard-deposit",
			hull: "freighter",
			good: "Alloys",
			quantity: 1,
		}),
	).toThrow();
	expect(
		transactAtStation({ ...input(e), manufacture: false, action: a }).accepted,
	).toBe(false);
	expect(
		transactAtStation({ ...input(e), commitPending: true, action: payload })
			.accepted,
	).toBe(false);
});

test("a second journey completes a bill larger than a courier hold and keeps surpluses aboard", () => {
	const e = loaded(dock(), 20);
	const show = (e: SaveEnvelope) =>
		yardControls(input(e), [hullOffer(input(e), "miner")]);
	const button = (e: SaveEnvelope, type: "yard-start" | "yard-deposit") => {
		const payload = show(e)
			.split(
				'data-live-station-action="' + type + '" data-live-station-name="',
			)[1]
			.split('"')[0];
		return yardActionNamed(type, payload.replaceAll("&quot;", '"'))!;
	};
	const started = act(e, button(e, "yard-start"));
	const deposit = button(started, "yard-deposit");
	if (deposit.type !== "yard-deposit") throw Error("missing deposit");
	const travel = reload(act(started, { ...deposit, quantity: 20 }));
	expect(travel.commander.state.cargo.Alloys).toBeUndefined();
	const other = dock(1);
	const away = {
		...travel,
		commander: { ...other.commander, state: travel.commander.state },
	};
	expect(show(away)).toContain("START PROJECT · MINER");
	expect(show(away)).not.toContain("Deposited 20 t");
	expect(() => act(away, deposit)).toThrow();
	const again = loaded(travel, 4);
	expect(show(again)).toContain(
		"Required 22 t · Deposited 20 t · Eligible aboard 4 t · Outstanding 2 t",
	);
	expect(show(again)).toContain("DEPOSIT 2 t Alloys · MINER");
	expect(show(again)).not.toContain("DEPOSIT 4 t");
	const second = button(again, "yard-deposit");
	if (second.type !== "yard-deposit") throw Error("missing deposit");
	expect(() => act(again, { ...second, quantity: 3 })).toThrow();
	const complete = reload(act(again, { ...second, quantity: 2 }));
	expect(complete.commander.state.cargo.Alloys).toBe(2);
	expect(show(complete)).toContain("Outstanding 0 t");
	expect(show(complete)).not.toContain("DEPOSIT ");
});
test("project actions refuse a different dock, inaccessible hull, missing, or unowned material", () => {
	const start = press(dock(), "START PROJECT · FREIGHTER");
	expect(() => act(dock(1), start)).toThrow();
	expect(
		transactAtStation({
			...input(dock()),
			rungs: { trade: 0, combat: 0, exploration: 0 },
			action: start,
		}).accepted,
	).toBe(false);
	const empty = open(dock());
	const cargo = loaded(empty, 1);
	const deposit = press(cargo, "DEPOSIT 1 t Alloys · FREIGHTER");
	expect(() => act(empty, deposit)).toThrow();
	expect(
		transactAtStation({
			...input(empty),
			entrustedT: 3,
			occupiedRescueBerths: ["forward"],
			action: deposit,
		}).accepted,
	).toBe(false);
	expect(() => act(open(loaded(dock(1), 1)), deposit)).toThrow();
	expect(() => act(loaded(dock(), 1), deposit)).toThrow();
	expect(
		yardActionNamed(
			"yard-start",
			'{"type":"yard-start","hull":"voyager","yard":"x"}',
		),
	).toBeNull();
	expect(
		yardActionNamed("yard-start", '{"type":"yard-start","hull":"miner"}'),
	).toBeNull();
});

test("the live yard supply reads freight changes independently from reserved tonnes", () => {
	const e = open(dock());
	const i = { ...input(e), stockMovements: { Alloys: 2 } };
	const shelf = marketRow(
		commodity("Alloys"),
		i.economy,
		i.station,
		i.gameTimeMin,
	);
	const row = yardControls(i, [hullOffer(i, "freighter")]);
	expect(row).toContain(
		`Alloys · Required 10 t · Deposited 0 t · Eligible aboard 0 t · Outstanding 10 t · Yard supply ${shelfQuantity(shelf.quantity, 0, 2)} t`,
	);
	expect(row).toContain(
		"Machinery · Required 2 t · Deposited 0 t · Eligible aboard 0 t · Outstanding 2 t",
	);
	expect(row).toContain(
		"Computers · Required 1 t · Deposited 0 t · Eligible aboard 0 t · Outstanding 1 t",
	);
});
test("only a planned project accepts an empty bill and only integer deposits can load in it", () => {
	const change = (e: SaveEnvelope, fields: Record<string, unknown>) => {
		const wire = encodeYardProjects(e.commander.state.yardProjects!);
		Object.assign(wire[0], fields);
		return parseYardProjects(wire, seed, accountOf(e.commander.state));
	};
	const empty = open(dock());
	for (const value of [false, null, 0, "true", undefined])
		expect(() => change(empty, { wholeTonnes: value })).toThrow("yard custody");
	expect(() => change(empty, { status: "returns" })).toThrow("yard custody");
	const fractional = act(loaded(dock(), 2), {
		type: "yard-deposit",
		hull: "freighter",
		quantity: 0.25,
		good: "Alloys",
	});
	expect(() => change(fractional, { wholeTonnes: true })).toThrow(
		"yard custody",
	);
	expect(() => change(fractional, { wholeTonnes: "yes" })).toThrow(
		"yard custody",
	);
	expect(
		reload(fractional).commander.state.yardProjects![0],
	).not.toHaveProperty("wholeTonnes");
	const first = loaded(empty, 2);
	const command = press(first, "DEPOSIT 1 t Alloys · FREIGHTER");
	expect(command).toEqual({
		type: "yard-deposit",
		hull: "freighter",
		good: "Alloys",
		quantity: 1,
		ticket: `0/${first.commander.dockedAt}/freighter/Alloys/0`,
	});
	const saved = reload(act(first, command));
	expect(saved.commander.state.yardProjects![0].wholeTonnes).toBe(true);
	const returned = reload(act(saved, { type: "yard-cancel" }));
	expect(html(returned)).toContain("1 t reclaimable");
	const cleared = act(returned, {
		type: "yard-reclaim",
		good: "Alloys",
		quantity: 1,
	});
	expect(cleared.commander.state.yardProjects).toBeUndefined();
	expect(cleared.commander.state.cargo.Alloys).toBe(2);
});

test("claimed Machinery stays in incident custody when the yard takes owned Machinery", () => {
	const { lost: world } = incident(seed, 2);
	const row = world.galaxies[0].missingShipments[0];
	row.items.cargo = { ...row.items.cargo, state: "held" };
	const empty = { ...open(dock()), world };
	expect(shipmentHeldItems(world)).toEqual([
		{ label: "Claimed Machinery", tonnes: 1 },
	]);
	const mixed = loaded(empty, 1, "Machinery");
	const deposit = press(mixed, "DEPOSIT 1 t Machinery · FREIGHTER");
	const offer = (e: SaveEnvelope) =>
		yardCommerceEnvelope(
			e,
			{ ...input(e), entrustedT: shipmentHeldTonnes(world) },
			deposit,
		);
	expect(() => offer(empty)).toThrow();
	const result = offer(mixed);
	expect(shipmentHeldItems(result.world)).toEqual([
		{ label: "Claimed Machinery", tonnes: 1 },
	]);
	expect(html(result)).toContain(
		"Machinery · Required 2 t · Deposited 1 t · Eligible aboard 0 t",
	);
	expect(html(result)).not.toContain("DEPOSIT ");
});
