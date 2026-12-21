import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { generateGalaxy } from "../src/galaxy";
import { applyHoldEvent } from "../src/holdings";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { wreckContact } from "../src/long-range-scanner";
import {
	BEACON_SPREAD_KM,
	recordBeaconSweep,
	recordCarrierRelay,
	recordDestinationReport,
	relayLogLines,
	shipmentLead,
} from "../src/missing-shipment-clues";
import {
	anchorFor,
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { emptyRequests } from "../src/requests";
import {
	boardBody,
	journalBody,
	type RequestsView,
} from "../src/requests-view";
import { makeSystem } from "../src/sim";
import { newCommander } from "../src/station-commerce";
import { generateContents } from "../src/system";
import { sweepPanel } from "../src/system-sweep-view";
import { add, length, v3 } from "../src/vec3";
import {
	advanceTo,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";

function incident(seed: number, system: number) {
	const galaxy = generateGalaxy(seed, 0);
	const record = galaxy.systems[system];
	const roster = buildHaulerPlans(galaxy, system, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(newWorld(seed), record, roster);
	const binding = reserved.galaxies[0].missingShipment!.binding;
	const due = shortageDueAtS(binding);
	return {
		record,
		binding,
		due,
		reserved,
		lost: advanceTo(reserved, due + 60),
	};
}

const { record, binding, due, reserved, lost } = incident(47, 2);
const now = lost.gameTime;
const contents = generateContents(record);
const stationName = (id: string) =>
	contents.stations.find((s) => s.id === id)!.name;

type Channel = "report" | "relay" | "sweep";
const dock = (stationId = binding.to) => ({
	galaxy: 0,
	system: binding.system,
	stationId,
});
const carriers = [{ key: carrierKey(2, "traffic-99"), callsign: "AD-77" }];
const hear: Record<Channel, (w: WorldState, at: number) => WorldState> = {
	report: (w, at) => recordDestinationReport(w, dock(), at),
	relay: (w, at) =>
		recordCarrierRelay(w, { galaxy: 0, system: binding.system, carriers }, at),
	sweep: (w, at) => recordBeaconSweep(w, 0, binding.system, at),
};
const ORDERS: Channel[][] = [
	["report", "relay", "sweep"],
	["report", "sweep", "relay"],
	["relay", "report", "sweep"],
	["relay", "sweep", "report"],
	["sweep", "report", "relay"],
	["sweep", "relay", "report"],
];
const RANK = { corridor: 0, segment: 1, beacon: 2 };
const BEST: Record<Channel, keyof typeof RANK> = {
	report: "corridor",
	relay: "segment",
	sweep: "beacon",
};
const lead = (w: WorldState) => shipmentLead(w, 0);
const reload = (w: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(w))));
const wreckKm = (w: WorldState) => {
	const system = makeSystem(record, binding.lossAtS);
	const pos = w.galaxies[0].missingShipment!.loss!.pos;
	return length(anchorFor(system.bodies, pos, contents.star.id).offset);
};

describe("each channel works first, with its source and observation time", () => {
	test("the destination report names the good and the last route", () => {
		const got = lead(hear.report(lost, now))!;
		expect(got.level).toBe("corridor");
		expect(got.title).toBe(`Overdue: ${binding.good}`);
		expect(got.region).toContain(stationName(binding.from));
		expect(got.region).toContain(stationName(binding.to));
		expect(got.sources).toEqual([
			{
				channel: "report",
				source: `${stationName(binding.to)} refinery report`,
				atS: due,
			},
		]);
	});

	test("a carrier relays the report with its original timestamp", () => {
		const world = hear.relay(lost, now);
		const got = lead(world)!;
		expect(got.level).toBe("segment");
		expect(got.sources[0].atS).toBe(due);
		expect(got.sources[0].source).toBe(
			`${stationName(binding.to)} refinery report, relayed by AD-77`,
		);
		const [line] = relayLogLines(world, 0, binding.system);
		expect(line.at).toBe(now);
		expect(line.text).toContain("relayed by AD-77");
		expect(line.text).toContain(binding.good);
		expect(line.text).not.toMatch(/attack|saw|witness/i);
	});

	test("a sweep detects the beacon before any report, naming no cargo", () => {
		const early = advanceTo(reserved, binding.lossAtS + 1);
		const got = lead(hear.sweep(early, early.gameTime))!;
		expect(got.level).toBe("beacon");
		expect(got.title).toBe("Damaged beacon");
		expect(got.detail).not.toContain(binding.good);
		expect(got.sources).toEqual([
			{
				channel: "sweep",
				source: "own sensors, damaged beacon",
				atS: early.gameTime,
			},
		]);
	});
});

describe("no channel speaks early or from the wrong place", () => {
	test("nothing before the loss", () => {
		const before = advanceTo(reserved, binding.lossAtS - 1);
		for (const channel of ["report", "relay", "sweep"] as const)
			expect(hear[channel](before, before.gameTime)).toBe(before);
		expect(lead(before)).toBeNull();
	});

	test("the report and relay wait for the missed arrival", () => {
		const early = advanceTo(reserved, due - 1);
		expect(hear.report(early, early.gameTime)).toBe(early);
		expect(hear.relay(early, early.gameTime)).toBe(early);
	});

	test("another station, system or the lost ship's own key says nothing", () => {
		expect(recordDestinationReport(lost, dock(binding.from), now)).toBe(lost);
		expect(recordDestinationReport(lost, { ...dock(), system: 3 }, now)).toBe(
			lost,
		);
		expect(recordBeaconSweep(lost, 0, 3, now)).toBe(lost);
		expect(
			recordCarrierRelay(lost, { galaxy: 0, system: 3, carriers }, now),
		).toBe(lost);
		expect(
			recordCarrierRelay(
				lost,
				{
					galaxy: 0,
					system: binding.system,
					carriers: [{ key: binding.key, callsign: "GHOST" }],
				},
				now,
			),
		).toBe(lost);
	});
});

describe("clues combine by intersection", () => {
	for (const order of ORDERS)
		test(`${order.join(", ")}: the region only shrinks, through reload`, () => {
			let world = lost;
			let best = -1;
			for (const [i, channel] of order.entries()) {
				world = reload(hear[channel](world, now + i));
				const got = lead(world)!;
				best = Math.max(best, RANK[BEST[channel]]);
				expect(RANK[got.level]).toBe(best);
				expect(got.sources.map((s) => s.channel).sort()).toEqual(
					order.slice(0, i + 1).sort(),
				);
			}
			expect(lead(world)!.level).toBe("beacon");
			expect(world.galaxies[0].missingShipment!.observations).toHaveLength(3);
		});

	test("a duplicate report or relay changes nothing", () => {
		const world = hear.relay(hear.report(lost, now), now);
		expect(hear.report(world, now + 30)).toBe(world);
		expect(hear.relay(world, now + 30)).toBe(world);
	});

	test("a repeated sweep refreshes its age and never an older one", () => {
		const world = hear.sweep(lost, now + 50);
		expect(hear.sweep(world, now + 10)).toBe(world);
		const again = hear.sweep(world, now + 90);
		expect(lead(again)!.sources).toHaveLength(1);
		expect(lead(again)!.sources[0].atS).toBe(now + 90);
	});
});

describe("the regions contain the wreck and never give its position", () => {
	for (const [seed, system] of [
		[47, 2],
		[56, 1],
		[1, 0],
		[2, 2],
		[3, 1],
		[4, 1],
	])
		test(`seed ${seed} system ${system}: nested nonzero bands`, () => {
			const it = incident(seed, system);
			let world = recordBeaconSweep(it.lost, 0, system, it.lost.gameTime);
			const beacon = shipmentLead(world, 0)!.band!;
			world = recordCarrierRelay(
				it.lost,
				{ galaxy: 0, system, carriers },
				it.lost.gameTime,
			);
			const segment = shipmentLead(world, 0)!.band!;
			const sys = makeSystem(it.record, it.binding.lossAtS);
			const km = length(
				anchorFor(
					sys.bodies,
					it.lost.galaxies[0].missingShipment!.loss!.pos,
					it.record.name,
				).offset,
			);
			for (const band of [segment, beacon]) {
				expect(km).toBeGreaterThanOrEqual(band.loKm);
				expect(km).toBeLessThan(band.hiKm);
				expect(band.hiKm - band.loKm).toBeGreaterThanOrEqual(BEACON_SPREAD_KM);
			}
			expect(segment.loKm).toBeLessThanOrEqual(beacon.loKm);
			expect(segment.hiKm).toBeGreaterThanOrEqual(beacon.hiKm);
			expect(segment.hiKm - segment.loKm).toBeGreaterThan(
				beacon.hiKm - beacon.loKm,
			);
		});

	test("the band is stable across time and reload", () => {
		const world = hear.sweep(lost, now);
		const later = advanceTo(world, now + 36_000);
		expect(lead(reload(later))!.band).toEqual(lead(world)!.band);
		expect(wreckKm(later)).toBeCloseTo(wreckKm(world), 6);
	});
});

const identified = (world: WorldState) => {
	const system = makeSystem(record, world.gameTime);
	const wreck = missingShipmentWreck(world, system, world.gameTime)!;
	const commander = newCommander("courier");
	return applyHoldEvent(
		{
			commander,
			requests: emptyRequests(),
			ladders: emptyLadderRecord(),
			ladderPending: emptyPending(),
		},
		world,
		{
			kind: "derelict-identify",
			system,
			shipPos: add(wreck.pose.pos, v3(BEACON_SPREAD_KM / 2, 0, 0)),
			at: world.gameTime,
		},
	);
};

test("a novice with no scanner finds the wreck without accepting anything", () => {
	const world = hear.relay(hear.report(lost, now), now);
	const system = makeSystem(record, world.gameTime);
	const wreck = missingShipmentWreck(world, system, world.gameTime)!;
	const far = missingShipmentReading(
		wreck,
		add(wreck.pose.pos, v3(BEACON_SPREAD_KM * 2, 0, 0)),
		[],
	)!;
	expect(wreckContact(far)).toBeNull();
	expect(far.signal).toBeNull();
	const found = identified(world);
	expect(found.holdings.requests).toEqual(emptyRequests());
	expect(found.world.galaxies[0].missingShipment!.identifiedAtS).toBe(now);
});

test("a found wreck's lead stays resolved", () => {
	const world = identified(hear.report(lost, now)).world;
	expect(lead(world)).toBeNull();
	for (const channel of ["report", "relay", "sweep"] as const)
		expect(hear[channel](world, now + 100)).toBe(world);
});

test("a save with a bad clue is refused", () => {
	const world = hear.relay(lost, now);
	for (const bad of [
		{ channel: "rumour" },
		{ heardAtS: due - 1 },
		{ heardAtS: now + 10_000 },
	]) {
		const saved = JSON.parse(JSON.stringify(serializeWorld(world)));
		Object.assign(saved.galaxies[0].missingShipment.observations[0], bad);
		expect(() => parseWorld(saved)).toThrow();
	}
});

const view = (world: WorldState, stationId?: string): RequestsView => ({
	state: emptyRequests(),
	offers: [],
	selectedId: null,
	message: "",
	revision: 0,
	now: world.gameTime,
	docked: null,
	hold: null,
	equipment: [],
	shipment: shipmentLead(world, 0, {
		system: binding.system,
		stationId: stationId ?? null,
	}),
});

test("the Journal shows source, age and region, with nothing to accept", () => {
	const html = journalBody(view(hear.relay(hear.report(lost, now), now)));
	expect(html).toContain("data-live-shipment-lead");
	expect(html).toContain("relayed by AD-77");
	expect(html).toContain(`data-live-request-age="${due}"`);
	expect(html).toContain("Final approach to");
	expect(html).not.toContain('data-live-request-action="accept"');
	expect(journalBody(view(lost))).not.toContain("data-live-shipment-lead");
});

test("the destination's Board carries the report and names the short good", () => {
	const world = hear.report(lost, now);
	const html = boardBody(view(world, binding.to));
	expect(html).toContain("data-live-shipment-report");
	expect(html).toContain(`short of ${binding.good}`);
	expect(boardBody(view(world, binding.from))).not.toContain(
		"data-live-shipment-report",
	);
});

test("a market that made the shortfall up is not called short", () => {
	const world = hear.report(advanceTo(lost, now + 86_400), now + 86_400);
	const html = boardBody(view(world, binding.to));
	expect(html).toContain(`made up its ${binding.good}`);
});

test("the Sweep tab draws the beacon as a region with an age", () => {
	const world = hear.sweep(lost, now);
	const panel = sweepPanel([], now + 5, 47, {
		fitted: true,
		flying: true,
		cruise: false,
		galaxyIndex: 0,
		systemIndex: binding.system,
		visible: true,
		charge: null,
		status: "",
		beacon: shipmentLead(world, 0),
	});
	expect(panel.rows).toEqual([
		{
			id: "shipment:beacon",
			label: "Damaged beacon signal",
			region: lead(world)!.region,
			age: "5s ago",
		},
	]);
});
