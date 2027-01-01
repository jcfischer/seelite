import {
	RECORDING_STEPS,
	isRecordingStep,
	recordingLines,
	recordingOffer,
	hasRecording,
	type RecordingStep,
} from "./recording-market";
import { lostAtS, pilotStruck } from "./incident-attack";
import { promiseLines } from "./breach-report";
import { carrierKey } from "./carrier-key";
import { readDeficit, recordTrade } from "./deficits";
import { incidentMemoryLines } from "./incident-memory";
import {
	incidentEndLine,
	incidentPastLine,
	repairLine,
} from "./incident-history";
import { settledByExpiry } from "./incident-time";
import { SALVAGE_PAY_FACTOR, salvageItemPrice } from "./jobs";
import { pendingPassage, SHIPMENT_ITEM_KEYS } from "./missing-shipment-hold";
import {
	findShipment,
	memoryIncidentId,
	withShipment,
} from "./missing-shipment-rows";
import { type MissingShipmentRow } from "./missing-shipment-state";
import { stationRemembers } from "./known-people";
import { remarkOf } from "./meeting";
import { bindsAt, distrustedAt } from "./recording-promise";
import {
	BERTH_STEPS,
	type BerthStep,
	freeRescueBerth,
	isBerthStep,
} from "./rescue-berth";
import { marketStationOf } from "./market";
import { type CargoTitle, cargoStanding } from "./shipment-claim";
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
	passageAsked,
	type PassagePilot,
	type PassageStep,
	passageLines,
	passageOffer,
	passageRefusal,
	passageTaken,
} from "./survivor-passage";
import type { WorldState } from "./world-state";
import { commitFreight } from "./world-state";
import { findLoad, freightLoadId } from "./freight-state";

export type { ShipmentPort } from "./shipment-port";
export { shipmentPortRefusal } from "./shipment-port";

export type ShipmentItem = (typeof SHIPMENT_ITEM_KEYS)[number];
const TITLE_STEPS = ["cargo-release", "cargo-salvage", "cargo-fence"] as const;
export type TitleStep = (typeof TITLE_STEPS)[number];
export type ShipmentStep =
	| ShipmentItem
	| PassageStep
	| BerthStep
	| TitleStep
	| RecordingStep;

const isTitleStep = (step: ShipmentStep): step is TitleStep =>
	(TITLE_STEPS as readonly ShipmentStep[]).includes(step);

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
	confirm?: { ask: string; terms: string[] };
}

export interface ShipmentHandoff {
	incidentId: string;
	title?: string;
	closedAtS?: number;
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
	if (isRecordingStep(item)) {
		if (!row || !isRequester(row, port))
			return "Visit the requesting refinery.";
		return (
			shipmentPortRefusal(world, port, at) ??
			(recordingOffer(row, item, at) ? null : "No recording offer available.")
		);
	}
	if (isTitleStep(item)) return titleRefusal(world, row, item, port, at);
	if (row?.items[item].state !== "held") return "That item is not aboard.";
	if (item !== "pod" && !isRequester(row, port))
		return "Only the refinery that reported the loss can take this.";
	const refusal = shipmentPortRefusal(world, port, at);
	if (refusal) return refusal;
	if (item === "cargo" && row.items.cargo.title === "lapsed")
		return "The refinery's claim on this tonne has expired.";
	if (item === "cargo" && !row.claim)
		return "The refinery has not posted its salvage reward yet.";
	return null;
}

function titleRefusal(
	world: WorldState,
	row: MissingShipmentRow | undefined,
	step: TitleStep,
	port: ShipmentPort,
	at: number,
): string | null {
	if (row?.items.cargo.state !== "held") return "That item is not aboard.";
	const refusal = shipmentPortRefusal(world, port, at);
	if (refusal) return refusal;
	const standing = cargoStanding(row, at);
	if (step === "cargo-release") {
		if (!row.rescue) return "The captain has not been safely transferred.";
		if (row.attack?.byPilot) return "The captain owes you no payment.";
		return standing === "claimed"
			? null
			: "No claim is left for the captain to release.";
	}
	if (step === "cargo-salvage") {
		if (standing === "claimed") return "The refinery's claim still stands.";
		return standing === "survivor"
			? "The survivor's rights stand until they are safely transferred."
			: null;
	}
	if (standing === "abandoned") return "Keep it as salvage and sell it openly.";
	if (isRequester(row, port)) return "No lawful market buys claimed cargo.";
	const { record, station } = stationAt(
		world.seed,
		port.galaxy,
		port.system,
		port.stationId,
	);
	return marketStationOf(station!, record.seed).blackMarket
		? null
		: "No lawful market buys claimed cargo.";
}

const thanked = (
	world: WorldState,
	{ galaxy, system, stationId }: ShipmentPort,
	good: string,
	at: number,
): WorldState =>
	stationRemembers(
		world,
		galaxy,
		carrierKey(
			system,
			stationAt(world.seed, galaxy, system, stationId).station!.localCarrierId,
		),
		remarkOf("cargo-returned", at, good),
	);

export function tonnePriceCr(
	world: WorldState,
	row: MissingShipmentRow,
	port: ShipmentPort,
	at: number,
	holdT: number,
): number {
	const { record, station } = stationAt(
		world.seed,
		port.galaxy,
		port.system,
		port.stationId,
	);
	return salvageItemPrice(
		{
			station: station!,
			system: record,
			deficits: world.galaxies[port.galaxy].deficits,
			gameTimeMin: at / 60,
			holdT,
		},
		// Stryker disable next-line StringLiteral: every kind but "fitting" is priced as a good
		{ kind: "good", id: row.binding.good, tonnes: 1 },
	);
}

/** What the fence pays for a tonne it has accepted, on the stock before it. */
export function fencePriceCr(
	world: WorldState,
	{
		galaxy,
		incidentId,
		port,
	}: { galaxy: number; incidentId: string; port: ShipmentPort },
	at: number,
	holdT: number,
): number {
	const row = findShipment(world.galaxies[galaxy], incidentId)!;
	return tonnePriceCr(world, row, port, at, holdT);
}

function supplyFence(
	world: WorldState,
	row: MissingShipmentRow,
	port: ShipmentPort,
	{ at, holdT, stock }: { at: number; holdT: number; stock: boolean },
): WorldState {
	const { station } = stationAt(
		world.seed,
		port.galaxy,
		port.system,
		port.stationId,
	);
	const key = carrierKey(port.system, station!.localCarrierId);
	const env = world.galaxies[port.galaxy];
	const galaxies = [...world.galaxies];
	galaxies[port.galaxy] = {
		...env,
		deficits: recordTrade(env.deficits, key, {
			goodName: row.binding.good,
			units: -1,
			gameTimeMin: Math.max(at / 60, env.deficits[key]?.updatedAt ?? 0),
			holdT,
		}),
	};
	const supplied = { ...world, galaxies };
	return stock && env.freight?.stockDeficits
		? commitFreight(supplied, port.galaxy, undefined, {
				kind: "trade",
				station: key,
				good: row.binding.good,
				units: 1,
			}).world
		: supplied;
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
		row.items.cargo.title ||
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
	const relieve = (map: typeof env.deficits) => {
		const short = readDeficit(map, key, b.good, atMin);
		return short <= 0
			? map
			: recordTrade(map, key, {
					goodName: b.good,
					units: -Math.min(1, short),
					gameTimeMin: atMin,
					holdT,
				});
	};
	const deficits = relieve(env.deficits);
	const stockDeficits =
		env.freight?.stockDeficits && relieve(env.freight.stockDeficits);
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = {
		...env,
		deficits,
		...(stockDeficits ? { freight: { ...env.freight!, stockDeficits } } : {}),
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
	if (isRecordingStep(item)) return world;
	const key = isTitleStep(item) ? "cargo" : item;
	const items = {
		...row.items,
		[key]: { ...row.items[key], state: "handed-over" as const },
	};
	if (isTitleStep(item))
		items.cargo = { ...items.cargo, title: TITLE_OF[item] };
	if (item === "pod") delete items.pod.berth;
	const done = SHIPMENT_ITEM_KEYS.every(
		(key) => items[key].state === "handed-over",
	);
	const settled = settledByExpiry({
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
	const moved = withShipment(world, galaxy, settled);
	if (
		row.binding.loadedAtS !== undefined &&
		(item === "cargo" || isTitleStep(item))
	) {
		const load = findLoad(world.galaxies[galaxy].freight?.loads, row.binding);
		if (!load) return world;
		const station = stationAt(
			world.seed,
			port.galaxy,
			port.system,
			port.stationId,
		).station!;
		const out = commitFreight(moved, galaxy, undefined, {
			kind: "recover",
			id: freightLoadId(load),
			receivingGalaxy: port.galaxy,
			good: row.binding.good,
			units: 1,
			...(item === "cargo" || item === "cargo-fence"
				? { station: carrierKey(port.system, station.localCarrierId) }
				: {}),
		});
		if (out.refused) return world;
		if (item === "cargo") return thanked(out.world, port, row.binding.good, at);
		return item === "cargo-fence"
			? supplyFence(out.world, row, port, { at, holdT, stock: false })
			: out.world;
	}
	if (item === "cargo-fence")
		return supplyFence(moved, row, port, { at, holdT, stock: true });
	return item === "cargo"
		? thanked(
				relieveShortage(moved, galaxy, row, at, holdT),
				port,
				row.binding.good,
				at,
			)
		: moved;
}

const TITLE_OF = {
	"cargo-release": "released",
	"cargo-salvage": "salvage",
	"cargo-fence": "stolen",
} as const satisfies Record<TitleStep, CargoTitle>;

const STEPS = [
	...SHIPMENT_ITEM_KEYS,
	...TITLE_STEPS,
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
	"cargo-release": (good) => `Take ${good} as the captain's payment`,
	"cargo-salvage": (good) => `Keep ${good} as salvage`,
	"cargo-fence": (good) => `Sell ${good} to the fence as stolen goods`,
	cargo: (good) => `Return claimed ${good}`,
	recorder: () => "Submit flight recorder",
};

function arrivedLine(world: WorldState, row: MissingShipmentRow): string {
	const at = row.rescue;
	const station =
		at && stationAt(world.seed, at.galaxy, at.system, at.stationId).station;
	return `${row.items.pod.name} arrived safely${station ? ` at ${station.name}` : ""}.`;
}

function itemLine(
	world: WorldState,
	row: MissingShipmentRow,
	item: ShipmentItem,
	refinery: string,
	at: number,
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
		return arrivedLine(world, row);
	}
	if (item === "cargo") {
		const { title } = row.items.cargo;
		if (title === "released")
			return `The captain released 1 t of ${b.good} to you as payment. It is your cargo.`;
		if (title === "salvage")
			return `1 t of unclaimed ${b.good} kept as salvage. It is your cargo.`;
		if (title === "stolen")
			return `1 t of claimed ${b.good} sold to a fence as stolen goods. No reward is paid.`;
		if (title === "lapsed")
			return `1 t of ${b.good} is aboard. The claim of ${refinery} has expired. ${
				cargoStanding(row, at) === "survivor"
					? "The survivor's rights in it stand until safe transfer."
					: "No claimant remains."
			}`;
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

function passageRequest(
	world: WorldState,
	row: MissingShipmentRow,
	port: ShipmentPort | null,
	at: number,
	pilot: PassagePilot | undefined,
): string[] {
	const lines = passageLines(world, row, port, at, pilot);
	return lines.length
		? lines
		: [arrivedLine(world, row), passageOffer(world, row)];
}

interface ShipmentReader {
	port: ShipmentPort | null;
	at: number;
	pilot?: PassagePilot;
}

const pastHandoff = (
	row: MissingShipmentRow,
	refinery: string,
	at: number,
): ShipmentHandoff => ({
	incidentId: memoryIncidentId(row),
	closedAtS: row.resolvedAtS,
	lines: [incidentPastLine(row, refinery, at)],
	actions: [],
});

function disabledHandoff(
	row: MissingShipmentRow,
	refinery: string,
	at: number,
): ShipmentHandoff | null {
	if (!row.observations.length) return null;
	if (row.resolvedAtS !== undefined) return pastHandoff(row, refinery, at);
	const line = repairLine(row, refinery);
	if (!line) return null;
	return {
		incidentId: memoryIncidentId(row),
		title: "Disabled freighter.",
		lines: [line],
		actions: [],
	};
}

const promiseRunning = (row: MissingShipmentRow, at: number) =>
	!!row.memory?.promises.some((p) => bindsAt(p, at) || distrustedAt(p, at));

function handoffAction(
	row: MissingShipmentRow,
	item: (typeof STEPS)[number] | RecordingStep,
	refinery: string,
	at: number,
): ShipmentHandoffAction {
	const { galaxy, good } = row.binding;
	const incidentId = memoryIncidentId(row);
	if (!isRecordingStep(item))
		return { item, galaxy, incidentId, label: BUTTONS[item](good) };
	const { label, confirm } = recordingOffer(row, item, at)!;
	return {
		item,
		galaxy,
		incidentId,
		label,
		...(confirm && {
			confirm: { ask: confirm.ask, terms: confirm.terms(refinery) },
		}),
	};
}

function wreckHandoff(
	world: WorldState,
	row: MissingShipmentRow,
	refinery: string,
	{ port, at, pilot }: ShipmentReader,
): ShipmentHandoff | null {
	if (
		!row.memory &&
		row.timeline?.expiredAtS === undefined &&
		SHIPMENT_ITEM_KEYS.every((key) => row.items[key].state === "wreck")
	)
		return null;
	const closed =
		row.resolvedAtS !== undefined &&
		!hasRecording(row) &&
		!promiseRunning(row, at);
	if (closed && !pendingPassage(row) && !passageAsked(world, row, at, pilot))
		return pastHandoff(row, refinery, at);
	const { galaxy } = row.binding;
	const incidentId = memoryIncidentId(row);
	const actions: ShipmentHandoffAction[] = [...STEPS, ...RECORDING_STEPS]
		.filter(
			(item) =>
				!shipmentTransferRefusal(
					world,
					{ galaxy, incidentId, item, port },
					at,
					pilot,
				),
		)
		.map((item) => handoffAction(row, item, refinery, at));
	if (closed)
		return {
			incidentId,
			title: "Passage home.",
			lines: passageRequest(world, row, port, at, pilot),
			actions,
		};
	const lines = [
		...SHIPMENT_ITEM_KEYS.map((item) =>
			itemLine(world, row, item, refinery, at),
		),
		...incidentMemoryLines(row),
		...recordingLines(row),
		...promiseLines(world, row),
		...passageLines(world, row, port, at, pilot),
		...[incidentEndLine(row, refinery) ?? []].flat(),
	];
	return { incidentId, lines, actions };
}

function handoffOf(
	world: WorldState,
	row: MissingShipmentRow,
	reader: ShipmentReader,
): ShipmentHandoff | null {
	const { galaxy, system, to } = row.binding;
	const refinery = stationAt(world.seed, galaxy, system, to).station!.name;
	if (row.phase === "freed")
		return row.resolvedAtS !== undefined && pilotStruck(row.attack!.scene!)
			? pastHandoff(row, refinery, reader.at)
			: null;
	return row.cause === "failure"
		? disabledHandoff(row, refinery, reader.at)
		: wreckHandoff(world, row, refinery, reader);
}

/** The report of every incident the pilot has recovered something from: whole
 *  while it is open, then the passage alone, then one line. */
export function shipmentHandoffs(
	world: WorldState,
	port: ShipmentPort | null,
	at: number,
	pilot?: PassagePilot,
): ShipmentHandoff[] {
	return world.galaxies.flatMap(({ missingShipments }) =>
		missingShipments.flatMap(
			(row) => handoffOf(world, row, { port, at, pilot }) ?? [],
		),
	);
}
