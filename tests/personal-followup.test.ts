import { describe, expect, test } from "bun:test";
import { arcsOnDock, messageText } from "../src/arc-play";
import { type JournalArc, MAX_OPEN_ARCS } from "../src/arc-journal";
import { followUpsAt } from "../src/follow-up";
import { needAt } from "../src/arcs";
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
import { recordTrade } from "../src/deficits";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import { reachable } from "../src/galaxy-route";
import { generateGalaxy } from "../src/galaxy";
import { applyHoldEvent, type Holdings } from "../src/holdings";
import { HULL_SPECS } from "../src/hull";
import { emptyPending } from "../src/ladder";
import { canPostJobs, cargoOf } from "../src/jobs";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import { journalBody, journalSections } from "../src/requests-view";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import { StationBoard, type BoardFacts } from "../src/station-board";
import { makeSystem } from "../src/sim";
import { scoopCargo } from "../src/station-commerce";
import { generateContents } from "../src/system";
import { identifyMissingShipment, type WorldState } from "../src/world-state";
import { incident } from "./helpers/shipment-incident";

const rescue = incident(47, 2);
const galaxy = generateGalaxy(47, 0);
const jumpLy = HULL_SPECS.courier.tankLy;
const incidentId = memoryIncidentId(
	rescue.lost.galaxies[0].missingShipments[0],
);
const remote = reachable(galaxy.systems, rescue.record, jumpLy).flatMap(
	(record) =>
		generateContents(record)
			.stations.filter(canPostJobs)
			.map((station) => ({ record, station })),
);
const short = remote[0];
const shortKey = carrierKey(short.record.index, short.station.localCarrierId);

const siteOf = (stationId: string, record = rescue.record) => ({
	record,
	station: generateContents(record).stations.find((s) => s.id === stationId)!,
});
const home = siteOf(rescue.binding.from);
const refinery = siteOf(rescue.binding.to);

interface Game {
	holdings: Holdings;
	world: WorldState;
	message: string;
}

const needy = (world: WorldState): WorldState => {
	const w = structuredClone(world);
	w.galaxies[0].deficits = recordTrade(w.galaxies[0].deficits, shortKey, {
		goodName: "Food",
		units: 30,
		gameTimeMin: w.gameTime / 60,
		holdT: 20,
	});
	return w;
};

const fresh = (at = rescue.due + 120): Game => {
	const world = structuredClone(
		identifyMissingShipment(
			rescue.lost,
			0,
			incidentId,
			rescue.due + 60,
			"visual",
		),
	);
	world.gameTime = at;
	world.galaxies[0].missingShipments[0].items.pod.state = "held";
	world.galaxies[0].missingShipments[0].items.recorder.state = "held";
	const commander = newCommanderRecord("courier", { systemIndex: 2 });
	return {
		world: needy(world),
		holdings: {
			commander: commander.state,
			requests: commander.requests,
			ladders: commander.ladders,
			ladderPending: emptyPending(),
		},
		message: "",
	};
};

const envelopeOf = (g: Game): SaveEnvelope => {
	const commander = newCommanderRecord("courier", { systemIndex: 2 });
	commander.state = g.holdings.commander as typeof commander.state;
	commander.requests = g.holdings.requests;
	return { world: g.world, commander };
};
const reload = (g: Game): Game => {
	const e = parseSave(JSON.parse(JSON.stringify(serializeSave(envelopeOf(g)))));
	return {
		world: e.world,
		holdings: {
			...g.holdings,
			commander: e.commander.state,
			requests: e.commander.requests,
		},
		message: "",
	};
};

const factsAt = (g: Game, site: typeof home): BoardFacts => ({
	systems: galaxy.systems,
	system: makeSystem(site.record, g.world.gameTime),
	station: site.station,
	commerceWorld: g.world,
	requests: g.holdings.requests,
	gameTimeS: g.world.gameTime,
	jumpRangeLy: jumpLy,
	holdT: 40,
	relayLive: false,
	consoleRevision: 0,
});
const playAt = (g: Game, site: typeof home) =>
	new StationBoard().play(factsAt(g, site));

const apply = (g: Game, event: Parameters<typeof applyHoldEvent>[2]): Game => {
	const out = applyHoldEvent(g.holdings, g.world, event);
	return {
		holdings: out.holdings,
		world: out.world,
		message: out.signals.message ? messageText(out.signals.message) : "",
	};
};
const dockAt = (g: Game, site: typeof home) =>
	apply(g, {
		kind: "dock",
		galaxyIndex: 0,
		station: carrierKey(site.record.index, site.station.localCarrierId),
		at: g.world.gameTime,
		arc: playAt(g, site),
	});
const handOver = (
	g: Game,
	item:
		| "pod"
		| "passage-accept"
		| "passage-arrive"
		| "recording-copy"
		| "recording-merchant"
		| "recording-authority",
	site: typeof home,
) => {
	const moved = apply(g, {
		kind: "shipment",
		transfer: {
			galaxy: 0,
			incidentId,
			item,
			port: {
				galaxy: 0,
				system: site.record.index,
				stationId: site.station.id,
				hostile: false,
			},
		},
		at: g.world.gameTime,
	});
	expect(moved.world).not.toBe(g.world);
	const tipped = apply(moved, {
		kind: "tips",
		arc: playAt(moved, site),
		at: moved.world.gameTime,
	});
	return tipped;
};

const rescued = (g = fresh()): Game =>
	handOver(
		handOver(handOver(g, "pod", refinery), "passage-accept", refinery),
		"passage-arrive",
		home,
	);
const sold = (g = fresh()): Game =>
	handOver(
		handOver(g, "recording-copy", refinery),
		"recording-merchant",
		refinery,
	);

const CAPTAIN = `followup:${incidentId}:captain`;
const BUYER = `followup:${incidentId}:buyer`;

const press = (
	g: Game,
	site: typeof home,
	action: string,
	id: string,
): Game => {
	const pressed = new StationBoard().pressed(factsAt(g, site), id);
	const terms = g.holdings.requests.byId[id]?.terms;
	return apply(g, {
		kind: "settlement",
		action,
		id,
		offer: pressed.offer ?? terms ?? null,
		arc: action === "report" ? playAt(g, site) : undefined,
		arcStepFor: action === "accept" ? pressed.arcId : undefined,
		docked: {
			galaxyIndex: 0,
			carrierKey: carrierKey(site.record.index, site.station.localCarrierId),
		},
		standing: "clean",
		galaxyIndex: 0,
		at: g.world.gameTime,
	});
};

const targetOf = (g: Game, id: string) => {
	const arc = g.holdings.requests.arcsById[id];
	if (!arc || !("current" in arc) || arc.current.kind !== "lead")
		throw new Error(`${id} holds no lead`);
	const key = arc.current.requester.carrierKey;
	const record = galaxy.systems[systemIndexOfKey(key)];
	return {
		record,
		station: generateContents(record).stations.find(
			(s) => carrierKey(record.index, s.localCarrierId) === key,
		)!,
	};
};
const stepAt = (g: Game, site: typeof home) => {
	const read = new StationBoard().read(factsAt(g, site));
	return read.offers.find((o) => read.questionByOfferId[o.id]);
};
const journal = (g: Game) =>
	journalBody({
		state: g.holdings.requests,
		offers: [],
		selectedId: null,
		message: "",
		revision: 0,
		now: g.world.gameTime,
		docked: null,
		equipment: [],
		hold: { lines: [], usedT: 0, freeT: 40, capacityT: 40 },
	} as unknown as Parameters<typeof journalBody>[0]);
const memoryOf = (g: Game) => g.world.galaxies[0].missingShipments[0].memory;

describe("a personal follow-up after a rescue (node #1456)", () => {
	test("the captain offers a sourced, dated tip that commits nothing", () => {
		const g = rescued();
		const arc = g.holdings.requests.arcsById[CAPTAIN];
		expect(arc).toMatchObject({
			status: "open",
			followUp: { family: "procurement", goodName: "Food" },
		});
		const site = targetOf(g, CAPTAIN);
		expect(site.record.index).not.toBe(rescue.record.index);
		expect(g.message).toContain("A tip from");
		expect(g.message).toContain(
			`A tip from Freighter survivor at ${home.station.name}: ${site.station.name} in ${site.record.name} is short of Food. It is in your Journal for 8h and commits you to nothing.`,
		);
		expect(Object.keys(g.holdings.requests.byId)).toHaveLength(0);
		const shown = journal(g);
		expect(shown).toContain("A tip from");
		expect(shown).toContain(home.station.name);
		expect(shown).toContain("0s old");
		expect(shown).toContain("Decline tip");
	});

	test("followed across a reload, it pays the job once and concludes", () => {
		let g = reload(rescued());
		const site = targetOf(g, CAPTAIN);
		const bound = arcsOnDock(
			g.holdings.requests,
			playAt(g, site).world,
			playAt(g, site).site,
			g.world.gameTime,
		);
		expect(messageText(bound.message!, bound.offers)).toContain(
			"is on this station's Board.",
		);
		g = dockAt(g, site);
		const step = stepAt(g, site)!;
		expect(step.family).toBe("procurement");
		const question = g.holdings.requests.arcsById[CAPTAIN].question;
		expect(g.message).toBe(
			`${step.title} is on this station's Board. ${question}`,
		);
		expect(journal(g)).toContain("Decline tip");
		g = press(g, site, "accept", step.id);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toMatchObject({
			current: { kind: "step", offerId: step.id },
		});
		const cargo = step.operand as { goodName: string; tonnes: number };
		const bought = scoopCargo(
			g.holdings.commander,
			cargo.goodName,
			cargo.tonnes,
			0,
		);
		if (!bought.accepted) throw new Error("fixture hold is full");
		g.holdings = { ...g.holdings, commander: bought.commander };
		g = reload(g);
		expect(journal(g)).not.toContain("Decline tip");
		const late = {
			...g,
			world: { ...g.world, gameTime: g.world.gameTime + DERELICT_SALVAGER_S },
		};
		expect(
			dockAt(late, home).holdings.requests.arcsById[CAPTAIN],
		).toMatchObject({
			status: "open",
		});
		g = press(g, site, "deliver", step.id);
		const before = g.holdings.commander.credits;
		g = press(g, site, "report", step.id);
		expect(g.holdings.commander.credits - before).toBeCloseTo(step.rewardCr);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toMatchObject({
			status: "answered",
			stepCount: 1,
		});
		expect(g.message).toContain("Concluded:");
		g = reload(g);
		expect(journal(g)).toContain("Concluded: you reported");
		expect(journal(g)).not.toContain("Answered: Concluded:");
		const paid = g.holdings.commander.credits;
		g = press(g, site, "report", step.id);
		expect(g.holdings.commander.credits).toBe(paid);
		g = dockAt(g, home);
		expect(g.holdings.requests.arcsById[CAPTAIN].status).toBe("answered");
		expect(Object.keys(g.holdings.requests.arcsById)).toEqual([CAPTAIN]);
	});

	test("declining is remembered by the captain, changes nothing else, and is not offered again", () => {
		let g = rescued();
		const { contacts, ...memory } = memoryOf(g)!;
		g = press(g, home, "drop-arc", CAPTAIN);
		expect(g.holdings.requests.arcsById[CAPTAIN].status).toBe("dropped");
		const after = memoryOf(g)!;
		expect({ ...after, contacts }).toEqual({ ...memory, contacts });
		expect(after.contacts).toEqual([
			{
				...contacts[0],
				remarks: [
					{ topic: "tip-declined", kind: "refusal", atS: g.world.gameTime },
				],
			},
		]);
		g = dockAt(reload(g), home);
		expect(g.holdings.requests.arcsById[CAPTAIN].status).toBe("dropped");
		expect(
			journalSections({ state: g.holdings.requests, offers: [], now: 0 })
				.pursuits,
		).toHaveLength(0);
	});

	test("an untaken tip expires after one salvage interval into history", () => {
		let g = rescued();
		const site = targetOf(g, CAPTAIN);
		g = dockAt(g, site);
		const step = stepAt(g, site)!;
		const memory = memoryOf(g);
		g.world = needy({
			...g.world,
			gameTime: g.world.gameTime + DERELICT_SALVAGER_S,
		});
		expect(stepAt(g, site)).toBeUndefined();
		g = dockAt(g, home);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toMatchObject({
			status: "answered",
			answer: "Concluded: the tip went stale before you took it.",
		});
		expect(g.holdings.requests.byId[step.id]).toBeUndefined();
		expect(memoryOf(g)).toEqual(memory);
		expect(journal(g)).toContain("went stale");
	});

	test("no need in reach makes no offer and keeps the introduction", () => {
		const bare = fresh();
		bare.world.galaxies[0].deficits = {};
		let g = rescued(bare);
		expect(g.holdings.requests.arcsById).toEqual({});
		expect(g.message).not.toContain("A tip from");
		g = dockAt({ ...g, world: needy(g.world) }, home);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toMatchObject({
			status: "open",
		});
	});

	test("a need that is gone withdraws the tip without using it up", () => {
		let g = rescued();
		const site = targetOf(g, CAPTAIN);
		const met = structuredClone(g.world);
		met.galaxies[0].deficits = {};
		g = dockAt({ ...g, world: met }, site);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toBeUndefined();
		expect(g.message).toStartWith("The need here is gone. A tip from ");
		expect(g.message).toEndWith(" No longer true.");
		g = dockAt({ ...g, world: needy(g.world) }, home);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toBeDefined();
	});

	test("another shortage does not stand in for the one the tip named", () => {
		const g = rescued();
		const site = targetOf(g, CAPTAIN);
		const world = structuredClone(g.world);
		world.galaxies[0].deficits = recordTrade({}, shortKey, {
			goodName: "Machinery",
			units: 30,
			gameTimeMin: world.gameTime / 60,
			holdT: 20,
		});
		const other = needAt(
			playAt({ ...g, world }, site).world,
			site.record,
			site.station,
			{ family: "procurement", goodName: "Machinery" },
		);
		expect(cargoOf(other!)!.goodName).toBe("Machinery");
		const after = dockAt({ ...g, world }, site);
		expect(after.holdings.requests.arcsById[CAPTAIN]).toBeUndefined();
		expect(after.message).toStartWith("The need here is gone.");
	});

	test("a courier run of the same goods does not stand in for a shortage", () => {
		const g = rescued();
		const site = targetOf(g, CAPTAIN);
		const { world } = playAt(g, site);
		const courier = needAt(world, site.record, site.station, {
			family: "courier",
			buyer: "merchant",
		})!;
		expect(courier.family).toBe("courier");
		const { goodName } = cargoOf(courier)!;
		expect(goodName).not.toBe("Food");
		expect(
			needAt(world, site.record, site.station, {
				family: "procurement",
				goodName,
			}),
		).toBeNull();
	});

	test.each<[string, Partial<MissingShipmentRow>]>([
		["destroyed", { attack: { byPilot: true } }],
		["attacked", { assaultedByPilot: true }],
	])("a captain whose ship the pilot %s withdraws the tip", (_, mark) => {
		const g = rescued();
		const world = structuredClone(g.world);
		const row = world.galaxies[0].missingShipments[0];
		Object.assign(row, mark);
		expect(
			dockAt({ ...g, world }, refinery).holdings.requests.arcsById[CAPTAIN],
		).toMatchObject({
			status: "answered",
			answer: "Concluded: the tip was withdrawn.",
		});
	});

	test("a full journal takes no tip until there is room", () => {
		const full = fresh();
		full.holdings = {
			...full.holdings,
			requests: {
				...full.holdings.requests,
				arcsById: Object.fromEntries(
					Array.from({ length: MAX_OPEN_ARCS }, (_, i) => [
						`followup:other-${i}:contact`,
						{
							status: "open" as const,
							followUp: { family: "courier" as const, buyer: "merchant" },
							question: `Tip ${i}`,
							answerPayoutCr: 0,
							finishedStepOfferIds: [],
							current: {
								kind: "lead" as const,
								requester: { galaxyIndex: 0, carrierKey: shortKey },
								source: "test",
								observedAt: full.world.gameTime,
							},
						},
					]),
				),
			},
		};
		let g = rescued(full);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toBeUndefined();
		expect(g.message).toContain("is waiting. You already have");
		g.world.gameTime += 0.5 * 3_600;
		g = press(g, home, "drop-arc", "followup:other-0:contact");
		g = dockAt(g, home);
		expect(g.holdings.requests.arcsById[CAPTAIN]).toBeDefined();
		expect(g.message).toContain("It is in your Journal for 7h and");
	});
});

const withoutTips = (g: Game): Game => ({
	...g,
	holdings: {
		...g.holdings,
		requests: { ...g.holdings.requests, arcsById: {} },
	},
});
const brokenPromise = (
	g: Game,
	beneficiary: "merchant" | "authority",
	heard: boolean,
	buyer = "other",
): Game => {
	const world = structuredClone(g.world);
	const at = world.gameTime;
	world.galaxies[0].missingShipments[0].memory!.promises.push({
		id: "recording-exclusive",
		kind: "exclusive",
		subject: "recording",
		beneficiary,
		destination: rescue.binding.to,
		atS: at,
		untilS: at + 100,
		status: heard ? "broken" : "pending",
		...(heard ? { breach: { buyer, atS: at, heardAtS: at } } : {}),
	});
	return { ...g, world };
};

describe("a personal follow-up from an evidence buyer (node #1456)", () => {
	test("the buyer of a first-hand recording gives a courier lead elsewhere", () => {
		let g = sold();
		expect(g.holdings.requests.arcsById[BUYER]).toMatchObject({
			status: "open",
			followUp: { family: "courier", buyer: "merchant" },
		});
		const site = targetOf(g, BUYER);
		expect(site.record.index).not.toBe(rescue.record.index);
		expect(g.holdings.requests.arcsById[BUYER].question).toBe(
			`A tip from the merchant at ${refinery.station.name}: ${site.station.name} in ${site.record.name} has a delivery waiting.`,
		);
		g = dockAt(reload(g), site);
		expect(stepAt(g, site)!.family).toBe("courier");
		expect(g.holdings.requests.arcsById[CAPTAIN]).toBeUndefined();
	});

	test("a buyer who has heard of a broken promise gives nothing", () => {
		const broken = brokenPromise(sold(), "merchant", true, "authority");
		expect(
			dockAt(broken, refinery).holdings.requests.arcsById[BUYER],
		).toMatchObject({
			status: "answered",
			answer: "Concluded: the tip was withdrawn.",
		});
		expect(
			dockAt(withoutTips(broken), refinery).holdings.requests.arcsById,
		).toEqual({});
	});

	test("the buyer who tipped is the one whose trust counts", () => {
		const both = handOver(sold(), "recording-authority", refinery);
		const after = dockAt(brokenPromise(both, "merchant", true), refinery);
		expect(after.holdings.requests.arcsById[BUYER]).toMatchObject({
			status: "answered",
			answer: "Concluded: the tip was withdrawn.",
		});
	});

	test("lost trust leaves an accepted tip alone", () => {
		let g = sold();
		const site = targetOf(g, BUYER);
		g = dockAt(g, site);
		g = press(g, site, "accept", stepAt(g, site)!.id);
		g = dockAt(brokenPromise(g, "merchant", true), refinery);
		expect(g.holdings.requests.arcsById[BUYER]).toMatchObject({
			status: "open",
			current: { kind: "step" },
		});
	});

	test("an old sale is stale and gives nothing", () => {
		const g = withoutTips(sold());
		g.world = { ...g.world, gameTime: g.world.gameTime + DERELICT_SALVAGER_S };
		expect(dockAt(g, refinery).holdings.requests.arcsById).toEqual({});
	});
});

describe("who is still trusted, and where a tip is given (node #1456)", () => {
	test("only a heard breach against that buyer costs the tip", () => {
		const g = withoutTips(sold());
		for (const [beneficiary, heard] of [
			["merchant", false],
			["authority", true],
		] as const)
			expect(
				dockAt(brokenPromise(g, beneficiary, heard), refinery).holdings.requests
					.arcsById[BUYER],
			).toMatchObject({ status: "open" });
	});

	test("another buyer who still trusts the pilot tips instead", () => {
		const both = withoutTips(handOver(sold(), "recording-authority", refinery));
		const after = dockAt(brokenPromise(both, "merchant", true), refinery);
		expect(after.holdings.requests.arcsById[BUYER].question).toStartWith(
			`A tip from the authority at ${refinery.station.name}:`,
		);
	});

	test("no tip away from the person who gives it", () => {
		const g = withoutTips(rescued());
		const elsewhere = reachable(galaxy.systems, rescue.record, jumpLy).find(
			(r) => generateContents(r).stations.some((s) => s.id === home.station.id),
		)!;
		const followUps = (at: typeof home, galaxyIndex = 0) => {
			const play = playAt(g, at);
			return followUpsAt(
				g.holdings.requests,
				g.world,
				{ ...play, world: { ...play.world, galaxyIndex } },
				g.world.gameTime,
			);
		};
		for (const result of [
			followUps(refinery),
			followUps(siteOf(home.station.id, elsewhere)),
			followUps(home, 1),
		]) {
			expect(result.state).toBe(g.holdings.requests);
			expect(result.message).toBeNull();
		}
		expect(followUps(home).state).not.toBe(g.holdings.requests);
	});

	test("a dock with nothing to say leaves the holdings as they were", () => {
		const g = fresh();
		const out = applyHoldEvent(g.holdings, g.world, {
			kind: "tips",
			arc: playAt(g, home),
			at: g.world.gameTime,
		});
		expect(out.holdings).toBe(g.holdings);
		expect(out.signals.message).toBeNull();
	});

	test("an old lead that is no personal tip does not go stale", () => {
		const g = fresh();
		const lead: JournalArc = {
			status: "open",
			question: "Who?",
			answerPayoutCr: 100,
			finishedStepOfferIds: [],
			current: {
				kind: "lead",
				requester: { galaxyIndex: 0, carrierKey: shortKey },
				source: "test",
				observedAt: 0,
			},
		};
		const requests = { ...g.holdings.requests, arcsById: { opening: lead } };
		const found = followUpsAt(
			requests,
			g.world,
			playAt(g, home),
			DERELICT_SALVAGER_S * 2,
		);
		expect(found.state).toBe(requests);
	});
});
