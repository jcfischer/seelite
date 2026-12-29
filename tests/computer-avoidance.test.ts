import { describe, expect, test } from "bun:test";
import type { HullId } from "../src/hull";
import { stagedHull } from "../src/staged-hulls";
import {
	SPIN_RPM_RANGE,
	STATION_GEOMETRY,
	STATION_TYPES,
	type StationType,
	formsInPlay,
} from "../src/station";
import { projectActivity } from "../src/station-activity";
import { admittedHulls } from "../src/station-interior";
import { stationSilhouetteKm, type ShipyardForm } from "../src/station-mesh";
import { type StationProxy, proxyListDistanceKm } from "../src/station-proxy";
import { type Vec3, scale, v3 } from "../src/vec3";
import {
	FASTEST_ORBIT_SWING_RAD_PER_S,
	FIXTURE_AXIS,
	FIXTURE_REFERENCE,
	flightStation,
	flyTheComputer,
} from "./helpers/fly-the-computer";

const megaship = (form: ShipyardForm) => {
	const berth = projectActivity({
		type: "shipyard",
		seed: 0,
		time: 0,
		distanceKm: 1,
		silhouetteKm: stationSilhouetteKm("shipyard", form),
		traffic: [],
		authoredYard: form,
	}).find(({ kind }) => kind === "yard");
	if (!berth?.crown) throw new Error(`no megaship berthed at ${form}`);
	return stagedHull("yard", {
		pos: berth.pos,
		bow: berth.direction,
		crown: berth.crown,
	});
};

const PORTS = STATION_TYPES.flatMap((type) =>
	formsInPlay(type).map((form) => {
		const plan = { formId: form, berthSeed: 1, assemblySeed: 0 };
		return {
			name: `${type}/${form}`,
			type,
			plan,
			proxy: flightStation({ type, stationPlan: plan }).proxy,
			staged: type === "shipyard" ? megaship(form as ShipyardForm) : undefined,
		};
	}),
);
type Port = (typeof PORTS)[number];

const NEAR_KM = [0.9, 1.4, 2.5, 5, 12];
const STARTS = 48;
const spiral = (i: number): Vec3 => {
	const z = 1 - (2 * i + 1) / STARTS;
	const r = Math.sqrt(1 - z * z);
	const turn = i * 2.399963;
	return scale(
		v3(r * Math.cos(turn), r * Math.sin(turn), z),
		NEAR_KM[i % NEAR_KM.length],
	);
};

const clearanceKm = (proxy: StationProxy, { x, y, z }: Vec3) =>
	Math.min(
		proxyListDistanceKm(proxy.spinning, x, y, z),
		proxyListDistanceKm(proxy.static, x, y, z),
	);
const OPEN_KM = 0.05;

const spinOf = (type: StationType, i: number) =>
	STATION_GEOMETRY[type].spins
		? [SPIN_RPM_RANGE.minRpm, SPIN_RPM_RANGE.maxRpm][i % 2]
		: 0;

const fly = ({ type, plan, staged }: Port, hull: HullId, i: number) =>
	flyTheComputer({
		type,
		hull,
		staged,
		stationPlan: plan,
		axis: FIXTURE_AXIS,
		reference: FIXTURE_REFERENCE,
		spinRpm: spinOf(type, i),
		axisSwingRadPerS: FASTEST_ORBIT_SWING_RAD_PER_S,
		from: spiral(i),
	});

describe("the docking computer flies round the station (node #1753)", () => {
	test.each(PORTS)("$name: every start in open space docks", (port) => {
		const hulls = admittedHulls(port.type);
		const failed = Array.from({ length: STARTS }, (_, i) => i)
			.filter((i) => clearanceKm(port.proxy, spiral(i)) > OPEN_KM)
			.flatMap((i) => {
				const hull = hulls[i % hulls.length];
				const run = fly(port, hull, i);
				return run.docked && run.ghostSteps === 0
					? []
					: [
							{
								i,
								hull,
								refused: run.refused,
								impacts: run.impacts.length,
								after: run.gameTime,
							},
						];
			});
		expect(failed).toEqual([]);
	});
});
