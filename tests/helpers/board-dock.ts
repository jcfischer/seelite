import { arcAction } from "../../src/arc-journal";
import { openArc } from "../../src/arcs";
import { type CarrierKey, carrierKey } from "../../src/carrier-key";
import { recordTrade } from "../../src/deficits";
import { derelictSlots } from "../../src/derelict-slots";
import { generateGalaxy } from "../../src/galaxy";
import { canPostJobs } from "../../src/jobs";
import { bountyTargetOf, relayDestruction } from "../../src/pirate-relay";
import { relayPlan, relaySlot } from "../../src/relay-slot";
import {
	emptyRequests,
	type RequestsState,
	settledAt,
} from "../../src/requests";
import { salvageTargetsOf } from "../../src/salvage-jobs";
import { makeSystem, type System } from "../../src/sim";
import { generateContents, type Station } from "../../src/system";
import {
	applyTransition,
	materializeDerelict,
	newWorld,
	type WorldState,
} from "../../src/world-state";

export const BOARD_SEED = 0x5ee11e;
export const DOCKED_AT_S = 200;
export const HOLD_T = 20;
export const RANGE_LY = 7;

const galaxy = generateGalaxy(BOARD_SEED, 0);

export interface BoardDock {
	galaxy: typeof galaxy;
	system: System;
	station: Station;
	commerceWorld: WorldState;
	requests: RequestsState;
}

const dockIn = (systemIndex: number, stationKey?: CarrierKey): BoardDock => {
	const system = makeSystem(galaxy.systems[systemIndex], DOCKED_AT_S);
	return {
		galaxy,
		system,
		station: system.contents.stations.find((s) =>
			stationKey
				? carrierKey(systemIndex, s.localCarrierId) === stationKey
				: canPostJobs(s),
		)!,
		commerceWorld: newWorld(BOARD_SEED),
		requests: emptyRequests(),
	};
};

export const stationKeyAt = (dock: BoardDock): CarrierKey =>
	carrierKey(dock.system.record.index, dock.station.localCarrierId);

export const withDeficits = (
	world: WorldState,
	deficits: WorldState["galaxies"][number]["deficits"],
): WorldState => ({
	...world,
	galaxies: world.galaxies.map((env, i) => (i ? env : { ...env, deficits })),
});

export const tradeAt = (
	dock: BoardDock,
	goodName: string,
	units: number,
	gameTimeS = DOCKED_AT_S,
): WorldState =>
	withDeficits(
		dock.commerceWorld,
		recordTrade(dock.commerceWorld.galaxies[0].deficits, stationKeyAt(dock), {
			goodName,
			units,
			gameTimeMin: gameTimeS / 60,
			holdT: HOLD_T,
		}),
	);

export const relayLiveAt = (dock: BoardDock, gameTimeS: number): boolean =>
	relayPlan(dock.system.contents, dock.system.record.seed) !== null &&
	bountyTargetOf(
		dock.system.record,
		dock.system.contents,
		dock.commerceWorld.galaxies[0],
		gameTimeS,
	) !== null;

/** A dock whose Board posts a Bounty, in a system with a derelict slot. */
export const relayDock = (): BoardDock => {
	for (const record of galaxy.systems) {
		if (derelictSlots(record.index, record.government).length === 0) continue;
		const dock = dockIn(record.index);
		if (dock.station && relayLiveAt(dock, DOCKED_AT_S)) return dock;
	}
	throw new Error("no lawful station watches an active relay");
};

export const relayKilledAt = (dock: BoardDock, atS: number): WorldState => {
	const { record, contents } = dock.system;
	return applyTransition(
		dock.commerceWorld,
		0,
		relaySlot(record.index).key,
		relayDestruction(
			record.index,
			atS,
			relayPlan(contents, record.seed)!.watchedStationId,
		),
	);
};

/** The world after this station lost a ship carrying a lot worth recovering. */
export const shipLostAt = (dock: BoardDock, lostAt: number): WorldState => {
	const { record } = dock.system;
	for (const { key } of derelictSlots(record.index, record.government)) {
		for (let instanceOrdinal = 0; instanceOrdinal < 40; instanceOrdinal++) {
			const world = structuredClone(
				materializeDerelict(dock.commerceWorld, 0, key, lostAt),
			);
			world.galaxies[0].derelicts[key] = {
				instanceOrdinal,
				lostAt,
				containers: [{ kind: "good", id: "Food", tonnes: 4, left: 4 }],
			};
			if (
				salvageTargetsOf(world, dock.system, lostAt).some(
					(t) => t.slotKey === key && t.homeStationKey === stationKeyAt(dock),
				)
			)
				return world;
		}
	}
	throw new Error("no wreck calls this station home");
};

export const PURSUIT = "job-opening";

/**
 * A dock where a pursuit's lead binds a supply order for Food. After the pilot
 * fills the shortage, a fresh bind finds another job at the station opened from
 * system 11 and nothing at the one opened from system 19.
 */
export const pursuitDock = (openedIn: 11 | 19): BoardDock => {
	const opening = dockIn(openedIn);
	const commerceWorld = withDeficits(
		opening.commerceWorld,
		recordTrade({}, stationKeyAt(opening), {
			goodName: "Food",
			units: 12,
			gameTimeMin: 0,
			holdT: HOLD_T,
		}),
	);
	const opened = openArc(
		{
			galaxyIndex: 0,
			systems: galaxy.systems,
			contentsOf: generateContents,
			deficits: commerceWorld.galaxies[0].deficits,
			gameTimeMin: DOCKED_AT_S / 60,
			maxJump: RANGE_LY,
			holdT: HOLD_T,
			bountyTargetOf: (r) =>
				bountyTargetOf(
					r,
					generateContents(r),
					commerceWorld.galaxies[0],
					DOCKED_AT_S,
				),
			settledAt: (key) =>
				settledAt(emptyRequests(), { galaxyIndex: 0, carrierKey: key }),
		},
		opening.system.record,
		opening.station,
	);
	if (!opened.ok) throw new Error(opened.reason);
	const { arc, first } = opened;
	const reported = {
		...emptyRequests(),
		byId: {
			[PURSUIT]: {
				offerId: PURSUIT,
				terms: { ...first, id: PURSUIT },
				acceptedAt: 50,
				lastAcceptedAt: 50,
				acceptanceOrdinal: 1,
				evidence: [],
				stageId: "report",
				status: "completed",
				settledAt: 90,
				outcomeReason: null,
			},
		},
	} as unknown as RequestsState;
	const journal = arcAction(reported, {
		kind: "open",
		id: PURSUIT,
		question: arc.question,
		answerPayoutCr: arc.answerPayoutCr,
		questionKind: arc.kind,
		current: {
			kind: "lead",
			requester: first.requester,
			requesterName: first.requesterName,
			source: opening.station.name,
			observedAt: 100,
		},
	});
	if (!journal.ok) throw new Error(journal.message);
	const { carrierKey: at } = first.requester;
	return {
		...dockIn(Number(at.split(":")[0]), at),
		commerceWorld,
		requests: journal.state,
	};
};
