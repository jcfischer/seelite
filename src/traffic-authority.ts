import { type CarrierKey, compareCarrierKeys } from "./carrier-key";
import type { DockSession } from "./dock-session";
import type { DockingState } from "./docking";
import type { Galaxy } from "./galaxy";
import type { HullEnvelope } from "./hull";
import {
	type HaulerPlan,
	buildHaulerPlans,
	inboundCandidates,
	routeVoyages,
} from "./inter-system-traffic";
import type { PlayerLaneRequest } from "./launch-hold";
import { type System, makeSystem } from "./sim";
import { STATION_GEOMETRY } from "./station";
import { stationInterior, trafficBerths } from "./station-interior";
import {
	type SystemTrafficAuthorityInput,
	type SystemTrafficProjection,
	type TrafficArbitrationEvent,
	type TrafficBerthCache,
	type TrafficCruiseCache,
	type TrafficHaulerVoyage,
	type TrafficLanePointArrivalCache,
	projectParkedTrafficActor,
	projectSystemTrafficAuthority,
} from "./station-route";
import {
	type StationParticipant,
	type StationTurn,
	type TrafficActor,
	compareStationTurns,
	trafficScheduleAt,
} from "./station-traffic";
import { TRAFFIC_TICK_S } from "./traffic-yield";
import { type Station, type SystemContents, generateContents } from "./system";
import {
	flyingTrafficActors,
	parkedHomeTrafficActors,
} from "./traffic-engagement";
import type { EffectiveCarrier } from "./world-state";

/** What Traffic reads off the game: the clock, the system, the carriers' conditions and the player's claims. */
export interface TrafficHost {
	gameTime(): number;
	galaxy(): Galaxy;
	system(): System;
	condition(key: CarrierKey): EffectiveCarrier;
	rejoinsAtS(actor: TrafficActor, atS: number): number;
	dockingStates(): ReadonlyMap<string, Pick<DockingState, "berthId">>;
	laneRequests(): ReadonlyMap<string, PlayerLaneRequest>;
	dock(): Pick<DockSession, "phase" | "stationId">;
	departures?(
		launches: readonly {
			actor: TrafficActor;
			route: SystemTrafficProjection;
		}[],
	): void;
	arrivals?(routes: readonly SystemTrafficProjection[]): void;
}

type Visit = NonNullable<SystemTrafficAuthorityInput["activeVisit"]>;

interface Berth {
	stationId: string;
	berthId: string;
}

interface Roster {
	homes: TrafficActor[];
	inbound: TrafficActor[];
	candidates: TrafficActor[];
	byKey: ReadonlyMap<CarrierKey, TrafficActor>;
}

interface TickState {
	atS: number;
	system: System;
	berths: BerthTick;
	lanes: TrafficArbitrationEvent[];
	voyages: ReadonlyMap<CarrierKey, TrafficHaulerVoyage[] | undefined>;
	grantsTouched: Set<string>;
}

const WARM_SLICES = 4;
const WARM_SLICE_TICKS = 25;

const SETTLED_PHASES: readonly string[] = [
	"parked-home",
	"docked-away",
	"launch-queued",
];

const holdIn = (
	held: Map<string, Set<string>>,
	{ stationId, berthId }: Berth,
): void => {
	held.set(stationId, (held.get(stationId) ?? new Set<string>()).add(berthId));
};

const everyTrafficBerth = ({ type, berthSeed }: Station): Set<string> =>
	new Set(
		trafficBerths(
			stationInterior(type, STATION_GEOMETRY[type].aperturePlaneKm, berthSeed),
		).map((berth) => berth.id),
	);

const visitOf = (
	route: SystemTrafficProjection | undefined,
): Visit | undefined =>
	route &&
	route.visitDepartureAtS !== undefined &&
	route.visitLaunchReadyAtS !== undefined &&
	route.visitAwayOrdinal !== undefined
		? {
				departureAtS: route.visitDepartureAtS,
				launchReadyAtS: route.visitLaunchReadyAtS,
				awayOrdinal: route.visitAwayOrdinal,
				homeBerthId: route.visitHomeBerthId,
				outboundDepartureAtS: route.visitOutboundDepartureAtS,
				outboundArrivalAtS: route.visitOutboundArrivalAtS,
				returnDepartureAtS: route.visitReturnDepartureAtS,
				returnArrivalAtS: route.visitReturnArrivalAtS,
			}
		: undefined;

const claimedBerth = (
	route: SystemTrafficProjection,
	homeStationId: string | undefined,
): Berth | null => {
	const stationId =
		route.terminalStationId ??
		(route.phase === "parked-home"
			? homeStationId
			: route.destinationStationId);
	return route.berthId && stationId
		? { stationId, berthId: route.berthId }
		: null;
};

const carrier = (key: CarrierKey): StationParticipant => ({
	kind: "carrier",
	key,
});

const turnOf = (
	actor: TrafficActor,
	{ laneRequest, queueRequest }: SystemTrafficProjection,
): StationTurn =>
	laneRequest
		? {
				participant: laneRequest.participant,
				readyAt: laneRequest.readyAt,
				kind: laneRequest.kind,
			}
		: {
				participant: carrier(actor.key),
				readyAt: queueRequest?.readyAt ?? Number.POSITIVE_INFINITY,
				kind: "clearance",
			};

const visitLeavingNow = (
	prior: SystemTrafficProjection | undefined,
	projection: SystemTrafficProjection,
	atS: number,
): Visit | undefined => {
	if (
		prior?.phase !== "parked-home" ||
		projection.phase === "parked-home" ||
		projection.phase === "launch-queued" ||
		(projection.departureStartedAtS ?? -Infinity) >= atS - 0.05
	)
		return undefined;
	const next = visitOf(projection);
	return (
		next && {
			...next,
			homeBerthId: prior.berthId ?? next.homeBerthId,
			launchReadyAtS: atS,
			outboundDepartureAtS: undefined,
			outboundArrivalAtS: undefined,
			returnDepartureAtS: undefined,
			returnArrivalAtS: undefined,
		}
	);
};

const isArrivalQueue = (phase: SystemTrafficProjection["phase"]): boolean =>
	phase === "clearance-queued" ||
	phase === "lane-queued" ||
	phase === "yielding";

const queuedForOf = (
	prior: SystemTrafficProjection | undefined,
): SystemTrafficAuthorityInput["queuedFor"] => {
	if (prior?.phase === "launch-queued") return "launch";
	return prior && isArrivalQueue(prior.phase) ? "arrival" : undefined;
};

const visitPromotedNow = (
	prior: SystemTrafficProjection | undefined,
	projection: SystemTrafficProjection,
	visit: Visit | undefined,
	homeStationId: string,
	atS: number,
): Visit | undefined => {
	if (
		!prior ||
		!isArrivalQueue(prior.phase) ||
		prior.arrivalStartedAtS !== undefined ||
		isArrivalQueue(projection.phase)
	)
		return undefined;
	const continuing = visit ?? visitOf(projection);
	return (
		continuing && {
			...continuing,
			...(prior.destinationStationId === homeStationId
				? { returnArrivalAtS: atS }
				: { outboundArrivalAtS: atS }),
		}
	);
};

const settledBerthMoved = (
	prior: SystemTrafficProjection | undefined,
	projection: SystemTrafficProjection,
): prior is SystemTrafficProjection & { berthId: string } =>
	!!prior?.berthId &&
	!!projection.berthId &&
	projection.berthId !== prior.berthId &&
	SETTLED_PHASES.includes(prior.phase) &&
	SETTLED_PHASES.includes(projection.phase) &&
	prior.terminalStationId === projection.terminalStationId;

class BerthTick {
	readonly occupied = new Map<string, Set<string>>();
	private readonly claims = new Set<Berth & { key: CarrierKey }>();

	constructor(
		private readonly reserved: ReadonlyMap<
			string,
			Pick<DockingState, "berthId">
		>,
	) {
		for (const [stationId, { berthId }] of reserved)
			if (berthId) this.hold({ stationId, berthId });
	}

	hold(berth: Berth): void {
		holdIn(this.occupied, berth);
	}

	claim(key: CarrierKey, berth: Berth): void {
		this.hold(berth);
		this.claims.add({ key, ...berth });
	}

	isHeld({ stationId, berthId }: Berth): boolean {
		return !!this.occupied.get(stationId)?.has(berthId);
	}

	withoutOwn(key: CarrierKey): ReadonlyMap<string, ReadonlySet<string>> {
		const own = this.ownAlone(key);
		return new Map(
			[...this.occupied].map(([stationId, berths]) => [
				stationId,
				new Set(
					[...berths].filter(
						(berthId) =>
							stationId !== own?.stationId || berthId !== own.berthId,
					),
				),
			]),
		);
	}

	releaseOwn(key: CarrierKey): void {
		const own = this.ownAlone(key);
		if (own) this.occupied.get(own.stationId)!.delete(own.berthId);
	}

	private ownAlone(key: CarrierKey): Berth | undefined {
		const claims = [...this.claims];
		const own = claims.find((claim) => claim.key === key);
		if (
			!own ||
			this.reserved.get(own.stationId)?.berthId === own.berthId ||
			claims.some(
				(other) =>
					other.key !== key &&
					other.stationId === own.stationId &&
					other.berthId === own.berthId,
			)
		)
			return undefined;
		return own;
	}
}

/** The current system's Traffic: who flies, whose turn a lane is, and which carrier holds which berth. */
export class TrafficAuthority {
	systemIndex = -1;
	tick = Number.NaN;
	actors: TrafficActor[] = [];
	inbound: TrafficActor[] = [];
	warmIndex = 0;
	previousProjectionAtS = Number.NaN;
	readonly routes: SystemTrafficProjection[] = [];
	readonly previousRoutes = new Map<CarrierKey, SystemTrafficProjection>();
	readonly heldBerths = new Map<string, ReadonlySet<string>>();
	readonly playerTimeline: TrafficArbitrationEvent[] = [];
	readonly carrierTimeline: TrafficArbitrationEvent[] = [];
	readonly cruiseCache: TrafficCruiseCache = new Map();
	readonly berthCache: TrafficBerthCache = new Map();
	private enteredAtS = Number.NaN;
	private projectedAtS = Number.NaN;
	private readonly haulerPlans = new Map<CarrierKey, HaulerPlan>();
	private readonly contents = new Map<number, SystemContents>();
	private readonly lanePointArrivalCache: TrafficLanePointArrivalCache =
		new Map();
	private readonly cold = new Set<CarrierKey>();
	private roster?: Roster;

	constructor(
		private readonly host: TrafficHost,
		private readonly projector = projectSystemTrafficAuthority,
	) {}

	get projectionAtS(): number {
		return this.projectedAtS;
	}

	get haulers(): IterableIterator<HaulerPlan> {
		return this.haulerPlans.values();
	}

	clear(): void {
		this.routes.length = 0;
		this.playerTimeline.length = 0;
		this.carrierTimeline.length = 0;
		this.cruiseCache.clear();
		this.lanePointArrivalCache.clear();
		this.berthCache.clear();
		this.cold.clear();
		this.warmIndex = 0;
		this.heldBerths.clear();
		this.tick = Number.NaN;
		this.projectedAtS = Number.NaN;
		this.previousRoutes.clear();
		this.previousProjectionAtS = Number.NaN;
	}

	enter(settleRoster: (homes: readonly TrafficActor[]) => void): void {
		const { record, contents } = this.host.system();
		const galaxy = this.host.galaxy();
		this.systemIndex = record.index;
		this.contents.clear();
		this.contents.set(record.index, contents);
		const contentsFor = (index: number) => this.contentsFor(index);
		const homes = buildHaulerPlans(galaxy, record.index, contentsFor);
		const inbound = inboundCandidates(galaxy, record.index, contentsFor);
		this.haulerPlans.clear();
		for (const plan of [...homes, ...inbound])
			if (plan.vocation === "hauler")
				this.haulerPlans.set(plan.actor.key, plan);
		this.actors = homes.map((plan) => plan.actor);
		this.inbound = inbound.map((plan) => plan.actor);
		settleRoster(this.actors);
		const atS = this.host.gameTime();
		this.enteredAtS = atS;
		for (const actor of this.actors)
			if (atS < actor.schedule.departureAtS) this.cold.add(actor.key);
		this.parkCold(atS, makeSystem(record, atS));
	}

	advance(): void {
		const tick = Math.floor(this.host.gameTime() * 10 + 1e-8);
		if (this.warming()) this.warm(tick / 10);
		else if (tick !== this.tick) {
			this.tick = tick;
			this.arbitrate(tick / 10);
		}
	}

	ready(): boolean {
		return (
			Number.isFinite(this.tick) &&
			!this.warming() &&
			this.routes.length === this.flying().length + this.diverted().length
		);
	}

	candidates(): TrafficActor[] {
		return this.currentRoster().candidates;
	}

	actorByKey(key: CarrierKey): TrafficActor | undefined {
		return this.currentRoster().byKey.get(key);
	}

	flying(): TrafficActor[] {
		return flyingTrafficActors(this.candidates(), (key) =>
			this.host.condition(key),
		);
	}

	diverted(): TrafficActor[] {
		return parkedHomeTrafficActors(this.actors, (key) =>
			this.host.condition(key),
		);
	}

	contentsFor(index: number): SystemContents {
		let contents = this.contents.get(index);
		if (!contents) {
			const record = this.host.galaxy().systems.find((r) => r.index === index);
			if (!record) throw new Error(`Traffic system ${index} missing`);
			contents = generateContents(record);
			this.contents.set(index, contents);
		}
		return contents;
	}

	voyages(actor: TrafficActor, atS: number): TrafficHaulerVoyage[] | undefined {
		const plan = this.haulerPlans.get(actor.key);
		if (!plan) return undefined;
		return routeVoyages(
			this.host.galaxy(),
			plan,
			this.host.system().record.index,
			atS,
			(index) => this.contentsFor(index),
			this.previousRoutes.get(actor.key)?.visitAwayOrdinal,
			this.host.rejoinsAtS(plan.actor, atS),
		);
	}

	openPlayerEvent(
		stationId: string,
		kind: TrafficArbitrationEvent["kind"],
		fromS: number,
		movement?: "arrival" | "launch",
		hull?: HullEnvelope,
	): void {
		if (this.openEvent(stationId, kind)) return;
		this.playerTimeline.push({
			stationId,
			kind,
			fromS,
			toS: Number.POSITIVE_INFINITY,
			participant: { kind: "player" },
			...(kind === "lane" ? { committed: true } : {}),
			...(movement ? { movement } : {}),
			...(hull ? { hull } : {}),
		});
	}

	closePlayerEvent(
		stationId: string,
		kind: TrafficArbitrationEvent["kind"],
	): void {
		const open = this.openEvent(stationId, kind);
		if (open) open.toS = this.host.gameTime();
	}

	private currentRoster(): Roster {
		if (
			this.roster?.homes !== this.actors ||
			this.roster.inbound !== this.inbound
		) {
			const candidates = [...this.actors, ...this.inbound].sort((a, b) =>
				compareCarrierKeys(a.key, b.key),
			);
			this.roster = {
				homes: this.actors,
				inbound: this.inbound,
				candidates,
				byKey: new Map(candidates.map((actor) => [actor.key, actor])),
			};
		}
		return this.roster;
	}

	private openEvent(
		stationId: string,
		kind: TrafficArbitrationEvent["kind"],
	): TrafficArbitrationEvent | undefined {
		return this.playerTimeline
			.filter(
				(event) =>
					event.stationId === stationId &&
					event.kind === kind &&
					!event.priority &&
					event.toS === Number.POSITIVE_INFINITY,
			)
			.at(-1);
	}

	private warming(): boolean {
		return this.warmIndex < this.candidates().length;
	}

	private warm(atS: number): void {
		const { record } = this.host.system();
		const projectionSystem = makeSystem(record, atS);
		this.parkCold(atS, projectionSystem);
		for (let slice = 0; slice < WARM_SLICES && this.warming(); slice++) {
			const actor = this.candidates()[this.warmIndex];
			const warmed = this.projector({
				haulerVoyages: this.voyages(actor, atS),
				record,
				actor,
				gameTime: atS,
				playerTimeline: this.playerTimeline,
				cruiseCache: this.cruiseCache,
				lanePointArrivalCache: this.lanePointArrivalCache,
				projectionSystem,
				cruiseTickBudget: WARM_SLICE_TICKS,
			});
			if (!warmed.warmIncomplete) this.warmIndex++;
		}
	}

	private parkCold(atS: number, system: System): void {
		this.routes.length = 0;
		this.heldBerths.clear();
		this.previousRoutes.clear();
		this.previousProjectionAtS = Number.NaN;
		this.projectedAtS = atS;
		const cold = this.flying().filter((actor) => this.cold.has(actor.key));
		for (const actor of [...this.diverted(), ...cold])
			this.park(actor, atS, system);
		for (const station of system.contents.stations)
			this.heldBerths.set(station.id, everyTrafficBerth(station));
	}

	private park(
		actor: TrafficActor,
		gameTime: number,
		projectionSystem: System,
	): Berth {
		const parked = projectParkedTrafficActor({
			actor,
			gameTime,
			projectionSystem,
		});
		this.routes.push(parked);
		return { stationId: parked.terminalStationId!, berthId: parked.berthId! };
	}

	private arbitrate(atS: number): void {
		this.previousRoutes.clear();
		for (const route of this.routes) this.previousRoutes.set(route.key, route);
		this.previousProjectionAtS = this.projectedAtS;
		this.projectedAtS = atS;
		this.routes.length = 0;
		this.pruneTimelines(atS);
		this.recordPriorityTurns(atS);
		this.renewCarrierLanes(atS);
		const state: TickState = {
			atS,
			system: makeSystem(this.host.system().record, atS),
			berths: this.berthsHeldBefore(),
			lanes: this.lanesClaimed(atS),
			voyages: new Map(
				this.flying().map((actor) => [actor.key, this.voyages(actor, atS)]),
			),
			grantsTouched: new Set(),
		};
		for (const actor of this.diverted())
			state.berths.claim(actor.key, this.park(actor, atS, state.system));
		for (const actor of this.inTurnOrder(state)) this.takeTurn(actor, state);
		this.host.arrivals?.(this.routes);
		const since = Math.max(this.enteredAtS, this.previousProjectionAtS);
		this.host.departures?.(
			this.routes.flatMap((route) => {
				const startedAtS = route.departureStartedAtS ?? Number.NaN;
				if (!(startedAtS > since) || startedAtS > atS) return [];
				const actor = this.actorByKey(route.key)!;
				const launch = this.project(actor, state, {
					gameTime: startedAtS,
					projectionSystem: makeSystem(state.system.record, startedAtS),
					activeVisit: visitOf(route),
				});
				return launch.phase === "departing" ? [{ actor, route: launch }] : [];
			}),
		);
		for (const key of this.berthCache.keys())
			if (!state.grantsTouched.has(key)) this.berthCache.delete(key);
		this.heldBerths.clear();
		for (const [stationId, berths] of state.berths.occupied)
			this.heldBerths.set(stationId, berths);
	}

	private pruneTimelines(atS: number): void {
		let oldestReplayS = atS;
		for (const actor of this.candidates()) {
			const { awayS, cycleS } = actor.schedule;
			const schedule = trafficScheduleAt(actor, atS);
			const departureAtS =
				schedule.desired === "away"
					? schedule.boundaryS
					: schedule.boundaryS - awayS;
			oldestReplayS = Math.min(oldestReplayS, departureAtS - cycleS);
		}
		for (const timeline of [this.playerTimeline, this.carrierTimeline])
			for (let i = timeline.length - 1; i >= 0; i--)
				if (timeline[i].toS < oldestReplayS) timeline.splice(i, 1);
	}

	private berthsHeldBefore(): BerthTick {
		const berths = new BerthTick(this.host.dockingStates());
		for (const route of this.previousRoutes.values()) {
			const berth = claimedBerth(
				route,
				this.actorByKey(route.key)?.homeStationId,
			);
			if (berth) berths.claim(route.key, berth);
		}
		return berths;
	}

	private priorityTurns(): Map<string, "arrival" | "launch"> {
		const turns = new Map<string, "arrival" | "launch">();
		for (const [stationId, { movement, priority }] of this.host.laneRequests())
			if (priority) turns.set(stationId, movement);
		const { phase, stationId } = this.host.dock();
		if (stationId && phase === "arriving") turns.set(stationId, "arrival");
		if (stationId && phase === "launching") turns.set(stationId, "launch");
		return turns;
	}

	private recordPriorityTurns(atS: number): void {
		const turns = this.priorityTurns();
		for (const event of this.playerTimeline) {
			if (!event.priority || event.toS !== Number.POSITIVE_INFINITY) continue;
			if (turns.get(event.stationId) === event.movement)
				turns.delete(event.stationId);
			else event.toS = atS;
		}
		for (const [stationId, movement] of turns)
			this.playerTimeline.push({
				stationId,
				kind: "lane",
				fromS: atS,
				toS: Number.POSITIVE_INFINITY,
				participant: { kind: "player" },
				movement,
				committed: true,
				priority: true,
			});
	}

	private renewCarrierLanes(atS: number): void {
		for (const route of this.previousRoutes.values())
			if ((route.laneEndsAtS ?? atS) > atS)
				this.recordCarrierLane(route, atS + TRAFFIC_TICK_S);
	}

	private lanesClaimed(atS: number): TrafficArbitrationEvent[] {
		const toS = atS + TRAFFIC_TICK_S;
		const lanes = [
			...this.playerTimeline.map((event) =>
				event.priority ? { ...event, toS: Math.min(event.toS, toS) } : event,
			),
			...this.carrierTimeline,
		];
		for (const [stationId, request] of this.host.laneRequests())
			if (!request.priority)
				lanes.push({
					stationId,
					kind: "lane",
					fromS: request.readyAt,
					toS,
					participant: { kind: "player" },
					movement: request.movement,
				});
		return lanes;
	}

	private activeVisit(key: CarrierKey): Visit | undefined {
		const prior = this.previousRoutes.get(key);
		return prior?.phase === "parked-home" ? undefined : visitOf(prior);
	}

	private project(
		actor: TrafficActor,
		state: TickState,
		claim: Partial<SystemTrafficAuthorityInput>,
	): SystemTrafficProjection {
		return this.projector({
			haulerVoyages: state.voyages.get(actor.key),
			record: this.host.system().record,
			actor,
			gameTime: state.atS,
			playerTimeline: state.lanes,
			cruiseCache: this.cruiseCache,
			lanePointArrivalCache: this.lanePointArrivalCache,
			berthCache: this.berthCache,
			projectionSystem: state.system,
			queuedFor: queuedForOf(this.previousRoutes.get(actor.key)),
			...claim,
		});
	}

	private inTurnOrder(state: TickState): TrafficActor[] {
		return this.flying()
			.map((actor) => ({
				actor,
				turn: turnOf(
					actor,
					this.project(actor, state, {
						occupiedByStation: state.berths.withoutOwn(actor.key),
						recordBerthAssignments: false,
						activeVisit: this.activeVisit(actor.key),
					}),
				),
			}))
			.sort((a, b) => compareStationTurns(a.turn, b.turn))
			.map(({ actor }) => actor);
	}

	private takeTurn(actor: TrafficActor, state: TickState): void {
		const { atS, berths } = state;
		const prior = this.previousRoutes.get(actor.key);
		berths.releaseOwn(actor.key);
		let visit = this.activeVisit(actor.key);
		const project = () =>
			this.project(actor, state, {
				occupiedByStation: berths.occupied,
				berthCacheTouched: state.grantsTouched,
				activeVisit: visit,
			});
		let projection = project();
		const leaving = visitLeavingNow(prior, projection, atS);
		if (leaving) {
			visit = leaving;
			projection = project();
		}
		const promoted = visitPromotedNow(
			prior,
			projection,
			visit,
			actor.homeStationId,
			atS,
		);
		if (promoted) {
			visit = promoted;
			projection = project();
		}
		if (settledBerthMoved(prior, projection)) {
			this.regrantSettledBerth(actor.key, projection, prior.berthId, state);
			projection = project();
		}
		let berth = claimedBerth(projection, actor.homeStationId);
		if (berth && berths.isHeld(berth)) {
			this.revokeGrants(actor.key, berth.berthId);
			projection = project();
			berth = claimedBerth(projection, actor.homeStationId);
		}
		this.routes.push(projection);
		const lane = this.recordCarrierLane(projection, atS + TRAFFIC_TICK_S);
		if (lane && !state.lanes.includes(lane)) state.lanes.push(lane);
		if (berth) berths.hold(berth);
	}

	private regrantSettledBerth(
		key: CarrierKey,
		moved: SystemTrafficProjection,
		settledBerthId: string,
		{ grantsTouched }: TickState,
	): void {
		for (const grant of grantsTouched) {
			const [, grantee, , destination] = grant.split("|");
			if (
				grantee === key &&
				destination === moved.terminalStationId &&
				this.berthCache.get(grant) === moved.berthId
			)
				this.berthCache.set(grant, settledBerthId);
		}
	}

	private revokeGrants(key: CarrierKey, revokedBerthId: string): void {
		for (const [grant, berthId] of this.berthCache)
			if (berthId === revokedBerthId && grant.includes(`|${key}|`))
				this.berthCache.delete(grant);
	}

	private recordCarrierLane(
		projection: SystemTrafficProjection,
		toS: number,
	): TrafficArbitrationEvent | null {
		const { key, phase, terminalStationId, laneStartedAtS } = projection;
		if (
			!terminalStationId ||
			laneStartedAtS === null ||
			(phase !== "departing" && phase !== "arriving" && phase !== "yielding")
		)
			return null;
		const movement = phase === "departing" ? "launch" : "arrival";
		const existing = this.carrierTimeline.find(
			(event) =>
				event.stationId === terminalStationId &&
				event.participant.kind === "carrier" &&
				event.participant.key === key &&
				event.movement === movement &&
				event.fromS === laneStartedAtS,
		);
		if (existing) {
			existing.toS = Math.max(existing.toS, toS);
			return existing;
		}
		const event: TrafficArbitrationEvent = {
			stationId: terminalStationId,
			kind: "lane",
			fromS: laneStartedAtS,
			toS,
			participant: carrier(key),
			movement,
			committed: true,
		};
		this.carrierTimeline.push(event);
		return event;
	}
}
