import { rememberIncident, transferIncidentCopy } from "./incident-memory";
import {
	type RecordingStep,
	localRecording,
	recordingOffer,
	isRecordingStep,
} from "./recording-market";
import { type ArcPlay, arcsOnDock, type RequestMessage } from "./arc-play";
import { followUpsAt } from "./follow-up";
import {
	accountOf,
	CommodityAccountingError,
	changeCash,
	migrateAccount,
	nativeGrams,
	projectBasis,
	remove,
	removeMass,
	withAccount,
} from "./commodity-pools";
import { ExactAmountError, mass, massFromNative } from "./exact-amount";
import { ladderFromAccount } from "./ladder";
import {
	carriedModule,
	equipmentNames,
	type FittedModule,
	type Loadout,
	stockLoadout,
	withoutModule,
} from "./loadout";
import {
	fencePriceCr,
	tonnePriceCr,
	type ShipmentTransfer,
	shipmentHandedOver,
	shipmentTransferRefusal,
} from "./missing-shipment-handoff";
import { custodyTonnesAboard } from "./missing-shipment-hold";
import { scoopShipmentItem } from "./missing-shipment-pickup";
import { type AidAnswer, planIncidentAid } from "./incident-aid";
import { findShipment, withShipment } from "./missing-shipment-rows";
import { restoreMissingShipmentCustody } from "./missing-shipment-state";
import { identifyShipmentWreck } from "./missing-shipment-wreck";
import { rememberDeclinedTip } from "./people-talk";
import { reconcileRescueBerths } from "./rescue-berth";
import { demandedLot } from "./raider-demand";
import {
	endOpenPassages,
	isPassageStep,
	passageMessage,
} from "./survivor-passage";

/**
 * What a pilot's act does to their **Holdings** (#626, #627): the commander,
 * the Requests journal, the ladder record and its pending credit — and the
 * world writes the act causes.
 *
 * The reducers this applies were already pure: `requestAction`,
 * `transactAtStation`, `scoopCargo`. Applying their results was not. `Game`
 * credited the job's pay, folded the cargo delta, moved the purchase basis and
 * wrote the deficit mark by hand at three sites, and the rule that **the basis
 * follows the cargo** was written once per site. This is the one copy.
 *
 * #627 brought the other three: a carrier transition, a jump arrival and a
 * dock. A kill paid its bounty in one place and its combat ladder in another,
 * called by hand at four sites that nothing checked; one event now pays both.
 *
 * Pure: no Three.js, no DOM. The world is an input and comes back as an
 * output; nothing here reads a clock or a renderer. `Game` keeps the fields
 * (#437: one save schema, state on the Commander record) and adopts what this
 * returns, and derives its save and repaint from a change in reference — so
 * **a refusal returns the very objects it was given**, and an event that moves
 * nothing a pilot owns returns the `Holdings` it was given. A carrier
 * transition other than the player's kill is that case and still changes the
 * world, so `Game` adopts the world whatever the holdings say.
 *
 * The board is `station-board.ts`'s: a settlement carries the acted-on offer
 * rather than the board.
 */

import { type CarrierKey, systemIndexOfKey } from "./carrier-key";
import { type DeathCause, ejectSurvivors } from "./death-cost";
import { deathWreckRow } from "./death-wreck";
import { recordTrade } from "./deficits";
import { scoopWreckContainer } from "./derelict-salvage";
import { HULL_SPECS, type HullId, PLAYER_BASELINE_HULL } from "./hull";
import { loseRecording } from "./incident-reports";
import { matchesSalvageItem } from "./jobs";
import { killCredit } from "./kill-credit";
import {
	bankOnDock,
	basisAfterScoop,
	emptyPending,
	type LadderRecord,
	ladderAfterDeath,
	ladderAfterHullSale,
	ladderAfterMarket,
	ladderAfterSettlement,
	type PendingCredit,
	pendingArrival,
	pendingKill,
	pendingKind,
	withCapstone,
} from "./ladder";
import type { Standing } from "./legal";
import { identifyDerelicts } from "./long-range-scanner";
import { commodity, ESCAPE_POD } from "./market";
import {
	awardRaiderKill,
	bankRaiderCash,
	isRaiderSlotKey,
	raiderCashOf,
	raiderKillPayCr,
} from "./raider-cash";
import { RAIDER_HULL_ID } from "./raider-slots";
import { PLAYER_KILL, type ScoopGear } from "./raider-wreck";
import {
	type RequestOffer,
	type RequestStation,
	type RequestsState,
	readiedBy,
	recordKill,
	requestAction,
	requestsAfterLostHold,
	salvageLot,
} from "./requests";
import {
	refreshSalvageRequests,
	repriceSalvageOffer,
	type SalvagePosting,
} from "./salvage-jobs";
import type { CommanderRecord, SaveEnvelope } from "./save-envelope";
import type { System } from "./sim";
import {
	type CommanderState,
	type ConsoleInput,
	transactAtStation,
	commanderHold,
	commanderJumpRangeLy,
	newCommander,
	type StationAction,
	type StationCommerceResult,
	scoopCargo,
} from "./station-commerce";
import type { Vec3 } from "./vec3";
import {
	recordMarketStock,
	commitFreight,
	applyTransition,
	effectiveCarrier,
	effectiveDerelict,
	scoopDerelict,
	setDeficits,
	type TransitionEvent,
	visit,
	countShipmentJump,
	recordShipmentDeparture,
	type WorldState,
	withDeathWreck,
} from "./world-state";

/**
 * The commander record a death restores (#654, the principal's Q2 ruling on
 * #238): the checkpoint's — the commander as it launched, since #660 D1 —
 * with the ladder record's own exception (`ladderAfterDeath`), and then what
 * the death costs (#660, node #704). `holdingsAfterDeath` pairs this with
 * the wreck written from the dying inventory (node #705).
 *
 * **Both causes lose the hold** (D2, D6): the pilot's cargo, its purchase
 * basis — the parser refuses a basis covering more than is aboard — and every
 * entrusted lot, whose running job fails with no debt (D3,
 * `requestsAfterLostHold`).
 *
 * - **`eject`** (D2): the launch hull and every fitting are kept, and the pod
 *   is consumed. Tank and charge are the launch's. The hold is what the pod
 *   brought back of the dying one, `ejectSurvivors` (#977): nothing for an E
 *   pod, a share of the own cargo and a carried module for a better one.
 * - **`destroyed`** (D6): the hull and every fitting go too. The pilot wakes
 *   in a stock courier with a full tank and a full charge, and keeps the
 *   launch credits — which is what leaves no save stranded: a courier, and
 *   #356's courier floor entrusting its goods to a pilot with nothing.
 *
 * Rungs and banked ladder credit are never touched (#183); unbanked credit was
 * never on the checkpoint.
 */
export const commanderAfterDeath = (
	dock: CommanderRecord,
	dying: CommanderRecord,
	cause: DeathCause,
): CommanderRecord => {
	// The scoop happened after launch: only the dying journal knows that lot.
	// Carry its Salvage obligations into the revert before clearing the lost hold.
	let byId: RequestsState["byId"] | null = null;
	for (const r of Object.values(dying.requests.byId))
		if (r.terms.family === "salvage" && r.status === "accepted") {
			byId ??= { ...dock.requests.byId };
			byId[r.offerId] = r;
		}
	const requests = requestsAfterLostHold(
		byId
			? {
					...dock.requests,
					byId,
					entrustedByLotId: {
						...dock.requests.entrustedByLotId,
						...Object.fromEntries(
							Object.entries(dying.requests.entrustedByLotId).filter(
								([, lot]) =>
									byId![lot.offerId]?.terms.family === "salvage" &&
									byId![lot.offerId]?.status === "accepted",
							),
						),
					},
				}
			: dock.requests,
	).state;
	let accounting = dying.state.accounting;
	const keptCargo = cause === "eject" ? ejectSurvivors(dying.state).cargo : {};
	if (accounting) {
		for (const good of Object.keys(dying.state.cargo).sort()) {
			const lost = mass.subtract(
				accounting.basis[good].heldMass,
				massFromNative(keptCargo[good] ?? 0, nativeGrams(good)),
			);
			if (lost > 0n) accounting = removeMass(accounting, good, lost).account;
		}
		accounting = {
			...accounting,
			cash: accountOf(dock.state).cash,
			bankedTrade: accountOf(dock.state).bankedTrade,
		};
	}
	const ladders = {
		...ladderAfterDeath(dock.ladders, dying.ladders),
		basis: accounting ? projectBasis(accounting) : {},
	};
	if (cause === "eject") {
		const kept = ejectSurvivors(dying.state);
		return {
			...dock,
			requests,
			ladders,
			musicFirsts: dying.musicFirsts,
			state: {
				...(accounting ? withAccount(dock.state, accounting) : dock.state),
				cargo: kept.cargo,
				recoveredFittings: kept.carried.length ? kept.carried : undefined,
				loadout: withoutModule(dock.state.loadout, ESCAPE_POD),
			},
		};
	}
	return {
		...dock,
		requests,
		ladders,
		musicFirsts: dying.musicFirsts,
		state: {
			...(accounting
				? withAccount(newCommander(PLAYER_BASELINE_HULL), accounting)
				: {
						...newCommander(PLAYER_BASELINE_HULL),
						credits: dock.state.credits,
					}),
			...(dying.state.yardProjects
				? { yardProjects: dying.state.yardProjects }
				: {}),
			...(dock.state.firstOreNoticeSeen
				? { firstOreNoticeSeen: true as const }
				: {}),
		},
		chargeAu: HULL_SPECS[PLAYER_BASELINE_HULL].chargeAu,
	};
};

/** The durable commit's candidate for a handover. Pure in its envelope, so the
 *  save store may re-apply it to a queued checkpoint; a refused transfer
 *  changes nothing. */
export function handOverEnvelope(
	envelope: SaveEnvelope,
	transfer: ShipmentTransfer,
): SaveEnvelope {
	const holdings: Holdings = {
		commander: envelope.commander.state,
		requests: envelope.commander.requests,
		ladders: envelope.commander.ladders,
		ladderPending: emptyPending(),
	};
	const { holdings: moved, world } = applyHoldEvent(holdings, envelope.world, {
		kind: "shipment",
		transfer,
		at: envelope.world.gameTime,
	});
	if (world === envelope.world) return envelope;
	return {
		world,
		commander: {
			...envelope.commander,
			state: moved.commander,
			ladders: moved.ladders,
		},
	};
}

/** One death outcome: restore the launch commander and incident custody from
 * checkpointWorld, preserve committed handovers, and leave a share of what
 * was aboard at death in the live world. The store persists this atomically. */
export const holdingsAfterDeath = (
	dock: CommanderRecord,
	dying: SaveEnvelope,
	cause: DeathCause,
	frameId?: string,
	checkpointWorld?: WorldState,
): SaveEnvelope => {
	const commander = {
		...commanderAfterDeath(dock, dying.commander, cause),
		clockS: dying.commander.clockS,
	};
	return {
		commander,
		world: reconcileRescueBerths(
			restoreMissingShipmentCustody(
				withDeathWreck(
					recordShipmentDeparture(
						loseRecording(dying.world),
						dying.commander.galaxyIndex,
						dying.commander.systemIndex,
					),
					dying.commander.galaxyIndex,
					deathWreckRow(dying.world, dying.commander, cause, frameId),
					dying.world.gameTime,
				),
				checkpointWorld,
			),
			commander.state.loadout,
		),
	};
};

/** Everything a pilot owns that an act at a console or in space can move. */
export interface Holdings {
	readonly commander: CommanderState;
	readonly requests: RequestsState;
	readonly ladders: LadderRecord;
	readonly ladderPending: PendingCredit;
}

/** A till result the till accepted. A refusal is not a hold event: it moves
 *  nothing, and its sentence is the console's to word. */
export type AcceptedTrade = Extract<StationCommerceResult, { accepted: true }>;

export type HoldEvent =
	| { kind: "requests-clock"; at: number }
	| { kind: "derelict-identify"; system: System; shipPos: Vec3; at: number }
	| {
			kind: "incident-aid";
			system: System;
			ship: { pos: Vec3; vel: Vec3 };
			gear: ScoopGear;
			at: number;
	  }
	/** A press on the Requests board other than `details`, which is the
	 *  board's own state. */
	| {
			kind: "settlement";
			action: string;
			id: string;
			/** The acted-on offer as the board shows it, or null when the
			 *  board does not — an accepted job or a kept lead is read off the
			 *  journal instead. */
			offer: RequestOffer | null;
			/** Live posting context for Salvage acceptance pricing. */
			salvagePosting?: SalvagePosting;
			docked: RequestStation | null;
			standing: Standing;
			/** The galaxy the ship is in, which is where a mark is filed. */
			galaxyIndex: number;
			/** The world clock, seconds. */
			at: number;
			arc?: ArcPlay;
			arcStepFor?: string;
	  }
	| { kind: "give-cargo" }
	| { kind: "shipment"; transfer: ShipmentTransfer; at: number }
	| { kind: "tips"; arc: ArcPlay; at: number }
	/** An accepted till transaction, hull sale included. `Game` prices it
	 *  through `consoleInput`, the one builder the Shipyard rows share (#583). */
	| {
			kind: "market";
			action: StationAction;
			result: AcceptedTrade;
			galaxyIndex: number;
			at: number;
	  }
	/** A canister the ship passed close and slow. */
	| {
			kind: "scoop";
			commodity: string;
			tonnes: number;
			fitting?: FittedModule;
			freight?: { galaxy: number; id: string };
	  }
	| {
			kind: "wreck-scoop";
			key: CarrierKey;
			galaxyIndex: number;
			instanceOrdinal: number;
			containerIndex: number;
			at: number;
			container: { pos: Vec3; vel: Vec3 };
			ship: { pos: Vec3; vel: Vec3 };
			gear: ScoopGear;
			bankE: number;
	  }
	/** Any carrier transition (#627 D3). A destroy with the player's
	 *  provenance is a kill: it pays every accepted Bounty naming the carrier
	 *  and prices the kill on the combat ladder. Anything else is only the
	 *  world write. */
	| {
			kind: "carrier";
			galaxyIndex: number;
			key: CarrierKey;
			transition: TransitionEvent;
			/** The struck carrier's hull row, or null for a target with none —
			 *  the relay — which pays nothing on the ladder. **Required** on
			 *  every transition, because `CarrierKey` does not carry it and a
			 *  default would let a kill site that forgot it pay nothing, which
			 *  reads exactly like an unarmed kill. Read only on a player's
			 *  destroy. */
			hull: HullId | null;
			targetLoadout?: Loadout;
	  }
	/** A jump that arrived: what the plan left in the **Hyperspace tank**,
	 *  the visit, and a first arrival's exploration kind, pending until the
	 *  next dock (#183 D4). */
	| {
			kind: "arrival";
			galaxyIndex: number;
			systemIndex: number;
			fromSystemIndex: number;
			/** What the jump plan left in the tank. */
			fuelLy: number;
	  }
	/** A dock: the pending credit banks and the station's first dock is a
	 *  kind (#183 D7), and the capstone is checked (D8). */
	| {
			kind: "dock";
			galaxyIndex: number;
			station: CarrierKey;
			at: number;
			arc?: ArcPlay;
	  };

/** What `Game` has to act on beyond adopting the state. A closed set. */
export interface HoldSignals {
	identifiedWreck?: boolean;
	aid?: AidAnswer;
	/** The adopted wreck take or its hold refusal. Absent outside the gate or
	 * when the named instance no longer exists. */
	wreckScoop?: {
		data?: boolean;
		commodity: string;
		unit?: "t" | "kg" | "g";
		tonnes: number;
		leftT: number;
		freeT: number;
		refusal: string | null;
	};
	/** The hull a purchase delivered, for the berth and the mesh. */
	hullChanged: HullId | null;
	/** The sentence a Requests press prints, accepted or refused, or a docking's. */
	message: RequestMessage | null;
	/** A request became ready to report (#546). Not every change to the
	 *  journal: a kill can advance a stage without readying one. */
	readied: boolean;
	raiderCash?: { earnedCr: number; pendingCr: number };
}

export interface HoldOutcome {
	/** The event this answers, which the adopt point reads (#631). */
	kind: HoldEvent["kind"];
	holdings: Holdings;
	world: WorldState;
	signals: HoldSignals;
}

/** An outcome before the event names it: what each event's law returns. */
type Applied = Omit<HoldOutcome, "kind">;

/**
 * The hold as both owners of it see it: ordinary cargo on the commander and
 * entrusted lots in the journal. `capacityT` is the **flown** hull's, bay
 * included (#182) — the figure every mark is written with.
 */
export const holdOf = (
	h: Pick<Holdings, "commander" | "requests">,
	world?: WorldState,
) => commanderHold(h.commander, custodyTonnesAboard(h.requests, world));

const QUIET: HoldSignals = { hullChanged: null, message: null, readied: false };

const unchanged = (
	holdings: Holdings,
	world: WorldState,
	signals: HoldSignals = QUIET,
): Applied => ({ holdings, world, signals });

const withCargoDelta = (
	commander: CommanderState,
	delta: Readonly<Record<string, number>>,
): CommanderState => {
	if (Object.keys(delta).length === 0) return commander;
	let accounting =
		commander.accounting ??
		migrateAccount(commander.credits, 0, commander.cargo, {});
	for (const [good, change] of Object.entries(delta).sort(([a], [b]) =>
		a.localeCompare(b),
	)) {
		if (change > 0)
			throw new CommodityAccountingError(
				"owned request cargo cannot increase without acquisition",
			);
		if (change < 0) accounting = remove(accounting, good, -change).account;
	}
	return withAccount(commander, accounting);
};

const laddersAfter = (
	{ commander: before, ladders }: Holdings,
	after: CommanderState,
	rewardCr: number,
): Holdings["ladders"] =>
	after.accounting && before.accounting
		? ladderFromAccount(ladders, after.accounting)
		: ladderAfterSettlement(ladders, rewardCr, after.cargo);

function settle(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "settlement" }>,
): Applied {
	const hold = holdOf(holdings, world);
	let offer = event.offer;
	if (event.action === "accept" && offer?.operand.kind === "salvage") {
		if (
			!event.docked ||
			event.docked.galaxyIndex !== offer.requester.galaxyIndex ||
			event.docked.carrierKey !== offer.requester.carrierKey
		)
			return unchanged(holdings, world, {
				...QUIET,
				message: "Dock at the station that posted this job to accept it.",
			});
		const priced = repriceSalvageOffer(
			world,
			{ ...offer, operand: offer.operand },
			event.at,
			hold.capacityT,
			event.salvagePosting,
		);
		if (!priced)
			return unchanged(holdings, world, {
				...QUIET,
				message: "This salvage offer is no longer available.",
			});
		offer = priced;
	}
	const result = requestAction(
		holdings.requests,
		offer ? [offer] : [],
		event.action,
		event.id,
		{
			now: event.at,
			docked: event.docked,
			cargo: holdings.commander.cargo,
			holdRoomT: Math.max(0, hold.capacityT - hold.usedT),
			holdCapacityT: hold.capacityT,
			standing: event.standing,
			equipment: equipmentNames(holdings.commander.loadout),
			arc: event.arc,
			arcStepFor: event.arcStepFor,
		},
	);
	const signals = { ...QUIET, message: result.message };
	if (!result.ok) return unchanged(holdings, world, signals);
	const commander = withCargoDelta(
		result.rewardCr
			? {
					...changeCash(holdings.commander, result.rewardCr, result.rewardCr),
				}
			: holdings.commander,
		result.cargoDelta,
	);
	// #183 D3: a settlement's pay banks at once — a report happens docked —
	// and goods a job took take their basis with them.
	const ladders = withCapstone(
		laddersAfter(holdings, commander, result.rewardCr ?? 0),
		event.at,
	);
	const next: Holdings = {
		...holdings,
		commander,
		requests: result.state,
		ladders,
	};
	const told = rememberDeclinedTip(
		world,
		{ before: holdings.requests, after: result.state },
		event.id,
		event.at,
	);
	if (!result.mark) return { holdings: next, world: told, signals };
	// §4's mark, through the module's own writer and with the **flown** hull's
	// hold (#182) — the same figure the till uses. The row is stamped in game
	// minutes and the envelope in seconds; this is the one conversion.
	const { galaxyIndex, at } = event;
	return {
		holdings: next,
		world: setDeficits(
			world,
			galaxyIndex,
			recordTrade(world.galaxies[galaxyIndex].deficits, result.mark.key, {
				...result.mark.trade,
				gameTimeMin: at / 60,
				holdT: holdOf(next).capacityT,
			}),
			at,
		),
		signals,
	};
}

function handOverRecording(
	holdings: Holdings,
	world: WorldState,
	transfer: Extract<ShipmentTransfer, { item: RecordingStep }>,
	at: number,
	holdT: number,
): Applied {
	const reason = shipmentTransferRefusal(world, transfer, at);
	if (reason) return unchanged(holdings, world, { ...QUIET, message: reason });
	const { galaxy, incidentId, port } = transfer;
	const row = findShipment(world.galaxies[galaxy], incidentId)!;
	const { receipt, label, promises } = recordingOffer(row, transfer.item, at)!;
	const signals = { ...QUIET, message: label, readied: true };
	if (receipt) {
		const filed = transferIncidentCopy(
			world,
			{ galaxy, incidentId, ...receipt },
			promises,
		);
		if (filed === world) return unchanged(holdings, world, QUIET);
		return {
			holdings: rewardHandover(holdings, receipt.paidCr, at),
			world: filed,
			signals,
		};
	}
	const memory =
		transfer.item === "recording-copy"
			? localRecording(
					row,
					row.memory?.recordingCr ?? tonnePriceCr(world, row, port, at, holdT),
				)
			: {
					...row.memory!,
					copies: row.memory!.copies.filter((id) => id !== "recording"),
				};
	return {
		holdings,
		world: rememberIncident(world, galaxy, incidentId, memory),
		signals,
	};
}

function handOver(
	holdings: Holdings,
	world: WorldState,
	{ transfer, at }: Extract<HoldEvent, { kind: "shipment" }>,
): Applied {
	const hold = holdOf(holdings, world);
	const pilot = {
		freeT: hold.capacityT - hold.usedT,
		jumpRangeLy: commanderJumpRangeLy(holdings.commander),
		loadout: holdings.commander.loadout,
	};
	if (isRecordingStep(transfer.item))
		return handOverRecording(
			holdings,
			world,
			{ ...transfer, item: transfer.item, port: transfer.port! },
			at,
			hold.capacityT,
		);
	const moved = shipmentHandedOver(world, transfer, at, hold.capacityT, pilot);
	if (moved === world)
		return unchanged(holdings, world, {
			...QUIET,
			message: shipmentTransferRefusal(world, transfer, at, pilot),
		});
	let message = "Handover saved. The report records the outcome.";
	if (transfer.item === "berth-board")
		message = "Survivor moved to the rescue berth.";
	else if (transfer.item === "berth-pod")
		message = "Survivor returned to the sealed pod.";
	else if (isPassageStep(transfer.item))
		message = passageMessage(moved, {
			...transfer,
			item: transfer.item,
			port: transfer.port,
		});
	const signals = {
		...QUIET,
		message,
		readied: true,
	};
	const unmoved = { holdings, world: moved, signals };
	const row = () =>
		findShipment(world.galaxies[transfer.galaxy], transfer.incidentId)!;
	let rewardCr: number;
	switch (transfer.item) {
		case "cargo":
			rewardCr = row().claim!.rewardCr;
			break;
		case "cargo-fence":
			rewardCr = fencePriceCr(world, transfer, at, hold.capacityT);
			unmoved.signals.message = `Sold to the fence as stolen goods for ${rewardCr.toFixed(2)} Cr.`;
			break;
		case "cargo-release":
		case "cargo-salvage": {
			const took = takeAsOwn(holdings, moved, row().binding.good, 1);
			return took
				? { ...unmoved, holdings: took }
				: unchanged(holdings, world, {
						...QUIET,
						message: "Hold full: nothing changed.",
					});
		}
		default:
			return unmoved;
	}
	return { ...unmoved, holdings: rewardHandover(holdings, rewardCr, at) };
}
function rewardHandover(
	holdings: Holdings,
	rewardCr: number,
	at: number,
): Holdings {
	if (!rewardCr) return holdings;
	const commander = changeCash(holdings.commander, rewardCr, rewardCr);
	const ladders = withCapstone(laddersAfter(holdings, commander, rewardCr), at);
	return { ...holdings, commander, ladders };
}

function giveCargo(holdings: Holdings, world: WorldState): Applied {
	const { commander } = holdings;
	const lot = demandedLot(commander.cargo);
	if (!lot) return unchanged(holdings, world);
	const account = accountOf(commander);
	const { heldMass } = account.basis[lot.good];
	const left = withAccount(
		commander,
		removeMass(account, lot.good, heldMass).account,
	);
	return {
		holdings: {
			...holdings,
			commander: left,
			ladders: laddersAfter(holdings, left, 0),
		},
		world,
		signals: QUIET,
	};
}

function trade(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "market" }>,
): Applied {
	const { action, result } = event;
	// #183 D3: a buy records its basis, a sale banks its margin at once. Both
	// read the hold as it stood before the press.
	const ladders = withCapstone(
		holdings.commander.accounting && result.commander.accounting
			? ladderFromAccount(holdings.ladders, result.commander.accounting)
			: action.type === "buy-hull"
				? ladderAfterHullSale(
						holdings.ladders,
						holdings.commander.cargo,
						result.sold ?? [],
					)
				: ladderAfterMarket(
						holdings.ladders,
						action,
						holdings.commander,
						result.commander,
					),
		event.at,
	);
	return {
		holdings: { ...holdings, commander: result.commander, ladders },
		// Through the module's own writer: `setDeficits` carries the galaxy
		// bound, the "no write before the clock" refusal and `materializeDue`.
		world: recordMarketStock(world, event.galaxyIndex, {
			deficits: result.deficits,
			at: event.at,
			movements: result.stockTrades,
		}),
		signals: {
			...QUIET,
			hullChanged: action.type === "buy-hull" ? result.commander.hull : null,
		},
	};
}

function scoop(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "scoop" }>,
): Applied {
	if (event.fitting) {
		const hold = commanderHold(
			holdings.commander,
			custodyTonnesAboard(holdings.requests, world),
		);
		if (hold.capacityT - hold.usedT < 1) return unchanged(holdings, world);
		return {
			holdings: {
				...holdings,
				commander: {
					...holdings.commander,
					recoveredFittings: [
						...(holdings.commander.recoveredFittings ?? []),
						carriedModule({ ...event.fitting, purchaseCostCr: 0 }),
					],
				},
			},
			world,
			signals: QUIET,
		};
	}
	const took = takeAsOwn(holdings, world, event.commodity, event.tonnes);
	if (took && event.freight) {
		const units =
			(took.commander.cargo[event.commodity] ?? 0) -
			(holdings.commander.cargo[event.commodity] ?? 0);
		const recovered = commitFreight(world, event.freight.galaxy, undefined, {
			kind: "recover",
			id: event.freight.id,
			good: event.commodity,
			units,
		});
		if (recovered.refused) return unchanged(holdings, world);
		return { holdings: took, world: recovered.world, signals: QUIET };
	}
	return took
		? { holdings: took, world, signals: QUIET }
		: unchanged(holdings, world);
}

function takeAsOwn(
	holdings: Holdings,
	world: WorldState,
	good: string,
	tonnes: number,
): Holdings | null {
	const took = scoopCargo(
		holdings.commander,
		good,
		tonnes,
		custodyTonnesAboard(holdings.requests, world),
	);
	if (!took.accepted) return null;
	return {
		...holdings,
		commander: took.commander,
		ladders: {
			...holdings.ladders,
			basis: basisAfterScoop(holdings.ladders.basis, good, took.tonnes),
		},
	};
}

function transition(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "carrier" }>,
): Applied {
	const { galaxyIndex, key, transition: change } = event;
	// The world first, then the credit: the order every kill site had.
	const next = applyTransition(world, galaxyIndex, key, change);
	// H8: only the player's own gun is a kill. Not gated on the world having
	// accepted the change, which the sites never were either.
	if (change.kind !== "destroy" || change.cause.actorId !== PLAYER_KILL.actorId)
		return unchanged(holdings, next);
	// Every accepted Bounty naming this carrier hears the kill (#508 D1).
	const requests = recordKill(
		holdings.requests,
		{ galaxyIndex, carrierKey: key },
		change.occurredAt,
	);
	// Priced on the combat ladder (#562 D3), pending until the next dock. A
	// target with no hull row pays nothing, as an unarmed hull does (D4).
	const ladderPending =
		event.hull === null
			? holdings.ladderPending
			: pendingKill(
					holdings.ladderPending,
					killCredit(
						{
							hull: holdings.commander.hull,
							loadout: holdings.commander.loadout,
						},
						event.targetLoadout
							? { hull: event.hull, loadout: event.targetLoadout }
							: event.hull,
					),
				);
	const sanctioned = event.hull === RAIDER_HULL_ID && isRaiderSlotKey(key);
	const award = sanctioned
		? awardRaiderKill(
				holdings.commander,
				galaxyIndex,
				key,
				effectiveCarrier(
					world.galaxies[galaxyIndex],
					key,
					change.occurredAt,
					world,
				).instanceOrdinal,
				raiderKillPayCr({
					hull: RAIDER_HULL_ID,
					loadout: event.targetLoadout ?? stockLoadout(RAIDER_HULL_ID),
				}),
			)
		: null;
	const commander = award?.commander ?? holdings.commander;
	if (
		requests === holdings.requests &&
		ladderPending === holdings.ladderPending &&
		commander === holdings.commander
	)
		return unchanged(holdings, next);
	return {
		holdings: { ...holdings, commander, requests, ladderPending },
		world: next,
		signals: {
			...QUIET,
			readied: readiedBy(holdings.requests, requests),
			...(award && award.earnedCr > 0
				? {
						raiderCash: {
							earnedCr: award.earnedCr,
							pendingCr: raiderCashOf(commander).pendingCr,
						},
					}
				: {}),
		},
	};
}

function arrive(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "arrival" }>,
): Applied {
	const { galaxyIndex, systemIndex, fromSystemIndex } = event;
	return {
		holdings: {
			...holdings,
			commander: { ...holdings.commander, fuelLy: event.fuelLy },
			ladderPending: pendingArrival(
				holdings.ladders,
				holdings.ladderPending,
				galaxyIndex,
				systemIndex,
			),
		},
		// §7's visited flag, per galaxy (`persistent-world-state.md` §7).
		world: countShipmentJump(
			visit(
				recordShipmentDeparture(
					endOpenPassages(world),
					galaxyIndex,
					fromSystemIndex,
				),
				galaxyIndex,
				systemIndex,
			),
			galaxyIndex,
		),
		signals: QUIET,
	};
}

function tips(
	holdings: Holdings,
	world: WorldState,
	{ arc, at }: Extract<HoldEvent, { kind: "tips" }>,
): Applied {
	const found = followUpsAt(holdings.requests, world, arc, at);
	return {
		holdings:
			found.state === holdings.requests
				? holdings
				: { ...holdings, requests: found.state },
		world,
		signals: found.message ? { ...QUIET, message: found.message } : QUIET,
	};
}

function dockPursuits(
	requests: RequestsState,
	world: WorldState,
	arc: ArcPlay,
	at: number,
) {
	const tipped = followUpsAt(requests, world, arc, at);
	const arcs = arcsOnDock(tipped.state, arc.world, arc.site, at);
	return {
		state: arcs.state,
		message: [tipped.message, arcs.message].flatMap((m) => m ?? []),
	};
}

function dock(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "dock" }>,
): Applied {
	const pursuits = event.arc
		? dockPursuits(holdings.requests, world, event.arc, event.at)
		: null;
	return {
		holdings: {
			...holdings,
			requests: pursuits?.state ?? holdings.requests,
			ladders: bankOnDock(holdings.ladders, holdings.ladderPending, {
				galaxyIndex: event.galaxyIndex,
				station: event.station,
				gameTime: event.at,
			}),
			ladderPending: emptyPending(),
			commander: bankRaiderCash(holdings.commander),
		},
		world,
		signals: pursuits?.message.length
			? { ...QUIET, message: pursuits.message }
			: QUIET,
	};
}

function applied(
	holdings: Holdings,
	world: WorldState,
	event: HoldEvent,
): Applied {
	switch (event.kind) {
		case "requests-clock": {
			const requests = refreshSalvageRequests(
				holdings.requests,
				world,
				event.at,
			);
			return requests === holdings.requests
				? unchanged(holdings, world)
				: { holdings: { ...holdings, requests }, world, signals: QUIET };
		}
		case "derelict-identify": {
			const found = identifyDerelicts(
				world,
				event.system,
				event.shipPos,
				equipmentNames(holdings.commander.loadout),
				event.at,
			);
			const next = identifyShipmentWreck(
				found.world,
				event.system,
				event.shipPos,
				equipmentNames(holdings.commander.loadout),
				event.at,
			);
			if (!found.identified.length && next === found.world)
				return unchanged(holdings, world);
			return {
				holdings: {
					...holdings,
					ladderPending: pendingKind(
						holdings.ladders,
						holdings.ladderPending,
						"wreck",
					),
				},
				world: next,
				signals: { ...QUIET, identifiedWreck: true },
			};
		}
		case "incident-aid": {
			const { system, ship, gear, at } = event;
			const { answer, plan } = planIncidentAid(world, system, ship, gear, at);
			const signals = { ...QUIET, aid: answer };
			if (!plan) return unchanged(holdings, world, signals);
			const { galaxy } = system.record;
			const repaired = applyTransition(world, galaxy, plan.key, plan.repair);
			return {
				holdings,
				world: withShipment(repaired, galaxy, plan.row),
				signals,
			};
		}
		case "settlement":
			return settle(holdings, world, event);
		case "shipment":
			return handOver(holdings, world, event);
		case "give-cargo":
			return giveCargo(holdings, world);
		case "tips":
			return tips(holdings, world, event);
		case "market":
			return trade(holdings, world, event);
		case "wreck-scoop": {
			const shipment = scoopShipmentItem(holdings, world, event);
			if (shipment)
				return { ...shipment, signals: { ...QUIET, ...shipment.signals } };
			const e = effectiveDerelict(
				world,
				event.galaxyIndex,
				event.key,
				event.at,
			);
			if (
				e.condition !== "destroyed" ||
				e.instanceOrdinal !== event.instanceOrdinal
			)
				return unchanged(holdings, world);
			const item = e.containers[event.containerIndex];
			const job = Object.values(holdings.requests.byId).find((r) => {
				const op = r.terms.operand;
				return (
					r.status === "accepted" &&
					event.at >= r.lastAcceptedAt &&
					op.kind === "salvage" &&
					r.terms.requester.galaxyIndex === event.galaxyIndex &&
					op.slotKey === event.key &&
					op.instanceOrdinal === event.instanceOrdinal &&
					op.containerIndex === event.containerIndex
				);
			});
			if (job?.terms.operand.kind === "salvage") {
				const snapshot = job.terms.operand.item;
				if (
					!item ||
					!matchesSalvageItem({ ...item, tonnes: item.left }, snapshot)
				)
					return unchanged(holdings, world);
			}
			const took = scoopWreckContainer({
				row: e,
				index: event.containerIndex,
				commander: holdings.commander,
				entrustedT: custodyTonnesAboard(holdings.requests, world),
				container: event.container,
				ship: event.ship,
				gear: event.gear,
				bankE: event.bankE,
				at: event.at,
				entrusted: !!job,
			});
			if (!took.tonnes && !took.refusal) return unchanged(holdings, world);
			const signals = {
				...QUIET,
				wreckScoop: {
					commodity: item.id,
					...(item.kind === "good" && commodity(item.id).unit !== "t"
						? { unit: commodity(item.id).unit }
						: {}),
					tonnes: took.tonnes,
					leftT: took.row.containers[event.containerIndex].left,
					freeT: took.freeT,
					refusal: took.refusal,
				},
			};
			if (!took.tonnes) return unchanged(holdings, world, signals);
			return {
				holdings: {
					...holdings,
					commander: took.commander,
					requests: job
						? salvageLot(holdings.requests, job)
						: holdings.requests,
					ladders:
						!job && item.kind === "good"
							? {
									...holdings.ladders,
									basis: basisAfterScoop(
										holdings.ladders.basis,
										item.id,
										took.tonnes,
									),
								}
							: holdings.ladders,
				},
				world: scoopDerelict(
					world,
					event.galaxyIndex,
					event.key,
					event.containerIndex,
					took.tonnes,
					event.at,
				),
				signals,
			};
		}
		case "scoop":
			return scoop(holdings, world, event);
		case "carrier":
			return transition(holdings, world, event);
		case "arrival":
			return arrive(holdings, world, event);
		case "dock":
			return dock(holdings, world, event);
	}
}

/** One hold event, applied whole or not at all. */
export function applyHoldEvent(
	holdings: Holdings,
	world: WorldState,
	event: HoldEvent,
): HoldOutcome {
	try {
		return { kind: event.kind, ...applied(holdings, world, event) };
	} catch (error) {
		if (
			error instanceof ExactAmountError ||
			error instanceof CommodityAccountingError
		)
			return {
				kind: event.kind,
				...unchanged(holdings, world, {
					...QUIET,
					message: error.message + "; nothing changed.",
				}),
			};
		throw error;
	}
}

/**
 * What adopting a state did to the pilot, as `Game` acts on it (#626 D4,
 * #631). A closed set: `Game` applies each one once and pairs nothing by hand.
 */
export interface AdoptEffects {
	/** Mark the save dirty (#89 D4): a saved field moved. */
	save: boolean;
	/** Bump the station console's revision, which its cache key and the
	 *  Requests board's both read. */
	consoleRevision: boolean;
	/** Bump the Requests board's revision. */
	requestRevision: boolean;
	/** Repaint the cockpit now, in the frame of the press, rather than on the
	 *  next frame's update. */
	redraw: boolean;
}

/** What an adoption came from: a hold event, a law-owned world write, or
 *  ammunition spent by the missile combat controller. */
export type AdoptCause =
	| HoldEvent["kind"]
	| "world"
	| "ammunition"
	| "refinery";

/** The state an adoption compares: the four Holdings fields and the world. */
export interface Adopted {
	holdings: Holdings;
	world: WorldState;
}

/**
 * The effects of moving from `before` to `after`, derived from which
 * references changed — never from a site remembering them.
 *
 * - **save** is any reference: every module here returns the very objects it
 *   was given when nothing moved, so a refusal saves nothing.
 * - **requestRevision** is the journal, and every press on the Requests
 *   board, accepted or refused: its sentence is on the board.
 * - **consoleRevision** is an accepted press at a console — a settlement or a
 *   till trade. It is not every change while docked: the board's cache key
 *   reads it and the clock deliberately does not, so a bump is a re-roll of
 *   the board on the next dock (#321). A scoop, a kill, an arrival and a dock
 *   happen with no console up and have never bumped it.
 * - A **shipment** handover is a press on the Requests board, so it counts as
 *   a settlement does.
 * - **redraw** is any press at a console, so the press is answered in its
 *   own frame. Everything else repaints on the frame loop's update.
 *
 * Pure, and the one copy of the rule: `tests/holdings.test.ts` holds it
 * against every event.
 */
export function adoptEffects(
	cause: AdoptCause,
	before: Adopted,
	after: Adopted,
): AdoptEffects {
	const was = before.holdings;
	const now = after.holdings;
	const requests = now.requests !== was.requests;
	// Every Holdings field, read off the type's own keys: a field added later
	// saves without anybody adding it here.
	const moved =
		(Object.keys(now) as (keyof Holdings)[]).some((k) => now[k] !== was[k]) ||
		after.world !== before.world;
	const press =
		cause === "settlement" ||
		cause === "shipment" ||
		cause === "market" ||
		cause === "refinery";
	return {
		save: moved,
		consoleRevision: press && moved,
		requestRevision: requests || cause === "settlement" || cause === "shipment",
		redraw: press,
	};
}

export function yardCommerceEnvelope(
	envelope: SaveEnvelope,
	input: ConsoleInput,
	action: StationAction,
): SaveEnvelope {
	const galaxyIndex = envelope.commander.galaxyIndex;
	if (
		envelope.commander.dockedAt !== input.stationKey ||
		input.yardLocation?.galaxyIndex !== galaxyIndex ||
		input.yardLocation.seed !== envelope.world.seed ||
		systemIndexOfKey(input.stationKey) !== envelope.commander.systemIndex
	)
		throw Error("Yard station changed. Nothing committed.");
	const freight = envelope.world.galaxies[galaxyIndex].freight;
	const result = transactAtStation({
		...input,
		stockDeficits: freight?.stockDeficits,
		stockMovements: freight?.stations[input.stationKey]?.goods,
		commander: envelope.commander.state,
		deficits: envelope.world.galaxies[galaxyIndex].deficits,
		gameTimeMin: envelope.world.gameTime / 60,
		commitPending: false,
		action,
	});
	if (!result.accepted) throw Error(result.reason);
	const out = applyHoldEvent(
		{
			commander: envelope.commander.state,
			requests: envelope.commander.requests,
			ladders: envelope.commander.ladders,
			ladderPending: emptyPending(),
		},
		envelope.world,
		{
			kind: "market",
			action,
			result,
			galaxyIndex,
			at: envelope.world.gameTime,
		},
	);
	return {
		world: out.world,
		commander: {
			...envelope.commander,
			state: out.holdings.commander,
			ladders: out.holdings.ladders,
		},
	};
}

export function adoptYardCommerce(
	holdings: Holdings,
	world: WorldState,
	committed: SaveEnvelope,
	galaxyIndex: number,
	{
		action,
		stockTrades,
	}: Pick<AcceptedTrade, "stockTrades"> & { action: StationAction },
): HoldOutcome {
	const out = applyHoldEvent(holdings, world, {
		kind: "market",
		action,
		galaxyIndex,
		at: world.gameTime,
		result: {
			// Stryker disable next-line BooleanLiteral: AcceptedTrade is a type discriminant; the hold event consumes an already accepted result.
			accepted: true,
			reason: null,
			commander: committed.commander.state,
			stockTrades,
			deficits: committed.world.galaxies[galaxyIndex].deficits,
		},
	});
	return {
		...out,
		holdings: { ...out.holdings, ladders: committed.commander.ladders },
	};
}
