import { outfittingBody } from "../src/outfitting-view";
import { refusalSentence } from "../src/station-console";
import { expect, test } from "bun:test";
import { emptyPending } from "../src/ladder";
import { holdSummary } from "../src/hold";
import { applyHoldEvent, handOverEnvelope } from "../src/holdings";
import { makeModule } from "../src/loadout";
import {
	type ShipmentStep,
	shipmentTransferRefusal,
	shipmentHandoffs,
} from "../src/missing-shipment-handoff";
import { custodyMassAboard } from "../src/missing-shipment-hold";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import { identifyMissingShipment } from "../src/world-state";
import { incident } from "./helpers/shipment-incident";

const rescueIncident = incident(47, 2);
const fixture = () => {
	const f = rescueIncident;
	const id = memoryIncidentId(f.lost.galaxies[0].missingShipments[0]);
	const world = structuredClone(
		identifyMissingShipment(f.lost, 0, id, f.due + 60, "visual"),
	);
	world.galaxies[0].missingShipments[0].items.pod.state = "held";
	const commander = newCommanderRecord("courier", { systemIndex: 2 });
	commander.state.loadout = {
		...commander.state.loadout,
		u1: makeModule("rescue-berth", 1),
	};
	const e: SaveEnvelope = { world, commander };
	const port = {
		galaxy: 0,
		system: 2,
		stationId: f.binding.to,
		hostile: false,
	};
	return { e, id, port };
};
const hold = (e: SaveEnvelope) =>
	holdSummary(e.commander.state, e.commander.requests, e.world);
const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));

test("explicit berth transfer preserves identity and mass across save, refuses repeats, and lands once", () => {
	const { e, id, port } = fixture();
	const act = (s: SaveEnvelope, item: ShipmentStep) =>
		handOverEnvelope(s, { galaxy: 0, incidentId: id, item, port });
	const moved = act(e, "berth-board");
	expect(hold(moved).freeT).toBe(hold(e).freeT + 1);
	expect(custodyMassAboard(moved.commander.requests, moved.world)).toBe(
		custodyMassAboard(e.commander.requests, e.world),
	);
	expect(
		hold(moved).lines.some((l) => l.goodName.includes("Rescue berth")),
	).toBe(true);
	const saved = reload(moved);
	expect(saved.world.galaxies[0].missingShipments[0].items.pod).toEqual(
		moved.world.galaxies[0].missingShipments[0].items.pod,
	);
	expect(act(saved, "berth-board")).toEqual(saved);
	const back = act(saved, "berth-pod");
	expect(hold(back).usedT).toBe(hold(e).usedT);
	const full = structuredClone(saved);
	full.commander.state.cargo = { Food: hold(full).freeT };
	expect(act(full, "berth-pod")).toEqual(full);
	const landed = reload(act(saved, "pod"));
	expect(hold(landed).lines).toHaveLength(0);
	expect(
		landed.world.galaxies[0].missingShipments[0].items.pod.berth,
	).toBeUndefined();
	expect(act(landed, "pod")).toEqual(landed);
});

test("without a fitting the sealed pod remains completable", () => {
	const { e, id, port } = fixture();
	e.commander.state.loadout = {};
	expect(
		handOverEnvelope(e, {
			galaxy: 0,
			incidentId: id,
			item: "berth-board",
			port,
		}),
	).toEqual(e);
	expect(
		shipmentHandoffs(e.world, port, e.world.gameTime)[0].lines.join(),
	).toContain("sealed pod");
	expect(
		hold(handOverEnvelope(e, { galaxy: 0, incidentId: id, item: "pod", port }))
			.usedT,
	).toBe(0);
});

import { carrierKey } from "../src/carrier-key";
import { moduleRow } from "../src/loadout";
import { marketStationOf } from "../src/market";
import { occupiedRescueBerths } from "../src/missing-shipment-hold";
import { restoreMissingShipmentCustody } from "../src/missing-shipment-state";
import { moduleGate, moduleStock } from "../src/module-stock";
import {
	fitDeltas,
	fitReadout,
	moduleLabel,
	outfittingScreen,
} from "../src/outfitting";
import { reconcileRescueBerths } from "../src/rescue-berth";
import {
	type StationCommerceInput,
	transactAtStation,
} from "../src/station-commerce";

const commerce = (e: SaveEnvelope): StationCommerceInput => ({
	commander: { ...e.commander.state, credits: 100000 },
	deficits: {},
	station: marketStationOf(
		{
			type: "shipyard",
			localCarrierId: "station-shipyard",
			blackMarket: false,
		},
		123,
	),
	stationKey: carrierKey(2, "station-shipyard"),
	economy: 3,
	gameTimeMin: 0,
	displayTL: 8,
	entrustedT: hold(e).entrustedT,
	occupiedRescueBerths: occupiedRescueBerths(e.world),
	rungs: { combat: 0, trade: 0, exploration: 0 },
	hullReach: () => ({ ok: true, systems: 1 }),
	action: { type: "remove-module", slot: "u1" },
});

test("catalogue and zero-rung stock buy through normal utility fitting controls", () => {
	const { e } = fixture();
	e.commander.state.loadout = {};
	const i = commerce(e);
	const berth = makeModule("rescue-berth", 1);
	expect(moduleRow(berth).priceCr).toBe(
		moduleRow(makeModule("cargo-scoop", 1)).priceCr,
	);
	expect(moduleStock(i).filter((r) => r.kind === "rescue-berth")).toHaveLength(
		1,
	);
	expect(moduleGate(berth)).toEqual({ ladder: "trade", rung: 0 });
	expect(moduleRow(berth).massT).toBe(
		moduleRow(makeModule("cargo-scoop", 1)).massT,
	);
	expect(moduleRow(berth).output).toEqual({ rescueSeats: 1 });
	expect(moduleRow(berth).drawPerS).toBe(0);
	expect(moduleLabel(berth)).toBe("Rescue berth · 1E");
	const preview = outfittingScreen(i, "u1", "stock:rescue-berth/1/E");
	expect(preview.before.rescueSeats).toBe(0);
	expect(preview.after?.rescueSeats).toBe(1);
	const fitted = transactAtStation({
		...i,
		action: { type: "buy-module", slot: "u1", module: berth },
	});
	expect(fitted.accepted).toBe(true);
	expect(fitted.commander.loadout.u1.module).toBe("rescue-berth");
	expect(fitted.commander.credits).toBe(
		i.commander.credits - moduleRow(berth).priceCr,
	);
	expect(
		transactAtStation({
			...i,
			action: { type: "buy-module", slot: "i1", module: berth },
		}).reason,
	).toBe("module-slot");
});

test("occupied removal, replacement, cargo sale and hull exchange refuse, with visible reasons", () => {
	const { e, id, port } = fixture();
	const moved = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	const i = commerce(moved);
	expect(transactAtStation(i).reason).toBe("berth-occupied");
	const screen = outfittingScreen(i, "u1");
	expect(screen.before.rescueSeats).toBe(1);
	const html = outfittingBody(screen, hold(moved), { ly: 1, capacityLy: 7 });
	expect(html).toContain("BERTH OCCUPIED");
	expect(html).toContain("REPLACE ONLY");
	expect(refusalSentence("berth-occupied", hold(moved))).toBe(
		"Rescue berth occupied: transfer the survivor before changing this fitting or hull.",
	);
	expect(screen.slots.find((s) => s.key === "u1")?.removeReason).toBe(
		"berth-occupied",
	);
	expect(
		transactAtStation({
			...i,
			action: {
				type: "buy-module",
				slot: "u1",
				module: makeModule("rescue-berth", 1),
			},
		}).reason,
	).toBe("berth-occupied");
	expect(
		transactAtStation({
			...i,
			action: { type: "buy-hull", hull: "freighter" },
			rungs: { combat: 8, trade: 8, exploration: 8 },
		}).reason,
	).toBe("berth-occupied");
	expect(hold(moved).lines[0].sellable).toBe(false);
	expect(
		transactAtStation({
			...i,
			action: { type: "sell-commodity", commodity: "Slaves" },
		}).accepted,
	).toBe(false);
	expect(
		transactAtStation({ ...i, action: { type: "sell-recovered", index: 0 } })
			.accepted,
	).toBe(false);
	const ashore = handOverEnvelope(moved, {
		galaxy: 0,
		incidentId: id,
		item: "pod",
		port,
	});
	expect(transactAtStation(commerce(ashore)).accepted).toBe(true);
});

test("load and checkpoint restore reconcile the occupied place without altering the escape pod", () => {
	const { e, id, port } = fixture();
	e.commander.state.loadout = {
		...e.commander.state.loadout,
		flex: makeModule("escape-pod", 1),
	};
	const moved = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	const restored = restoreMissingShipmentCustody(moved.world, e.world);
	expect(occupiedRescueBerths(restored)).toEqual([]);
	expect(
		holdSummary(e.commander.state, e.commander.requests, restored).usedT,
	).toBe(1);
	expect(
		occupiedRescueBerths(restoreMissingShipmentCustody(e.world, moved.world)),
	).toEqual(["u1"]);
	const missingFit = structuredClone(moved);
	const { u1: _berth, ...remaining } = missingFit.commander.state.loadout;
	missingFit.commander.state.loadout = remaining;
	const loaded = reload(missingFit);
	expect(occupiedRescueBerths(loaded.world)).toEqual([]);
	expect(hold(loaded).usedT).toBe(1);
	expect(loaded.commander.state.loadout.flex).toEqual(
		e.commander.state.loadout.flex,
	);
	expect(
		reconcileRescueBerths(moved.world, moved.commander.state.loadout),
	).toEqual(moved.world);
});

import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";

test("failed transfer is unchanged; committed berth occupancy and landing survive durable read-back", async () => {
	const { e, id, port } = fixture();
	let live = e;
	const backend = memorySaveBackend();
	const saves = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => {},
		slot: "rescue-berth",
		current: () => live,
	});
	const commit = (item: ShipmentStep) =>
		saves.commit({
			txSeq: live.commander.txSeq,
			checkpoint: true,
			apply: (s) =>
				handOverEnvelope(s, { galaxy: 0, incidentId: id, item, port }),
			adopt: (s) => {
				live = s;
			},
		});
	backend.failNextWrite();
	expect(await commit("berth-board")).toBe("failed");
	expect(hold(live).usedT).toBe(1);
	expect(await commit("berth-board")).toBe("committed");
	live = parseSave((await backend.raw("rescue-berth", "live"))!);
	expect(occupiedRescueBerths(live.world)).toEqual(["u1"]);
	expect(await commit("pod")).toBe("committed");
	live = parseSave((await backend.raw("rescue-berth", "lastDocked"))!);
	expect(hold(live).usedT).toBe(0);
	expect(occupiedRescueBerths(live.world)).toEqual([]);
	expect(
		handOverEnvelope(live, {
			galaxy: 0,
			incidentId: id,
			item: "berth-board",
			port,
		}),
	).toEqual(live);
});

test("Journal transfer labels and every refusal describe the occupied place", () => {
	const { e, id, port } = fixture();
	const pilot = {
		freeT: 1,
		jumpRangeLy: 7,
		loadout: e.commander.state.loadout,
	};
	const transfer = (item: "berth-board" | "berth-pod" | "pod") => ({
		galaxy: 0,
		incidentId: id,
		item,
		port: null,
	});
	const why = (
		s: SaveEnvelope,
		item: "berth-board" | "berth-pod",
		p: typeof pilot | undefined = pilot,
	) => shipmentTransferRefusal(s.world, transfer(item), s.world.gameTime, p);
	expect(why(e, "berth-board")).toBeNull();
	expect(why(e, "berth-pod")).toBe("Survivor already in a sealed pod.");
	expect(
		shipmentTransferRefusal(
			e.world,
			{ ...transfer("berth-board"), incidentId: "absent" },
			e.world.gameTime,
			pilot,
		),
	).toBe("No survivor is aboard.");
	expect(
		shipmentTransferRefusal(e.world, transfer("berth-board"), e.world.gameTime),
	).toBe("No free rescue berth fitted.");
	expect(
		shipmentTransferRefusal(e.world, transfer("pod"), e.world.gameTime, pilot),
	).toBe("Dock at a station to hand this over.");
	const offered = shipmentHandoffs(e.world, null, e.world.gameTime, pilot)[0];
	expect(offered.actions.map((a) => a.label)).toEqual([
		"Transfer to rescue berth",
	]);
	expect(shipmentHandoffs(e.world, null, e.world.gameTime)[0].actions).toEqual(
		[],
	);
	const moved = handOverEnvelope(e, { ...transfer("berth-board"), port });
	expect(why(moved, "berth-board")).toBe("Survivor already in a berth.");
	expect(why(moved, "berth-pod")).toBeNull();
	expect(
		shipmentTransferRefusal(
			moved.world,
			transfer("berth-pod"),
			moved.world.gameTime,
		),
	).toBe("Hold full: sealed pod needs 1 t.");
	expect(why(moved, "berth-pod", { ...pilot, freeT: 0 })).toBe(
		"Hold full: sealed pod needs 1 t.",
	);
	const aboard = shipmentHandoffs(
		moved.world,
		null,
		moved.world.gameTime,
		pilot,
	)[0];
	expect(aboard.actions.map((a) => a.label)).toEqual(["Return to sealed pod"]);
	expect(aboard.lines.join()).toContain("aboard in a rescue berth");
	const landed = handOverEnvelope(moved, { ...transfer("pod"), port });
	expect(why(landed, "berth-board")).toBe("No survivor is aboard.");
});

test("the berth frees only the survivor's cargo tonne, and legacy absent custody has zero mass", () => {
	const { e, id, port } = fixture();
	e.world.galaxies[0].missingShipments[0].items.cargo.state = "held";
	expect(hold(e).usedT).toBe(2);
	expect(custodyMassAboard(e.commander.requests, e.world)).toBe(2);
	const moved = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	expect(hold(moved).usedT).toBe(1);
	expect(custodyMassAboard(moved.commander.requests, moved.world)).toBe(2);
	expect(hold(moved).lines.map((l) => l.goodName)).toEqual(
		expect.arrayContaining([
			`Claimed Machinery`,
			`Rescue berth — ${e.world.galaxies[0].missingShipments[0].items.pod.name}`,
		]),
	);
	expect(custodyMassAboard(e.commander.requests, undefined)).toBe(0);
	expect(occupiedRescueBerths(undefined)).toEqual([]);
});

test("a malformed occupancy field refuses its save", () => {
	const { e } = fixture();
	e.world.galaxies[0].missingShipments[0].items.pod.berth = "";
	expect(() => reload(e)).toThrow("missing shipment");
	e.world.galaxies[0].missingShipments[0].items.pod.berth = "u1";
	e.world.galaxies[0].missingShipments[0].items.pod.state = "wreck";
	expect(() => reload(e)).toThrow("missing shipment");
});

test("two real incidents restored into one berth keep one occupant and preserve the other pod", () => {
	const { e, id, port } = fixture();
	const moved = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	const second = incident(47, 4);
	const row = structuredClone(second.lost.galaxies[0].missingShipments[0]);
	row.identifiedAtS = row.binding.lossAtS;
	row.observations = [{ source: "visual", atS: row.binding.lossAtS }];
	row.items.pod.state = "held";
	row.items.pod.berth = "u1";
	moved.world.galaxies[0].missingShipments.push(row);
	moved.world.gameTime = Math.max(moved.world.gameTime, second.lost.gameTime);
	const loaded = reload(moved);
	expect(occupiedRescueBerths(loaded.world)).toEqual(["u1"]);
	expect(hold(loaded).usedT).toBe(1);
	expect(custodyMassAboard(loaded.commander.requests, loaded.world)).toBe(2);
	expect(loaded.world.galaxies[0].missingShipments[1].items.pod.name).toBe(
		row.items.pod.name,
	);
	expect(
		loaded.world.galaxies[0].missingShipments[1].items.pod.berth,
	).toBeUndefined();
	const secondId = memoryIncidentId(row);
	expect(
		shipmentTransferRefusal(
			loaded.world,
			{ galaxy: 0, incidentId: secondId, item: "berth-board", port: null },
			loaded.world.gameTime,
			{ freeT: 1, jumpRangeLy: 7, loadout: loaded.commander.state.loadout },
		),
	).toBe("No free rescue berth fitted.");
});

test("a second free berth does not prevent an explicit return to the sealed pod", () => {
	const { e, id, port } = fixture();
	e.commander.state.loadout = {
		...e.commander.state.loadout,
		u2: makeModule("rescue-berth", 1),
	};
	const aboard = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	const back = reload(
		handOverEnvelope(aboard, {
			galaxy: 0,
			incidentId: id,
			item: "berth-pod",
			port,
		}),
	);
	expect(occupiedRescueBerths(back.world)).toEqual([]);
	expect(hold(back).usedT).toBe(1);
	expect(hold(back).lines[0].goodName).toContain("Sealed survivor pod");
});

test("returning freight does not release an occupied berth, and restore never reverses safe arrival", () => {
	const { e, id, port } = fixture();
	const row = e.world.galaxies[0].missingShipments[0];
	row.items.cargo.state = "held";
	row.claim = { rewardCr: 1 };
	const aboard = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	const returned = reload(
		handOverEnvelope(aboard, {
			galaxy: 0,
			incidentId: id,
			item: "cargo",
			port,
		}),
	);
	expect(occupiedRescueBerths(returned.world)).toEqual(["u1"]);
	expect(hold(returned).usedT).toBe(0);
	const noCheckpoint = restoreMissingShipmentCustody(aboard.world);
	expect(noCheckpoint.galaxies[0].missingShipments[0].items.pod.state).toBe(
		"wreck",
	);
	expect(occupiedRescueBerths(noCheckpoint)).toEqual([]);
	const landed = handOverEnvelope(returned, {
		galaxy: 0,
		incidentId: id,
		item: "pod",
		port,
	});
	const restored = restoreMissingShipmentCustody(landed.world, aboard.world);
	expect(restored.galaxies[0].missingShipments[0].items.pod.state).toBe(
		"handed-over",
	);
	expect(occupiedRescueBerths(restored)).toEqual([]);
});

test("Equipment seat units, empty and full controls, and refit mass stay visible and truthful", () => {
	const { e, id, port } = fixture();
	const emptyInput = commerce(e);
	const emptyHtml = outfittingBody(
		outfittingScreen(emptyInput, "u1"),
		hold(e),
		{ ly: 1, capacityLy: 7 },
	);
	expect(emptyHtml).toMatch(
		/data-live-station-action="remove-module"[^>]+data-live-station-name="u1">REMOVE<\/button>/,
	);
	const emptySlot = emptyHtml.match(
		/<div class="lc-outfit-slot" data-live-slot="u2"[\s\S]*?<\/div>/,
	)![0];
	expect(
		emptySlot
			.replace(/<[^>]*>/g, "")
			.trim()
			.endsWith("Select to fit a module"),
	).toBe(true);
	const fullInput = { ...emptyInput, entrustedT: hold(e).capacityT };
	const fullHtml = outfittingBody(
		outfittingScreen(fullInput, "u1"),
		{ ...hold(e), freeT: 0 },
		{ ly: 1, capacityLy: 7 },
	);
	expect(fullHtml).toContain("HOLD FULL");
	const before = {
		...e.commander.state,
		loadout: { ...e.commander.state.loadout },
	};
	const { u1: _berth, ...without } = before.loadout;
	before.loadout = without;
	const zero = fitReadout(before, 1),
		one = fitReadout(e.commander.state, 1);
	expect(fitDeltas(zero, one).find((r) => r.label === "RESCUE BERTHS")).toEqual(
		{
			label: "RESCUE BERTHS",
			before: "0",
			after: "1",
			delta: "+1",
			unit: "person",
		},
	);
	const aboard = handOverEnvelope(e, {
		galaxy: 0,
		incidentId: id,
		item: "berth-board",
		port,
	});
	const input = {
		...commerce(aboard),
		rungs: { combat: 8, trade: 8, exploration: 8 },
	};
	const rack = makeModule("cargo-rack", 1);
	const actual = transactAtStation({
		...input,
		action: { type: "buy-module", slot: "flex", module: rack },
	});
	expect(actual.accepted).toBe(true);
	const preview = outfittingScreen(input, "flex", "stock:cargo-rack/1/E");
	expect(preview.before.accel).toBe(
		outfittingScreen(commerce(e), "flex").before.accel,
	);
	expect(preview.after?.accel).toBe(
		fitReadout(
			actual.commander,
			custodyMassAboard(aboard.commander.requests, aboard.world),
		).accel,
	);
});

test("in-flight transfers name the occupied place without reporting a station handover", () => {
	const { e, id } = fixture();
	const holdings = {
		commander: e.commander.state,
		requests: e.commander.requests,
		ladders: e.commander.ladders,
		ladderPending: emptyPending(),
	};
	const board = applyHoldEvent(holdings, e.world, {
		kind: "shipment",
		transfer: { galaxy: 0, incidentId: id, item: "berth-board" },
		at: e.world.gameTime,
	});
	expect(board.signals.message).toBe("Survivor moved to the rescue berth.");
	expect(occupiedRescueBerths(board.world)).toEqual(["u1"]);
	const back = applyHoldEvent(board.holdings, board.world, {
		kind: "shipment",
		transfer: { galaxy: 0, incidentId: id, item: "berth-pod" },
		at: e.world.gameTime,
	});
	expect(back.signals.message).toBe("Survivor returned to the sealed pod.");
	expect(occupiedRescueBerths(back.world)).toEqual([]);
});
