import {
	type ArrivalLaw,
	arrivalAttitude,
	arrivalProgress,
	arrivalRel,
	berthCentre,
	LAUNCH_EXIT_KMS,
	parkedAttitude,
	recomposeOffset,
} from "../../src/arrival";
import {
	hullBox,
	pairSeparation,
	type Pose,
	shipPose,
} from "../../src/collision";
import { berthOf } from "../../src/dock-session";
import type { ApertureFrame } from "../../src/docking";
import { HULL_SPECS, type HullId } from "../../src/hull";
import type { SystemTrafficProjection } from "../../src/station-route";
import { chooseBerth } from "../../src/station-interior";
import { type Vec3, add, length, scale, sub } from "../../src/vec3";
import { approachWorld } from "./granted-approach";

const NEAR_KM = 8;

const box = (hull: HullId) =>
	hullBox(HULL_SPECS[hull].env, HULL_SPECS[hull].envCentre);

/** A parked pilot over live Traffic, who launches and then touches nothing: the ship flies on along the axis at its release speed. */
export function launchWorld(input: {
	seed: number;
	systemIndex: number;
	stationId: string;
	atS: number;
	hull: HullId;
	cold?: true;
}) {
	const world = approachWorld(input);
	const { visit, traffic, now, station, flownOut } = world;
	const park = () => {
		const berth = chooseBerth(
			station.interior,
			HULL_SPECS[input.hull].env,
			traffic.heldBerths.get(station.id) ?? new Set(),
			now(),
		);
		if (!berth) throw new Error(`no free berth at ${station.id}`);
		visit.clearLane();
		visit.dock = {
			phase: "docked",
			stationId: station.id,
			berthId: berth.id,
			law: null,
		};
		visit.dockingStates.set(station.id, {
			...visit.stateOf(station.id),
			berthId: berth.id,
		});
	};
	const onRoute = (law: ArrivalLaw, u: number, frame: ApertureFrame): Pose => {
		const { nose, up } = arrivalAttitude(law, u, frame.phaseRad);
		return shipPose(arrivalRel(law, u, frame.phaseRad), nose, up);
	};
	let released: { law: ArrivalLaw; pose: Pose; axis: Vec3 } | null = null;
	const pose = (frame: ApertureFrame): Pose => {
		const { phase, law, berthId } = visit.dock;
		if (phase === "docked") {
			const berth = berthOf(station.interior, berthId as string);
			const { nose, up } = parkedAttitude(
				{ frame, berthNormal: berth.normal, berthNose: berth.parkedNose },
				frame.phaseRad,
			);
			return shipPose(
				recomposeOffset(frame, berthCentre(berth), frame.phaseRad),
				nose,
				up,
			);
		}
		if (law) return onRoute(law, arrivalProgress(law, now()), frame);
		const out = flownOut();
		if (!out) throw new Error("the pilot is flying and never launched");
		if (released?.law !== out)
			released = {
				law: out,
				pose: onRoute(out, 1, frame),
				axis: frame.axis,
			};
		const flownS = now() - out.startedAtS - out.durationS;
		return {
			...released.pose,
			origin: add(
				released.pose.origin,
				scale(released.axis, LAUNCH_EXIT_KMS * flownS),
			),
		};
	};
	const nearest = () => {
		const { frame, pos } = station.at();
		const own = pose(frame);
		let gapKm = Number.POSITIVE_INFINITY;
		let ship: SystemTrafficProjection | null = null;
		for (const route of traffic.routes) {
			const rel = sub(route.pos, pos);
			if (route.present === false || !route.nose || !route.up) continue;
			if (length(rel) > NEAR_KM) continue;
			const actor = traffic.actorByKey(route.key);
			if (!actor) throw new Error(`no actor ${route.key}`);
			const found = pairSeparation(
				box(input.hull),
				own,
				box(actor.hullId),
				shipPose(rel, route.nose, route.up),
			);
			const gap = found.overlap ? 0 : found.distanceKm;
			if (gap < gapKm) {
				gapKm = gap;
				ship = route;
			}
		}
		return { gapKm, ship, rangeKm: length(own.origin) };
	};
	return { ...world, park, nearest };
}
