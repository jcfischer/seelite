import { describe, expect, test } from "bun:test";
import { CommsControl, type CommsHost } from "../src/comms-control";
import { carrierName } from "../src/carrier-name";
import { drawIncidentCause } from "../src/incident-cause";
import { deliveryDueS } from "../src/incident-time";
import { stoppedFreighter, stoppedFreighterFacts } from "../src/incident-radio";
import { hullWord, wreckContact } from "../src/long-range-scanner";
import {
	identifyShipmentWreck,
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { AID_ANSWERS, OFFER_AID } from "../src/pilot-lines";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { makeSystem } from "../src/sim";
import { v3 } from "../src/vec3";
import { advanceTo, type WorldState } from "../src/world-state";
import { laterCase } from "./helpers/later-case";
import { incident } from "./helpers/shipment-incident";
import { liveGame } from "./lib/game-methods";
import { offerAid } from "./helpers/offer-aid";

const SYSTEM = 18;
const { record, binding, armed, lost, found } = laterCase(SYSTEM);
const guided = incident(47, 2);
const systemAt = (world: WorldState) => makeSystem(record, world.gameTime);
const beside = (world: WorldState, offKm = 0.06) => {
	const { pos, vel } = missingShipmentWreck(
		world,
		systemAt(world),
		world.gameTime,
	)!.pose;
	return { pos: v3(pos.x + offKm, pos.y, pos.z), vel };
};
const crewOf = (world: WorldState) =>
	stoppedFreighter(world, systemAt(world), world.gameTime);
const reading = (world: WorldState) =>
	missingShipmentReading(
		missingShipmentWreck(world, systemAt(world), world.gameTime),
		beside(world).pos,
		[],
	)!;

test("the fixture's drawn cause is a mechanical failure", () => {
	expect(drawIncidentCause(47, binding, record.government)).toBe("failure");
});

test("every answer fits one line of the glass", () => {
	for (const line of Object.values(AID_ANSWERS))
		expect(line.length).toBeLessThanOrEqual(90);
	expect(OFFER_AID.say.length).toBeLessThanOrEqual(40);
});

test("the contact wears the name its crew gives, and only once it is found", () => {
	const { name } = crewOf(found)!.speaker.party;
	expect(name).toBe(carrierName(record.seed, binding.key, binding.instance));
	expect(wreckContact(reading(found))?.name).toBe(name);
	expect(hullWord(reading(found).damage)).toBe("Disabled");
	expect(wreckContact(reading(lost))).toBeNull();
	expect(wreckContact({ ...reading(lost), identified: true })?.name).toBe(
		"Disabled freighter",
	);
	const accident = laterCase(24);
	const wreck = accident.found;
	expect(
		missingShipmentWreck(
			wreck,
			makeSystem(accident.record, wreck.gameTime),
			wreck.gameTime,
		)?.name,
	).toBeUndefined();
});

test("a hull with no recorded damage is a derelict", () => {
	const { damage: _damage, name: _name, ...plain } = reading(lost);
	expect(hullWord()).toBe("Derelict");
	expect(wreckContact({ ...plain, identified: true })).toMatchObject({
		name: "Derelict freighter",
		condition: "destroyed",
	});
});

test("the Comms page lists the disabled ship once, at its distance, and no wreck", async () => {
	const listed = async (world: WorldState, where = record) => {
		const system = makeSystem(where, world.gameTime);
		const hull = missingShipmentWreck(world, system, world.gameTime)!;
		const { pos, vel } = hull.pose;
		const game = await liveGame("peopleNear", {
			world: {
				system,
				ship: { pos: v3(pos.x + 3, pos.y, pos.z), vel },
				gameTime: world.gameTime,
			},
			commerceWorld: world,
			trafficContacts: new Map(),
			raiderContact: { id: "raider" },
			raiderListed: false,
			tenderContact: { id: "tender" },
			tenderListed: false,
			trafficActorByKey: () => null,
			bodyFor: (id: string) =>
				id === hull.key ? { ...hull.pose, id, name: "", kind: "wreck" } : null,
		});
		return game.peopleNear();
	};
	const { party } = crewOf(found)!.speaker;
	const people = await listed(found);
	expect(people.map((p: { party: unknown }) => p.party)).toEqual([party]);
	expect(people[0].distanceKm).toBeCloseTo(3, 6);
	expect(await listed(lost)).toEqual([]);
	const accident = laterCase(24);
	expect(await listed(accident.found, accident.record)).toEqual([]);
	const raided = advanceTo(guided.reserved, guided.binding.lossAtS + 1);
	const system = makeSystem(guided.record, raided.gameTime);
	const { pos } = missingShipmentWreck(raided, system, raided.gameTime)!.pose;
	const seen = identifyShipmentWreck(raided, system, pos, [], raided.gameTime);
	expect(await listed(seen, guided.record)).toEqual([]);
});

describe("the crew", () => {
	test("answers only once the pilot has found the ship", () => {
		expect(crewOf(lost)).toBeNull();
		const crew = crewOf(found)!;
		const { key, instance, voyage } = binding;
		expect(crew.contactId).toBe(`${SYSTEM}:missing-freighter` as never);
		expect(crew.speaker.party).toEqual({
			id: `${key}#${instance}/${voyage}`,
			type: "ship",
			name: carrierName(record.seed, key, instance),
			does: "freighter",
		});
		expect(crew.speaker.opening[0]).toContain("Our drive has failed");
	});

	test("a wreck has nobody aboard to answer", () => {
		const at = guided.binding.lossAtS + 1;
		const wrecked = advanceTo(guided.reserved, at);
		const system = makeSystem(guided.record, at);
		const { pos } = missingShipmentWreck(wrecked, system, at)!.pose;
		const seen = identifyShipmentWreck(wrecked, system, pos, [], at);
		expect(missingShipmentWreck(seen, system, at)?.identified).toBe(true);
		expect(stoppedFreighter(seen, system, at)).toBeNull();
	});
});

describe("offering help on the radio", () => {
	let world = found;
	let ship = beside(found);
	let radio: CommsControl;
	const said: string[] = [];
	const host: CommsHost = {
		gameTime: () => world.gameTime,
		inFlight: () => true,
		fitted: () => true,
		onScreen: () => true,
		missileIncoming: () => false,
		who: () => ({ distanceKm: 0.06, onScanner: true, firedOn: false }),
		targetId: () => crewOf(world)?.contactId ?? null,
		reach: () => null,
		target: () => {
			const crew = crewOf(world);
			return (
				crew && {
					crewed: true,
					...crew,
					distanceKm: 0.06,
					attacked: false,
					busy: null,
				}
			);
		},
		facts: (party) =>
			stoppedFreighterFacts(
				world,
				systemAt(world),
				party,
				{ ship, gear: STOCK_SCOOP },
				world.gameTime,
			),
		requestDocking: () => "",
		answerDemand: () => "",
		hearReport: () => {},
		offerAid: () => {
			const offered = offerAid(
				world,
				systemAt(world),
				ship,
				STOCK_SCOOP,
				world.gameTime,
			);
			world = offered.world;
			return AID_ANSWERS[offered.answer];
		},
		shipSays: (text) => said.push(text),
		tone: () => {},
	};
	const open = (from: WorldState, offKm: number) => {
		world = from;
		ship = beside(from, offKm);
		radio = new CommsControl(host);
		radio.step(0);
		radio.talk();
		radio.step(20);
	};
	const rows = () => radio.screen()?.rows.map((r) => r.say) ?? [];

	test("the reply is there in scoop range, once, and starts the repair", () => {
		open(found, 0.06);
		expect(rows()).toEqual([OFFER_AID.say, "End the call"]);
		radio.talk();
		expect(radio.screen()?.line?.text).toBe(AID_ANSWERS.accepted);
		const helped = world.galaxies[0].missingShipments.find(
			(r) => r.binding.system === SYSTEM,
		)!;
		expect(helped.timeline?.aidAtS).toBe(found.gameTime);
		radio.step(20);
		expect(rows()).toEqual(["End the call"]);
	});

	test("the reply is not offered out of scoop range", () => {
		open(found, 5);
		expect(rows()).toEqual(["End the call"]);
	});

	test("drifting out of range while choosing is refused in words", () => {
		open(found, 0.06);
		ship = beside(found, 5);
		expect(host.offerAid("")).toBe(AID_ANSWERS["out-of-reach"]);
		expect(world).toBe(found);
	});

	test("another ship is offered nothing", () => {
		const other = { ...crewOf(found)!.speaker.party, id: "other#0/0" };
		ship = beside(found);
		world = found;
		expect(host.facts(other).own).toEqual({});
	});

	test("the crew itself is told that help is in reach, and nothing else", () => {
		ship = beside(found);
		world = found;
		const { party } = crewOf(found)!.speaker;
		expect(host.facts(party)).toEqual({
			own: { disabled: { text: party.name, fact: party.id } },
			record: {},
			reports: [],
			found: new Set(),
		});
		world = armed;
		expect(host.facts(party).own).toEqual({});
	});

	test("the crew's words follow the repair", () => {
		const { world: helped } = offerAid(
			found,
			systemAt(found),
			beside(found),
			STOCK_SCOOP,
			found.gameTime,
		);
		expect(crewOf(helped)!.speaker.opening[0]).toContain("repair is going");
		const due = deliveryDueS(
			helped.galaxies[0].missingShipments.find(
				(r) => r.binding.system === SYSTEM,
			)!,
		)!;
		const going = advanceTo(helped, due - 20);
		expect(crewOf(going)!.speaker.opening[0]).toContain("on a schedule");
		expect(crewOf(advanceTo(helped, due))).toBeNull();
	});
});
