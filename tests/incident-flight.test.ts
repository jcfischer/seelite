import { describe, expect, test } from "bun:test";
import { messageText } from "../src/arc-play";
import { carrierKey } from "../src/carrier-key";
import { readDeficit } from "../src/deficits";
import { tetherPose } from "../src/derelict";
import { generateGalaxy } from "../src/galaxy";
import { applyHoldEvent, handOverEnvelope } from "../src/holdings";
import { deliveryDueS, INCIDENT_WRECK_S } from "../src/incident-time";
import { emptyPending } from "../src/ladder";
import { wreckContact } from "../src/long-range-scanner";
import { recordDestinationReport } from "../src/missing-shipment-clues";
import {
	quoteShipmentClaim,
	shipmentHandoffs,
	type ShipmentStep,
} from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { STOCK_SCOOP } from "../src/raider-wreck";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import { makeSystem } from "../src/sim";
import { StationBoard } from "../src/station-board";
import { generateContents } from "../src/system";
import { advanceTo, shortageDueAtS } from "../src/world-state";
import { intercept } from "./helpers/intercept";
import { laterCase } from "./helpers/later-case";
import { DT } from "./lib/attack-game";

/** https://github.com/jcfischer/seelite/issues/1464 */
const voyage = laterCase(2);
const { binding, record } = voyage;
const incidentId = memoryIncidentId({ binding });
const galaxy = generateGalaxy(47, 0);
const contents = generateContents(record);
const stationAt = (id: string) => contents.stations.find((s) => s.id === id)!;
const refinery = stationAt(binding.to);
const AFTER_ATTACK_S = binding.lossAtS + 600;

const stored = (envelope: SaveEnvelope) =>
	JSON.stringify(serializeSave(envelope));
const load = (text: string) => parseSave(JSON.parse(text));
const reload = (envelope: SaveEnvelope) => load(stored(envelope));
const CHECKPOINT = stored({
	world: voyage.armed,
	commander: newCommanderRecord("courier", { systemIndex: record.index }),
});

const rowOf = ({ world }: SaveEnvelope) =>
	world.galaxies[0].missingShipments[0];
const shortOf = ({ world }: SaveEnvelope) =>
	readDeficit(
		world.galaxies[0].deficits,
		carrierKey(record.index, refinery.localCarrierId),
		binding.good,
		world.gameTime / 60,
	);
const at = (envelope: SaveEnvelope, atS: number): SaveEnvelope => ({
	...envelope,
	world: advanceTo(envelope.world, atS),
});
const port = (stationId: string) => ({
	galaxy: 0,
	system: record.index,
	stationId,
	hostile: false,
});
const offered = (envelope: SaveEnvelope, stationId = binding.to) =>
	shipmentHandoffs(envelope.world, port(stationId), envelope.world.gameTime, {
		freeT: 10,
		jumpRangeLy: 7,
	}).flatMap((h) => h.actions.map((a) => a.item));
const press = (
	envelope: SaveEnvelope,
	item: ShipmentStep,
	stationId = binding.to,
) =>
	reload(
		handOverEnvelope(envelope, {
			galaxy: 0,
			incidentId,
			item,
			port: port(stationId),
		}),
	);

function dock(envelope: SaveEnvelope, stationId: string) {
	const { world, commander } = envelope;
	const station = stationAt(stationId);
	const arc = new StationBoard().play({
		systems: galaxy.systems,
		system: makeSystem(record, world.gameTime),
		station,
		commerceWorld: world,
		requests: commander.requests,
		gameTimeS: world.gameTime,
		jumpRangeLy: 7,
		holdT: 40,
		relayLive: false,
		consoleRevision: 0,
	});
	const out = applyHoldEvent(
		{
			commander: commander.state,
			requests: commander.requests,
			ladders: commander.ladders,
			ladderPending: emptyPending(),
		},
		world,
		{
			kind: "dock",
			galaxyIndex: 0,
			station: carrierKey(record.index, station.localCarrierId),
			at: world.gameTime,
			arc,
		},
	);
	return {
		envelope: reload({
			world: out.world,
			commander: {
				...commander,
				state: out.holdings.commander as typeof commander.state,
				requests: out.holdings.requests,
			},
		}),
		message: out.signals.message ? messageText(out.signals.message) : "",
	};
}

function reading({ world }: SaveEnvelope) {
	const wreck = missingShipmentWreck(
		world,
		makeSystem(record, world.gameTime),
		world.gameTime,
	);
	return wreck
		? missingShipmentReading(wreck, { x: 1e12, y: 0, z: 0 }, [])
		: null;
}

function recover(envelope: SaveEnvelope): SaveEnvelope {
	const now = envelope.world.gameTime;
	const system = makeSystem(record, now);
	const wreck = missingShipmentWreck(envelope.world, system, now)!;
	const beside = {
		pos: { ...wreck.pose.pos, x: wreck.pose.pos.x + 0.06 },
		vel: wreck.pose.vel,
	};
	const { commander } = envelope;
	let holdings = {
		commander: commander.state,
		requests: commander.requests,
		ladders: commander.ladders,
		ladderPending: emptyPending(),
	};
	let out = applyHoldEvent(holdings, envelope.world, {
		kind: "derelict-identify",
		system,
		shipPos: beside.pos,
		at: now,
	});
	for (const containerIndex of [0, 1, 2]) {
		const container = tetherPose(wreck.pose, containerIndex);
		out = applyHoldEvent(out.holdings, out.world, {
			kind: "wreck-scoop",
			key: wreck.key,
			galaxyIndex: 0,
			instanceOrdinal: wreck.row.instanceOrdinal,
			containerIndex,
			at: now,
			container,
			ship: container,
			gear: STOCK_SCOOP,
			bankE: 100,
		});
	}
	holdings = out.holdings as typeof holdings;
	return reload({
		world: out.world,
		commander: {
			...commander,
			state: holdings.commander,
			requests: holdings.requests,
		},
	});
}

test("the checkpoint is saved before the incident and replays one voyage", () => {
	const first = load(CHECKPOINT);
	const second = load(CHECKPOINT);
	expect(rowOf(first).phase).toBe("scheduled");
	expect(first.world.gameTime).toBeLessThan(binding.lossAtS);
	expect(rowOf(second).binding).toEqual(rowOf(first).binding);
	expect(reading(first)).toBeNull();
});

async function defence() {
	const from = load(CHECKPOINT);
	const flown = await intercept({ armed: from.world });
	flown.shootRaider(1e5);
	const save = () =>
		reload({ world: flown.world(), commander: from.commander });
	return { flown, save };
}

const defended = async (): Promise<SaveEnvelope> => (await defence()).save();

const unanswered = () => at(load(CHECKPOINT), AFTER_ATTACK_S);

const reported = (envelope: SaveEnvelope): SaveEnvelope => ({
	...envelope,
	world: recordDestinationReport(
		envelope.world,
		{ galaxy: 0, system: record.index, stationId: binding.to },
		envelope.world.gameTime,
	),
});

describe("the pilot fights off the attack", () => {
	test("the freighter delivers intact and leaves nothing to follow", async () => {
		const freed = await defended();
		expect(rowOf(freed).phase).toBe("freed");
		const home = reload(at(freed, deliveryDueS(rowOf(freed))!));
		expect(rowOf(home).timeline!.outcome).toBe("recovered");
		expect(rowOf(home).loss).toBeUndefined();
		expect(shortOf(home)).toBe(0);
		expect(reading(home)).toBeNull();
		expect(offered(home)).toEqual([]);
		const lines = shipmentHandoffs(
			home.world,
			port(binding.to),
			home.world.gameTime,
			{ freeT: 10, jumpRangeLy: 7 },
		).flatMap((h) => h.lines);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("got away");
		const docked = dock(home, binding.to);
		expect(docked.envelope.commander.requests.arcsById).toEqual({});
		expect(rowOf(docked.envelope).observations).toEqual(
			rowOf(home).observations,
		);
	});

	test("a second shot or a later load repeats no delivery", async () => {
		const { flown, save } = await defence();
		const freed = save();
		flown.game.stepRaider(DT, { fired: true, damage: 1e5 }, []);
		const again = save();
		expect(rowOf(again)).toEqual(rowOf(freed));
		const due = deliveryDueS(rowOf(freed))!;
		const home = at(again, due);
		expect(rowOf(home).timeline!.outcome).toBe("recovered");
		const later = at(reload(home), due + INCIDENT_WRECK_S);
		expect(rowOf(later)).toEqual(rowOf(home));
		expect(shortOf(later)).toBe(0);
		expect(later.commander.state.credits).toBe(home.commander.state.credits);
	});
});

describe("the pilot leaves the attack alone", () => {
	test("leaves a wreck, a beacon, a shortage and one report", () => {
		const lost = reported(unanswered());
		expect(rowOf(lost).phase).toBe("lost");
		expect(shortageDueAtS(binding)).toBeLessThan(lost.world.gameTime);
		expect(shortOf(lost)).toBeGreaterThan(0);
		const seen = reading(lost)!;
		expect(seen.identified).toBe(false);
		expect(wreckContact(seen)!.name).toBe("Distress beacon");
		expect(rowOf(lost).observations.map((o) => o.channel)).toEqual(["report"]);
		expect(rowOf(reported(reload(lost))).observations).toEqual(
			rowOf(lost).observations,
		);
	});

	const posted = (e: SaveEnvelope): SaveEnvelope => ({
		...e,
		world: quoteShipmentClaim(
			e.world,
			0,
			port(binding.to),
			e.world.gameTime,
			() => 40,
		),
	});
	const rescued = () => posted(press(recover(reported(unanswered())), "pod"));
	const refused = (e: SaveEnvelope, item: ShipmentStep, to?: string) =>
		expect(stored(press(e, item, to))).toBe(stored(e));

	test("is rescued and paid for late, each thing once", () => {
		const e = rescued();
		expect(rowOf(e).items.pod.state).toBe("handed-over");
		expect(e.commander.state.credits).toBe(
			load(CHECKPOINT).commander.state.credits,
		);
		const paid = press(e, "cargo");
		expect(paid.commander.state.credits).toBeGreaterThan(
			e.commander.state.credits,
		);
		expect(shortOf(paid)).toBeLessThan(shortOf(e));
		expect(offered(paid)).not.toContain("cargo");
		refused(paid, "cargo");
		expect(reload(paid).commander.state.credits).toBe(
			paid.commander.state.credits,
		);
	});

	test("a declined passage blocks nothing", () => {
		const e = rescued();
		expect(offered(e)).toContain("passage-accept");
		const declined = press(e, "passage-decline");
		expect(offered(declined)).not.toContain("passage-accept");
		refused(declined, "passage-accept");
		expect(offered(declined)).toContain("cargo");
		const done = press(press(declined, "recorder"), "cargo");
		expect(rowOf(done).resolvedAtS).toBeDefined();
		expect(rowOf(done).memory?.promises ?? []).toEqual([]);
	});

	test("voluntary passage brings the captain home once", () => {
		const accepted = press(rescued(), "passage-accept");
		const home = press(accepted, "passage-arrive", binding.from);
		const introductions = rowOf(home).memory!.facts.filter(
			(f) => f.id === "introduction",
		);
		expect(introductions).toHaveLength(1);
		refused(home, "passage-arrive", binding.from);
		expect(rowOf(reload(home))).toEqual(rowOf(home));
	});

	test("sharing the recording opens a different encounter, once", async () => {
		const shared = press(
			press(rescued(), "recording-copy"),
			"recording-merchant",
		);
		const first = dock(shared, binding.to);
		const tips = Object.entries(first.envelope.commander.requests.arcsById);
		expect(tips.map(([id]) => id)).toEqual([`followup:${incidentId}:buyer`]);
		expect(first.message).toContain("A tip from the merchant");
		const [, tip] = tips[0] as [string, { current: { requester: object } }];
		expect(tip.current.requester).not.toEqual({
			galaxyIndex: 0,
			carrierKey: carrierKey(record.index, refinery.localCarrierId),
		});
		const again = dock(reload(first.envelope), binding.to);
		expect(again.envelope.commander.requests.arcsById).toEqual(
			first.envelope.commander.requests.arcsById,
		);
		expect(again.envelope.commander.state.credits).toBe(
			first.envelope.commander.state.credits,
		);
		expect(rowOf(again.envelope).observations).toEqual(
			rowOf(first.envelope).observations,
		);

		const fought = dock(await defended(), binding.to).envelope;
		expect(fought.commander.requests.arcsById).toEqual({});
		expect(offered(fought)).not.toContain("recording-merchant");
	});
});

describe("the seeded controls", () => {
	const control = (system: number) => {
		const c = laterCase(system);
		const checkpoint = stored({
			world: c.armed,
			commander: newCommanderRecord("courier", { systemIndex: system }),
		});
		const run = (atS: number) => {
			const e = load(checkpoint);
			const world = advanceTo(e.world, atS);
			const found = missingShipmentWreck(world, makeSystem(c.record, atS), atS);
			return {
				row: c.rowOf(world),
				wreck: found,
				reload: c.rowOf(reload({ ...e, world }).world),
			};
		};
		return { run, early: run(c.binding.lossAtS + 20), c };
	};

	test("a failed drive leaves a whole ship and nothing to scoop", () => {
		const { run, early, c } = control(18);
		expect(early.row.cause).toBe("failure");
		expect(early.wreck!.damage).toBe("none");
		expect(early.wreck!.row.containers).toEqual([]);
		const late = run(c.binding.lossAtS + 2 * INCIDENT_WRECK_S);
		expect(late.row.timeline!.outcome).toBe("towed");
		expect(late.wreck).toBeNull();
		expect(late.reload).toEqual(late.row);
	});

	test("an accident leaves a crushed wreck and no attacker", () => {
		const { early } = control(24);
		expect(early.row.cause).toBe("accident");
		expect(early.row.attack).toBeUndefined();
		expect(early.wreck!.damage).toBe("collision");
		expect(early.wreck!.row.containers).toHaveLength(3);
		expect(early.reload).toEqual(early.row);
	});
});
