import { lostAtS } from "./incident-attack";
import { carrierKey } from "./carrier-key";
import { readDeficit, recordTrade } from "./deficits";
import { incidentMemoryLines } from "./incident-memory";
import { incidentEndLine, repairLine } from "./incident-history";
import { SALVAGE_PAY_FACTOR, salvageItemPrice } from "./jobs";
import { SHIPMENT_ITEM_KEYS } from "./missing-shipment-hold";
import {
	findShipment,
	memoryIncidentId,
	withShipment,
} from "./missing-shipment-rows";
import { type MissingShipmentRow } from "./missing-shipment-state";
import {
	BERTH_STEPS,
	type BerthStep,
	freeRescueBerth,
	isBerthStep,
} from "./rescue-berth";
import type { SaveCommitOutcome } from "./save-store";
import {
	type ShipmentPort,
	shipmentPortRefusal,
	stationAt,
} from "./shipment-port";
import type { StationCommitOp, StationCommits } from "./station-commit";
import {
	isPassageStep,
	PASSAGE_CHOICES,
	type PassagePilot,
	type PassageStep,
	passageLines,
	passageRefusal,
	passageTaken,
} from "./survivor-passage";
import type { WorldState } from "./world-state";

export type { ShipmentPort } from "./shipment-port";
export { shipmentPortRefusal } from "./shipment-port";

export type ShipmentItem = (typeof SHIPMENT_ITEM_KEYS)[number];
export type ShipmentStep = ShipmentItem | PassageStep | BerthStep;

interface ShipmentTransferAttempt {
	galaxy: number;
	incidentId: string;
	item: ShipmentStep;
	port?: ShipmentPort | null;
}

export type ShipmentTransfer = {
	[Step in ShipmentStep]: Pick<
		ShipmentTransferAttempt,
		"galaxy" | "incidentId"
	> & { item: Step } & (Step extends BerthStep
			? { port?: ShipmentPort | null }
			: { port: ShipmentPort });
}[ShipmentStep];

export interface ShipmentHandoffAction {
	item: ShipmentStep;
	galaxy: number;
	incidentId: string;
	label: string;
}

export interface ShipmentHandoff {
	incidentId: string;
	title?: string;
	lines: string[];
	actions: ShipmentHandoffAction[];
}

const isRequester = (row: MissingShipmentRow, port: ShipmentPort) =>
	port.galaxy === row.binding.galaxy &&
	port.system === row.binding.system &&
	port.stationId === row.binding.to;

/** Why this item cannot change hands here and now, or null. */
export function shipmentTransferRefusal(
	world: WorldState,
	{ galaxy, incidentId, item, port }: ShipmentTransferAttempt,
	at: number,
	pilot?: PassagePilot,
): string | null {
	if (isBerthStep(item)) {
		const pod = findShipment(world.galaxies[galaxy], incidentId)?.items.pod;
		if (pod?.state !== "held") return "No survivor is aboard.";
		if (item === "berth-board") {
			if (pod.berth) return "Survivor already in a berth.";
			return freeRescueBerth(world, pilot?.loadout)
				? null
				: "No free rescue berth fitted.";
		}
		if (!pod.berth) return "Survivor already in a sealed pod.";
		return pilot && pilot.freeT >= 1
			? null
			: "Hold full: sealed pod needs 1 t.";
	}
	if (!port) return "Dock at a station to hand this over.";
	if (isPassageStep(item))
		return passageRefusal(world, { galaxy, incidentId, item, port }, at, pilot);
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

const LANDINGS = ["pod", "passage-arrive"] as const;

function nextShipmentRescue(
	world: WorldState,
	port: ShipmentPort,
	at: number,
	tried: ReadonlySet<string>,
): ShipmentTransfer | null {
	for (let galaxy = 0; galaxy < world.galaxies.length; galaxy++)
		for (const row of world.galaxies[galaxy].missingShipments) {
			const incidentId = memoryIncidentId(row);
			if (tried.has(incidentId)) continue;
			for (const item of LANDINGS) {
				const transfer: ShipmentTransfer = { galaxy, incidentId, item, port };
				if (!shipmentTransferRefusal(world, transfer, at)) return transfer;
			}
		}
	return null;
}

/**
 * One handover is written at a time. A docked pilot's pods are offered one
 * after another, each once per visit unless the rescue's own save went stale.
 */
export class ShipmentHandoverQueue {
	private tried = new Set<string>();

	constructor(
		private readonly commits: Pick<StationCommits, "run" | "isSaving">,
	) {}

	get saving(): boolean {
		return this.commits.isSaving("handover");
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
		if (this.saving) return null;
		const rescue = nextShipmentRescue(world, port, at, this.tried);
		if (rescue) this.tried.add(rescue.incidentId);
		return rescue;
	}

	write(
		transfer: ShipmentTransfer,
		op: StationCommitOp,
	): Promise<SaveCommitOutcome> | null {
		const saved = this.commits.run("handover", op);
		return (
			saved &&
			saved.then((outcome) => {
				if (
					outcome === "stale" &&
					(LANDINGS as readonly ShipmentStep[]).includes(transfer.item)
				)
					this.tried.delete(transfer.incidentId);
				return outcome;
			})
		);
	}
}

/** What one handover does to the world, or the world as given when refused.
 *  The commander's side of it is Holdings'. */
export function shipmentHandedOver(
	world: WorldState,
	transfer: ShipmentTransfer,
	at: number,
	holdT: number,
	pilot?: PassagePilot,
): WorldState {
	if (shipmentTransferRefusal(world, transfer, at, pilot)) return world;
	const { galaxy, incidentId } = transfer;
	const row = findShipment(world.galaxies[galaxy], incidentId)!;
	if (transfer.item === "berth-board" || transfer.item === "berth-pod") {
		const item = transfer.item;
		const pod = { ...row.items.pod };
		delete pod.berth;
		if (item === "berth-board")
			pod.berth = freeRescueBerth(world, pilot!.loadout)!;
		return withShipment(world, galaxy, {
			...row,
			items: { ...row.items, pod },
		});
	}
	const { item, port } = transfer;
	if (isPassageStep(item))
		return passageTaken(world, { galaxy, incidentId, item, port }, at);
	const items = {
		...row.items,
		[item]: { ...row.items[item], state: "handed-over" as const },
	};
	if (item === "pod") delete items.pod.berth;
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

const STEPS = [
	...SHIPMENT_ITEM_KEYS,
	...PASSAGE_CHOICES,
	...BERTH_STEPS,
] as const;

const BUTTONS: Record<(typeof STEPS)[number], (good: string) => string> = {
	"passage-accept": () => "Offer passage home",
	"passage-decline": () => "Decline passage",
	"passage-end": () => "End passage here",
	"berth-board": () => "Transfer to rescue berth",
	"berth-pod": () => "Return to sealed pod",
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
	if (state === "wreck")
		return row.timeline?.expiredAtS === undefined
			? `Still at the wreck: ${item}.`
			: `Salvagers took the unclaimed wreck: ${item} lost.`;
	if (item === "pod") {
		const name = row.items.pod.name;
		if (state === "held")
			return `${name} is aboard in ${row.items.pod.berth ? "a rescue berth" : "a sealed pod"}. Dock at a lawful, operational station to land them.`;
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
	if (row.cause === "accident")
		return `Flight recorder submitted to ${refinery}. Observed: lost at ${lostAtS(row).toFixed(0)} s in a collision; identification damaged. No attacker is recorded.`;
	return `Flight recorder submitted to ${refinery}. Observed: lost at ${lostAtS(row).toFixed(0)} s to incoming fire; identification damaged. Not recorded: the attacker or the bearing of the attack.`;
}

const adriftLines = (row: MissingShipmentRow, refinery: string): string[] =>
	row.observations.length === 0
		? []
		: [repairLine(row, refinery), incidentEndLine(row, refinery)].flatMap(
				(line) => line ?? [],
			);

/** The report of every incident the pilot has recovered something from. */
export function shipmentHandoffs(
	world: WorldState,
	port: ShipmentPort | null,
	at: number,
	pilot?: PassagePilot,
): ShipmentHandoff[] {
	return world.galaxies.flatMap((env, galaxy) =>
		env.missingShipments.flatMap((row) => {
			const refineryOf = ({ system, to }: MissingShipmentRow["binding"]) =>
				stationAt(world.seed, galaxy, system, to).station!.name;
			if (row.cause === "failure") {
				const lines = adriftLines(row, refineryOf(row.binding));
				return lines.length
					? [
							{
								incidentId: memoryIncidentId(row),
								title: "Disabled freighter.",
								lines,
								actions: [],
							},
						]
					: [];
			}
			if (
				!row.memory &&
				row.timeline?.expiredAtS === undefined &&
				SHIPMENT_ITEM_KEYS.every((key) => row.items[key].state === "wreck")
			)
				return [];
			const b = row.binding;
			const refinery = refineryOf(b);
			const incidentId = memoryIncidentId(row);
			const lines = [
				...SHIPMENT_ITEM_KEYS.map((item) =>
					itemLine(world, row, item, refinery),
				),
				...incidentMemoryLines(row),
				...passageLines(world, row, port, at, pilot),
			];
			const history = incidentEndLine(row, refinery);
			if (history) lines.push(history);
			if (row.resolvedAtS !== undefined)
				lines.push(
					row.timeline?.expiredAtS === undefined
						? "All three are handled. The incident is closed."
						: "The incident is closed.",
				);
			const actions = STEPS.filter(
				(item) =>
					!shipmentTransferRefusal(
						world,
						{ galaxy, incidentId, item, port },
						at,
						pilot,
					),
			).map((item) => ({
				item,
				galaxy,
				incidentId,
				label: BUTTONS[item](b.good),
			}));
			return [{ incidentId, lines, actions }];
		}),
	);
}
