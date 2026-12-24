import { incident } from "./helpers/shipment-incident";
import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { generateGalaxy } from "../src/galaxy";
import { holdSummary } from "../src/hold";
import {
	applyHoldEvent,
	handOverEnvelope,
	holdingsAfterDeath,
} from "../src/holdings";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { rememberIncident } from "../src/incident-memory";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { TOP_RUNGS } from "../src/ladder";
import { marketStationOf } from "../src/market";
import {
	ShipmentHandoverQueue,
	type ShipmentPort,
	type ShipmentStep,
	shipmentHandoffs,
	shipmentTransferRefusal,
} from "../src/missing-shipment-handoff";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import { emptyRequests } from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import {
	commanderHold,
	newCommander,
	transactAtStation,
} from "../src/station-commerce";
import { StationCommits } from "../src/station-commit";
import { generateContents } from "../src/system";
import {
	advanceTo,
	applyTransition,
	identifyMissingShipment,
	newWorld,
	reserveMissingShipment,
} from "../src/world-state";

const noSaves = new StationCommits({
	saveStore: () => null,
	docked: () => true,
});

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const binding = reserved.galaxies[0].missingShipments[0].binding;
const incidentId = memoryIncidentId(reserved.galaxies[0].missingShipments[0]);
const LATE = binding.completedAtS + 60;

const lawful = galaxy.systems.flatMap((s) =>
	generateContents(s)
		.stations.filter((station) => station.type !== "outpost")
		.map((station) => ({
			station,
			port: {
				galaxy: 0,
				system: s.index,
				stationId: station.id,
				hostile: false,
			} as ShipmentPort,
		})),
);
const inSystem = lawful.filter((l) => l.port.system === record.index);
const home = inSystem.find((l) => l.station.id === binding.from)!;
const safe = inSystem.find((l) => l.station.id !== binding.from)!;
const later = lawful.find(
	(l) =>
		l.station.id !== binding.from &&
		(l.port.system !== record.index || l.station.id !== safe.station.id),
)!;

const save = (): SaveEnvelope => {
	const world = structuredClone(
		identifyMissingShipment(
			advanceTo(reserved, LATE),
			0,
			incidentId,
			LATE,
			"visual identification",
		),
	);
	world.galaxies[0].missingShipments[0].items.pod.state = "held";
	return {
		world,
		commander: {
			...newCommanderRecord("courier", { systemIndex: record.index }),
			dockedAt: carrierKey(record.index, safe.station.localCarrierId),
		},
	};
};
const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));
const act = (e: SaveEnvelope, item: ShipmentStep, port = safe.port) =>
	reload(handOverEnvelope(e, { galaxy: 0, incidentId, item, port }));
const rescued = () => act(save(), "pod");
const rowOf = (e: SaveEnvelope) => e.world.galaxies[0].missingShipments[0];
const hold = (e: SaveEnvelope) =>
	commanderHold(
		e.commander.state,
		custodyTonnesAboard(emptyRequests(), e.world),
	);
const pilot = (e: SaveEnvelope) => ({
	freeT: hold(e).capacityT - hold(e).usedT,
	jumpRangeLy: 7,
});
const report = (e: SaveEnvelope, port: ShipmentPort | null = safe.port) =>
	shipmentHandoffs(e.world, port, e.world.gameTime, pilot(e))[0];
const offered = (e: SaveEnvelope, port: ShipmentPort | null = safe.port) =>
	report(e, port).actions.map((a) => a.item);
const why = (e: SaveEnvelope, item: ShipmentStep, port = safe.port) =>
	shipmentTransferRefusal(
		e.world,
		{ galaxy: 0, incidentId, item, port },
		e.world.gameTime,
		pilot(e),
	);
const contacts = (e: SaveEnvelope) => rowOf(e).memory?.contacts ?? [];
const introductions = (e: SaveEnvelope) =>
	(rowOf(e).memory?.facts ?? []).filter((f) => f.id === "introduction");
const passage = (e: SaveEnvelope) =>
	rowOf(e).memory?.promises.find((p) => p.kind === "passage");

const filled = (e: SaveEnvelope): SaveEnvelope => {
	const { holdings } = applyHoldEvent(
		{
			commander: e.commander.state,
			requests: e.commander.requests,
			ladders: e.commander.ladders,
			ladderPending: { combat: 0, systems: [] },
		},
		e.world,
		{ kind: "scoop", commodity: "Food", tonnes: hold(e).capacityT },
	);
	return reload({
		...e,
		commander: {
			...e.commander,
			state: holdings.commander,
			ladders: holdings.ladders,
		},
	});
};

const name = reserved.galaxies[0].missingShipments[0].items.pod.name;

test("the rescue is recorded first and the passage is a separate offer", () => {
	expect(offered(save())).toEqual(["pod"]);
	const e = rescued();
	expect(rowOf(e).rescue?.stationId).toBe(safe.station.id);
	expect(passage(e)).toBeUndefined();
	expect(hold(e).usedT).toBe(0);
	expect(offered(e)).toEqual(["passage-accept", "passage-decline"]);
	expect(report(e).lines.join(" ")).toContain(
		`${name} asks for passage home to ${home.station.name}`,
	);
	expect(offered(e, later.port)).toEqual([]);
	expect(offered(e, null)).toEqual([]);
});

test("nothing accepts itself, at the safe dock or at home", () => {
	const e = rescued();
	const queue = new ShipmentHandoverQueue(noSaves);
	for (const port of [safe.port, home.port])
		expect(queue.nextRescue(e.world, port, LATE)).toBeNull();
});

test("accepting reserves one tonne, arriving frees it and introduces once", () => {
	let e = act(rescued(), "passage-accept");
	expect(passage(e)).toMatchObject({
		subject: name,
		destination: home.station.name,
		status: "pending",
	});
	expect(contacts(e).map((c) => c.name)).toEqual([name]);
	expect(introductions(e)).toEqual([]);
	expect(hold(e).usedT).toBe(1);
	expect(
		holdSummary(e.commander.state, emptyRequests(), e.world).lines,
	).toEqual([
		expect.objectContaining({
			goodName: `Passenger — ${name}`,
			amount: 1,
			sellable: false,
		}),
	]);
	expect(report(e).lines).toContain(
		`${name} is aboard, taking 1 t. Dock at ${home.station.name} to take them home.`,
	);
	expect(act(e, "passage-accept").world).toEqual(e.world);

	const queue = new ShipmentHandoverQueue(noSaves);
	const arrival = queue.nextRescue(e.world, home.port, LATE)!;
	expect(arrival.item).toBe("passage-arrive");
	e = { ...e, world: advanceTo(e.world, LATE + 600) };
	e = act(e, "passage-arrive", home.port);
	expect(passage(e)?.status).toBe("settled");
	expect(introductions(e)).toEqual([
		expect.objectContaining({ atS: LATE + 600, knower: name }),
	]);
	expect(contacts(e)).toHaveLength(1);
	expect(hold(e).usedT).toBe(0);
	expect(report(e, home.port).actions).toEqual([]);
	for (const item of [
		"passage-accept",
		"passage-arrive",
		"passage-end",
		"pod",
	] as const)
		expect(act(e, item, home.port).world).toEqual(e.world);
	expect(introductions(e)).toHaveLength(1);
});

test("declining leaves the survivor safe and is not offered again", () => {
	const e = act(rescued(), "passage-decline");
	expect(hold(e).usedT).toBe(0);
	expect(passage(e)).toBeUndefined();
	expect(contacts(e)).toEqual([]);
	expect(rowOf(e).items.pod.state).toBe("handed-over");
	expect(offered(e)).toEqual([]);
	expect(why(e, "passage-accept")).toBe("No passage is on offer.");
	expect(report(e).lines.join(" ")).toContain("arrived safely");
});

test("a later lawful dock ends passage early with no introduction", () => {
	let e = act(rescued(), "passage-accept");
	expect(offered(e)).toEqual([]);
	expect(why(e, "passage-end")).toBe(`${name} came aboard here.`);
	expect(why(e, "passage-end", home.port)).toBe(`This is ${name}'s home.`);
	expect(why(e, "passage-arrive", later.port)).toBe(
		`This is not ${name}'s home.`,
	);
	expect(offered(e, later.port)).toEqual(["passage-end"]);
	e = act(e, "passage-end", later.port);
	expect(passage(e)?.status).toBe("broken");
	expect(introductions(e)).toEqual([]);
	expect(hold(e).usedT).toBe(0);
	expect(rowOf(e).items.pod.state).toBe("handed-over");
	expect(rowOf(e).rescue?.stationId).toBe(safe.station.id);
	expect(why(e, "passage-end", later.port)).toBe("No passenger is aboard.");
	expect(why(e, "passage-accept")).toBe("No passage is on offer.");
});

test("a full hold refuses the passage and keeps the offer", () => {
	const full = filled(rescued());
	expect(offered(full)).toEqual(["passage-decline"]);
	expect(why(full, "passage-accept")).toBe(
		`Hold full: ${name} needs 1 t of free hold.`,
	);
	expect(report(full).lines.join(" ")).toContain("Hold full");
	expect(act(full, "passage-accept").world).toEqual(full.world);
	expect(offered(rescued())).toContain("passage-accept");
});

test("a survivor landed at home has no journey to offer", () => {
	const e = act(save(), "pod", home.port);
	expect(offered(e, home.port)).toEqual([]);
	expect(why(e, "passage-accept", home.port)).toBe(
		`${name} has no home you can reach from here.`,
	);
});

test("a home out of jump range or destroyed is not offered", () => {
	const away = lawful.find((l) => l.port.system !== record.index)!;
	const e = act(save(), "pod", away.port);
	const at = (jumpRangeLy: number) =>
		shipmentTransferRefusal(
			e.world,
			{ galaxy: 0, incidentId, item: "passage-accept", port: away.port },
			LATE,
			{ freeT: 5, jumpRangeLy },
		);
	expect(at(0.01)).toBe(`${name} has no home you can reach from here.`);
	expect(at(1000)).toBeNull();
	const near = rescued();
	const destroyed = {
		...near,
		world: applyTransition(
			near.world,
			0,
			carrierKey(record.index, home.station.localCarrierId),
			{
				kind: "destroy",
				occurredAt: LATE,
				cause: {
					causeKind: "pirate-weapons",
					actorId: "x",
					playerRole: "none",
				},
			},
		),
	};
	expect(offered(destroyed)).toEqual([]);
});

test("a hostile port takes no passage step", () => {
	const hostile = { ...safe.port, hostile: true };
	const e = rescued();
	expect(why(e, "passage-accept", hostile)).toBe(
		"This port is hostile to you.",
	);
	expect(why(e, "passage-decline", hostile)).toBe(
		"This port is hostile to you.",
	);
	expect(why(e, "passage-decline", later.port)).toBe(
		`${name} is waiting at another dock.`,
	);
});

describe("durable effects", () => {
	const store = (start: SaveEnvelope) => {
		let live = start;
		const backend = memorySaveBackend();
		const saves = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			schedule: () => () => {},
			slot: "passage",
			current: () => live,
		});
		return {
			backend,
			get live() {
				return live;
			},
			commit: (item: ShipmentStep, port = safe.port) =>
				saves.commit({
					txSeq: live.commander.txSeq,
					checkpoint: true,
					apply: (e) =>
						handOverEnvelope(e, { galaxy: 0, incidentId, item, port }),
					adopt: (committed) => {
						live = committed;
					},
				}),
		};
	};

	test("a return after a save pays out once", async () => {
		const h = store(rescued());
		h.backend.failNextWrite();
		expect(await h.commit("passage-accept")).toBe("failed");
		expect(passage(h.live)).toBeUndefined();
		expect(await h.commit("passage-accept")).toBe("committed");
		const stored = parseSave((await h.backend.raw("passage", "lastDocked"))!);
		expect(passage(stored)?.status).toBe("pending");
		expect(hold(stored).usedT).toBe(1);

		const back = store(stored);
		expect(await back.commit("passage-arrive", home.port)).toBe("committed");
		expect(await back.commit("passage-arrive", home.port)).toBe("committed");
		const after = parseSave((await back.backend.raw("passage", "live"))!);
		expect(passage(after)?.status).toBe("settled");
		expect(introductions(after)).toHaveLength(1);
		expect(after.commander.state.credits).toBe(stored.commander.state.credits);
	});

	test("death keeps the one passenger aboard", () => {
		const launch = act(rescued(), "passage-accept");
		const restored = reload(
			holdingsAfterDeath(
				launch.commander,
				launch,
				"destroyed",
				undefined,
				launch.world,
			),
		);
		expect(passage(restored)?.status).toBe("pending");
		expect(contacts(restored)).toHaveLength(1);
		expect(hold(restored).usedT).toBe(1);
		expect(rowOf(restored).items.pod.state).toBe("handed-over");
	});
});

test("a hull swap keeps the passenger aboard and counted", () => {
	const e = act(rescued(), "passage-accept");
	const bought = transactAtStation({
		commander: { ...newCommander("freighter"), credits: 1e9 },
		deficits: {},
		station: marketStationOf(
			{ type: "shipyard", localCarrierId: "yard", blackMarket: false },
			1,
		),
		stationKey: carrierKey(record.index, "yard"),
		economy: 3,
		gameTimeMin: 0,
		displayTL: 15,
		entrustedT: custodyTonnesAboard(emptyRequests(), e.world),
		rungs: TOP_RUNGS,
		hullReach: () => ({ ok: true, systems: 1 }) as const,
		action: { type: "buy-hull", hull: "courier" },
	});
	expect(bought.accepted).toBe(true);
	const swapped = reload({
		...e,
		commander: { ...e.commander, state: bought.commander },
	});
	expect(passage(swapped)?.status).toBe("pending");
	expect(custodyTonnesAboard(emptyRequests(), swapped.world)).toBe(1);
	const landed = act(swapped, "passage-arrive", home.port);
	expect(passage(landed)?.status).toBe("settled");
});

test("only the incident's own passage answers close the offer", () => {
	const withMemory = (promised: boolean) => {
		const e = rescued();
		const fact = {
			id: "seen",
			source: "s",
			atS: LATE,
			knower: "k",
			subject: "f",
		};
		const exclusive = {
			id: "sale",
			kind: "exclusive" as const,
			subject: "seen",
			beneficiary: "b",
			destination: "d",
			atS: LATE,
			status: "pending" as const,
		};
		return {
			...e,
			world: rememberIncident(e.world, 0, incidentId, {
				facts: [fact],
				copies: [],
				contacts: [],
				promises: promised ? [exclusive] : [],
				receipts: [],
			}),
		};
	};
	for (const promised of [false, true]) {
		const e = withMemory(promised);
		expect(offered(e)).toEqual(["passage-accept", "passage-decline"]);
		expect(offered(act(e, "passage-decline"))).toEqual([]);
		const accepted = act(e, "passage-accept");
		expect(why(accepted, "passage-accept")).toBe("No passage is on offer.");
		const ended = act(accepted, "passage-end", later.port);
		expect(
			rowOf(ended).memory!.promises.map((p) => [p.id, p.status]),
		).toContainEqual(["passage", "broken"]);
		if (promised)
			expect(rowOf(ended).memory!.promises[0]).toMatchObject({
				id: "sale",
				status: "pending",
			});
	}
});

test("the offering dock is matched by galaxy and system, not id alone", () => {
	const e = rescued();
	for (const port of [
		{ ...safe.port, galaxy: 1 },
		{ ...safe.port, system: record.index + 1 },
	])
		expect(why(e, "passage-accept", port)).toBe(
			`${name} is waiting at another dock.`,
		);
});

test("a rescue in another galaxy has no home to reach", () => {
	const abroad = generateGalaxy(47, 1)
		.systems.flatMap((s) =>
			generateContents(s)
				.stations.filter((station) => station.type !== "outpost")
				.map((station) => ({
					galaxy: 1,
					system: s.index,
					stationId: station.id,
					hostile: false,
				})),
		)
		.at(0)!;
	const e = act(save(), "pod", abroad);
	expect(rowOf(e).rescue?.galaxy).toBe(1);
	expect(offered(e, abroad)).toEqual([]);
});

test("the report says exactly what is on offer", () => {
	const offer = `${name} asks for passage home to ${home.station.name}, taking 1 t of hold. No fare.`;
	const lines = (e: SaveEnvelope, port: ShipmentPort | null = safe.port) =>
		report(e, port).lines;
	const e = rescued();
	const base = lines(e, null);
	expect(lines(e)).toEqual([...base, offer]);
	expect(lines(filled(e))).toEqual([
		...base,
		offer,
		`Hold full: ${name} needs 1 t of free hold.`,
	]);
	const atHome = act(save(), "pod", home.port);
	expect(lines(atHome, home.port)).toEqual(lines(atHome, null));
	const declined = act(e, "passage-decline");
	expect(lines(declined)).toEqual(lines(declined, null));
	const away = lawful.find((l) => l.port.system !== record.index)!;
	const far = act(save(), "pod", away.port);
	expect(
		shipmentHandoffs(far.world, away.port, far.world.gameTime, {
			freeT: 5,
			jumpRangeLy: 0.01,
		})[0].lines,
	).toEqual(report(far, null).lines);
	expect(
		shipmentHandoffs(far.world, away.port, far.world.gameTime, {
			freeT: 5,
			jumpRangeLy: 1000,
		})[0].lines.at(-1),
	).toBe(offer);
});

test("each saved step says what happened", () => {
	const answer = (e: SaveEnvelope, item: ShipmentStep, port: ShipmentPort) =>
		applyHoldEvent(
			{
				commander: e.commander.state,
				requests: e.commander.requests,
				ladders: e.commander.ladders,
				ladderPending: { combat: 0, systems: [] },
			},
			e.world,
			{
				kind: "shipment",
				transfer: { galaxy: 0, incidentId, item, port },
				at: LATE,
			},
		).signals.message;
	const open = rescued();
	const aboard = act(open, "passage-accept");
	expect(answer(open, "passage-accept", safe.port)).toBe(
		`${name} is aboard for ${home.station.name}.`,
	);
	expect(answer(open, "passage-decline", safe.port)).toBe(
		`${name} stays safe ashore.`,
	);
	expect(answer(aboard, "passage-end", later.port)).toBe(
		`${name} went ashore here. The passage is over.`,
	);
	expect(answer(aboard, "passage-arrive", home.port)).toBe(
		`${name} is home and has given you a personal introduction.`,
	);
});

test("passage decisions and automatic arrivals follow the named incident after reload", () => {
	const other = incident(47, 4);
	const combined = save();
	combined.world = structuredClone(reserved);
	combined.world.galaxies[0].missingShipments.push(
		structuredClone(other.reserved.galaxies[0].missingShipments[0]),
	);
	combined.world = advanceTo(combined.world, Math.max(LATE, other.due + 60));
	combined.world = identifyMissingShipment(
		combined.world,
		0,
		incidentId,
		combined.world.gameTime,
		"visual identification",
	);
	combined.world.galaxies[0].missingShipments[0].items.pod.state = "held";
	const otherId = memoryIncidentId(
		combined.world.galaxies[0].missingShipments[1],
	);
	combined.world = identifyMissingShipment(
		combined.world,
		0,
		otherId,
		combined.world.gameTime,
		"visual identification",
	);
	combined.world.galaxies[0].missingShipments[1].items.pod.state = "held";
	let e = reload(combined);
	const queue = new ShipmentHandoverQueue(noSaves);
	for (const id of [incidentId, otherId]) {
		const transfer = queue.nextRescue(e.world, safe.port, e.world.gameTime)!;
		expect(transfer).toMatchObject({ incidentId: id, item: "pod" });
		e = reload(handOverEnvelope(e, transfer));
	}
	expect(queue.nextRescue(e.world, safe.port, e.world.gameTime)).toBeNull();
	e = act(e, "passage-accept");
	const first = structuredClone(rowOf(e));
	e = reload(
		handOverEnvelope(e, {
			galaxy: 0,
			incidentId: otherId,
			item: "passage-decline",
			port: safe.port,
		}),
	);
	expect(rowOf(e)).toEqual(first);
	expect(e.world.galaxies[0].missingShipments[1].memory!.facts[0].id).toBe(
		"passage-declined",
	);
	expect(hold(e).usedT).toBe(1);
	const reports = shipmentHandoffs(
		e.world,
		safe.port,
		e.world.gameTime,
		pilot(e),
	);
	expect(reports).toHaveLength(2);
	expect(reports[1].actions).toEqual([]);
	queue.nextRescue(e.world, null, e.world.gameTime);
	const arrival = queue.nextRescue(e.world, home.port, e.world.gameTime)!;
	expect(arrival).toMatchObject({ incidentId, item: "passage-arrive" });
	const declined = structuredClone(e.world.galaxies[0].missingShipments[1]);
	e = reload(handOverEnvelope(e, arrival));
	expect(introductions(e)).toHaveLength(1);
	expect(hold(e).usedT).toBe(0);
	expect(e.world.galaxies[0].missingShipments[1]).toEqual(declined);
});
