import { openShipmentIn, memoryIncidentId } from "../src/missing-shipment-rows";
import { expect, test } from "bun:test";
import { fnv1a } from "../src/rng";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { generateContents } from "../src/system";
import { applyHoldEvent, holdingsAfterDeath } from "../src/holdings";
import { rememberIncident } from "../src/incident-memory";
import { tetherPose } from "../src/derelict";
import { emptyLadderRecord, emptyPending, threshold } from "../src/ladder";
import {
	investigateShipment,
	shipmentReports,
} from "../src/missing-shipment-careers";
import {
	recordBeaconSweep,
	recordCarrierRelay,
	recordDestinationReport,
	shipmentLeads,
} from "../src/missing-shipment-clues";
import {
	quoteShipmentClaim,
	type ShipmentPort,
	shipmentHandedOver,
	shipmentHandoffs,
} from "../src/missing-shipment-handoff";
import { STOCK_SCOOP } from "../src/raider-wreck";
import {
	MISSING_SHIPMENT_OPEN_LIMIT,
	restoreMissingShipmentCustody,
} from "../src/missing-shipment-state";
import {
	identifyShipmentWreck,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import { makeSystem } from "../src/sim";
import {
	advanceTo,
	newWorld,
	reserveMissingShipment,
	recordShipmentClue,
	type WorldState,
} from "../src/world-state";
import { carriers, incident } from "./helpers/shipment-incident";

const SEED = 47;
const incidents = [2, 4, 0, 1].map((system) => incident(SEED, system));
const [first, second, third, fourth] = incidents;
const rowsOf = (world: WorldState) => world.galaxies[0].missingShipments;
const rowFrom = (world: WorldState) => structuredClone(rowsOf(world)[0]);
const worldWith = (rows: ReturnType<typeof rowsOf>, gameTime = 0) => {
	const world = newWorld(SEED);
	world.gameTime = gameTime;
	world.galaxies[0].missingShipments = structuredClone(rows);
	return world;
};
const reserved = [first, second, third].map((it) => rowFrom(it.reserved));
const late = Math.max(...incidents.map((it) => it.due)) + 120;
const lost = advanceTo(worldWith(reserved), late);
const ids = rowsOf(lost).map(memoryIncidentId);

const envelope = (world: WorldState): SaveEnvelope => ({
	world,
	commander: newCommanderRecord("courier"),
});
const reload = (world: WorldState) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(envelope(world))))).world;

function saved(world: WorldState, edit: (galaxy: any) => void) {
	const { integrity: _save, ...body } = JSON.parse(
		JSON.stringify(serializeSave(envelope(world))),
	);
	const { integrity: _world, ...worldBody } = body.world;
	edit(worldBody.galaxies[0]);
	const resealed = {
		...body,
		world: { ...worldBody, integrity: fnv1a(JSON.stringify(worldBody)) },
	};
	return { ...resealed, integrity: fnv1a(JSON.stringify(resealed)) };
}
const singleRow = (world: WorldState) =>
	saved(world, (galaxy) => {
		galaxy.missingShipment = galaxy.missingShipments?.[0];
		delete galaxy.missingShipments;
	});

function onlyChanged(before: WorldState, after: WorldState, changed: number) {
	rowsOf(before).forEach((row, i) => {
		if (i === changed) expect(rowsOf(after)[i]).not.toEqual(row);
		else expect(rowsOf(after)[i]).toEqual(row);
	});
}

const port = (i: number): ShipmentPort => ({
	galaxy: 0,
	system: rowsOf(lost)[i].binding.system,
	stationId: rowsOf(lost)[i].binding.to,
	hostile: false,
});
const systemOf = (world: WorldState, i: number) =>
	makeSystem(incidents[i].record, world.gameTime);
const identify = (world: WorldState, i: number) => {
	const system = systemOf(world, i);
	const wreck = missingShipmentWreck(world, system, world.gameTime)!;
	return identifyShipmentWreck(
		world,
		system,
		wreck.pose.pos,
		[],
		world.gameTime,
	);
};
const allIdentified = [0, 1, 2].reduce(identify, lost);
const holding = (world: WorldState) => {
	const next = structuredClone(world);
	for (const row of rowsOf(next))
		for (const item of Object.values(row.items)) item.state = "held";
	return next;
};

test("a single-row save in either phase loads as the only entry, unchanged", () => {
	for (const world of [first.reserved, first.lost]) {
		const raw = singleRow(world);
		expect(raw.world.galaxies[0].missingShipment).toBeDefined();
		expect(raw.world.galaxies[0].missingShipments).toBeUndefined();
		expect(rowsOf(parseSave(raw).world)).toEqual(rowsOf(world));
	}
	expect(first.reserved.galaxies[0].missingShipments[0].phase).toBe(
		"scheduled",
	);
	expect(first.lost.galaxies[0].missingShipments[0].phase).toBe("lost");
});

test("a save with no row has an empty list and writes neither field", () => {
	const raw = serializeSave(envelope(newWorld(SEED))) as any;
	expect("missingShipment" in raw.world.galaxies[0]).toBe(false);
	expect("missingShipments" in raw.world.galaxies[0]).toBe(false);
	for (const env of parseSave(raw).world.galaxies)
		expect(env.missingShipments).toEqual([]);
});

test("the next save of a single-row save writes the list", () => {
	const loaded = parseSave(singleRow(first.lost)).world;
	const raw = serializeSave(envelope(loaded)) as any;
	expect(raw.world.galaxies[0].missingShipments).toEqual(rowsOf(first.lost));
	expect("missingShipment" in raw.world.galaxies[0]).toBe(false);
});

test("a three-incident save round-trips", () => {
	expect(rowsOf(reload(lost))).toEqual(rowsOf(lost));
	expect(rowsOf(lost)).toHaveLength(MISSING_SHIPMENT_OPEN_LIMIT);
});

for (const open of [2, 3])
	test(`${open} incidents apply each loss and shortage once, in one step or many`, () => {
		const start = worldWith(reserved.slice(0, open));
		const once = advanceTo(start, late);
		let many = start;
		const times = incidents
			.slice(0, open)
			.flatMap((it) => [it.binding.lossAtS, it.due, it.due])
			.sort((a, b) => a - b);
		for (const t of [...times, late]) many = advanceTo(many, t);
		expect(many).toEqual(once);
		expect(advanceTo(once, late)).toEqual(once);
		rowsOf(once).forEach((row, i) => {
			expect(row.phase).toBe("lost");
			expect(row.marketAppliedAtS).toBe(incidents[i].due);
			expect(once.galaxies[0].episodes[row.binding.key].ordinal).toBe(
				incidents[i].lost.galaxies[0].episodes[row.binding.key].ordinal,
			);
		});
		const alone = incidents
			.slice(0, open)
			.map((it) => advanceTo(it.reserved, late));
		expect(once.galaxies[0].deficits).toEqual(
			Object.assign({}, ...alone.map((w) => w.galaxies[0].deficits)),
		);
		expect(Object.keys(once.galaxies[0].deficits)).toHaveLength(open);
	});

test("a refused loss drops that incident alone", () => {
	const after = advanceTo(
		worldWith(reserved),
		late,
		undefined,
		(binding) => binding.system !== second.binding.system,
	);
	expect(rowsOf(after)).toEqual([rowsOf(lost)[0], rowsOf(lost)[2]]);
});

test("reports, relays and sweeps change only the incident concerned", () => {
	const { system, stationId } = port(1);
	const reported = recordDestinationReport(
		lost,
		{ galaxy: 0, system, stationId },
		late,
	);
	onlyChanged(lost, reported, 1);
	const relayed = recordCarrierRelay(
		reported,
		{ galaxy: 0, system: port(2).system, carriers },
		late,
	);
	onlyChanged(reported, relayed, 2);
	const swept = recordBeaconSweep(relayed, 0, port(0).system, late);
	onlyChanged(relayed, swept, 0);
	expect(shipmentLeads(swept, 0).map((l) => l.incidentId)).toEqual(ids);
});

test("each wreck is identified and scooped on its own row", () => {
	const identified = identify(lost, 1);
	onlyChanged(lost, identified, 1);
	const system = systemOf(identified, 1);
	const wreck = missingShipmentWreck(identified, system, late)!;
	expect(wreck.incidentId).toBe(ids[1]);
	const container = tetherPose(wreck.pose, 2);
	const commander = newCommanderRecord("courier");
	const scooped = applyHoldEvent(
		{
			commander: commander.state,
			requests: commander.requests,
			ladders: commander.ladders,
			ladderPending: emptyPending(),
		},
		identified,
		{
			kind: "wreck-scoop",
			galaxyIndex: 0,
			key: wreck.key,
			instanceOrdinal: wreck.row.instanceOrdinal,
			containerIndex: 2,
			container,
			ship: container,
			gear: STOCK_SCOOP,
			bankE: 100,
			at: late,
		},
	);
	onlyChanged(identified, scooped.world, 1);
	expect(rowsOf(scooped.world)[1].items.recorder.state).toBe("held");
});

test("a handover and a claim change only their own incident", () => {
	const aboard = holding(allIdentified);
	const quoted = quoteShipmentClaim(aboard, 0, port(1), late, () => 40);
	onlyChanged(aboard, quoted, 1);
	const handed = shipmentHandedOver(
		quoted,
		{ galaxy: 0, incidentId: ids[1], item: "cargo", port: port(1) },
		late,
		40,
	);
	onlyChanged(quoted, handed, 1);
	const pod = shipmentHandedOver(
		handed,
		{ galaxy: 0, incidentId: ids[2], item: "pod", port: port(1) },
		late,
		40,
	);
	onlyChanged(handed, pod, 2);
	expect(shipmentHandoffs(pod, port(1), late).map((h) => h.incidentId)).toEqual(
		ids,
	);
});

test("the paid claim is the reward of the incident handed over", () => {
	const quoted = quoteShipmentClaim(
		holding(allIdentified),
		0,
		port(2),
		late,
		() => 40,
	);
	const commander = newCommanderRecord("courier");
	const paid = applyHoldEvent(
		{
			commander: commander.state,
			requests: commander.requests,
			ladders: commander.ladders,
			ladderPending: emptyPending(),
		},
		quoted,
		{
			kind: "shipment",
			transfer: {
				galaxy: 0,
				incidentId: ids[2],
				item: "cargo",
				port: port(2),
			},
			at: late,
		},
	);
	expect(paid.holdings.commander.credits - commander.state.credits).toBeCloseTo(
		rowsOf(quoted)[2].claim!.rewardCr,
	);
});

test("death and reload restore each incident's custody from its own row", () => {
	const launch = structuredClone(allIdentified);
	rowsOf(launch)[0].items.recorder.state = "held";
	const dying = structuredClone(launch);
	rowsOf(dying)[1].items.recorder.state = "held";
	const restored = restoreMissingShipmentCustody(dying, launch);
	expect(rowsOf(restored)).toEqual(rowsOf(launch));
	const died = holdingsAfterDeath(
		newCommanderRecord("courier"),
		envelope(dying),
		"destroyed",
		undefined,
		launch,
	);
	expect(rowsOf(died.world)).toEqual(rowsOf(launch));
	expect(rowsOf(reload(died.world))).toEqual(rowsOf(launch));
});

test("a career investigation reads the incident of the report it is used on", () => {
	const world = [0, 1, 2].reduce(
		(next, i) => recordDestinationReport(next, port(i), late),
		lost,
	);
	const ladders = emptyLadderRecord();
	ladders.banked.trade = threshold("trade", 1);
	const input = {
		world,
		galaxy: 0,
		system: port(1).system,
		stationId: null,
		ladders,
		quotes: [],
		selected: new Map([[ids[1], ["trade" as const]]]),
	};
	const reports = shipmentReports(input);
	expect(reports.map((r) => r.incidentId)).toEqual(ids);
	expect(
		reports.map((r) => r.actions.find((a) => a.career === "trade")!.enabled),
	).toEqual([false, true, false]);
	const { text } = investigateShipment(input, "trade", ids[1])!;
	expect(reports[1].actions.find((a) => a.career === "trade")!.text).toBe(text);
	expect(text).toStartWith(`${rowsOf(world)[1].binding.good}: shipment origin`);
	expect(investigateShipment(input, "trade", ids[0])).toBeNull();
});

test("memory belongs to the incident it names", () => {
	const remembered = rememberIncident(lost, 0, ids[1], {
		facts: [],
		copies: [],
		contacts: [],
		promises: [],
		receipts: [],
	});
	onlyChanged(lost, remembered, 1);
});

test("four open incidents are refused by name", () => {
	const raw = saved(lost, (galaxy) => {
		galaxy.missingShipments = advanceTo(
			worldWith(incidents.map((it) => rowFrom(it.reserved))),
			late,
		).galaxies[0].missingShipments;
	});
	expect(raw.world.galaxies[0].missingShipments).toHaveLength(4);
	expect(() => parseSave(raw)).toThrow(
		"missing shipment: more than 3 incidents open in galaxy 0",
	);
	expect(fourth.binding.system).toBe(1);
});

test("two incidents on one carrier, instance and voyage are refused by name", () => {
	const raw = saved(lost, (galaxy) => {
		galaxy.missingShipments[1] = galaxy.missingShipments[0];
	});
	expect(() => parseSave(raw)).toThrow(
		`missing shipment: two incidents bound to voyage ${ids[0]}`,
	);
});

test("one invalid row among valid ones refuses the save", () => {
	for (const [index, mutate] of [
		(row: any) => {
			row.binding.tonnes += 1;
		},
		(row: any) => {
			row.loss.pos.x += 1;
		},
		(row: any) => {
			row.items.pod.sealed = false;
		},
	].entries()) {
		const raw = saved(lost, (galaxy) => mutate(galaxy.missingShipments[index]));
		expect(() => parseSave(raw)).toThrow(/^missing shipment: /);
	}
});

test("a single row beside a list is refused", () => {
	const raw = saved(lost, (galaxy) => {
		galaxy.missingShipment = galaxy.missingShipments[0];
	});
	expect(() => parseSave(raw)).toThrow(
		"missing shipment: both a single incident and an incident list are saved",
	);
});

test("an open incident elsewhere leaves a slot for this system", () => {
	const galaxy = generateGalaxy(SEED, 0);
	const roster = buildHaulerPlans(galaxy, second.binding.system, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	expect(second.binding.system).not.toBe(first.binding.system);
	const eligible = reserveMissingShipment(
		newWorld(SEED),
		second.record,
		roster,
	);
	expect(rowsOf(eligible)).toHaveLength(1);
	expect(rowsOf(eligible)[0].binding).toEqual(second.binding);
	const again = reserveMissingShipment(first.reserved, second.record, roster);
	expect(rowsOf(again).map((r) => r.binding)).toEqual([
		first.binding,
		second.binding,
	]);
});

for (const channel of ["report", "relay", "sweep"] as const)
	test(`a ${channel} clue survives settling its incident's shortage`, () => {
		const before = advanceTo(worldWith(reserved), second.binding.lossAtS);
		expect(rowsOf(before)[1].phase).toBe("lost");
		expect(rowsOf(before)[1].marketAppliedAtS).toBeUndefined();
		const clue = {
			channel,
			source: "own observation",
			atS: second.due,
			heardAtS: second.due,
		};
		const after = recordShipmentClue(before, 0, ids[1], clue, second.due);
		const settled = advanceTo(before, second.due);
		expect(rowsOf(after)[1].observations).toEqual([clue]);
		expect(rowsOf(after)[1].marketAppliedAtS).toBe(second.due);
		expect(after.galaxies[0].deficits).toEqual(settled.galaxies[0].deficits);
		for (const i of [0, 2])
			expect(rowsOf(after)[i]).toEqual(rowsOf(settled)[i]);
		expect(recordShipmentClue(after, 0, ids[1], clue, second.due)).toEqual(
			after,
		);
	});

test("a system's open incident is found past a resolved one and another system's", () => {
	const env = structuredClone(lost.galaxies[0]);
	const [a, b] = env.missingShipments;
	const done = { ...a, resolvedAtS: late };
	env.missingShipments = [done, b, a];
	expect(openShipmentIn(env, a.binding.system)).toBe(a);
	env.missingShipments = [done, b];
	expect(openShipmentIn(env, a.binding.system)).toBeUndefined();
});
