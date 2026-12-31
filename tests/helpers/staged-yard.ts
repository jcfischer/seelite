import { Group } from "three";
import { installShippedInterceptorHull } from "../../scripts/lib/shipped-interceptor-hull";
import { installShippedSevenShip } from "../../scripts/lib/shipped-seven-ships";
import type { Primitive } from "../../src/collision";
import {
	apertureFrame,
	corridorHalfWidthKm,
	slotBasis,
} from "../../src/docking";
import type { HullId } from "../../src/hull";
import {
	advanceWorldClock,
	type Angular,
	bodyVelocity,
	flightPerformance,
	makeWorld,
	markShipPlaced,
	speedDemand,
	stationApertureFrame,
	stepWorld,
} from "../../src/sim";
import {
	STATION_GEOMETRY,
	type StationFormId,
	type StationType,
} from "../../src/station";
import {
	type ActivityKind,
	projectActivity,
	StationActivity,
} from "../../src/station-activity";
import { type ShipyardForm, stationSilhouetteKm } from "../../src/station-mesh";
import { type ProxyBox, proxyListDistanceKm } from "../../src/station-proxy";
import { turnOnOrbit } from "../../src/system";
import { add, cross, dot, scale, sub, type Vec3, v3 } from "../../src/vec3";
import { liveGame } from "../lib/game-methods";
import { hullSolid } from "./hull-solid";

export const STEP_S = 1 / 30;

const STAGED_KIND = {
	shipyard: "yard",
	trade: "carrier",
} as const satisfies Partial<Record<StationType, ActivityKind>>;
export type StagingType = keyof typeof STAGED_KIND;

export const stagesOne = (type: StationType): type is StagingType =>
	type in STAGED_KIND;

/** The capital ship a port of this form stages at one moment, or undefined while it is away. */
export const stagedShip = (
	type: StagingType,
	form: StationFormId,
	when: { seed: number; time: number; parent?: Vec3 } = { seed: 0, time: 0 },
) =>
	projectActivity({
		...when,
		type,
		distanceKm: 1,
		silhouetteKm: stationSilhouetteKm(type, form),
		traffic: [],
		authoredYard: type === "shipyard" ? (form as ShipyardForm) : undefined,
	}).find(({ kind }) => kind === STAGED_KIND[type]);

/** That ship, where the port must have one. */
export function requireStagedShip(type: StagingType, form: StationFormId) {
	const ship = stagedShip(type, form);
	if (!ship) throw new Error(`nothing staged at ${type}/${form}`);
	return ship;
}

/** Where that ship stands, in the station's static frame. */
export function berthOf(type: StagingType, form: StationFormId): Vec3 {
	const ship = requireStagedShip(type, form);
	return v3(ship.pos.x, ship.pos.y, ship.pos.z);
}

type Box = Extract<Primitive, { kind: "box" }>;

/** Staged solids as the station proxy writes its own, so one distance law reads both. */
export const proxyBoxes = (primitives: readonly Primitive[]): ProxyBox[] =>
	primitives
		.filter((p): p is Box => p.kind === "box")
		.map(({ centre, half, axes }) => ({
			kind: "box",
			cx: centre.x,
			cy: centre.y,
			cz: centre.z,
			hx: half[0],
			hy: half[1],
			hz: half[2],
			axes,
		}));

/** How near these solids come to the corridor, and to the lines from the innermost and outermost Traffic holds. */
export function laneClearanceKm(type: StationType, boxes: readonly ProxyBox[]) {
	const { aperturePlaneKm: plane } = STATION_GEOMETRY[type];
	const frame = apertureFrame(type, v3(0, 0, 1), 0, v3(1, 0, 0));
	const holdLine = (holdKm: number) => (z: number) =>
		(holdKm * (z - plane)) / (5 - plane);
	return {
		corridor: ringClearanceKm(boxes, (z) => corridorHalfWidthKm(frame, z), {
			from: plane,
			to: 2,
		}),
		innerHold: ringClearanceKm(boxes, holdLine(1.5), { from: plane, to: 5 }),
		outerHold: ringClearanceKm(boxes, holdLine(3), { from: plane, to: 5 }),
	};
}

/** The least distance from these solids to a surface of revolution about the docking axis. */
export function ringClearanceKm(
	boxes: readonly ProxyBox[],
	radiusAt: (z: number) => number,
	{ from, to }: { from: number; to: number },
) {
	let least = Number.POSITIVE_INFINITY;
	for (let z = from; z <= to; z += 0.02)
		for (let turn = 0; turn < 32; turn++) {
			const angle = (turn * Math.PI) / 16;
			const r = radiusAt(z);
			const [x, y] = [r * Math.cos(angle), r * Math.sin(angle)];
			least = Math.min(least, proxyListDistanceKm(boxes, x, y, z));
		}
	return least;
}

const STAY_S = 60;

function portWorld(type: StationType, formId: StationFormId) {
	const wanted = type === "outpost" ? "refinery" : type;
	for (let seed = 1; ; seed++) {
		const world = makeWorld(seed);
		const station = world.system.contents.stations.find(
			(s) => s.type === wanted && world.system.byId.has(s.id),
		);
		if (!station) continue;
		station.type = type;
		station.formId = formId;
		return { world, station };
	}
}

/** A real port with its staged craft, driven by the shipped Game wiring and with no renderer. */
export async function stagedPort(
	type: StationType,
	formId: StationFormId,
	authored = true,
) {
	if (authored) {
		await installShippedSevenShip("dreadnought");
		await installShippedSevenShip("carrier");
		await installShippedInterceptorHull();
	}
	const { world, station } = portWorld(type, formId);
	const { id } = station;
	const contacts = new Map<string, unknown>();
	const game = await liveGame(["updateStationActivity", "additionalSolids"], {
		world,
		flownHull: "courier",
		trafficContacts: contacts,
		trafficEngagements: new Map(),
		raiderListed: false,
		commerceWorld: {
			galaxies: { [world.system.record.galaxy]: { deficits: {} } },
		},
		settings: { value: { quality: "high" } },
		stationActivity: new StationActivity(),
		wrecksInScene: () => [],
		beltClusters: [],
	});
	const root = new Group();
	const body = () => world.system.byId.get(id)!;
	const basis = () => {
		const frame = stationApertureFrame(world.system, id, world.gameTime);
		const { across, up } = slotBasis({ ...frame, phaseRad: 0 });
		return { across, up, axis: frame.axis };
	};
	const turn = (v: Vec3) => {
		const { across, up, axis } = basis();
		return add(add(scale(across, v.x), scale(up, v.y)), scale(axis, v.z));
	};
	const local = (v: Vec3): Vec3 => {
		const { across, up, axis } = basis();
		return { x: dot(v, across), y: dot(v, up), z: dot(v, axis) };
	};
	const draw = () => {
		const { across, up, axis } = basis();
		game.updateStationActivity(
			{
				body: body(),
				station: {
					root,
					type,
					silhouetteKm: stationSilhouetteKm(type, formId),
					authoredYard: type === "shipyard" ? formId : undefined,
				},
				zero: { across, up },
				axis,
				distanceKm: 1,
				scale: 1,
			},
			world.ship.pos,
		);
	};
	const present = (time: number) =>
		!stagesOne(type) ||
		stagedShip(type, formId, {
			seed: station.assemblySeed,
			time,
			parent: v3(0, 0, -1),
		}) !== undefined;
	const awaitStaged = () => {
		while (!present(world.gameTime) || !present(world.gameTime + STAY_S))
			advanceWorldClock(world, STAY_S);
	};
	const place = (at: Vec3, velocity: Vec3) => {
		awaitStaged();
		world.ship.pos = add(body().pos, turn(at));
		const carried = cross(turnOnOrbit(station.orbit), turn(at));
		world.ship.vel = add(
			bodyVelocity(world.system, id, world.gameTime),
			add(carried, turn(velocity)),
		);
		markShipPlaced(world);
	};
	const at = () => local(sub(world.ship.pos, body().pos));
	return { game, world, id, root, contacts, draw, place, turn, at };
}

export type StagedPort = Awaited<ReturnType<typeof stagedPort>>;

/** Fly from a point in the station's frame and report what the ship met: coasting to the first contact, or under power for the whole time when `press` steers. */
export function coast(
	port: StagedPort,
	from: Vec3,
	velocity: Vec3,
	seconds: number,
	{
		hull = "courier",
		solid = true,
		placed = true,
		press,
	}: {
		hull?: HullId;
		solid?: boolean;
		placed?: boolean;
		press?: (seconds: number) => Angular;
	} = {},
) {
	const { world, id, game } = port;
	port.place(from, velocity);
	if (!placed) world.rockPlacement.placed = false;
	const nose = port.turn(scale(velocity, 1 / Math.hypot(...xyz(velocity))));
	const side = port.turn(perpendicular(velocity));
	let attitude = {
		nose,
		up: side,
		rates: { pitch: 0, yaw: 0, roll: 0 },
	};
	const impacts: ReturnType<typeof stepWorld>["impacts"] = [];
	let ghosts = 0;
	const track: Vec3[] = [port.at()];
	for (let t = 0; t < seconds && (press || impacts.length === 0); t += STEP_S) {
		if (solid) port.draw();
		const start = world.gameTime;
		const step = stepWorld(
			world,
			attitude,
			{
				stick: press?.(t) ?? { pitch: 0, yaw: 0, roll: 0 },
				turnAssist: true,
				translation: {
					demand: speedDemand(press ? 0.05 : 0),
					assist: press !== undefined,
					frame: {
						start: bodyVelocity(world.system, id, start),
						end: bodyVelocity(world.system, id, start + STEP_S),
					},
				},
			},
			STEP_S,
			flightPerformance(hull),
			hullSolid(hull),
			[],
			[],
			solid ? game.additionalSolids(STEP_S) : [],
		);
		attitude = { nose: step.nose, up: step.up, rates: step.rates };
		impacts.push(...step.impacts);
		ghosts += step.ghosts.length;
		track.push(port.at());
	}
	return { impacts, ghosts, track, end: port.at() };
}

const xyz = ({ x, y, z }: Vec3) => [x, y, z] as const;

function perpendicular(v: Vec3): Vec3 {
	const flat = Math.hypot(v.x, v.y);
	return flat > 1e-9
		? { x: -v.y / flat, y: v.x / flat, z: 0 }
		: { x: 0, y: 1, z: 0 };
}

export const CLOSING_KMS = 0.12;
export const RUN_IN_KM = 0.3;
export const APPROACHES: readonly Vec3[] = [
	v3(1, 0, 0),
	v3(-1, 0, 0),
	v3(0, 1, 0),
	v3(0, -1, 0),
	v3(0, 0, 1),
	v3(0, 0, -1),
];

export const flyAt = (
	port: StagedPort,
	target: Vec3,
	from: Vec3,
	solid = true,
) =>
	coast(
		port,
		add(target, scale(from, RUN_IN_KM)),
		scale(from, -CLOSING_KMS),
		RUN_IN_KM / CLOSING_KMS,
		{ solid },
	);
