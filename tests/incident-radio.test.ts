import { describe, expect, test } from "bun:test";
import { CommsControl, type CommsHost } from "../src/comms-control";
import { carrierName } from "../src/carrier-name";
import { generateGalaxy } from "../src/galaxy";
import { offerIncidentAid } from "../src/incident-aid";
import { drawIncidentCause } from "../src/incident-cause";
import { deliveryDueS } from "../src/incident-time";
import { stoppedFreighter, stoppedFreighterFacts } from "../src/incident-radio";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { recordDestinationReport } from "../src/missing-shipment-clues";
import {
	identifyShipmentWreck,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { AID_ANSWERS, OFFER_AID } from "../src/pilot-lines";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { makeSystem } from "../src/sim";
import { generateContents } from "../src/system";
import { v3 } from "../src/vec3";
import {
	advanceTo,
	reserveMissingShipment,
	type WorldState,
} from "../src/world-state";
import { countDown, incident } from "./helpers/shipment-incident";

const SYSTEM = 18;
const record = generateGalaxy(47, 0).systems[SYSTEM];
const guided = incident(47, 2);
const armed = reserveMissingShipment(
	countDown(
		recordDestinationReport(
			advanceTo(guided.reserved, guided.due + 1),
			{ galaxy: 0, system: 2, stationId: guided.binding.to },
			guided.due + 1,
		),
	),
	record,
	buildHaulerPlans(generateGalaxy(47, 0), SYSTEM, (i) =>
		generateContents(generateGalaxy(47, 0).systems[i]),
	).map((p) => p.actor),
);
const row = armed.galaxies[0].missingShipments.find(
	(r) => r.binding.system === SYSTEM,
)!;
const lost = advanceTo(armed, row.binding.lossAtS + 20);
const systemAt = (world: WorldState) => makeSystem(record, world.gameTime);
const beside = (world: WorldState, offKm = 0.06) => {
	const { pos, vel } = missingShipmentWreck(
		world,
		systemAt(world),
		world.gameTime,
	)!.pose;
	return { pos: v3(pos.x + offKm, pos.y, pos.z), vel };
};
const found = identifyShipmentWreck(
	lost,
	systemAt(lost),
	beside(lost).pos,
	[],
	lost.gameTime,
);
const crewOf = (world: WorldState) =>
	stoppedFreighter(world, systemAt(world), world.gameTime);

test("the fixture's drawn cause is a mechanical failure", () => {
	expect(drawIncidentCause(47, row.binding, record.government)).toBe("failure");
});

test("every answer fits one line of the glass", () => {
	for (const line of Object.values(AID_ANSWERS))
		expect(line.length).toBeLessThanOrEqual(90);
	expect(OFFER_AID.say.length).toBeLessThanOrEqual(40);
});

describe("the crew", () => {
	test("answers only once the pilot has found the ship", () => {
		expect(crewOf(lost)).toBeNull();
		const crew = crewOf(found)!;
		const { key, instance, voyage } = row.binding;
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
		offerAid: () => {
			const offered = offerIncidentAid(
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
		const { world: helped } = offerIncidentAid(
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
