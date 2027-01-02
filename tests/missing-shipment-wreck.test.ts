import { anchorFor } from "../src/incident-resume";
import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { tetherPose } from "../src/derelict";
import { derelictNextLossAt, derelictSlots } from "../src/derelict-slots";
import { generateGalaxy } from "../src/galaxy";
import { applyHoldEvent, type Holdings } from "../src/holdings";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { bindSalvage } from "../src/jobs";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { migrateEquipment } from "../src/loadout";
import {
	identifyRangeKm,
	liveDerelicts,
	wreckContact,
} from "../src/long-range-scanner";
import { LONG_RANGE_SCANNER } from "../src/market";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { emptyRequests, requestAction } from "../src/requests";
import { salvageTargetsOf } from "../src/salvage-jobs";
import { cueReading, type WreckCue, wreckCueMarkup } from "../src/scanner-view";
import { makeSystem } from "../src/sim";
import { newCommander } from "../src/station-commerce";
import { generateContents, placeBodies } from "../src/system";
import { sweepSources } from "../src/system-sweep";
import { AU_KM, NEAR_FAR_KM, range } from "../src/units";
import { add, length, sub, v3 } from "../src/vec3";
import {
	advanceTo,
	effectiveCarrier,
	materializeDerelict,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { boardContext } from "./helpers/job-board";

const record = generateGalaxy(47, 0).systems[2];
const galaxy = generateGalaxy(47, 0);
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const { lossAtS, key: vessel } =
	reserved.galaxies[0].missingShipments[0]!.binding;
const system = makeSystem(record, lossAtS);
const lost = advanceTo(reserved, lossAtS + 60);
const lossPos = lost.galaxies[0].missingShipments[0]!.loss!.pos;
const wreck = (world: WorldState, at = world.gameTime) =>
	missingShipmentWreck(world, system, at);
const reading = (
	world: WorldState,
	offsetKm: number,
	modules: readonly string[] = [],
) =>
	missingShipmentReading(
		wreck(world),
		add(wreck(world)!.pose.pos, v3(offsetKm, 0, 0)),
		modules,
	)!;

const identify = (
	world: WorldState,
	offsetKm: number,
	modules: readonly string[] = [],
) => {
	const commander = {
		...newCommander("courier"),
		loadout: migrateEquipment("courier", [...modules]).loadout,
	};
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
			shipPos: add(wreck(world)!.pose.pos, v3(offsetKm, 0, 0)),
			at: world.gameTime,
		},
	);
};
const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));

test("the cue keeps the selected wreck's tethers over a closer reading", () => {
	const near = { key: "2:derelict-0", km: 3, signal: {} };
	const lostReading = {
		key: "2:missing-freighter",
		km: 8,
		signal: {},
		observed: ["Flight recorder"],
	};
	const far = { key: "2:derelict-1", km: 40, signal: {}, observed: undefined };
	const hidden = { key: "2:derelict-2", km: 1, signal: null };
	const all = [far, lostReading, near, hidden];
	expect(cueReading(all, "2:missing-freighter")).toBe(lostReading);
	expect(cueReading(all, null)).toBe(near);
	expect(cueReading(all, "2:derelict-1")).toBe(near);
	expect(cueReading([hidden], null)).toBeUndefined();
});

test("hidden: nothing is projected before the loss, and nothing is named before a flown identification", () => {
	expect(wreck(reserved)).toBeNull();
	expect(wreck(advanceTo(reserved, lossAtS - 1))).toBeNull();
	expect(wreck(lost, lossAtS - 1)).toBeNull();
	const far = reading(lost, 3000);
	expect(far.identified).toBe(false);
	expect(far.observed).toBeUndefined();
	expect(far.signal).toBeNull();
	expect(wreckContact(far)).toBeNull();
	const fitted = reading(lost, 500, [LONG_RANGE_SCANNER]);
	expect(fitted.signal).not.toBeNull();
	expect(fitted.observed).toBeUndefined();
	expect(wreckContact(fitted)).toBeNull();
	const outside = identify(lost, 10.01);
	expect(outside.world).toBe(lost);
});

test("the wreck sits at the loss pose in the flight's own anchored frame", () => {
	const at = wreck(lost, lossAtS)!;
	expect(at.pose.pos).toEqual(lossPos);
	const nearest = placeBodies(system.contents, lossAtS)
		.map((b) => ({ id: b.id, km: length(sub(b.pos, lossPos)) }))
		.sort((a, b) => a.km - b.km)[0];
	expect(nearest.km).toBeGreaterThan(NEAR_FAR_KM);
	expect(at.pose.bodyId).toBe(system.contents.star.id);
	expect(at.region).toBe("Far from any station");
	expect(at.solidAt(lossAtS)).toBe(true);
	expect(at.pose.hull).toBe("freighter");
});

test("approached: a flown identification writes dated, sourced knowledge once", () => {
	const found = identify(lost, 9.9);
	expect(found.signals.identifiedWreck).toBe(true);
	expect(found.holdings.ladderPending.kinds).toEqual(["wreck"]);
	const row = found.world.galaxies[0].missingShipments[0]!;
	expect(row.identifiedAtS).toBe(lost.gameTime);
	expect(row.observations).toEqual([
		{ source: "visual identification", atS: lost.gameTime },
	]);
	expect(found.world.galaxies[0].knowledge).toEqual(lost.galaxies[0].knowledge);
	const again = identify(found.world, 9.9);
	expect(again.world).toBe(found.world);
	const scanned = identify(lost, 100, [LONG_RANGE_SCANNER]);
	expect(scanned.world.galaxies[0].missingShipments[0]!.observations).toEqual([
		{ source: "scanner identification", atS: lost.gameTime },
	]);
});

test("identified: contact and in-range observations, knowledge kept through reload", () => {
	const found = identify(lost, 9.9).world;
	const loaded = reload(found);
	const far = reading(loaded, 3000);
	expect(far.identified).toBe(true);
	expect(far.observed).toBeUndefined();
	const contact = wreckContact(far)!;
	expect(
		wreckContact({ ...far, key: carrierKey(2, "commander-wreck") })?.name,
	).toStartWith("Own wreck ");
	expect(contact).toMatchObject({
		id: "2:missing-freighter",
		kind: "wreck",
		shipType: "freighter",
		condition: "destroyed",
	});
	expect(contact.id).not.toBe(vessel);
	const good = loaded.galaxies[0].missingShipments[0]!.binding.good;
	expect(reading(loaded, 9.9).observed).toEqual([
		"Sealed survivor pod — surviving captain",
		expect.stringContaining(`1 t claimed ${good} — claimant `),
		"Flight recorder",
	]);
});

test("the frame holds after time advance, vessel replacement and re-entry", () => {
	const early = wreck(lost)!;
	const offset = (w: typeof early, at: number) =>
		sub(
			w.pose.pos,
			placeBodies(system.contents, at).find((b) => b.id === w.pose.bodyId)!.pos,
		);
	const laterAt = lossAtS + 40 * 3600;
	const later = reload(advanceTo(lost, laterAt));
	expect(
		effectiveCarrier(later.galaxies[0], vessel, laterAt, later).instanceOrdinal,
	).toBeGreaterThan(0);
	const fresh = missingShipmentWreck(
		later,
		makeSystem(record, laterAt),
		laterAt,
	)!;
	expect(
		length(sub(offset(fresh, laterAt), offset(early, lost.gameTime))),
	).toBeLessThan(1e-6);
	expect(fresh.pose.pos).toEqual(early.pose.pos);
	expect(fresh.pose.vel).toEqual({ x: 0, y: 0, z: 0 });
});

test("recovered tethers leave the scene, and the completed wreck is gone", () => {
	const found = identify(lost, 9.9).world;
	const withItems = (
		cargo: "wreck" | "held" | "handed-over",
		others: "wreck" | "handed-over",
		resolved = false,
	) => {
		const next = structuredClone(found);
		const row = next.galaxies[0].missingShipments[0]!;
		row.items.cargo.state = cargo;
		row.items.pod.state = others;
		row.items.recorder.state = others;
		if (resolved) row.resolvedAtS = found.gameTime;
		return reload(next);
	};
	const full = wreck(found)!;
	expect(full.row.containers.map((c) => c.left)).toEqual([1, 1, 1]);
	const held = withItems("held", "wreck");
	expect(wreck(held)!.row.containers.map((c) => c.left)).toEqual([1, 0, 1]);
	expect(reading(held, 5).observed).toEqual([
		"Sealed survivor pod — surviving captain",
		"Flight recorder",
	]);
	expect(wreck(withItems("handed-over", "handed-over", true))).toBeNull();
	for (let i = 0; i < 3; i++)
		expect(
			length(sub(tetherPose(full.pose, i).pos, full.pose.pos)),
		).toBeGreaterThan(0);
});

test("a nearby unrelated salvage job cannot claim the wreck", () => {
	const slot = derelictSlots(record.index, record.government)[0].key;
	const at = derelictNextLossAt(record.seed, slot, lossAtS) + 1;
	const world = materializeDerelict(advanceTo(lost, at), 0, slot, at);
	const salvage = liveDerelicts(world, system, at);
	expect(salvage.map((w) => w.key)).toContain(slot);
	expect(salvage.map((w) => w.key)).not.toContain("2:missing-freighter");
	expect(wreck(world)!.key).toBe(carrierKey(2, "missing-freighter"));
	expect(
		sweepSources(world, 0, record.index).some((r) =>
			r.id.includes("missing-freighter"),
		),
	).toBe(false);

	const posting = makeSystem(record, at);
	const target = salvageTargetsOf(world, posting, at).find(
		(t) => t.slotKey === slot,
	)!;
	const station = posting.contents.stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === target.homeStationKey,
	)!;
	const offer = bindSalvage({
		...boardContext(galaxy.systems, record, station),
		gameTimeMin: at / 60,
		salvageTargets: [target],
		holdT: 200,
	})[0];
	if (offer.operand.kind !== "salvage") throw new Error("not a salvage offer");
	const { containerIndex } = offer.operand;
	const holdings: Holdings = {
		commander: newCommander("courier"),
		requests: requestAction(emptyRequests(), [offer], "accept", offer.id, {
			now: at,
			docked: offer.requester,
			cargo: {},
			holdRoomT: 200,
			holdCapacityT: 200,
			standing: "clean",
			equipment: [],
		}).state,
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
	};
	expect(holdings.requests.byId[offer.id].status).toBe("accepted");
	const incident = wreck(world)!;
	const scoop = (key: typeof slot, instanceOrdinal: number, index: number) => {
		const tether = tetherPose(incident.pose, index);
		return applyHoldEvent(holdings, world, {
			kind: "wreck-scoop",
			gear: STOCK_SCOOP,
			bankE: 100,
			galaxyIndex: 0,
			key,
			instanceOrdinal,
			containerIndex: index,
			at,
			container: tether,
			ship: tether,
		});
	};
	for (let i = 0; i < incident.row.containers.length; i++) {
		expect(
			scoop(incident.key, incident.row.instanceOrdinal, i).holdings.requests,
		).toBe(holdings.requests);
	}
	const control = scoop(slot, target.instanceOrdinal, containerIndex);
	expect(control.holdings.requests).not.toEqual(holdings.requests);
});

test("the wreck belongs to its own system and galaxy only", () => {
	expect(
		missingShipmentWreck(
			lost,
			makeSystem(galaxy.systems[0], lost.gameTime),
			lost.gameTime,
		),
	).toBeNull();
});

test("a loss hangs from the nearest body in range, else from the star", () => {
	const at = (id: string, x: number) => ({ id, pos: v3(x, 0, 0) });
	const pos = v3(NEAR_FAR_KM, 0, 0);
	const fromStar = { bodyId: "star", offset: pos };
	expect(anchorFor([], pos, "star")).toEqual(fromStar);
	expect(anchorFor([at("edge", 0)], pos, "star")).toEqual(fromStar);
	const near = at("near", NEAR_FAR_KM - 10);
	const farther = at("farther", NEAR_FAR_KM - 20);
	for (const bodies of [
		[near, farther],
		[farther, near],
	])
		expect(anchorFor(bodies, pos, "star")).toEqual({
			bodyId: "near",
			offset: v3(10, 0, 0),
		});
});

test("no incident, no wreck and no reading", () => {
	expect(missingShipmentWreck(newWorld(47), system, lost.gameTime)).toBeNull();
	expect(missingShipmentReading(null, v3(0, 0, 0), [])).toBeNull();
});

test("the wreck reads as a stored row, identified out to the exact range", () => {
	expect(wreck(lost)!.row).toMatchObject({
		instanceOrdinal: reserved.galaxies[0].missingShipments[0]!.binding.instance,
		stored: true,
	});
	const range = identifyRangeKm([]);
	const found = identify(lost, range).world;
	expect(wreck(found)!.identified).toBe(true);
	const edge = reading(found, range);
	expect(edge.km).toBe(range);
	expect(edge.observed).toHaveLength(3);
});

test("the cue lists what is observed and nothing otherwise", () => {
	const cue: WreckCue = {
		identified: true,
		strength: 1,
		offNoseDeg: 12,
		arrowDeg: null,
		region: "Deep space",
		km: 1234,
	};
	expect(wreckCueMarkup(cue)).toContain("DERELICT · IDENTIFIED</small>");
	expect(wreckCueMarkup({ ...cue, hull: "DISABLED" })).toContain(
		"DISABLED · IDENTIFIED</small>",
	);
	expect(
		wreckCueMarkup({ ...cue, hull: "DISABLED", identified: false }),
	).toContain("DERELICT · SCANNER RETURN</small>");
	expect(wreckCueMarkup({ ...cue, identified: false })).toContain(
		"DERELICT · SCANNER RETURN</small>",
	);
	const switchKm = 0.01 * AU_KM;
	for (const km of [0.349, 0.5, 2.5, 1234, switchKm - 1, switchKm]) {
		expect(wreckCueMarkup({ ...cue, km })).toContain(
			`<strong>${range(km)}</strong>`,
		);
	}
	expect(wreckCueMarkup(cue)).toEndWith("off nose<br>Deep space");
	expect(wreckCueMarkup({ ...cue, observed: [] })).toEndWith("<br>Deep space");
	expect(wreckCueMarkup({ ...cue, observed: ["Pod", "Recorder"] })).toEndWith(
		"<br>Deep space<br>Pod · Recorder",
	);
});
