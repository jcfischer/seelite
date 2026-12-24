import { expect, test } from "bun:test";
import { holdSummary } from "../src/hold";
import { handOverEnvelope } from "../src/holdings";
import { makeModule } from "../src/loadout";
import {
	type ShipmentStep,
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

const fixture = () => {
	const f = incident(47, 2);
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
import { outfittingScreen } from "../src/outfitting";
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
	expect(moduleGate(berth).rung).toBe(0);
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
