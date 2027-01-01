import { anchorFor } from "../src/incident-resume";
import { withShipment } from "../src/missing-shipment-rows";
import { incidentIdOf } from "./helpers/shipment-incident";
import { describe, expect, test } from "bun:test";
import { targetAgeLabel } from "../src/display-contact";
import { applyHoldEvent } from "../src/holdings";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { wreckContact } from "../src/long-range-scanner";
import {
	bandFrom,
	BEACON_SPREAD_KM,
	beaconArea,
	recordBeaconSweep,
	recordCarrierRelay,
	recordDestinationReport,
	relayLogLines,
	shipmentLeads,
} from "../src/missing-shipment-clues";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { emptyRequests } from "../src/requests";
import { makeSystem } from "../src/sim";
import { newCommander } from "../src/station-commerce";
import { generateContents } from "../src/system";
import { NEAR_FAR_KM } from "../src/units";
import { add, length, v3 } from "../src/vec3";
import {
	advanceTo,
	identifyMissingShipment,
	newWorld,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { industrialIncident } from "./helpers/freight-voyage";
import { carriers, incident } from "./helpers/shipment-incident";

const { record, binding, due, reserved, lost, stationName } = incident(47, 2);
const now = lost.gameTime;
const contents = generateContents(record);

type Channel = "report" | "relay" | "sweep";
const dock = (stationId = binding.to) => ({
	galaxy: 0,
	system: binding.system,
	stationId,
});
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
const lead = (w: WorldState) => shipmentLeads(w, 0)[0] ?? null;
const reload = (w: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(w))));
const wreckKm = (w: WorldState) => {
	const system = makeSystem(record, binding.lossAtS);
	const pos = w.galaxies[0].missingShipments[0]!.loss!.pos;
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

	test("a report saved under a ship's registry still loads and reads as it did", () => {
		const world = hear.relay(lost, now);
		const source = `${stationName(binding.to)} refinery report, relayed by Porter TR-02`;
		const before = structuredClone(world);
		before.galaxies[0].missingShipments[0].observations[0].source = source;
		const old = reload(before);
		expect(lead(old)?.sources[0].source).toBe(source);
		expect(relayLogLines(old, 0, binding.system)[0].text).toStartWith(source);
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
					carriers: [{ key: binding.key, name: "GHOST" }],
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
			expect(world.galaxies[0].missingShipments[0]!.observations).toHaveLength(
				3,
			);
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
			const beacon = (shipmentLeads(world, 0)[0] ?? null)!.band!;
			world = recordCarrierRelay(
				it.lost,
				{ galaxy: 0, system, carriers },
				it.lost.gameTime,
			);
			const segment = (shipmentLeads(world, 0)[0] ?? null)!.band!;
			const sys = makeSystem(it.record, it.binding.lossAtS);
			const km = length(
				anchorFor(
					sys.bodies,
					it.lost.galaxies[0].missingShipments[0]!.loss!.pos,
					sys.contents.star.id,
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
		const later = advanceTo(world, now + 3_600);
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
	expect(wreckContact(far)).toMatchObject({
		name: "Distress beacon",
		kind: "beacon",
		pos: wreck.pose.pos,
	});
	expect(far.signal).toBeNull();
	const found = identified(world);
	expect(found.holdings.requests).toEqual(emptyRequests());
	expect(found.world.galaxies[0].missingShipments[0]!.identifiedAtS).toBe(now);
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
		Object.assign(saved.galaxies[0].missingShipments[0].observations[0], bad);
		expect(() => parseWorld(saved)).toThrow();
	}
});

const bandAt = (seed: number, system: number, channel: "sweep" | "relay") => {
	const it = incident(seed, system);
	const at = it.lost.gameTime;
	const world =
		channel === "sweep"
			? recordBeaconSweep(it.lost, 0, system, at)
			: recordCarrierRelay(it.lost, { galaxy: 0, system, carriers }, at);
	return (shipmentLeads(world, 0)[0] ?? null)!.band;
};

test("a band is read in millions of km once it reaches one", () => {
	const read = (loKm: number, hiKm: number) => bandFrom({ loKm, hiKm }, "X");
	expect(read(800_000, 1_000_000)).toBe("0.8–1.0 million km from X");
	expect(read(400_000, 999_999)).toBe("400000–999999 km from X");
});

test("each incident keeps its own pinned offset", () => {
	for (const [seed, system, beacon, segment] of [
		[47, 2, [193.4, 193.6], [193.2, 193.8]],
		[56, 1, [182.2, 182.4], [182, 182.6]],
		[1, 0, [100.4, 100.6], [100, 100.6]],
		[2, 2, [83.6, 83.8], [83.2, 83.8]],
	] as const) {
		expect(bandAt(seed, system, "sweep")).toEqual({
			loKm: beacon[0] * 1e6,
			hiKm: beacon[1] * 1e6,
		});
		expect(bandAt(seed, system, "relay")).toEqual({
			loKm: segment[0] * 1e6,
			hiKm: segment[1] * 1e6,
		});
	}
});

test("each level reads as its own sentence", () => {
	const from = stationName(binding.from);
	const to = stationName(binding.to);
	const star = contents.star.name;
	expect(lead(hear.report(lost, now))!.region).toBe(
		`Route corridor, ${from} to ${to}`,
	);
	expect(lead(hear.relay(lost, now))!.region).toBe(
		`Route segment, 193.2–193.8 million km from ${star}`,
	);
	const swept = lead(hear.sweep(lost, now))!;
	expect(swept.region).toBe(
		`Damaged beacon area, 193.4–193.6 million km from ${star}`,
	);
	expect(swept.detail).toBe("A damaged beacon, ship and cargo unknown.");
	const both = lead(hear.report(hear.sweep(lost, now), now))!;
	expect(both.title).toBe(`Overdue: ${binding.good}`);
	expect(both.detail).toBe(
		`${binding.tonnes} t of ${binding.good} from ${from} never arrived. Last route ${from} → ${to}.`,
	);
});

test("the report is due the instant the arrival is missed", () => {
	const at = advanceTo(reserved, due);
	expect(hear.report(at, due)).not.toBe(at);
	expect(hear.relay(at, due)).not.toBe(at);
});

const lossBeside = (bodyId: string, offKm: number) => {
	const system = makeSystem(record, binding.lossAtS);
	const world = structuredClone(lost);
	world.galaxies[0].missingShipments[0]!.loss!.pos = add(
		system.byId.get(bodyId)!.pos,
		v3(0, offKm, 0),
	);
	return { world, system };
};

describe("a loss anchored away from the destination", () => {
	const other = contents.stations.find((st) => st.id !== binding.to)!;
	for (const [what, bodyId, offKm] of [
		["another station", other.id, 40],
		["the star at the origin", contents.star.id, 3 * NEAR_FAR_KM],
	] as const)
		test(`names ${what}, never a final approach to the destination`, () => {
			const { world, system } = lossBeside(bodyId, offKm);
			const anchored = anchorFor(
				system.bodies,
				world.galaxies[0].missingShipments[0]!.loss!.pos,
				contents.star.id,
			);
			expect(anchored.bodyId).toBe(bodyId);
			expect(anchored.bodyId).not.toBe(binding.to);
			const got = lead(hear.relay(world, now))!;
			const km = length(anchored.offset);
			expect(km).toBeGreaterThanOrEqual(got.band!.loKm);
			expect(km).toBeLessThan(got.band!.hiKm);
			expect(got.region).toBe(
				`Route segment, ${got.band!.loKm}–${got.band!.hiKm} km from ${system.byId.get(bodyId)!.name}`,
			);
		});
});

test("a world with no incident says nothing", () => {
	const world = newWorld(47);
	expect(lead(world)).toBeNull();
	expect(hear.sweep(world, 0)).toBe(world);
	expect(relayLogLines(world, 0, binding.system)).toEqual([]);
});

test("an observation that is no clue gives no lead", () => {
	const world = structuredClone(lost);
	world.galaxies[0].missingShipments[0]!.observations = [
		{ source: "old scan", atS: now },
	];
	expect(lead(world)).toBeNull();
});

test("the log carries only the relay, with how old the report was", () => {
	const world = hear.relay(hear.report(lost, now), now);
	expect(relayLogLines(world, 0, binding.system)).toEqual([
		{
			at: now,
			text: `${stationName(binding.to)} refinery report, relayed by AD-77: ${binding.good} from ${stationName(binding.from)} is overdue. Report ${targetAgeLabel(now - due)} old.`,
		},
	]);
	expect(relayLogLines(world, 0, binding.system + 1)).toEqual([]);
});

const noticeAt = (world: WorldState, stationId: string, system: number) =>
	(shipmentLeads(world, 0, { system, stationId })[0] ?? null)!.report;

test("the notice is the destination's alone, and needs a report", () => {
	const world = hear.report(lost, now);
	const from = stationName(binding.from);
	const to = stationName(binding.to);
	const route = `${binding.tonnes} t of ${binding.good} from ${from} never arrived. Last route ${from} → ${to}.`;
	const short = noticeAt(world, binding.to, binding.system)!;
	expect(short.startsWith(`${route} `)).toBe(true);
	expect(short.slice(route.length + 1)).toBe(
		`This market is short of ${binding.good} by ${binding.tonnes} t.`,
	);
	expect(noticeAt(world, binding.from, binding.system)).toBeNull();
	expect(noticeAt(world, binding.to, binding.system + 1)).toBeNull();
	expect(lead(world)!.report).toBeNull();
	expect(
		noticeAt(hear.sweep(lost, now), binding.to, binding.system),
	).toBeNull();
});

test("a lost manifest reports the missed delivery without claiming a present shortage or replenishment", () => {
	const { world, binding: b } = industrialIncident();
	const missed = advanceTo(world, b.arrivalAtS + 1);
	const port = { galaxy: b.galaxy, system: b.system, stationId: b.to };
	const heard = recordDestinationReport(missed, port, missed.gameTime);
	const from = stationName(b.from);
	expect(noticeAt(heard, b.to, b.system)).toBe(
		`${b.tonnes} t of ${b.good} from ${from} never arrived. Last route ${from} → ${stationName(b.to)}.`,
	);
});

test("a shortfall decayed to nothing reads as made up", () => {
	const later = advanceTo(lost, now + 86_400);
	const world = hear.report(later, later.gameTime);
	expect(noticeAt(world, binding.to, binding.system)).toEndWith(
		` This market has since made up its ${binding.good}.`,
	);
});

test("a route corridor has no distance band", () => {
	expect(lead(hear.report(lost, now))!.band).toBeNull();
});

describe("the area a sweep hears the beacon in", () => {
	test("is the beacon lead's band, from the body the lead names", () => {
		const area = beaconArea(lost, 0, binding.system)!;
		const got = lead(hear.sweep(lost, now))!;
		const anchor = makeSystem(record, binding.lossAtS).byId.get(area.anchorId)!;
		expect({ loKm: area.loKm, hiKm: area.hiKm }).toEqual(got.band!);
		expect(got.region).toContain(`km from ${anchor.name}`);
	});

	test("is null before the loss, elsewhere and after identification", () => {
		const before = advanceTo(reserved, binding.lossAtS - 1);
		expect(beaconArea(before, 0, binding.system)).toBeNull();
		expect(beaconArea(lost, 0, binding.system + 1)).toBeNull();
		expect(beaconArea(lost, 1, binding.system)).toBeNull();
		const found = identifyMissingShipment(
			lost,
			0,
			incidentIdOf(lost, 0),
			now,
			"flown",
		);
		expect(beaconArea(found, 0, binding.system)).toBeNull();
	});
});

test("an explicitly retained report after approach has no remaining search band", () => {
	const world = identified(hear.sweep(hear.report(lost, now), now)).world;
	const report = (shipmentLeads(world, 0, null, true)[0] ?? null)!;
	expect(report.band).toBeNull();
	expect(report.region).toBe("Wreck identified by approach.");
});

test("an identified wreck drops out of the search leads and stays on request", () => {
	const found = identified(hear.report(lost, now)).world;
	expect(shipmentLeads(found, 0)).toEqual([]);
	expect(shipmentLeads(found, 0, null, true)).toHaveLength(1);
});

test("a row from before the timeline still leads, a salvaged one does not", () => {
	const world = hear.sweep(lost, now);
	const row = world.galaxies[0].missingShipments[0]!;
	const legacy = withShipment(world, 0, { ...row, timeline: undefined });
	expect(lead(legacy)?.level).toBe("beacon");
	const salvaged = withShipment(world, 0, {
		...row,
		timeline: { expiredAtS: now },
	});
	expect(lead(salvaged)).toBeNull();
});

test("a disabled ship leads by its own words until it arrives or is towed", () => {
	const world = hear.sweep(lost, now);
	const row = world.galaxies[0].missingShipments[0]!;
	const leads = (patch: object) =>
		shipmentLeads(
			withShipment(world, 0, { ...row, ...patch }),
			0,
			null,
			true,
		).map(({ region }) => region);
	const found = { identifiedAtS: now };
	expect(leads({ ...found, cause: "failure" })).toEqual([
		"Disabled freighter found by approach.",
	]);
	expect(leads({ ...found, cause: "accident" })).toEqual([
		"Wreck identified by approach.",
	]);
	expect(leads({ ...found, cause: "failure", resolvedAtS: now })).toEqual([]);
	expect(leads({ ...found, resolvedAtS: now })).toHaveLength(1);
});
