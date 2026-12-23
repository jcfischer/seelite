import {
	findShipment,
	memoryIncidentId,
	withShipment,
} from "./missing-shipment-rows";
import { incidentMemoryLines } from "./incident-memory";
import { carrierKey } from "./carrier-key";
import { readDeficit, recordTrade } from "./deficits";
import { generateGalaxy, type SystemRecord } from "./galaxy";
import { SALVAGE_PAY_FACTOR, salvageItemPrice } from "./jobs";
import { dockingRefusedByLaw } from "./legal";
import { hasMarket } from "./market";
import { SHIPMENT_ITEM_KEYS } from "./missing-shipment-hold";
import { type MissingShipmentRow } from "./missing-shipment-state";
import type { SaveCommitOutcome } from "./save-store";
import { generateContents, type Station } from "./system";
import { effectiveCarrier, type WorldState } from "./world-state";

export type ShipmentItem = (typeof SHIPMENT_ITEM_KEYS)[number];

/** The berth a pilot is docked at. `hostile` is the docking protocol's own
 *  flip; the law and the station's condition are read from the world. */
export interface ShipmentPort {
	galaxy: number;
	system: number;
	stationId: string;
	hostile: boolean;
}

export interface ShipmentTransfer {
	galaxy: number;
	incidentId: string;
	item: ShipmentItem;
	port: ShipmentPort;
}

export interface ShipmentHandoffAction {
	item: ShipmentItem;
	galaxy: number;
	incidentId: string;
	label: string;
}

export interface ShipmentHandoff {
	incidentId: string;
	lines: string[];
	actions: ShipmentHandoffAction[];
}

export const shipmentIncidentId = (
	galaxy: number,
	b: MissingShipmentRow["binding"],
): string => memoryIncidentId({ binding: { ...b, galaxy } });

const stations = new Map<
	string,
	{ record: SystemRecord; station: Station | undefined }
>();

function stationAt(seed: number, galaxy: number, system: number, id: string) {
	const key = `${seed}|${galaxy}|${system}|${id}`;
	let found = stations.get(key);
	// Stryker disable next-line ConditionalExpression: a memo hit and a rebuild give equal stations
	if (!found) {
		const record = generateGalaxy(seed, galaxy).systems[system];
		found = {
			record,
			station: generateContents(record).stations.find((s) => s.id === id),
		};
		// Stryker disable next-line CallExpression: without the memo the station is rebuilt equal
		stations.set(key, found);
	}
	return found;
}

/** Why nothing may be handed over at this berth, or null. */
export function shipmentPortRefusal(
	world: WorldState,
	port: ShipmentPort,
	at: number,
): string | null {
	const { station } = stationAt(
		world.seed,
		port.galaxy,
		port.system,
		port.stationId,
	);
	if (!station || !hasMarket(station)) return "This is not a lawful port.";
	const env = world.galaxies[port.galaxy];
	const key = carrierKey(port.system, station.localCarrierId);
	if (
		port.hostile ||
		dockingRefusedByLaw(env.legalStatus, { key, type: station.type }, at)
	)
		return "This port is hostile to you.";
	if (effectiveCarrier(env, key, at, world).condition !== "operational")
		return "This port is not operational.";
	return null;
}

const isRequester = (row: MissingShipmentRow, port: ShipmentPort) =>
	port.galaxy === row.binding.galaxy &&
	port.system === row.binding.system &&
	port.stationId === row.binding.to;

/** Why this item cannot change hands here and now, or null. */
export function shipmentTransferRefusal(
	world: WorldState,
	{ galaxy, incidentId, item, port }: ShipmentTransfer,
	at: number,
): string | null {
	const row = findShipment(world.galaxies[galaxy], incidentId);
	if (row?.items[item].state !== "held") return "That item is not aboard.";
	if (item !== "pod" && !isRequester(row, port))
		return "Only the refinery that reported the loss can take this.";
	const refusal = shipmentPortRefusal(world, port, at);
	if (refusal) return refusal;
	if (item === "cargo" && !row.claim)
		return "The refinery has not posted its salvage reward yet.";
	return null;
}

/**
 * Posts the refinery's salvage pay for the claimed tonne, at ordinary
 * salvage pricing, the first time the pilot docks there with it. Once on the
 * row it is never quoted again.
 */
export function quoteShipmentClaim(
	world: WorldState,
	galaxy: number,
	port: ShipmentPort,
	at: number,
	holdT: () => number,
): WorldState {
	return world.galaxies[galaxy].missingShipments.reduce(
		(quoted, row) => quoteClaim(quoted, row, port, at, holdT),
		world,
	);
}

function quoteClaim(
	world: WorldState,
	row: MissingShipmentRow,
	port: ShipmentPort,
	at: number,
	holdT: () => number,
): WorldState {
	if (
		row.items.cargo.state !== "held" ||
		row.claim ||
		!isRequester(row, port) ||
		shipmentPortRefusal(world, port, at)
	)
		return world;
	const { galaxy } = port;
	const { record, station } = stationAt(
		world.seed,
		port.galaxy,
		port.system,
		port.stationId,
	);
	const priceCr = salvageItemPrice(
		{
			station: station!,
			system: record,
			deficits: world.galaxies[galaxy].deficits,
			gameTimeMin: at / 60,
			holdT: holdT(),
		},
		// Stryker disable next-line StringLiteral: every kind but "fitting" is priced as a good
		{ kind: "good", id: row.binding.good, tonnes: 1 },
	);
	return withShipment(world, galaxy, {
		...row,
		claim: { rewardCr: SALVAGE_PAY_FACTOR * priceCr },
	});
}

function relieveShortage(
	world: WorldState,
	galaxy: number,
	row: MissingShipmentRow,
	at: number,
	holdT: number,
): WorldState {
	if (row.marketAppliedAtS === undefined) return world;
	const b = row.binding;
	const { station } = stationAt(world.seed, galaxy, b.system, b.to);
	const key = carrierKey(b.system, station!.localCarrierId);
	const env = world.galaxies[galaxy];
	const atMin = Math.max(at / 60, env.deficits[key]?.updatedAt ?? 0);
	const short = readDeficit(env.deficits, key, b.good, atMin);
	if (short <= 0) return world;
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = {
		...env,
		deficits: recordTrade(env.deficits, key, {
			goodName: b.good,
			units: -Math.min(1, short),
			gameTimeMin: atMin,
			holdT,
		}),
	};
	return { ...world, galaxies };
}

function nextShipmentRescue(
	world: WorldState,
	port: ShipmentPort,
	at: number,
	tried: ReadonlySet<string>,
): ShipmentTransfer | null {
	for (let galaxy = 0; galaxy < world.galaxies.length; galaxy++)
		for (const row of world.galaxies[galaxy].missingShipments) {
			const incidentId = shipmentIncidentId(galaxy, row.binding);
			const transfer: ShipmentTransfer = {
				galaxy,
				incidentId,
				item: "pod",
				port,
			};
			if (
				!tried.has(incidentId) &&
				!shipmentTransferRefusal(world, transfer, at)
			)
				return transfer;
		}
	return null;
}

/**
 * One handover is written at a time. A docked pilot's pods are offered one
 * after another, each once per visit unless the rescue's own save went stale.
 */
export class ShipmentHandoverQueue {
	private tried = new Set<string>();
	private writing = false;

	get saving(): boolean {
		return this.writing;
	}

	nextRescue(
		world: WorldState,
		port: ShipmentPort | null,
		at: number,
	): ShipmentTransfer | null {
		if (!port) {
			this.tried.clear();
			return null;
		}
		if (this.writing) return null;
		const rescue = nextShipmentRescue(world, port, at, this.tried);
		if (rescue) this.tried.add(rescue.incidentId);
		return rescue;
	}

	async write(
		transfer: ShipmentTransfer,
		commit: () => Promise<SaveCommitOutcome>,
	): Promise<SaveCommitOutcome> {
		this.writing = true;
		try {
			const outcome = await commit();
			if (outcome === "stale" && transfer.item === "pod")
				this.tried.delete(transfer.incidentId);
			return outcome;
		} finally {
			this.writing = false;
		}
	}
}

/** What one handover does to the world, or the world as given when refused.
 *  The commander's side of it is Holdings'. */
export function shipmentHandedOver(
	world: WorldState,
	transfer: ShipmentTransfer,
	at: number,
	holdT: number,
): WorldState {
	if (shipmentTransferRefusal(world, transfer, at)) return world;
	const { galaxy, incidentId, item, port } = transfer;
	const row = findShipment(world.galaxies[galaxy], incidentId)!;
	const items = {
		...row.items,
		[item]: { ...row.items[item], state: "handed-over" as const },
	};
	const done = SHIPMENT_ITEM_KEYS.every(
		(key) => items[key].state === "handed-over",
	);
	const moved = withShipment(world, galaxy, {
		...row,
		items,
		...(item === "pod"
			? {
					rescue: {
						galaxy: port.galaxy,
						system: port.system,
						stationId: port.stationId,
					},
				}
			: {}),
		...(done ? { resolvedAtS: at } : {}),
	});
	return item === "cargo"
		? relieveShortage(moved, galaxy, row, at, holdT)
		: moved;
}

const BUTTONS: Record<ShipmentItem, (good: string) => string> = {
	pod: () => "Transfer survivor",
	cargo: (good) => `Return claimed ${good}`,
	recorder: () => "Submit flight recorder",
};

function itemLine(
	world: WorldState,
	row: MissingShipmentRow,
	item: ShipmentItem,
	refinery: string,
): string {
	const b = row.binding;
	const { state } = row.items[item];
	if (state === "wreck") return `Still at the wreck: ${item}.`;
	if (item === "pod") {
		const name = row.items.pod.name;
		if (state === "held")
			return `${name} is aboard in a sealed pod. Dock at a lawful, operational station to land them.`;
		const at = row.rescue;
		const station =
			at && stationAt(world.seed, at.galaxy, at.system, at.stationId).station;
		return `${name} arrived safely${station ? ` at ${station.name}` : ""}.`;
	}
	if (item === "cargo") {
		const reward = row.claim
			? ` Salvage reward: ${row.claim.rewardCr.toFixed(2)} Cr`
			: "";
		if (state === "held")
			return `1 t of claimed ${b.good} is aboard. Return it to ${refinery}.${reward}`;
		return `1 t of ${b.good} returned to ${refinery}.${reward && `${reward}, paid.`}`;
	}
	if (state === "held")
		return `The flight recorder is aboard. Submit it to ${refinery}.`;
	return `Flight recorder submitted to ${refinery}. Observed: lost at ${b.lossAtS.toFixed(0)} s to incoming fire; identification damaged. Not recorded: the attacker or the bearing of the attack.`;
}

/** The report of every incident the pilot has recovered something from. */
export function shipmentHandoffs(
	world: WorldState,
	port: ShipmentPort | null,
	at: number,
): ShipmentHandoff[] {
	return world.galaxies.flatMap((env, galaxy) =>
		env.missingShipments.flatMap((row) => {
			if (
				!row.memory &&
				SHIPMENT_ITEM_KEYS.every((key) => row.items[key].state === "wreck")
			)
				return [];
			const b = row.binding;
			const refinery = stationAt(world.seed, galaxy, b.system, b.to).station!
				.name;
			const incidentId = shipmentIncidentId(galaxy, b);
			const lines = [
				...SHIPMENT_ITEM_KEYS.map((item) =>
					itemLine(world, row, item, refinery),
				),
				...incidentMemoryLines(row),
			];
			if (row.resolvedAtS !== undefined)
				lines.push("All three are handled. The incident is closed.");
			const actions = port
				? SHIPMENT_ITEM_KEYS.filter(
						(item) =>
							!shipmentTransferRefusal(
								world,
								{ galaxy, incidentId, item, port },
								at,
							),
					).map((item) => ({
						item,
						galaxy,
						incidentId,
						label: BUTTONS[item](b.good),
					}))
				: [];
			return [{ incidentId, lines, actions }];
		}),
	);
}
