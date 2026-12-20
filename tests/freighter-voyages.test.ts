import { expect, test } from "bun:test";
import {
	flyFreighter,
	freighterManifest,
	toLeg,
} from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import type { SystemTrafficProjection } from "../src/station-route";
import { generateContents } from "../src/system";

const galaxy = generateGalaxy(47, 0);
const get = (index: number) => generateContents(galaxy.systems[index]);
const actorOf = (system: number, key: string) =>
	buildHaulerPlans(galaxy, system, get).find((p) => p.actor.key === key)!.actor;

const record = galaxy.systems[2];
const actor = actorOf(2, "2:station-trade/traffic-00");
const stations = generateContents(record).stations;
const refinery = stations.find((s) => s.type === "refinery")!;

const routeOf = (over: Partial<SystemTrafficProjection>) =>
	({
		key: actor.key,
		phase: "docked-away",
		visitAwayOrdinal: 3,
		completedAtS: 500,
		arrivalStartedAtS: 100,
		departureStartedAtS: 50,
		terminalStationId: refinery.id,
		visitHomeBerthId: "berth-7",
		...over,
	}) as SystemTrafficProjection;
const ctx = (over = {}) => ({
	record,
	actor,
	instance: 4,
	voyage: 3,
	departureAtS: 10,
	outboundDestination: "station-prior" as string | undefined,
	stations,
	...over,
});

test("an outbound route binds the home station, its terminal and the manifest", () => {
	expect(toLeg(routeOf({}), ctx())).toEqual({
		system: record.index,
		systemName: record.name,
		systemSeed: record.seed,
		from: actor.homeStationId,
		to: refinery.id,
		destinationType: "refinery",
		key: actor.key,
		instance: 4,
		voyage: 3,
		direction: "outbound",
		scheduledDepartureAtS: 10,
		departureAtS: 50,
		arrivalAtS: 100,
		completedAtS: 500,
		homeBerthId: "berth-7",
		manifest: freighterManifest(record, actor, 4, 3),
	});
});

test("a return route starts at the outbound destination", () => {
	const leg = toLeg(routeOf({ phase: "parked-home" }), ctx())!;
	expect(leg.direction).toBe("return");
	expect(leg.from).toBe("station-prior");
});

test("a route that is not docked yields no leg", () => {
	for (const phase of ["cruise", "arriving", "abstract-away"] as const)
		expect(toLeg(routeOf({ phase }), ctx())).toBeUndefined();
});

test("a route missing a boundary or terminal yields no leg", () => {
	for (const over of [
		{ completedAtS: undefined },
		{ arrivalStartedAtS: undefined },
		{ departureStartedAtS: undefined },
		{ terminalStationId: null },
		{ terminalStationId: "" },
	])
		expect(toLeg(routeOf(over as never), ctx())).toBeUndefined();
});

test("a route that does not belong to the manifest's visit is refused", () => {
	const join = /missing production manifest\/route join/;
	expect(() => toLeg(routeOf({ visitAwayOrdinal: undefined }), ctx())).toThrow(
		join,
	);
	expect(() => toLeg(routeOf({ visitAwayOrdinal: 2 }), ctx())).toThrow(join);
	expect(() =>
		toLeg(routeOf({ key: "2:other/traffic-09" as never }), ctx()),
	).toThrow(join);
});

test("a terminal outside the system or a return with no outbound is refused", () => {
	expect(() => toLeg(routeOf({ terminalStationId: "nowhere" }), ctx())).toThrow(
		/missing production station join: nowhere/,
	);
	expect(() =>
		toLeg(
			routeOf({ phase: "parked-home" }),
			ctx({ outboundDestination: undefined }),
		),
	).toThrow(/missing production outbound join/);
});

test("eight round trips make sixteen legs that chain by destination", () => {
	const { legs, skippedIntervals, abstractTrips } = flyFreighter(
		record,
		actor,
		8,
	);
	expect(legs).toHaveLength(16);
	expect(skippedIntervals).toBe(0);
	expect(abstractTrips).toBe(0);
	for (let i = 0; i < legs.length; i += 2) {
		const [out, back] = [legs[i], legs[i + 1]];
		expect(out.direction).toBe("outbound");
		expect(back.direction).toBe("return");
		expect(out.from).toBe(actor.homeStationId);
		expect(back.from).toBe(out.to);
		expect(back.voyage).toBe(out.voyage);
		expect(out.key).toBe(actor.key);
		expect(out.homeBerthId).toBeDefined();
		expect(out.arrivalAtS).toBeGreaterThan(out.departureAtS);
		expect(out.completedAtS).toBeGreaterThan(out.arrivalAtS);
		if (i > 0)
			expect(out.departureAtS).toBeGreaterThan(legs[i - 1].completedAtS);
	}
});

test("a search start skips whole intervals and counts them", () => {
	const skipper = actorOf(59, "59:station-trade/traffic-00");
	const result = flyFreighter(galaxy.systems[59], skipper, 8, {
		searchStartAtS: 3e5,
	});
	expect(result.skippedIntervals).toBe(3);
	expect(result.abstractTrips).toBe(0);
	expect(result.legs).toHaveLength(16);
	const voyages = [...new Set(result.legs.map((l) => l.voyage))];
	expect(voyages.at(-1)! - voyages[0] + 1 - voyages.length).toBe(3);
});

test("trips without a physical visit are counted and leave no legs", () => {
	const mixed = flyFreighter(
		galaxy.systems[43],
		actorOf(43, "43:station-trade/traffic-00"),
		8,
		{ searchStartAtS: 3e5 },
	);
	expect(mixed.abstractTrips).toBe(1);
	expect(mixed.legs).toHaveLength(14);
	const twice = flyFreighter(
		galaxy.systems[66],
		actorOf(66, "66:station-trade/traffic-06"),
		8,
	);
	expect(twice.abstractTrips).toBe(2);
	expect(twice.legs).toHaveLength(12);
});

test("a visit still away after a day is refused", () => {
	expect(() =>
		flyFreighter(
			galaxy.systems[66],
			actorOf(66, "66:station-trade/traffic-00"),
			8,
		),
	).toThrow(
		/unfinished physical visit after one day: 66:station-trade\/traffic-00 voyage 4 phase abstract-away/,
	);
});

test("each leg carries the instance it was flown by", () => {
	const { legs } = flyFreighter(record, actor, 3, { instance: 2 });
	expect(legs).toHaveLength(6);
	expect(legs.every((l) => l.instance === 2)).toBe(true);
});

const fingerprint = (
	system: number,
	key: string,
	trips: number,
	searchStartAtS: number,
) => {
	const result = flyFreighter(
		galaxy.systems[system],
		actorOf(system, key),
		trips,
		{ searchStartAtS },
	);
	return {
		skippedIntervals: result.skippedIntervals,
		abstractTrips: result.abstractTrips,
		legs: result.legs.map((l) => [
			l.voyage,
			l.direction[0],
			l.homeBerthId,
			Math.round(l.scheduledDepartureAtS),
		]),
	};
};

test("each trip departs from the berth the previous trip returned to", () => {
	expect(fingerprint(0, "0:station-refinery/traffic-00", 3, 0)).toEqual({
		skippedIntervals: 0,
		abstractTrips: 0,
		legs: [
			[0, "o", "deck-near", 94],
			[0, "r", "deck-near", 94],
			[1, "o", "port-near", 994],
			[1, "r", "port-near", 994],
			[2, "o", "deck-near", 1894],
			[2, "r", "deck-near", 1894],
		],
	});
});

test("the search start picks the first cycle at or after it", () => {
	expect(fingerprint(0, "0:station-refinery/traffic-02", 3, 3e5)).toEqual({
		skippedIntervals: 0,
		abstractTrips: 0,
		legs: [
			[332, "o", "port-near", 299128],
			[332, "r", "port-near", 299128],
			[333, "o", "port-near", 300028],
			[333, "r", "port-near", 300028],
			[334, "o", "port-near", 300928],
			[334, "r", "port-near", 300928],
		],
	});
});

test("a trip waits out its dock time before the next departure", () => {
	expect(fingerprint(40, "40:station-trade/traffic-06", 8, 0)).toEqual({
		skippedIntervals: 1,
		abstractTrips: 1,
		legs: [
			[0, "o", "starboard-deep", 824],
			[0, "r", "starboard-deep", 824],
			[1, "o", "overhead-near", 1724],
			[1, "r", "overhead-near", 1724],
			[2, "o", "port-deep", 2624],
			[2, "r", "port-deep", 2624],
			[3, "o", "port-deep", 3524],
			[3, "r", "port-deep", 3524],
			[4, "o", "port-deep", 4424],
			[4, "r", "port-deep", 4424],
			[5, "o", "overhead-near", 5324],
			[5, "r", "overhead-near", 5324],
			[8, "o", "port-deep", 8024],
			[8, "r", "port-deep", 8024],
		],
	});
});

test("a manifest is the hull's hold split into lines by instance and voyage", () => {
	expect(freighterManifest(record, actor, 1, 0)).toEqual([
		{ good: "Narcotics", tonnes: 7 },
		{ good: "Alloys", tonnes: 15 },
		{ good: "Minerals", tonnes: 7 },
		{ good: "Machinery", tonnes: 22 },
	]);
	expect(freighterManifest(record, actor, 0, 0)).toEqual([
		{ good: "Luxuries", tonnes: 12 },
		{ good: "Machinery", tonnes: 12 },
		{ good: "Radioactives", tonnes: 4 },
		{ good: "Slaves", tonnes: 4 },
	]);
});
