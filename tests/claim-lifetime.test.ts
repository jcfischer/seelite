import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { readDeficit } from "../src/deficits";
import { tetherPose } from "../src/derelict";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import { generateGalaxy } from "../src/galaxy";
import { holdSummary } from "../src/hold";
import {
	applyHoldEvent,
	handOverEnvelope,
	type Holdings,
} from "../src/holdings";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { INCIDENT_WRECK_S } from "../src/incident-time";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import {
	shipmentHandoffs,
	shipmentTransferRefusal,
	type ShipmentPort,
	type ShipmentStep,
} from "../src/missing-shipment-handoff";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import {
	restoreMissingShipmentCustody,
	type MissingShipmentRow,
} from "../src/missing-shipment-state";
import { withShipment } from "../src/missing-shipment-rows";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { emptyRequests } from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import { cargoStanding, claimExpiresAtS } from "../src/shipment-claim";
import { salvageItemPrice } from "../src/jobs";
import { makeSystem } from "../src/sim";
import { commanderHold, newCommander } from "../src/station-commerce";
import { generateContents } from "../src/system";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	advanceTo,
	identifyMissingShipment,
	newWorld,
	reserveMissingShipment,
	type WorldState,
} from "../src/world-state";
import { laterCase } from "./helpers/later-case";
import { incident, incidentIdOf } from "./helpers/shipment-incident";

const SEED = 47;
const newCommanderHoldT = commanderHold(newCommander("courier"), 0).capacityT;
const { record, binding, reserved, stationName } = incident(SEED, 2);
const contents = generateContents(record);
const EXPIRES = binding.lossAtS + DERELICT_SALVAGER_S / 2;
const LIVE = binding.lossAtS + 60;

const port = (stationId: string, system = record.index): ShipmentPort => ({
	galaxy: 0,
	system,
	stationId,
	hostile: false,
});
const refinery = port(binding.to);
const lawful = port(
	contents.stations.find((s) => s.type !== "outpost" && s.id !== binding.to)!
		.id,
);
const fence = generateGalaxy(SEED, 0)
	.systems.flatMap((s) =>
		generateContents(s).stations.map((station) => ({ s, station })),
	)
	.find(({ station }) => station.type === "refinery" && station.blackMarket)!;
const fencePort = port(fence.station.id, fence.s.index);

function found(at: number): WorldState {
	const lost = advanceTo(reserved, at);
	return identifyMissingShipment(
		lost,
		0,
		incidentIdOf(lost),
		at,
		"visual identification",
	);
}
const pilot = (food = 0): Holdings => ({
	commander: { ...newCommander("courier"), cargo: { Food: food } },
	requests: emptyRequests(),
	ladders: emptyLadderRecord(),
	ladderPending: emptyPending(),
});
function scoop(world: WorldState, index: number, at: number, h = pilot()) {
	const system = makeSystem(record, at);
	const wreck = missingShipmentWreck(world, system, at)!;
	const container = tetherPose(wreck.pose, index);
	return applyHoldEvent(h, world, {
		kind: "wreck-scoop",
		key: wreck.key,
		galaxyIndex: 0,
		instanceOrdinal: wreck.row.instanceOrdinal,
		containerIndex: index,
		at,
		container,
		ship: container,
		gear: STOCK_SCOOP,
		bankE: 100,
	});
}
const save = (world: WorldState): SaveEnvelope => ({
	world,
	commander: {
		...newCommanderRecord("courier", { systemIndex: record.index }),
		dockedAt: carrierKey(record.index, "station-1"),
	},
});
const reload = (envelope: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(envelope))));
const give = (envelope: SaveEnvelope, item: ShipmentStep, at: ShipmentPort) =>
	handOverEnvelope(envelope, {
		galaxy: 0,
		incidentId: incidentIdOf(envelope.world),
		item,
		port: at,
	} as Parameters<typeof handOverEnvelope>[1]);
const rowOf = (envelope: { world: WorldState }): MissingShipmentRow =>
	envelope.world.galaxies[0].missingShipments[0]!;
const offered = (envelope: SaveEnvelope, at: ShipmentPort) =>
	shipmentHandoffs(envelope.world, at, envelope.world.gameTime)[0].actions.map(
		(a) => a.item,
	);
const lines = (envelope: SaveEnvelope, at: ShipmentPort | null = null) =>
	shipmentHandoffs(envelope.world, at, envelope.world.gameTime)[0].lines.join(
		"\n",
	);
const refused = (envelope: SaveEnvelope, item: ShipmentStep, at = lawful) =>
	shipmentTransferRefusal(
		envelope.world,
		{ galaxy: 0, incidentId: incidentIdOf(envelope.world), item, port: at },
		envelope.world.gameTime,
	);

function expectSettled(envelope: SaveEnvelope) {
	for (const at of [lawful, refinery, fencePort])
		for (const item of [
			"cargo",
			"cargo-release",
			"cargo-salvage",
			"cargo-fence",
		] as const)
			expect(give(envelope, item, at)).toBe(envelope);
}

function aboard(at: number, indices = [0, 1]): SaveEnvelope {
	let world = found(at);
	for (const index of indices) world = scoop(world, index, at).world;
	return save(world);
}
const later = (envelope: SaveEnvelope, at: number): SaveEnvelope => ({
	...envelope,
	world: advanceTo(envelope.world, at),
});

describe("the claim's lifetime", () => {
	test("lasts half the salvager interval from the loss", () => {
		expect(claimExpiresAtS(rowOf({ world: found(LIVE) }))).toBe(EXPIRES);
	});

	test("counts from the end of an attack, not from its start", () => {
		const { armed, binding, rowOf: attacked } = laterCase(2);
		const lostAt = binding.lossAtS + INCIDENT_ATTACK_S;
		expect(claimExpiresAtS(attacked(advanceTo(armed, lostAt)))).toBe(
			lostAt + DERELICT_SALVAGER_S / 2,
		);
	});

	test("a tonne taken before expiry stays bound to the refinery after it", () => {
		const envelope = later(aboard(EXPIRES - 1), EXPIRES + INCIDENT_WRECK_S);
		expect(rowOf(envelope).items.cargo).toEqual({ tonnes: 1, state: "held" });
		const rescued = give(envelope, "pod", lawful);
		expect(refused(rescued, "cargo-salvage")).not.toBeNull();
		expect(lines(rescued)).toContain("claimed");
	});

	test("a tonne taken at expiry is no longer the refinery's", () => {
		const envelope = aboard(EXPIRES);
		expect(rowOf(envelope).items.cargo).toEqual({
			tonnes: 1,
			state: "held",
			title: "lapsed",
		});
		expect(refused(envelope, "cargo", refinery)).toBe(
			"The refinery's claim on this tonne has expired.",
		);
		expect(give(envelope, "cargo", refinery)).toBe(envelope);
		expect(reload(envelope).world).toEqual(envelope.world);
	});

	test("survivor rights outrank expiry until safe transfer", () => {
		let envelope = aboard(EXPIRES);
		expect(refused(envelope, "cargo-salvage")).toBe(
			"The survivor's rights stand until they are safely transferred.",
		);
		expect(lines(envelope)).toContain("survivor's rights");
		envelope = give(envelope, "pod", lawful);
		expect(offered(envelope, lawful)).toContain("cargo-salvage");
		const owned = reload(give(envelope, "cargo-salvage", lawful));
		expect(rowOf(owned).items.cargo).toEqual({
			tonnes: 1,
			state: "handed-over",
			title: "salvage",
		});
		expect(owned.commander.state.cargo).toEqual({ [binding.good]: 1 });
		expect(owned.commander.state.credits).toBe(
			envelope.commander.state.credits,
		);
		expect(lines(owned)).toContain("kept as salvage");
		expectSettled(owned);
	});

	test("a survivor the salvagers took holds no rights", () => {
		const at = EXPIRES;
		let envelope = save(scoop(found(at), 1, at).world);
		envelope = later(envelope, binding.lossAtS + INCIDENT_WRECK_S);
		expect(offered(envelope, lawful)).toContain("cargo-salvage");
		expect(lines(envelope)).toContain("No claimant remains.");
	});

	test("a tonne still tethered reads by its standing at inspection", () => {
		const read = (at: number) => {
			const system = makeSystem(record, at);
			const world = found(at);
			const wreck = missingShipmentWreck(world, system, at)!;
			return missingShipmentReading(wreck, wreck.pose.pos, [])!.observed!;
		};
		const claimant = stationName(binding.to);
		expect(read(LIVE)[0]).toContain("surviving captain");
		expect(read(LIVE)[1]).toBe(
			`1 t claimed ${binding.good} — claimant ${claimant}`,
		);
		expect(read(EXPIRES)[1]).toBe(
			`1 t ${binding.good} — the captain's until safe transfer`,
		);
	});

	test("a posted reward binds the tonne even back at the wreck", () => {
		const world = found(EXPIRES);
		const row = rowOf({ world });
		const posted = withShipment(world, 0, {
			...row,
			claim: { rewardCr: 10 },
		});
		const taken = scoop(posted, 1, EXPIRES).world;
		expect(rowOf({ world: taken }).items.cargo).toEqual({
			tonnes: 1,
			state: "held",
		});
	});

	test("taking only the pod leaves the tethered tonne untitled", () => {
		const taken = scoop(found(EXPIRES), 0, EXPIRES).world;
		expect(rowOf({ world: taken }).items.cargo).toEqual({
			tonnes: 1,
			state: "wreck",
		});
	});

	test("a failed scoop never changes title", () => {
		const world = found(EXPIRES);
		const full = scoop(world, 1, EXPIRES, pilot(newCommanderHoldT));
		expect(full.world).toBe(world);
		expect(full.signals.wreckScoop?.refusal).toContain(
			`1 t Captain's ${binding.good} must be recovered whole.`,
		);
		expect(rowOf(full).items.cargo).toEqual({ tonnes: 1, state: "wreck" });
	});

	test("a death returns a lapsed tonne to the wreck without its marker", () => {
		const envelope = aboard(EXPIRES);
		const restored = restoreMissingShipmentCustody(envelope.world);
		expect(rowOf({ world: restored }).items.cargo).toEqual({
			tonnes: 1,
			state: "wreck",
		});
		expect(reload(save(restored)).world).toEqual(restored);
		const checkpoint = restoreMissingShipmentCustody(
			envelope.world,
			envelope.world,
		);
		expect(rowOf({ world: checkpoint }).items.cargo.title).toBe("lapsed");
	});
});

describe("the captain's release", () => {
	test("needs the rescue first", () => {
		const envelope = aboard(LIVE);
		expect(refused(envelope, "cargo-release")).toBe(
			"The captain has not been safely transferred.",
		);
		expect(give(envelope, "cargo-release", lawful)).toBe(envelope);
	});

	test("makes the tonne the pilot's once, with no reward beside it", () => {
		const rescued = give(aboard(LIVE), "pod", lawful);
		expect(offered(rescued, lawful)).toContain("cargo-release");
		const owned = reload(give(rescued, "cargo-release", lawful));
		expect(rowOf(owned).items.cargo).toEqual({
			tonnes: 1,
			state: "handed-over",
			title: "released",
		});
		expect(owned.commander.state.cargo).toEqual({ [binding.good]: 1 });
		expect(owned.commander.state.credits).toBe(rescued.commander.state.credits);
		const hold = holdSummary(
			owned.commander.state,
			owned.commander.requests,
			owned.world,
		);
		expect(hold.lines.map((l) => [l.goodName, l.owner])).toEqual([
			[binding.good, "pilot"],
		]);
		expect(lines(owned)).toContain("released 1 t");
		expectSettled(owned);
	});

	test("is not offered after the tonne went back to the refinery", () => {
		let envelope = give(aboard(LIVE), "pod", lawful);
		const row = rowOf(envelope);
		envelope = {
			...envelope,
			world: withShipment(envelope.world, 0, {
				...row,
				claim: { rewardCr: 10 },
			}),
		};
		envelope = give(envelope, "cargo", refinery);
		expect(rowOf(envelope).items.cargo.title).toBeUndefined();
		expect(give(envelope, "cargo-release", lawful)).toBe(envelope);
		expect(envelope.commander.state.cargo).toEqual({});
	});
});

describe("taking protected goods", () => {
	test("a lawful market cannot sell them: they are not the pilot's cargo", () => {
		const envelope = aboard(LIVE);
		expect(envelope.commander.state.cargo).toEqual({});
		expect(refused(envelope, "cargo-fence", lawful)).toBe(
			"No lawful market buys claimed cargo.",
		);
		expect(give(envelope, "cargo-fence", lawful)).toBe(envelope);
		expect(offered(envelope, lawful)).not.toContain("cargo-fence");
	});

	test("a fence buys them once under a stolen marker", () => {
		const envelope = aboard(LIVE);
		expect(offered(envelope, fencePort)).toContain("cargo-fence");
		const sold = reload(give(envelope, "cargo-fence", fencePort));
		expect(rowOf(sold).items.cargo).toEqual({
			tonnes: 1,
			state: "handed-over",
			title: "stolen",
		});
		expect(sold.commander.state.credits).toBeGreaterThan(
			envelope.commander.state.credits,
		);
		expect(sold.commander.state.cargo).toEqual({});
		expect(sold.world.galaxies[0].legalStatus).toEqual(
			envelope.world.galaxies[0].legalStatus,
		);
		const key = carrierKey(fence.s.index, fence.station.localCarrierId);
		expect(sold.world.galaxies[0].deficits[key]).toBeDefined();
		expect(
			readDeficit(
				sold.world.galaxies[0].deficits,
				key,
				binding.good,
				sold.world.gameTime / 60,
			),
		).toBeLessThan(0);
		expect(lines(sold)).toContain("stolen goods");
		expectSettled(sold);
	});
});

describe("a disabled carrier", () => {
	const galaxy = generateGalaxy(SEED, 0);
	const roster = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const base = reserveMissingShipment(newWorld(SEED), record, roster);
	const scheduled = base.galaxies[0].missingShipments[0]!;
	const disabled = withShipment(base, 0, { ...scheduled, cause: "failure" });

	test("keeps its cargo private and its captain visible", () => {
		const system = makeSystem(record, LIVE);
		const lost = advanceTo(disabled, LIVE);
		const world = identifyMissingShipment(
			lost,
			0,
			incidentIdOf(lost),
			LIVE,
			"visual identification",
		);
		const wreck = missingShipmentWreck(world, system, LIVE)!;
		expect(wreck.row.containers).toEqual([]);
		expect(missingShipmentReading(wreck, wreck.pose.pos, [])!.observed).toEqual(
			[
				"Surviving captain aboard",
				`Cargo private, consigned to ${stationName(binding.to)}`,
			],
		);
	});
});

const outcome = (
	envelope: SaveEnvelope,
	item: ShipmentStep,
	at: ShipmentPort,
	food = 0,
) =>
	applyHoldEvent(pilot(food), envelope.world, {
		kind: "shipment",
		transfer: {
			galaxy: 0,
			incidentId: incidentIdOf(envelope.world),
			item,
			port: at,
		} as Parameters<typeof handOverEnvelope>[1],
		at: envelope.world.gameTime,
	});

describe("what each step says", () => {
	const labels = (envelope: SaveEnvelope, at: ShipmentPort) =>
		shipmentHandoffs(
			envelope.world,
			at,
			envelope.world.gameTime,
		)[0].actions.map((a) => a.label);
	const good = binding.good;

	test("names the release, the salvage and the fence sale", () => {
		const bound = give(aboard(LIVE), "pod", lawful);
		expect(labels(bound, fencePort)).toEqual([
			`Take ${good} as the captain's payment`,
			`Sell ${good} to the fence as stolen goods`,
		]);
		const lapsed = give(aboard(EXPIRES), "pod", lawful);
		expect(labels(lapsed, lawful)).toEqual([`Keep ${good} as salvage`]);
	});

	test("says why each title step is refused", () => {
		const bound = give(aboard(LIVE), "pod", lawful);
		const survivor = aboard(EXPIRES);
		const abandoned = give(survivor, "pod", lawful);
		expect(refused(bound, "cargo-salvage")).toBe(
			"The refinery's claim still stands.",
		);
		expect(refused(abandoned, "cargo-release")).toBe(
			"No claim is left for the captain to release.",
		);
		expect(refused(abandoned, "cargo-fence", fencePort)).toBe(
			"Keep it as salvage and sell it openly.",
		);
		expect(refused(survivor, "cargo-fence", refinery)).toBe(
			"No lawful market buys claimed cargo.",
		);
		expect(refused(bound, "cargo-release", { ...lawful, hostile: true })).toBe(
			"This port is hostile to you.",
		);
		expect(
			shipmentTransferRefusal(
				bound.world,
				{ galaxy: 0, incidentId: "none", item: "cargo-fence", port: lawful },
				LIVE,
			),
		).toBe("That item is not aboard.");
	});

	test("reports the price the fence paid", () => {
		const envelope = aboard(LIVE);
		const sale = outcome(envelope, "cargo-fence", fencePort);
		const paid = sale.holdings.commander.credits - pilot().commander.credits;
		const at = envelope.world.gameTime;
		expect(paid).toBeCloseTo(
			salvageItemPrice(
				{
					station: fence.station,
					system: fence.s,
					deficits: envelope.world.galaxies[0].deficits,
					gameTimeMin: at / 60,
					holdT: newCommanderHoldT,
				},
				{ kind: "good", id: binding.good, tonnes: 1 },
			),
			6,
		);
		expect(sale.signals.message).toBe(
			`Sold to the fence as stolen goods for ${paid.toFixed(2)} Cr.`,
		);
		const key = carrierKey(fence.s.index, fence.station.localCarrierId);
		expect(sale.world.galaxies[0].deficits[key]!.updatedAt).toBe(at / 60);
	});

	test("refuses a release into a hold with no room", () => {
		const bound = give(aboard(LIVE), "pod", lawful);
		const full = outcome(bound, "cargo-release", lawful, newCommanderHoldT + 1);
		expect(full.world).toBe(bound.world);
		expect(full.signals.message).toBe("Hold full: nothing changed.");
	});

	test("lists the tonne aboard by whose it still is", () => {
		const names = (envelope: SaveEnvelope) =>
			holdSummary(
				newCommander("courier"),
				emptyRequests(),
				envelope.world,
			).lines.map((l) => l.goodName);
		expect(names(aboard(LIVE, [1]))).toEqual([`Claimed ${good}`]);
		const protectedTonne = aboard(EXPIRES);
		expect(names(protectedTonne)).toContain(`Captain's ${good}`);
		expect(names(give(protectedTonne, "pod", lawful))).toContain(
			`Unclaimed ${good}`,
		);
	});

	test("reads an abandoned tonne at the wreck as unclaimed", () => {
		const envelope = give(aboard(EXPIRES, [0]), "pod", lawful);
		expect(rowOf(envelope).items.cargo).toEqual({
			tonnes: 1,
			state: "wreck",
		});
		expect(cargoStanding(rowOf(envelope), EXPIRES)).toBe("abandoned");
		const system = makeSystem(record, EXPIRES);
		const wreck = missingShipmentWreck(envelope.world, system, EXPIRES)!;
		expect(
			missingShipmentReading(wreck, wreck.pose.pos, [])!.observed![0],
		).toBe(`1 t unclaimed ${good}`);
	});
});

describe("the saved title", () => {
	const bound = give(aboard(LIVE), "pod", lawful);
	const released = give(bound, "cargo-release", lawful);
	const tampered = (
		envelope: SaveEnvelope,
		change: (row: MissingShipmentRow) => void,
	) => {
		const copy = structuredClone(envelope);
		change(rowOf(copy));
		return () => reload(copy);
	};
	const titled = (title: string) => (row: MissingShipmentRow) => {
		Object.assign(row.items.cargo, { title });
	};

	test("is refused when it does not fit the tonne", () => {
		const message = "missing shipment: inconsistent cargo title";
		expect(tampered(released, titled("gift"))).toThrow(message);
		expect(tampered(released, titled("lapsed"))).toThrow(message);
		expect(tampered(bound, titled("released"))).toThrow(message);
		expect(tampered(released, (row) => delete row.rescue)).toThrow(message);
		expect(
			tampered(released, (row) => {
				titled("salvage")(row);
				delete row.rescue;
			}),
		).not.toThrow();
	});

	test("is not lapsed before the claim has ended", () => {
		const message = "missing shipment: inconsistent cargo title";
		expect(tampered(aboard(LIVE), titled("lapsed"))).toThrow(message);
		const lapsed = aboard(EXPIRES);
		expect(tampered(lapsed, (row) => delete row.timeline)).toThrow(message);
		expect(
			tampered(lapsed, (row) => {
				row.claim = { rewardCr: 10 };
			}),
		).toThrow(message);
		expect(tampered(lapsed, () => {})).not.toThrow();
	});

	test("survives a death once the tonne was handed over", () => {
		const restored = restoreMissingShipmentCustody(released.world);
		expect(rowOf({ world: restored }).items.cargo.title).toBe("released");
		const aboardAtDeath = restoreMissingShipmentCustody(aboard(LIVE).world);
		expect("title" in rowOf({ world: aboardAtDeath }).items.cargo).toBe(false);
	});
});
