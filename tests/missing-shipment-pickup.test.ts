import { incidentIdOf } from "./helpers/shipment-incident";
import { scoopShipmentItem } from "../src/missing-shipment-pickup";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import { derelictSlots } from "../src/derelict-slots";
import { scoopWreckContainer } from "../src/derelict-salvage";
import { shipmentHeldItems } from "../src/missing-shipment-hold";
import { marketStationOf } from "../src/market";
import { carrierKey } from "../src/carrier-key";
import { TOP_RUNGS } from "../src/ladder";
import { transactAtStation } from "../src/station-commerce";
import {
	serializeSave,
	parseSave,
	newCommanderRecord,
} from "../src/save-envelope";
import { holdSummary, pilotGoods } from "../src/hold";
import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { generateContents } from "../src/system";
import {
	newWorld,
	reserveMissingShipment,
	advanceTo,
	identifyMissingShipment,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { makeSystem } from "../src/sim";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { tetherPose } from "../src/derelict";
import { applyHoldEvent, type Holdings } from "../src/holdings";
import { emptyRequests, entrustedTonnesAboard } from "../src/requests";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import {
	commanderHold,
	flownMassT,
	newCommander,
} from "../src/station-commerce";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { restoreMissingShipmentCustody } from "../src/missing-shipment-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const at = reserved.galaxies[0].missingShipments[0]!.binding.lossAtS + 60;
const system = makeSystem(record, at);
const initial = identifyMissingShipment(
	advanceTo(reserved, at),
	0,
	incidentIdOf(advanceTo(reserved, at), 0),
	at,
	"visual identification",
);
const keys = ["pod", "cargo", "recorder"] as const;
function pilot(food = 0): Holdings {
	return {
		commander: { ...newCommander("courier"), cargo: { Food: food } },
		requests: emptyRequests(),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
	};
}
function pickup(
	h: Holdings,
	world: typeof initial,
	index: number,
	overrides = {},
) {
	const w = missingShipmentWreck(world, system, at)!;
	const container = tetherPose(w.pose, index);
	return applyHoldEvent(h, world, {
		kind: "wreck-scoop",
		key: w.key,
		galaxyIndex: 0,
		instanceOrdinal: w.row.instanceOrdinal,
		containerIndex: index,
		at,
		container,
		ship: container,
		gear: STOCK_SCOOP,
		bankE: 100,
		...overrides,
	});
}
const reload = (world: typeof initial) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
for (const order of [
	[0, 1, 2],
	[0, 2, 1],
	[1, 0, 2],
	[1, 2, 0],
	[2, 0, 1],
	[2, 1, 0],
]) {
	test(`independent pickups ${order} survive save and death after every item`, () => {
		let world = initial;
		const h = pilot(18);
		const massBefore = flownMassT("courier", h.commander, 0);
		for (const index of order) {
			const before = world;
			const result = pickup(h, world, index);
			expect(result.signals.wreckScoop).toMatchObject({
				commodity: [
					`Sealed survivor pod — ${world.galaxies[0].missingShipments[0]!.items.pod.name}`,
					`Claimed ${world.galaxies[0].missingShipments[0]!.binding.good}`,
					`Flight recorder — loss ${world.galaxies[0].missingShipments[0]!.binding.lossAtS.toFixed(0)} s; incoming fire; identification damaged`,
				][index],
				data: index === 2,
			});
			expect(result.signals).toMatchObject({
				hullChanged: null,
				message: null,
				readied: false,
			});
			const saved = parseSave(
				serializeSave({
					world: result.world,
					commander: {
						...newCommanderRecord("courier", { systemIndex: 2 }),
						state: h.commander,
						requests: h.requests,
					},
				}),
			);
			world = saved.world;
			expect(saved.commander.state.cargo).toEqual(h.commander.cargo);
			const hold = holdSummary(
				saved.commander.state,
				saved.commander.requests,
				world,
			);
			expect(pilotGoods(hold)).toEqual({ Food: 18 });
			expect(
				world.galaxies[0].missingShipments[0]!.items[keys[index]].state,
			).toBe("held");
			expect(result.holdings.commander).toEqual(h.commander);
			expect(pickup(h, world, index).world).toBe(world);
			const t = custodyTonnesAboard(h.requests, world);
			expect(commanderHold(h.commander, t).usedT).toBe(18 + t);
			expect(flownMassT("courier", h.commander, t)).toBe(massBefore + t);
			expect(
				restoreMissingShipmentCustody(world, before).galaxies[0]
					.missingShipments[0]!.items,
			).toEqual(before.galaxies[0].missingShipments[0]!.items);
			expect(
				restoreMissingShipmentCustody(world, world).galaxies[0]
					.missingShipments[0]!.items,
			).toEqual(world.galaxies[0].missingShipments[0]!.items);
		}
		expect(custodyTonnesAboard(h.requests, world)).toBe(2);
		expect(
			holdSummary(h.commander, h.requests, world)
				.lines.filter((l) => l.owner === "requester")
				.map((l) => ({ amount: l.amount, unit: l.unit, sellable: l.sellable })),
		).toEqual([
			{ amount: 1, unit: "t", sellable: false },
			{ amount: 0, unit: "t", sellable: false },
			{ amount: 1, unit: "t", sellable: false },
		]);
	});
}
test("near full hold takes one whole item, leaves the other, and still reads data", () => {
	const h = pilot(19);
	const one = pickup(h, initial, 0).world;
	const refused = pickup(h, one, 1);
	expect(refused.world).toBe(one);
	expect(refused.holdings).toBe(h);
	expect(refused.signals.wreckScoop?.refusal).toContain("0 t free");
	const data = reload(pickup(h, one, 2).world);
	expect(
		Object.values(data.galaxies[0].missingShipments[0]!.items).map(
			(i) => i.state,
		),
	).toEqual(["held", "wreck", "held"]);
	expect(data.galaxies[0].missingShipments[0]!.loss).toEqual(
		initial.galaxies[0].missingShipments[0]!.loss,
	);
});
test("every physical refusal preserves both sides", () => {
	const h = pilot();
	for (const index of [0, 1, 2])
		for (const overrides of [
			{ gear: { scoopRadiusKm: 0, scoopSpeedKms: 0 } },
			{ bankE: 0 },
			{ ship: { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } } },
			{
				ship: {
					pos: tetherPose(
						missingShipmentWreck(initial, system, at)!.pose,
						index,
					).pos,
					vel: { x: 100, y: 0, z: 0 },
				},
			},
		]) {
			const result = pickup(h, initial, index, overrides);
			expect(result.world).toBe(initial);
			expect(result.holdings).toBe(h);
		}
});

test("the incident projection keeps data visible without selling or weighing it", () => {
	const h = pilot(20);
	const result = pickup(h, initial, 2);
	const hold = holdSummary(h.commander, h.requests, result.world);
	expect(hold.usedT).toBe(20);
	expect(hold.lines.find((l) => l.owner === "requester")).toMatchObject({
		amount: 0,
		sellable: false,
	});
	expect(hold.lines.find((l) => l.owner === "requester")!.goodName).toContain(
		"identification damaged",
	);
	expect(result.signals.wreckScoop).toMatchObject({ tonnes: 0, data: true });
});

test("market and hull changes count entrusted custody once and never sell it", () => {
	const h = pilot(18);
	let world = pickup(h, initial, 0).world;
	world = reload(pickup(h, world, 1).world);
	const entrustedT = custodyTonnesAboard(h.requests, world);
	const commander = { ...h.commander, credits: 1e9 };
	const input = {
		commander,
		deficits: {},
		station: marketStationOf(
			{ type: "trade", localCarrierId: "station-trade", blackMarket: false },
			47,
		),
		stationKey: carrierKey(2, "station-trade"),
		economy: 3,
		gameTimeMin: at / 60,
		displayTL: 8,
		entrustedT,
		rungs: TOP_RUNGS,
		hullReach: () => ({ ok: true, systems: 1 }) as const,
	};
	const buy = transactAtStation({
		...input,
		action: { type: "buy-commodity", commodity: "Food" },
	});
	expect(buy.accepted).toBe(false);
	const sale = transactAtStation({
		...input,
		action: { type: "sell-commodity", commodity: "Food" },
	});
	expect(sale.accepted).toBe(true);
	expect(sale.commander.cargo.Food).toBe(17);
	expect(commanderHold(sale.commander, entrustedT).usedT).toBe(19);
	const hull = transactAtStation({
		...input,
		station: { ...input.station, type: "shipyard" },
		action: { type: "buy-hull", hull: "freighter" },
	});
	expect(hull.accepted).toBe(true);
	expect(hull.commander.cargo.Food).toBe(18);
	expect(commanderHold(hull.commander, entrustedT).usedT).toBe(20);
	expect(custodyTonnesAboard(h.requests, world)).toBe(2);
});

test("the scoop rejects stale and incomplete incident contacts", () => {
	const h = pilot();
	const w = missingShipmentWreck(initial, system, at)!;
	const container = tetherPose(w.pose, 0);
	const event = {
		kind: "wreck-scoop" as const,
		key: w.key,
		galaxyIndex: 0,
		instanceOrdinal: w.row.instanceOrdinal,
		containerIndex: 0,
		at,
		container,
		ship: container,
		gear: STOCK_SCOOP,
		bankE: 100,
	};
	for (const overrides of [
		{ instanceOrdinal: event.instanceOrdinal + 1 },
		{ containerIndex: 3 },
		{ at: initial.galaxies[0].missingShipments[0]!.binding.lossAtS - 1 },
	]) {
		const result = scoopShipmentItem(h, initial, { ...event, ...overrides })!;
		expect(result.world).toBe(initial);
		expect(result.holdings).toBe(h);
	}
	const withoutLoss = structuredClone(initial);
	delete withoutLoss.galaxies[0].missingShipments[0]!.loss;
	expect(scoopShipmentItem(h, withoutLoss, event)!.world).toBe(withoutLoss);
	const all = pickup(
		h,
		pickup(h, pickup(h, initial, 0).world, 1).world,
		2,
	).world;
	expect(shipmentHeldItems(all).map((i) => i.label)).toEqual([
		`Sealed survivor pod — ${initial.galaxies[0].missingShipments[0]!.items.pod.name}`,
		`Claimed ${initial.galaxies[0].missingShipments[0]!.binding.good}`,
		`Flight recorder — loss ${initial.galaxies[0].missingShipments[0]!.binding.lossAtS.toFixed(0)} s; incoming fire; identification damaged`,
	]);
	expect(shipmentHeldItems()).toEqual([]);
});

test("unrecovered items and absent incidents add no held lines", () => {
	expect(shipmentHeldItems(initial)).toEqual([]);
	expect(shipmentHeldItems(newWorld(47))).toEqual([]);
});

test("unidentified contacts refuse pickup and the instant of loss admits it", () => {
	const h = pilot();
	const hidden = structuredClone(initial);
	delete hidden.galaxies[0].missingShipments[0]!.identifiedAtS;
	expect(pickup(h, hidden, 0).world).toBe(hidden);
	expect(
		pickup(h, initial, 0, {
			at: initial.galaxies[0].missingShipments[0]!.binding.lossAtS,
		}).world.galaxies[0].missingShipments[0]!.items.pod.state,
	).toBe("held");
});

test("physical misses are quiet while admission refusals name the wreck item", () => {
	const h = pilot();
	const w = missingShipmentWreck(initial, system, at)!;
	const container = tetherPose(w.pose, 0);
	const missed = pickup(h, initial, 0, {
		ship: {
			...container,
			pos: {
				...container.pos,
				x: container.pos.x + STOCK_SCOOP.scoopRadiusKm * 2,
			},
		},
	});
	expect(missed.signals.wreckScoop).toBeUndefined();
	expect(pickup(h, initial, 0, { bankE: 0 }).signals.wreckScoop).toMatchObject({
		commodity: "Wreck item",
		tonnes: 0,
	});
});

test("an entrusted ordinary wreck container consumes the tether without becoming owned", () => {
	const commander = newCommander("courier");
	const container = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
	const result = scoopWreckContainer({
		row: {
			instanceOrdinal: 0,
			lostAt: 0,
			containers: [{ kind: "good", id: "Food", tonnes: 1, left: 1 }],
		},
		index: 0,
		commander,
		entrustedT: 0,
		container,
		ship: container,
		gear: STOCK_SCOOP,
		bankE: 100,
		at,
		entrusted: true,
	});
	expect(result.tonnes).toBe(1);
	expect(result.commander).toBe(commander);
	expect(result.row.containers[0].left).toBe(0);
});

test("an unrelated stale derelict contact retains the ordinary scoop path", () => {
	const h = pilot();
	const slot = derelictSlots(record.index, record.government)[0].key;
	const result = pickup(h, initial, 0, { key: slot, instanceOrdinal: -1 });
	expect(result.world).toBe(initial);
	expect(result.holdings).toBe(h);
	expect(result.signals.wreckScoop).toBeUndefined();
});

test("request tonnes exclude incident custody and pickup notices share held-item labels", () => {
	const h = pilot();
	let world = initial;
	for (const index of [0, 1, 2]) {
		const result = pickup(h, world, index);
		world = result.world;
		const items = shipmentHeldItems(world);
		expect(result.signals.wreckScoop?.commodity).toBe(items[index].label);
		expect(result.signals.wreckScoop?.tonnes).toBe(items[index].tonnes);
		expect(entrustedTonnesAboard(h.requests)).toBe(0);
	}
	expect(custodyTonnesAboard(h.requests, world)).toBe(2);
});

test("unrelated contacts and absent incidents delegate to ordinary salvage", () => {
	const h = pilot();
	const w = missingShipmentWreck(initial, system, at)!;
	const container = tetherPose(w.pose, 0);
	const event = {
		kind: "wreck-scoop" as const,
		key: derelictSlots(record.index, record.government)[0].key,
		galaxyIndex: 0,
		instanceOrdinal: w.row.instanceOrdinal,
		containerIndex: 0,
		at,
		container,
		ship: container,
		gear: STOCK_SCOOP,
		bankE: 100,
	};
	expect(scoopShipmentItem(h, initial, event)).toBeNull();
	expect(scoopShipmentItem(h, newWorld(47), event)).toBeNull();
});

test("a resolved incident's wreck key admits no pickup", () => {
	const done = structuredClone(initial);
	done.galaxies[0].missingShipments[0]!.resolvedAtS = at;
	const w = missingShipmentWreck(initial, system, at)!;
	const container = tetherPose(w.pose, 0);
	expect(
		scoopShipmentItem(pilot(), done, {
			kind: "wreck-scoop",
			key: w.key,
			galaxyIndex: 0,
			instanceOrdinal: w.row.instanceOrdinal,
			containerIndex: 0,
			at,
			container,
			ship: container,
			gear: STOCK_SCOOP,
			bankE: 100,
		}),
	).toBeNull();
});

test("nothing can be scooped off a disabled ship, and a crash recorder says collision", () => {
	const patched = (cause: "failure" | "accident") => {
		const world = structuredClone(initial);
		world.galaxies[0].missingShipments[0]!.cause = cause;
		return world;
	};
	const scoop = (world: typeof initial, index: number) => {
		const wreck = missingShipmentWreck(initial, system, at)!;
		const container = tetherPose(wreck.pose, index);
		return applyHoldEvent(pilot(), world, {
			kind: "wreck-scoop",
			key: wreck.key,
			galaxyIndex: 0,
			instanceOrdinal: wreck.row.instanceOrdinal,
			containerIndex: index,
			at,
			container,
			ship: container,
			gear: STOCK_SCOOP,
			bankE: 100,
		});
	};
	const adrift = patched("failure");
	for (const index of [0, 1, 2]) {
		const refused = scoop(adrift, index);
		expect(refused.world).toBe(adrift);
		expect(refused.signals.wreckScoop).toBeFalsy();
	}
	expect(scoop(patched("accident"), 2).signals.wreckScoop?.commodity).toContain(
		"; collision; identification damaged",
	);
});
