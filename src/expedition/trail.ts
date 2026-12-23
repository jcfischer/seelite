import {
	type SystemRecord,
	distanceLy,
	generateGalaxy,
	startSystem,
} from "../galaxy";
import { planRoute } from "../galaxy-route";
import {
	type FittedModule,
	type Loadout,
	fittedCapacity,
	stockLoadout,
} from "../loadout";
import { CORRIDOR_LENGTH_LY, HOME_SYSTEMS, isCold } from "./corridor";

export const EXPEDITION_HULL = "courier";
export const RANGE_LY = 7;

const fit = (
	module: FittedModule["module"],
	size: FittedModule["size"],
	grade: FittedModule["grade"],
): FittedModule => ({ module, size, grade });

/** A Courier fitted for the trip: a second tank, a good scoop, the sweep and a pod. */
export function expeditionLoadout(): Loadout {
	const { i1: _, ...stock } = stockLoadout(EXPEDITION_HULL);
	return {
		...stock,
		i1: fit("fuel-tank", 2, "A"),
		flex: fit("fuel-scoop", 1, "A"),
		i3: fit("long-range-scanner", 1, "A"),
		i4: fit("escape-pod", 1, "A"),
	};
}

export const TANK_LY = fittedCapacity(
	EXPEDITION_HULL,
	expeditionLoadout(),
).fuelCapacityLy;

export const STOP_IDS = [
	"long-spoon",
	"lind-4",
	"tuesday",
	"dark-one",
	"dark-two",
	"second-opinion",
] as const;
export type StopId = (typeof STOP_IDS)[number];

export interface Trail {
	readonly start: SystemRecord;
	readonly path: readonly SystemRecord[];
	readonly stops: Readonly<Record<StopId, number>>;
}

/** Fuel margin a cold leg keeps over the shortest route between two caches. */
export const COLD_MARGIN_LY = 0.3;

const legLy = (path: readonly SystemRecord[], from: number, to: number) => {
	let ly = 0;
	for (let i = from; i < to; i++)
		ly += distanceLy(path[i].pos, path[i + 1].pos);
	return ly;
};

function stopsOn(path: readonly SystemRecord[]): number[] | null {
	const firstCold = path.findIndex(isCold);
	const lastCold = path.map(isCold).lastIndexOf(true);
	if (firstCold < 9 || lastCold >= path.length - 3) return null;
	const edge = firstCold - 1;
	const caches: number[] = [];
	let at = edge;
	while (legLy(path, at, lastCold + 1) > TANK_LY - COLD_MARGIN_LY) {
		let next = at;
		while (
			next < lastCold &&
			legLy(path, at, next + 1) <= TANK_LY - COLD_MARGIN_LY
		)
			next++;
		if (next === at) return null;
		caches.push(next);
		at = next;
	}
	if (caches.length !== 2) return null;
	return [3, 7, edge, ...caches, path.length - 1];
}

const plans = new Map<number, Trail>();

/** The one trail through the corridor: where each thing the survey left lies. */
export function planTrail(worldSeed: number): Trail {
	const known = plans.get(worldSeed);
	if (known) return known;
	const galaxy = generateGalaxy(worldSeed, 0);
	const start = startSystem(galaxy);
	const ends = galaxy.systems
		.filter((s) => s.index >= HOME_SYSTEMS && s.pos.x > CORRIDOR_LENGTH_LY - 9)
		.sort((a, b) => b.pos.x - a.pos.x);
	for (const end of ends) {
		const route = planRoute(galaxy.systems, start, end, RANGE_LY);
		if (!route || route.jumps < 19 || route.jumps > 22) continue;
		const path = [start, ...route.hops.map((hop) => hop.system)];
		if (path.slice(3).some((s) => s.index < HOME_SYSTEMS)) continue;
		const at = stopsOn(path);
		if (!at) continue;
		const stops = Object.fromEntries(
			STOP_IDS.map((id, i) => [id, path[at[i]].index]),
		) as Record<StopId, number>;
		const trail = { start, path, stops };
		plans.set(worldSeed, trail);
		return trail;
	}
	throw new Error(`expedition: seed ${worldSeed} has no trail`);
}
