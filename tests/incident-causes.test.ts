import { describe, expect, test } from "bun:test";
import { readDeficit, recordTrade } from "../src/deficits";
import { DOMAIN } from "../src/domains";
import { freighterCapacityT } from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import { COMMODITIES } from "../src/market";
import { adriftPose } from "../src/incident-adrift";
import type { AidAnswer } from "../src/incident-aid";
import {
	causeOf,
	drawIncidentCause,
	type IncidentCause,
	incidentCauseWeights,
} from "../src/incident-cause";
import {
	deliveryDueS,
	INCIDENT_APPROACH_S,
	INCIDENT_INTERVENTION_S,
	INCIDENT_REPAIR_S,
	INCIDENT_WRECK_S,
	incidentPhaseAt,
} from "../src/incident-time";
import { HULL_SPECS } from "../src/hull";
import { incidentEndLine, repairLine } from "../src/incident-history";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { wreckContact } from "../src/long-range-scanner";
import { selectMissingShipment } from "../src/missing-shipment";
import { recordDestinationReport } from "../src/missing-shipment-clues";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";
import { findShipment, memoryIncidentId } from "../src/missing-shipment-rows";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import {
	identifyShipmentWreck,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { AID_ANSWERS } from "../src/pilot-lines";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { makeSystem } from "../src/sim";
import { generateContents, placeBodies } from "../src/system";
import { TRAFFIC_STATION_EXCLUSION_KM } from "../src/station-traffic";
import { nextTrafficDepartureAtS } from "../src/station-traffic";
import { trafficPresence } from "../src/traffic-engagement";
import { dot, length, normalizeOr, sub, type Vec3, v3 } from "../src/vec3";
import {
	advanceTo,
	departShipmentSystem,
	effectiveCarrier,
	parseWorld,
	recordShipmentDeparture,
	reserveMissingShipment,
	serializeWorld,
	shipmentSearch,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";
import { countDown, incident } from "./helpers/shipment-incident";
import { offerAid } from "./helpers/offer-aid";

const galaxy = generateGalaxy(47, 0);
const rosterOf = (system: number) =>
	buildHaulerPlans(galaxy, system, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);

const guided = incident(47, 2);
const heardFirst = countDown(
	recordDestinationReport(
		advanceTo(guided.reserved, guided.due + 1),
		{ galaxy: 0, system: 2, stationId: guided.binding.to },
		guided.due + 1,
	),
);

interface Case {
	world: WorldState;
	id: string;
	row: MissingShipmentRow;
	system: number;
}

const laterIn = (system: number): Case | null => {
	const world = reserveMissingShipment(
		recordShipmentDeparture(heardFirst, 0, system),
		galaxy.systems[system],
		rosterOf(system),
	);
	const row = world.galaxies[0].missingShipments.find(
		(r) => r.binding.system === system,
	);
	return row ? { world, id: memoryIncidentId(row), row, system } : null;
};

const cases = new Map<IncidentCause, Case>();
for (const system of [18, 60, 85]) {
	const found = laterIn(system)!;
	cases.set(causeOf(found.row), found);
}
const caseOf = (cause: IncidentCause): Case => cases.get(cause)!;

const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
const rowIn = (world: WorldState, id: string) =>
	findShipment(world.galaxies[0], id)!;
const systemAt = (index: number, at: number) =>
	makeSystem(galaxy.systems[index], at);
const hullOf = (world: WorldState, system: number) =>
	missingShipmentWreck(world, systemAt(system, world.gameTime), world.gameTime);
const carrierOf = (world: WorldState, row: MissingShipmentRow) =>
	effectiveCarrier(world.galaxies[0], row.binding.key, world.gameTime);
const near = (world: WorldState, system: number, offKm = 0.06) => {
	const { pos, vel } = hullOf(world, system)!.pose;
	return { pos: v3(pos.x + offKm, pos.y, pos.z), vel: { ...vel } };
};
const identified = (world: WorldState, system: number) =>
	identifyShipmentWreck(
		world,
		systemAt(system, world.gameTime),
		near(world, system).pos,
		[],
		world.gameTime,
	);
const shortOf = (world: WorldState, row: MissingShipmentRow) => {
	const b = row.binding;
	const station = generateContents(galaxy.systems[b.system]).stations.find(
		(s) => s.id === b.to,
	)!;
	return readDeficit(
		world.galaxies[0].deficits,
		`${b.system}:${station.localCarrierId}` as never,
		b.good,
		world.gameTime / 60,
	);
};
const reportOf = (world: WorldState, id: string) =>
	shipmentHandoffs(world, null, world.gameTime).find((h) => h.incidentId === id)
		?.lines ?? [];

const failure = caseOf("failure");
const { lossAtS } = failure.row.binding;
const adrift = identified(
	advanceTo(failure.world, lossAtS + 30),
	failure.system,
);
const offer = (
	world: WorldState,
	ship: { pos: Vec3; vel: Vec3 } = near(world, failure.system),
): { world: WorldState; answer: AidAnswer } =>
	offerAid(
		world,
		systemAt(failure.system, world.gameTime),
		ship,
		STOCK_SCOOP,
		world.gameTime,
	);

describe("the draw", () => {
	test("the first case stays a pirate attack and stores no cause", () => {
		const row = guided.reserved.galaxies[0].missingShipments[0];
		expect("cause" in row).toBe(false);
		expect(causeOf(row)).toBe("piracy");
		const lost = guided.lost.galaxies[0].missingShipments[0];
		expect(lost.loss?.damage).toBe("pirate");
	});

	test("later voyages produce all three causes", () => {
		expect([...cases.keys()].sort()).toEqual(["accident", "failure", "piracy"]);
	});

	test("one voyage has one cause, whenever it is asked for", () => {
		for (const [cause, { row, system, world }] of cases) {
			const { government } = galaxy.systems[system];
			for (let i = 0; i < 3; i++)
				expect(drawIncidentCause(47, row.binding, government)).toBe(cause);
			const at = row.binding.lossAtS + 1;
			const direct = rowIn(advanceTo(world, at), memoryIncidentId(row));
			const saved = rowIn(advanceTo(reload(world), at), memoryIncidentId(row));
			expect(saved).toEqual(direct);
			expect(causeOf(direct)).toBe(cause);
		}
	});

	test("another voyage of the same ship draws for itself", () => {
		const { row, system } = failure;
		const { government } = galaxy.systems[system];
		const drawn = new Set(
			Array.from({ length: 40 }, (_, voyage) =>
				drawIncidentCause(47, { ...row.binding, voyage }, government),
			),
		);
		expect(drawn.size).toBe(3);
		const instances = new Set(
			Array.from({ length: 40 }, (_, instance) =>
				drawIncidentCause(47, { ...row.binding, instance }, government),
			),
		);
		expect(instances.size).toBe(3);
	});

	test("accident and failure weigh one; piracy grows with route and cargo", () => {
		const { binding } = failure.row;
		const quiet = incidentCauseWeights({ ...binding, tonnes: 0 }, 7);
		expect(quiet).toEqual({ piracy: 1, accident: 1, failure: 1 });
		const lawless = incidentCauseWeights({ ...binding, tonnes: 0 }, 0);
		expect(lawless.piracy).toBe(2);
		const loaded = incidentCauseWeights(
			{ ...binding, good: "Computers", tonnes: 1e6 },
			0,
		);
		expect(loaded.piracy).toBe(3);
		const holdT = freighterCapacityT(
			binding.systemSeed,
			binding.key,
			binding.instance,
			"freighter",
		);
		const worth = (good: string) =>
			incidentCauseWeights({ ...binding, good, tonnes: holdT / 2 }, 7).piracy;
		const price = (good: string) =>
			COMMODITIES.find((c) => c.name === good)!.basePrice;
		expect(worth("Luxuries")).toBe(1.5);
		expect(worth("Food")).toBeCloseTo(
			1 + price("Food") / price("Luxuries") / 2,
			10,
		);
		for (const { name, unit, illegal } of COMMODITIES)
			if (unit !== "t" || illegal) expect(worth(name)).toBe(1);
		expect(worth("no such good")).toBe(1);
	});

	test("the draw has a seed domain of its own", () => {
		const others = Object.entries(DOMAIN).filter(
			([name]) => name !== "SHIPMENT_CAUSE",
		);
		expect(others.map(([, tag]) => tag as number)).not.toContain(
			DOMAIN.SHIPMENT_CAUSE,
		);
	});

	test("a later case takes the earliest arrival, whatever it carries", () => {
		const search = shipmentSearch(
			heardFirst,
			galaxy.systems[failure.system],
			rosterOf(failure.system),
		)!;
		expect(search.later).toBe(true);
		const { later: _later, ...first } = search;
		const earliest = selectMissingShipment(search)!;
		const preferred = selectMissingShipment(first)!;
		expect(earliest.arrivalAtS).toBeLessThanOrEqual(preferred.arrivalAtS);
		expect(failure.row.binding.voyage).toBe(earliest.voyage);
		expect(
			shipmentSearch(guided.reserved, galaxy.systems[3], rosterOf(3))?.later,
		).toBeUndefined();
	});
});

describe("what each cause leaves", () => {
	test("an accident leaves a wreck with no recorded attacker", () => {
		const { world, id, row, system } = caseOf("accident");
		const lost = advanceTo(world, row.binding.lossAtS + 1);
		expect(rowIn(lost, id).loss).toMatchObject({
			damage: "accident",
			observation: { complete: false, attacker: "none recorded" },
		});
		expect(carrierOf(lost, row).condition).toBe("destroyed");
		const { episodes, knowledge } = lost.galaxies[0];
		expect(episodes[row.binding.key].initiating.cause).toEqual({
			causeKind: "collision",
			actorId: "unrecorded",
			playerRole: "none",
		});
		expect(knowledge[row.binding.key]).toBeUndefined();
		const wreck = hullOf(lost, system)!;
		expect(wreck.damage).toBe("collision");
		expect(wreck.row.containers).toHaveLength(3);
	});

	test("piracy leaves attack traces", () => {
		const { world, id, row, system } = caseOf("piracy");
		const lost = advanceTo(world, row.binding.lossAtS + 1);
		expect(rowIn(lost, id).loss).toMatchObject({
			damage: "pirate",
			observation: { attacker: "unidentified" },
		});
		expect(hullOf(lost, system)?.damage).toBe("attack");
	});

	test("a failure leaves an intact hull that holds still, and no second ship", () => {
		const hull = hullOf(adrift, failure.system)!;
		expect(hull.damage).toBe("none");
		expect(hull.row.containers).toEqual([]);
		expect(hull.poseAt(lossAtS + 4000).nose).toEqual(hull.pose.nose);
		expect(hull.poseAt(lossAtS + 4000).offset).toEqual(hull.pose.offset);
		expect(wreckContact(hull)).toMatchObject({
			name: hull.name,
			condition: "disabled",
		});
		const carrier = carrierOf(adrift, failure.row);
		expect(carrier.condition).toBe("repairing");
		expect(carrier.instanceOrdinal).toBe(failure.row.binding.instance);
		expect(trafficPresence(carrier)).toBe("absent");
		expect(rowIn(adrift, failure.id).loss?.observation.attacker).toBe(
			"none recorded",
		);
	});
});

describe("aid", () => {
	test("in scoop range it repairs the ship, which then arrives and delivers", () => {
		const aided = offer(adrift);
		expect(aided.answer).toBe("accepted");
		const row = rowIn(aided.world, failure.id);
		expect(row.timeline).toEqual({
			intervention: "aid",
			aidAtS: lossAtS + 30,
		});
		const due = deliveryDueS(row)!;
		expect(due).toBeCloseTo(
			lossAtS + 30 + INCIDENT_REPAIR_S + INCIDENT_APPROACH_S,
			6,
		);
		expect(incidentPhaseAt(row, due - 1)).toBe("recovering");

		const before = advanceTo(aided.world, due - 1);
		expect(shortOf(before, row)).toBeGreaterThan(0);
		expect(rowIn(before, failure.id).timeline?.outcome).toBeUndefined();
		const after = advanceTo(aided.world, due);
		expect(shortOf(after, row)).toBeLessThan(0.01);
		const done = rowIn(after, failure.id);
		expect(done.timeline?.outcome).toBe("recovered");
		expect(done.resolvedAtS).toBe(due);
		expect(hullOf(after, failure.system)).toBeNull();
		expect(reportOf(after, failure.id).join(" ")).toContain(
			`${Math.round(due)} s`,
		);
	});

	test("the pilot's part in it is kept as assistance", () => {
		const { world } = offer(adrift);
		const { knowledge, episodes } = world.galaxies[0];
		const { key } = failure.row.binding;
		expect(episodes[key].latest).toMatchObject({
			kind: "recovery-change",
			cause: {
				causeKind: "distress-aid",
				actorId: "player",
				playerRole: "assisted",
			},
		});
		expect(knowledge[key]).toBeDefined();
	});

	test("a save between the offer and the arrival changes nothing", () => {
		const { world } = offer(adrift);
		const due = deliveryDueS(rowIn(world, failure.id))!;
		for (const cut of [lossAtS + 31, lossAtS + 600, due - 1]) {
			const saved = reload(advanceTo(world, cut));
			expect(saved.galaxies[0].missingShipments).toEqual(
				advanceTo(world, cut).galaxies[0].missingShipments,
			);
			expect(serializeWorld(advanceTo(saved, due + 5))).toEqual(
				serializeWorld(advanceTo(advanceTo(world, cut), due + 5)),
			);
		}
	});

	test("a delivery makes up only what is still missing", () => {
		const { world, id, binding } = {
			world: offer(adrift).world,
			id: failure.id,
			binding: failure.row.binding,
		};
		const due = deliveryDueS(rowIn(world, id))!;
		const key = `${binding.system}:${
			generateContents(galaxy.systems[binding.system]).stations.find(
				(s) => s.id === binding.to,
			)!.localCarrierId
		}` as never;
		const traded = (units: number, at: number) => {
			const now = advanceTo(world, at);
			const holdT = 200;
			const deficits = recordTrade(now.galaxies[0].deficits, key, {
				goodName: binding.good,
				units,
				gameTimeMin: at / 60,
				holdT,
			});
			return {
				...now,
				galaxies: now.galaxies.map((env, i) =>
					i ? env : { ...env, deficits },
				),
			};
		};
		const filled = traded(-1, due - 10);
		expect(shortOf(filled, failure.row)).toBeGreaterThan(0);
		expect(shortOf(advanceTo(filled, due), failure.row)).toBeCloseTo(0, 6);
		const surplus = traded(-3 * binding.tonnes, due - 10);
		const over = shortOf(surplus, failure.row);
		expect(over).toBeLessThan(0);
		expect(shortOf(advanceTo(surplus, due), failure.row)).toBeCloseTo(over, 0);
		const others = traded(30, due - 10);
		const left = shortOf(advanceTo(others, due), failure.row);
		expect(left).toBeGreaterThan(0);
		expect(left).toBeLessThan(shortOf(others, failure.row) - 1);
	});

	test("small steps and one long step agree", () => {
		const { world } = offer(adrift);
		const end = deliveryDueS(rowIn(world, failure.id))! + 90;
		let steps = world;
		while (steps.gameTime < end)
			steps = advanceTo(steps, Math.min(end, steps.gameTime + 37));
		const once = advanceTo(world, end);
		expect(rowIn(steps, failure.id)).toEqual(rowIn(once, failure.id));
		expect(shortOf(steps, failure.row)).toBeCloseTo(
			shortOf(once, failure.row),
			9,
		);
	});

	test("a second offer changes nothing", () => {
		const { world } = offer(adrift);
		const again = offer(advanceTo(world, lossAtS + 200));
		expect(again.answer).toBe("under-way");
		expect(rowIn(again.world, failure.id).timeline?.aidAtS).toBe(lossAtS + 30);
		expect(offer(reload(world)).answer).toBe("under-way");
	});

	test("too far, too fast or without a scoop is refused", () => {
		const hull = near(adrift, failure.system);
		for (const ship of [
			near(adrift, failure.system, 0.2),
			{ ...hull, vel: v3(hull.vel.x + 0.3, hull.vel.y, hull.vel.z) },
		]) {
			const refused = offer(adrift, ship);
			expect(refused.answer).toBe("out-of-reach");
			expect(refused.world).toBe(adrift);
		}
		const bare = offerAid(
			adrift,
			systemAt(failure.system, adrift.gameTime),
			hull,
			{ scoopRadiusKm: 0, scoopSpeedKms: 0 },
			adrift.gameTime,
		);
		expect(bare.answer).toBe("out-of-reach");
	});

	test("the reach is the hull's bounding sphere and the scoop, to the metre", () => {
		const { pose } = hullOf(adrift, failure.system)!;
		const { beamKm, heightKm, lengthKm } = HULL_SPECS.freighter.env;
		const hullKm = Math.hypot(beamKm, heightKm, lengthKm) / 2;
		const ship = {
			pos: v3(pose.pos.x + 0.125, pose.pos.y, pose.pos.z),
			vel: v3(pose.vel.x + 0.125, pose.vel.y, pose.vel.z),
		};
		const awayKm = length(sub(pose.pos, ship.pos));
		const kms = length(sub(pose.vel, ship.vel));
		const answer = (scoopRadiusKm: number, scoopSpeedKms: number, at = ship) =>
			offerAid(
				adrift,
				systemAt(failure.system, adrift.gameTime),
				at,
				{ ...STOCK_SCOOP, scoopRadiusKm, scoopSpeedKms },
				adrift.gameTime,
			).answer;
		const reachKm = awayKm - hullKm;
		expect(answer(reachKm, kms)).toBe("accepted");
		expect(answer(reachKm - 1e-3, kms)).toBe("out-of-reach");
		expect(answer(reachKm, kms - 1e-3)).toBe("out-of-reach");
		expect(answer(0, 1, { pos: pose.pos, vel: pose.vel })).toBe("out-of-reach");
	});

	test("nobody answers from a ship not yet found, or where there is none", () => {
		const unseen = advanceTo(failure.world, lossAtS + 30);
		expect(offer(unseen, near(unseen, failure.system))).toEqual({
			world: unseen,
			answer: "nobody",
		});
		const elsewhere = near(unseen, failure.system);
		expect(offer(failure.world, elsewhere).answer).toBe("nobody");
	});

	test("it flies its route again at the first departure after it could be home", () => {
		const { world } = offer(adrift);
		const { key, arrivalAtS, completedAtS } = failure.row.binding;
		const actor = rosterOf(failure.system).find((a) => a.key === key)!;
		const homeAtS =
			lossAtS +
			30 +
			INCIDENT_REPAIR_S +
			INCIDENT_APPROACH_S +
			(completedAtS - arrivalAtS);
		const again = nextTrafficDepartureAtS(actor.schedule, homeAtS);
		expect(again).toBeGreaterThanOrEqual(homeAtS);
		const flying = (at: number) =>
			trafficPresence(carrierOf(advanceTo(world, at), failure.row));
		expect(flying(again - 1)).toBe("absent");
		expect(flying(again + 1)).toBe("flying");
	});

	test("a wreck cannot be helped", () => {
		const { world, row, system } = caseOf("accident");
		const lost = identified(advanceTo(world, row.binding.lossAtS + 1), system);
		const refused = offerAid(
			lost,
			systemAt(system, lost.gameTime),
			near(lost, system),
			STOCK_SCOOP,
			lost.gameTime,
		);
		expect(refused).toEqual({ world: lost, answer: "nobody" });
	});

	test("the repaired ship flies its own approach from where it lay", () => {
		const { world } = offer(adrift);
		const restart = lossAtS + 30 + INCIDENT_REPAIR_S;
		const lying = hullOf(advanceTo(world, restart - 0.01), failure.system)!;
		const going = hullOf(advanceTo(world, restart + 0.01), failure.system)!;
		expect(lying.damage).toBe("none");
		expect(lying.row).toEqual({
			instanceOrdinal: failure.row.binding.instance,
			stored: true,
			containers: [],
		});
		expect(going.damage).toBe("under-way");
		const gap = (a: Vec3, b: Vec3) =>
			Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
		expect(gap(lying.pose.offset, going.pose.offset)).toBeLessThan(0.1);
		const engines = HULL_SPECS.freighter.thrustMN / HULL_SPECS.freighter.massT;
		const second = hullOf(advanceTo(world, restart + 1), failure.system)!;
		const base = hullOf(advanceTo(world, restart), failure.system)!.pose.vel;
		expect(gap(second.pose.vel, base)).toBeGreaterThan(0);
		expect(gap(second.pose.vel, base)).toBeLessThan(engines);
		const later = hullOf(advanceTo(world, restart + 30), failure.system)!;
		const range = (o: Vec3) => Math.hypot(o.x, o.y, o.z);
		expect(range(later.pose.offset)).toBeLessThan(range(going.pose.offset) - 1);
		const clearKm = Math.min(
			...Array.from({ length: 60 }, (_, s) =>
				range(later.poseAt(restart + s).offset),
			),
		);
		expect(clearKm).toBeGreaterThan(TRAFFIC_STATION_EXCLUSION_KM);
		const [t0, t1] = [restart + 30, restart + 30.1];
		const [p0, p1] = [later.poseAt(t0), later.poseAt(t1)];
		expect(gap(p0.pos, p1.pos) / (t1 - t0)).toBeCloseTo(
			Math.hypot(p0.vel.x, p0.vel.y, p0.vel.z),
			1,
		);
		expect(wreckContact(later)?.condition).toBe("operational");
	});

	test("the course never comes nearer the station than its corridor opens", () => {
		const system = 55;
		const { world, row } = laterIn(system)!;
		expect(row.cause).toBe("failure");
		const { binding } = row;
		const at = binding.lossAtS + 30;
		const seen = identified(advanceTo(world, at), system);
		const { world: helped } = offerAid(
			seen,
			systemAt(system, at),
			near(seen, system),
			STOCK_SCOOP,
			at,
		);
		const away = [];
		for (let s = 0; s <= INCIDENT_APPROACH_S; s++) {
			const now = at + INCIDENT_REPAIR_S + s;
			const place = systemAt(system, now);
			const { pos } = adriftPose(
				helped.seed,
				place,
				rowIn(helped, memoryIncidentId(row)),
				now,
			);
			away.push(
				length(
					sub(
						pos,
						placeBodies(place.contents, now).find((b) => b.id === binding.to)!
							.pos,
					),
				),
			);
		}
		expect(away[0]).toBeGreaterThan(40);
		expect(Math.min(...away)).toBeGreaterThan(TRAFFIC_STATION_EXCLUSION_KM);
	});

	test("it turns from the way it lay to the way it flies in a quarter minute", () => {
		const { world } = offer(adrift);
		const restart = lossAtS + 30 + INCIDENT_REPAIR_S;
		const { poseAt } = hullOf(advanceTo(world, restart + 1), failure.system)!;
		const lay = poseAt(restart - 1).nose;
		const offBy = (a: Vec3, b: Vec3) =>
			(Math.acos(Math.min(1, dot(a, b))) * 180) / Math.PI;
		expect(offBy(lay, poseAt(restart + 0.05).nose)).toBeLessThan(2);
		const [a, b] = [poseAt(restart + 20), poseAt(restart + 20.01)];
		const flown = normalizeOr(sub(b.offset, a.offset), lay);
		expect(offBy(a.nose, flown)).toBeLessThan(0.1);
		expect(offBy(a.nose, lay)).toBeGreaterThan(5);
	});

	test("two disabled ships keep their own courses", () => {
		const other = laterIn(46)!;
		expect(other.row.cause).toBe("failure");
		const lostThere = advanceTo(other.world, other.row.binding.lossAtS + 1);
		const poseOf = () => hullOf(adrift, failure.system)!.pose.offset;
		const first = poseOf();
		const there = hullOf(lostThere, 46)!.pose;
		const { lossAtS: stoppedAtS, to } = other.row.binding;
		const station = placeBodies(
			systemAt(46, stoppedAtS).contents,
			stoppedAtS,
		).find((b) => b.id === to)!;
		expect(there.offset).toEqual(
			sub(rowIn(lostThere, other.id).loss!.pos, station.pos),
		);
		expect(poseOf()).toEqual(first);
	});

	test("the answer names how long the repair takes", () => {
		expect(AID_ANSWERS.accepted).toContain(`${INCIDENT_REPAIR_S / 60} minutes`);
	});
});

describe("without aid", () => {
	const towAt = lossAtS + INCIDENT_WRECK_S;

	test("a disabled ship is not lost at two minutes and is towed at the end", () => {
		const early = rowIn(
			advanceTo(adrift, lossAtS + INCIDENT_INTERVENTION_S),
			failure.id,
		);
		expect(early.timeline).toEqual({});
		expect(incidentPhaseAt(early, lossAtS + 200)).toBe("adrift");
		const last = advanceTo(adrift, towAt - 1);
		expect(hullOf(last, failure.system)).not.toBeNull();
		const towed = advanceTo(adrift, towAt);
		const row = rowIn(towed, failure.id);
		expect(row.timeline).toEqual({ intervention: "none", outcome: "towed" });
		expect(row.resolvedAtS).toBe(towAt);
		expect(incidentPhaseAt(row, towAt)).toBe("expired");
		expect(hullOf(towed, failure.system)).toBeNull();
		expect(rowIn(reload(towed), failure.id)).toEqual(row);
	});

	test("the same ship flies again after the tow, and no wreck is left", () => {
		const later = advanceTo(adrift, towAt + 4000);
		const carrier = carrierOf(later, failure.row);
		expect(carrier).toMatchObject({
			condition: "operational",
			instanceOrdinal: failure.row.binding.instance,
		});
	});

	test("a failure nobody heard of still ends in a tow when the pilot leaves", () => {
		const left = departShipmentSystem(
			advanceTo(failure.world, lossAtS + 30),
			0,
			200,
		);
		expect(findShipment(left.galaxies[0], failure.id)).toBeUndefined();
		const later = advanceTo(left, towAt + 4000);
		expect(carrierOf(later, failure.row).condition).toBe("operational");
	});

	test("the cargo never arrived, so its shortage stands", () => {
		const due = shortageDueAtS(failure.row.binding);
		expect(shortOf(advanceTo(adrift, due + 1), failure.row)).toBeGreaterThan(0);
	});
});

describe("the history report", () => {
	const ended = (cause: IncidentCause, seen: boolean) => {
		const { world, id, row, system } = caseOf(cause);
		const at = shortageDueAtS(row.binding) + 1;
		const told = recordDestinationReport(
			advanceTo(world, at),
			{ galaxy: 0, system, stationId: row.binding.to },
			at,
		);
		const end = row.binding.lossAtS + INCIDENT_WRECK_S;
		const world2 = seen ? identified(told, system) : told;
		const lines = reportOf(advanceTo(world2, end + 10), id);
		return { end, dated: lines.filter((l) => l.startsWith("Closed at")) };
	};

	test("each ending writes one dated line", () => {
		for (const cause of cases.keys())
			for (const seen of [true, false]) {
				const { end, dated } = ended(cause, seen);
				expect(dated).toHaveLength(1);
				expect(dated[0]).toContain(`${Math.round(end)} s`);
			}
	});

	test("the Journal says when a helped ship is due, and only until it arrives", () => {
		const { world } = offer(adrift);
		const helped = rowIn(world, failure.id);
		const due = deliveryDueS(helped)!;
		expect(repairLine(helped, "LAISTI")).toBe(
			`You helped the disabled freighter at ${Math.round(lossAtS + 30)} s. It is due at LAISTI at ${Math.round(due)} s.`,
		);
		expect(incidentEndLine(helped, "LAISTI")).toBeNull();
		const arrived = rowIn(advanceTo(world, due + 1), failure.id);
		expect(repairLine(arrived, "LAISTI")).toBeNull();
		expect(incidentEndLine(arrived, "LAISTI")).toContain("Arrived at");
		const waiting = rowIn(adrift, failure.id);
		expect(repairLine(waiting, "LAISTI")).toBeNull();
		expect(incidentEndLine(waiting, "LAISTI")).toBeNull();
		expect(repairLine(failure.row, "LAISTI")).toBeNull();
	});

	test("how a wreck was lost is named only by a pilot who saw the hull", () => {
		expect(ended("piracy", true).dated[0]).toContain("incoming fire");
		expect(ended("accident", true).dated[0]).toContain("collision");
		const unseen = (cause: IncidentCause) => {
			const { end, dated } = ended(cause, false);
			return dated[0].replace(`${Math.round(end)}`, "T");
		};
		expect(unseen("piracy")).toBe(unseen("accident"));
		expect(incidentEndLine(caseOf("accident").row, "LAISTI")).toBeNull();
		expect(unseen("piracy")).toBe(
			"Closed at T s: the freighter was never found. Cause unknown.",
		);
	});

	test("a ship brought home is news to everyone who heard it was missing", () => {
		const { dated } = ended("failure", false);
		expect(dated).toHaveLength(1);
		expect(dated[0]).toContain("Its crew is safe");
	});
});

describe("saved rows", () => {
	const edited = (
		world: WorldState,
		id: string,
		change: (row: any) => void,
	) => {
		const saved = JSON.parse(JSON.stringify(serializeWorld(world)));
		const row = saved.galaxies[0].missingShipments.find(
			(r: MissingShipmentRow) => memoryIncidentId(r) === id,
		);
		change(row);
		return () => parseWorld(saved);
	};
	const { world: aided } = offer(adrift);
	const recovered = advanceTo(
		aided,
		deliveryDueS(rowIn(aided, failure.id))! + 1,
	);
	const towed = advanceTo(adrift, lossAtS + INCIDENT_WRECK_S + 1);

	test("an unedited row is accepted", () => {
		for (const world of [adrift, aided, recovered, towed])
			expect(edited(world, failure.id, () => {})).not.toThrow();
	});

	test.each<[string, WorldState, (row: any) => void]>([
		["an unknown cause", adrift, (r) => (r.cause = "sabotage")],
		["a cause its damage denies", adrift, (r) => (r.cause = "accident")],
		["damage without its cause", adrift, (r) => delete r.cause],
		[
			"an attacker on a failure",
			adrift,
			(r) => (r.loss.observation.attacker = "unidentified"),
		],
		["no timeline", adrift, (r) => delete r.timeline],
		["a held item", adrift, (r) => (r.items.pod.state = "held")],
		["aid before the loss", aided, (r) => (r.timeline.aidAtS = lossAtS - 1)],
		["aid before the pilot came", aided, (r) => (r.timeline.aidAtS -= 1)],
		["aid still to come", aided, (r) => (r.timeline.aidAtS += 1)],
		["aid with no time", aided, (r) => delete r.timeline.aidAtS],
		["aid nobody gave", aided, (r) => (r.timeline.intervention = "none")],
		[
			"an arrival still to come",
			aided,
			(r) => {
				r.timeline.outcome = "recovered";
				r.resolvedAtS = aided.gameTime;
			},
		],
		[
			"a lost ship that was saved",
			recovered,
			(r) => (r.timeline.outcome = "lost"),
		],
		["a wrong arrival", recovered, (r) => (r.resolvedAtS -= 1)],
		["a missed arrival", recovered, (r) => delete r.resolvedAtS],
		["a tow after aid", recovered, (r) => (r.timeline.outcome = "towed")],
		["a wrong tow", towed, (r) => (r.resolvedAtS += 1)],
		[
			"a tow and an expiry",
			towed,
			(r) => (r.timeline.expiredAtS = r.resolvedAtS),
		],
	])("%s is refused", (_name, world, change) => {
		expect(edited(world, failure.id, change)).toThrow("missing shipment");
	});

	test("a disabled row refuses every ending and claim it cannot have", () => {
		const refuses = (
			world: WorldState,
			change: (row: any) => void,
			gameTime = world.gameTime,
		) => {
			const saved = JSON.parse(JSON.stringify(serializeWorld(world)));
			saved.gameTime = gameTime;
			change(
				saved.galaxies[0].missingShipments.find(
					(r: MissingShipmentRow) => memoryIncidentId(r) === failure.id,
				),
			);
			expect(() => parseWorld(saved)).toThrow(/missing shipment|memory/);
		};
		const end = lossAtS + INCIDENT_WRECK_S;
		refuses(adrift, (r) => (r.claim = { rewardCr: 1 }));
		refuses(adrift, (r) => (r.timeline.intervention = "none"));
		refuses(adrift, (r) => (r.resolvedAtS = adrift.gameTime));
		refuses(towed, (r) => delete r.timeline.intervention);
		refuses(towed, (r) => delete r.resolvedAtS);
		refuses(adrift, (r) => {
			r.timeline = { intervention: "none", outcome: "towed" };
			r.resolvedAtS = end;
		});
		refuses(adrift, (r) => (r.memory = { extra: 1 }));
		refuses(adrift, (r) => {
			r.cause = "sabotage";
			r.loss.damage = "sabotage";
		});
		refuses(failure.world, (r) => (r.cause = "sabotage"));
		const aidAt = (aidAtS: number) => (r: any) =>
			(r.timeline = { intervention: "aid", aidAtS });
		refuses(adrift, aidAt(end), end + 1);
		refuses(adrift, aidAt(end + 1), end + 1);
		const saved = JSON.parse(JSON.stringify(serializeWorld(adrift)));
		saved.gameTime = end;
		aidAt(end - 1)(saved.galaxies[0].missingShipments.at(-1));
		expect(() => parseWorld(saved)).toThrow("integrity check failed");
	});

	test("a pirate row refuses aid and an accident's words", () => {
		const { world, id, row } = caseOf("piracy");
		const lost = advanceTo(world, row.binding.lossAtS + 200);
		expect(
			edited(lost, id, (r) => {
				r.timeline = { intervention: "aid", aidAtS: row.binding.lossAtS + 5 };
			}),
		).toThrow("missing shipment");
		expect(
			edited(lost, id, (r) => {
				r.loss.observation.attacker = "none recorded";
			}),
		).toThrow("missing shipment");
	});
});
