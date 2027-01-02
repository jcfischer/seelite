import type { HaulerPlan } from "./inter-system-traffic";
import { MARKET_PERIOD_MIN } from "./market";
import { nextRefineryAt } from "./refinery-output";
import { recoveryDue } from "./stock-recovery";
import { FreightVisit } from "./freight-catchup";
import { settleFreightAway } from "./settle-freight";
import { breachNotices, relayBreaches } from "./breach-report";
import type { CarrierKey } from "./carrier-key";
import type { DockSession } from "./dock-session";
import type { SystemRecord } from "./galaxy";
import {
	type Berth,
	type Notice,
	stationNotices,
	visitStation,
} from "./incident-reports";
import { handOverEnvelope } from "./holdings";
import { clockDueS } from "./incident-attack";
import {
	handOverIncident,
	leaveIncident,
	type PilotNear,
	withLiveScene,
} from "./incident-handover";
import { advanceIncident } from "./incident-time";
import { type Ladder, type LadderRecord, rungsOf } from "./ladder";
import { poseMatchesBinding, replayMissingShipment } from "./missing-shipment";
import {
	investigateShipment,
	type ShipmentInvestigationInput,
	type ShipmentReport,
	shipmentReports,
	type VisitedShipmentQuote,
} from "./missing-shipment-careers";
import {
	recordCarrierRelay,
	recordDestinationReport,
} from "./missing-shipment-clues";
import {
	quoteShipmentClaim,
	type ShipmentHandoff,
	type ShipmentHandoffAction,
	ShipmentHandoverQueue,
	type ShipmentPort,
	type ShipmentTransfer,
	shipmentHandoffs,
} from "./missing-shipment-handoff";
import { openShipmentIn } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { isBerthStep } from "./rescue-berth";
import { called } from "./distress-call";
import { type Shot, type Struck, assaulted, shotDown } from "./shot-freighter";
import type { StationCommits } from "./station-commit";
import type { ConsoleMarketRow } from "./station-console";
import { TRAFFIC_DEMATERIALIZE_KM, type TrafficActor } from "./station-traffic";
import type { PassagePilot } from "./survivor-passage";
import { length, sub, type Vec3 } from "./vec3";
import {
	advanceTo,
	advanceWorldSteps,
	endTrap,
	freeAttacked,
	loseAttacked,
	type ShipmentLossGuard,
	shortageDueAtS,
	shortagePending,
	type WorldState,
} from "./world-state";

type Carriers = Pick<ReadonlySet<CarrierKey>, "has" | "size">;

interface Clock {
	world: WorldState;
	now: number;
}

const KEEP = "keep-recording";
const ASK = "ask-";

/** A handover as the pilot sees it: a step that needs confirming is first a
 *  question, and its terms are read before the step itself can be pressed. */
export interface ShownHandoff extends Omit<ShipmentHandoff, "actions"> {
	actions: (Omit<ShipmentHandoffAction, "item" | "confirm"> & {
		item: string;
	})[];
}

function shownHandoff(
	handoff: ShipmentHandoff,
	asked: Asked | null,
): ShownHandoff {
	const open =
		asked?.incidentId === handoff.incidentId &&
		handoff.actions.find((a) => a.item === asked.item);
	if (open) {
		const { confirm, ...step } = open;
		return {
			...handoff,
			lines: [...handoff.lines, ...confirm!.terms],
			actions: [step, { ...step, item: KEEP, label: "Go back" }],
		};
	}
	return {
		...handoff,
		actions: handoff.actions.map(({ confirm, ...step }) =>
			confirm
				? { ...step, item: `${ASK}${step.item}`, label: confirm.ask }
				: step,
		),
	};
}

interface Asked {
	incidentId: string;
	item: string;
}

/** What decides whether a scheduled loss may happen where the pilot is. */
export interface LossFacts extends Clock {
	lazyFreight?: boolean;
	record: SystemRecord;
	shipPos: Vec3;
	engaged: Carriers;
	actors: readonly TrafficActor[];
	raider?: CarrierKey | null;
	near?: Omit<PilotNear, "now" | "shipPos">;
}

export type AttackEnd = "lost" | "freed";

/** Who could tell the pilot about a loss. */
export interface ClueFacts extends Clock {
	record: SystemRecord;
	dock: Pick<DockSession, "phase" | "stationId">;
	inContact: Carriers;
	homes: readonly TrafficActor[];
	nameOf: (actor: TrafficActor) => string;
}

/** The berth a handover happens at, or null away from one. */
export interface BerthFacts extends Clock {
	port: ShipmentPort | null;
}

/** What the Journal's report is built from. */
export interface LeadFacts extends BerthFacts {
	record: SystemRecord;
	ladders: LadderRecord;
	marketOnScreen: readonly ConsoleMarketRow[];
}

/** What a handover asks of the game once its save has answered. */
export interface HandoverHost {
	adopt(transfer: ShipmentTransfer, atS: number): void;
	say(message: string): void;
	repaint(): void;
}

/** Whether settling to `now` would replay more than one run of some refinery. */
export const refineryBacklog = (world: WorldState, now: number): boolean =>
	world.galaxies.some(
		(env) => nextRefineryAt(env.freight) + MARKET_PERIOD_MIN * 60 <= now,
	);

export const REFINERY_BATCH = 64;
export const REFINERY_SLICE_MS = 4;

/**
 * The missing freighter as the pilot meets it: when its loss may happen, who
 * reports it, what is handed over at a berth and what the Journal says.
 *
 * It never writes the world it is given. A step returns the world to adopt, or
 * null when there is none, and `worldAt` is only a read. After `settle`, adopt
 * the world before handing the landing to `handOver`: the save reads the live
 * world. A step away from a berth lets the next visit try every landing again.
 */
export class FreighterIncident {
	readonly freight = new FreightVisit();
	advanceFreight(f: LossFacts, haulers: Iterable<HaulerPlan>) {
		return this.freight.advance(
			this.freight.atClock(f.world, f.now) ? f.world : this.worldAt(f),
			f.record,
			haulers,
		);
	}
	private readonly handovers: ShipmentHandoverQueue;
	private readonly quotes = new Map<string, VisitedShipmentQuote>();
	private readonly selections = new Map<string, Ladder[]>();
	private asked: Asked | null = null;
	private memo: {
		world: WorldState;
		key: string;
		reports: ShipmentReport[];
	} | null = null;

	constructor(
		commits: Pick<StationCommits, "run" | "isSaving">,
		private readonly host: HandoverHost,
	) {
		this.handovers = new ShipmentHandoverQueue(commits);
	}

	get saving(): boolean {
		return this.handovers.saving;
	}

	worldAt(f: LossFacts): WorldState {
		const allowed: ShipmentLossGuard = (...loss) => lossAllowed(f, ...loss);
		const current = advanceTo(f.world, f.now, undefined, allowed);
		return this.finishClock(f, current);
	}
	private finishClock(f: LossFacts, current: WorldState) {
		const settled = f.lazyFreight
			? current
			: settleFreightAway(current, f.record);
		return f.near
			? withLiveScene(settled, { ...f.near, now: f.now, shipPos: f.shipPos })
			: settled;
	}

	private replay?: Clock & { clock: ReturnType<typeof advanceWorldSteps> };
	get refining() {
		return !!this.replay;
	}

	advance(f: LossFacts): WorldState | null {
		const { near, now, shipPos } = f;
		const handOver = (world: WorldState) =>
			near ? handOverIncident(world, { ...near, now, shipPos }) : world;
		if (
			this.replay &&
			(this.replay.world !== f.world || this.replay.now !== now)
		)
			this.replay = undefined;
		const productionDue = f.world.galaxies.some(
			(env) => nextRefineryAt(env.freight) <= now,
		);
		if (productionDue) {
			const until = performance.now() + REFINERY_SLICE_MS;
			const work = (this.replay ??= {
				world: f.world,
				now,
				clock: advanceWorldSteps(f.world, now, undefined, (...loss) =>
					lossAllowed(f, ...loss),
				),
			});
			for (let i = 0; i < REFINERY_BATCH; i++) {
				const step = work.clock.next();
				if (step.done) {
					this.replay = undefined;
					return handOver(this.finishClock(f, step.value));
				}
				if (performance.now() >= until) break;
			}
			return null;
		}
		const freightDue =
			!f.lazyFreight &&
			now >= f.world.gameTime + 1 &&
			f.world.galaxies.some((env) =>
				env.freight?.loads.some(
					(l) =>
						(l.unload !== undefined && l.unload.completedAtS <= now) ||
						(!l.loss &&
							(l.arrivalAtS <= now || l.interruptedAtS !== undefined)),
				),
			);
		const stockDue =
			now >= f.world.gameTime + 1 &&
			f.world.galaxies.some((env) => recoveryDue(env.freight, now));
		if (freightDue || stockDue) return handOver(this.worldAt(f));
		return incidentDue(f) || handOver(f.world) !== f.world
			? handOver(this.worldAt(f))
			: null;
	}

	leave(f: LossFacts): WorldState {
		const { near, now, shipPos } = f;
		const settled = this.worldAt(f);
		return near ? leaveIncident(settled, { ...near, now, shipPos }) : settled;
	}

	endAttack(f: LossFacts, end: AttackEnd): WorldState {
		const settled = this.worldAt(f);
		const { galaxy, index } = f.record;
		const row = openShipmentIn(settled.galaxies[galaxy], index);
		if (row?.phase !== "attacked") return settled;
		return end === "lost"
			? loseAttacked(settled, galaxy, row, f.now)
			: freeAttacked(settled, galaxy, row, f.now);
	}

	called(world: WorldState, row: MissingShipmentRow): WorldState {
		return called(world, row);
	}

	endTrap(world: WorldState, row: MissingShipmentRow): WorldState {
		return endTrap(world, row.binding.galaxy, row);
	}

	shotDown(f: LossFacts, shot: Shot): ReturnType<typeof shotDown> {
		return shotDown(this.worldAt(f), f.record, shot);
	}

	assaulted(f: LossFacts, struck: Struck): WorldState | null {
		const world = this.worldAt(f);
		const next = assaulted(world, f.record, struck);
		return next === world ? null : next;
	}

	hear(f: ClueFacts): { world: WorldState; hailed: boolean } | null {
		const { world, dock } = f;
		const { galaxy, index: system } = f.record;
		const berth =
			dock.phase === "docked" && dock.stationId
				? { galaxy, system, stationId: dock.stationId }
				: null;
		const visited = berth
			? relayBreaches(visitStation(world, berth), berth, f.now)
			: world;
		const clue = this.hearClue({ ...f, world: visited });
		if (clue) return clue;
		return visited === world ? null : { world: visited, hailed: false };
	}

	notices({ world, now }: Clock, berth: Berth): Notice[] {
		return [
			...stationNotices(world, berth),
			...breachNotices(world, berth, now),
		].sort((a, b) => b.atS - a.atS);
	}

	private hearClue(
		f: ClueFacts,
	): { world: WorldState; hailed: boolean } | null {
		const { world, now, dock } = f;
		const { galaxy, index: system } = f.record;
		const row = openShipmentIn(world.galaxies[galaxy], system);
		if (!row?.loss || row.identifiedAtS !== undefined) return null;
		const heard = (channel: "report" | "relay") =>
			row.observations.some((o) => o.channel === channel);
		if (dock.phase === "docked" && dock.stationId) {
			if (heard("report")) return null;
			const docked = { galaxy, system, stationId: dock.stationId };
			return {
				world: recordDestinationReport(world, docked, now),
				hailed: false,
			};
		}
		if (dock.phase !== "flying" || f.inContact.size === 0 || heard("relay"))
			return null;
		const carriers = f.homes
			.filter((a) => a.vocation === "local" && f.inContact.has(a.key))
			.map((a) => ({ key: a.key, name: f.nameOf(a) }));
		const relayed = recordCarrierRelay(
			world,
			{ galaxy, system, carriers },
			now,
		);
		return { world: relayed, hailed: relayed !== world };
	}

	settle(f: BerthFacts & { holdT: number }): {
		world: WorldState | null;
		landing: ShipmentTransfer | null;
	} {
		const { port, now } = f;
		if (!port) this.asked = null;
		const posted = port && quotedCargo(f, port);
		return {
			world: posted,
			landing: this.handovers.nextRescue(posted ?? f.world, port, now),
		};
	}

	async handOver(transfer: ShipmentTransfer): Promise<void> {
		const saved = this.handovers.write(transfer, {
			apply: (envelope) => handOverEnvelope(envelope, transfer),
			adopt: (committed) => this.host.adopt(transfer, committed.world.gameTime),
		});
		if (!saved) {
			this.host.say("Saving is unavailable here; nothing was handed over.");
			return;
		}
		try {
			this.host.say("Saving the handover…");
			const outcome = await saved;
			if (outcome !== "committed")
				this.host.say(
					outcome === "uncertain"
						? "The save has not answered yet. Nothing more is written until it does."
						: "Save failed. Nothing was handed over. Retry when ready.",
				);
		} catch (error) {
			this.host.say(
				`${error instanceof Error ? error.message : String(error)} Nothing was handed over.`,
			);
		} finally {
			this.host.repaint();
		}
	}

	handoffs(f: BerthFacts & { pilot: PassagePilot }): ShownHandoff[] {
		return shipmentHandoffs(
			f.world,
			this.saving ? null : f.port,
			f.now,
			f.pilot,
		).map((h) => shownHandoff(h, this.asked));
	}

	pressHandoff(
		step: string,
		incidentId: string,
		f: BerthFacts & { pilot: PassagePilot },
	): boolean {
		const handoff = shipmentHandoffs(f.world, f.port, f.now, f.pilot).find(
			(h) => h.incidentId === incidentId,
		);
		if (
			!handoff ||
			!shownHandoff(handoff, this.asked).actions.some((a) => a.item === step)
		)
			return false;
		const offered = handoff.actions.find((a) => a.item === step);
		this.asked = step.startsWith(ASK)
			? { incidentId, item: step.slice(ASK.length) }
			: null;
		if (!offered) {
			this.host.repaint();
			return true;
		}
		const { galaxy, item } = offered;
		if (f.port) {
			void this.handOver({ galaxy, incidentId, item, port: f.port });
			return true;
		}
		// Stryker disable next-line ConditionalExpression,BooleanLiteral: away from a station only the rescue-berth steps are offered
		if (!isBerthStep(item)) return false;
		void this.handOver({ galaxy, incidentId, item });
		return true;
	}

	reports(f: LeadFacts): ShipmentReport[] {
		const input = this.investigation(f);
		const key = JSON.stringify([
			input.galaxy,
			input.system,
			input.stationId,
			Math.floor(f.now),
			rungsOf(f.ladders),
			[...this.selections],
			input.quotes,
		]);
		if (this.memo?.world === f.world && this.memo.key === key)
			return this.memo.reports;
		const reports = shipmentReports(input);
		this.memo = { world: f.world, key, reports };
		return reports;
	}

	investigate(career: Ladder, incidentId: string, f: LeadFacts): boolean {
		if (!investigateShipment(this.investigation(f), career, incidentId))
			return false;
		// Stryker disable next-line ArrayDeclaration: a placeholder entry names no career, so it selects none
		const selected = this.selections.get(incidentId) ?? [];
		this.selections.set(incidentId, [...new Set([...selected, career])]);
		return true;
	}

	private investigation(f: LeadFacts): ShipmentInvestigationInput {
		const { galaxy, index: system } = f.record;
		const stationId = f.port?.stationId ?? null;
		if (stationId)
			for (const { listed, commodity, buyCr, quantity } of f.marketOnScreen)
				if (listed && buyCr !== undefined && quantity !== undefined)
					this.quotes.set(
						JSON.stringify([galaxy, system, stationId, commodity.name]),
						{
							galaxy,
							system,
							stationId,
							good: commodity.name,
							buyCr,
							stock: quantity,
							source: "own docked market",
							atS: Math.floor(f.now),
						},
					);
		return {
			world: f.world,
			galaxy,
			system,
			stationId,
			ladders: f.ladders,
			quotes: [...this.quotes.values()],
			selected: this.selections,
		};
	}
}

function quotedCargo(
	{ world, now, holdT }: Clock & { holdT: number },
	port: ShipmentPort,
): WorldState | null {
	let quoted: WorldState | null = null;
	for (const [galaxy, env] of world.galaxies.entries()) {
		const unquoted = env.missingShipments.some(
			({ items, claim }) =>
				items.cargo.state === "held" && !claim && !items.cargo.title,
		);
		if (unquoted)
			quoted = quoteShipmentClaim(
				quoted ?? world,
				galaxy,
				port,
				now,
				() => holdT,
			);
	}
	return quoted;
}

const incidentDue = ({ world, now }: Clock): boolean =>
	world.galaxies.some(
		({ missingShipments, freedShortages }) =>
			freedShortages?.some((o) => shortageDueAtS(o.binding) <= now) ||
			missingShipments.some((row) => {
				if (row.phase === "scheduled") return row.binding.lossAtS <= now;
				if (row.phase === "attacked" && clockDueS(row.clock!) <= now)
					return true;
				if (advanceIncident(row, now) !== row) return true;
				return shortagePending(row) && shortageDueAtS(row.binding) <= now;
			}),
	);

/** Whether a scheduled loss may happen: anywhere the pilot is not, or out of their sight to a carrier whose flown visit is in the loss phase. */
export function lossAllowed(
	f: LossFacts,
	binding: MissingShipmentRow["binding"],
	pos: Vec3,
	raider?: CarrierKey,
): boolean {
	const { record } = f;
	if (raider && raider === f.raider) return false;
	if (binding.galaxy !== record.galaxy || binding.system !== record.index)
		return true;
	if (f.engaged.has(binding.key)) return false;
	if (length(sub(pos, f.shipPos)) <= TRAFFIC_DEMATERIALIZE_KM) return false;
	const actor = f.actors.find((a) => a.key === binding.key);
	if (!actor) return false;
	const pose = replayMissingShipment(record, actor, binding, binding.lossAtS);
	return poseMatchesBinding(pose, binding);
}
