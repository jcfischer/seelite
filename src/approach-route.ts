import type { Primitive } from "./collision";
import { type ApertureFrame, COMPUTER_STANDOFF_KM, type Leg } from "./docking";
import { type StationProxy, proxyPoses, proxySolids } from "./station-proxy";
import { type Vec3, add, dot, length, scale, sub, v3 } from "./vec3";

/**
 * What the computer steers clear of at one station: its proxy, and the ships
 * staged there that are solid now, in the station's static frame. The rest is
 * how they move and what bounds an aperture crossing: the spin, the docking
 * axis's turn as the station orbits (a world angular velocity, rad/s), and the
 * core's radius.
 */
export interface StationObstacles {
	proxy: StationProxy;
	staged: readonly Primitive[];
	spinRpm: number;
	swing: Vec3;
	coreRadiusKm: number;
}

/** A cylinder about the docking axis, kilometres. */
export interface Drum {
	radiusKm: number;
	bottomKm: number;
	topKm: number;
}

const EMPTY: Drum = {
	radiusKm: 0,
	bottomKm: Number.POSITIVE_INFINITY,
	topKm: Number.NEGATIVE_INFINITY,
};

const join = (a: Drum, b: Drum): Drum => ({
	radiusKm: Math.max(a.radiusKm, b.radiusKm),
	bottomKm: Math.min(a.bottomKm, b.bottomKm),
	topKm: Math.max(a.topKm, b.topKm),
});

const grown = (d: Drum, byKm: number): Drum => ({
	radiusKm: d.radiusKm + byKm,
	bottomKm: d.bottomKm - byKm,
	topKm: d.topKm + byKm,
});

const SIDES = [-1, 1];

function eachExtreme(
	p: Primitive,
	visit: (x: number, y: number, z: number, reachKm: number) => void,
): void {
	if (p.kind === "sphere") {
		visit(p.centre.x, p.centre.y, p.centre.z, p.radiusKm);
		return;
	}
	if (p.kind === "capsule") {
		for (const { x, y, z } of [p.a, p.b]) visit(x, y, z, p.radiusKm);
		return;
	}
	const { centre } = p;
	const [x, y, z] = p.axes.map((axis, i) => scale(axis, p.half[i]));
	for (const i of SIDES)
		for (const j of SIDES)
			for (const k of SIDES)
				visit(
					// Stryker disable next-line ArithmeticOperator: every sign of each half axis is visited, in whatever order
					centre.x + x.x * i + (y.x * j + z.x * k),
					// Stryker disable next-line ArithmeticOperator: every sign of each half axis is visited, in whatever order
					centre.y + x.y * i + (y.y * j + z.y * k),
					// Stryker disable next-line ArithmeticOperator: every sign of each half axis is visited, in whatever order
					centre.z + x.z * i + (y.z * j + z.z * k),
					0,
				);
}

const drums = new WeakMap<object, Drum>();
const once = (key: object, build: () => Drum): Drum => {
	let drum = drums.get(key);
	if (!drum) {
		drum = build();
		drums.set(key, drum);
	}
	return drum;
};

const drumOfList = (primitives: readonly Primitive[]): Drum =>
	once(primitives, () => {
		const drum = { ...EMPTY };
		for (const p of primitives)
			eachExtreme(p, (x, y, z, reachKm) => {
				drum.radiusKm = Math.max(drum.radiusKm, Math.hypot(x, y) + reachKm);
				drum.bottomKm = Math.min(drum.bottomKm, z - reachKm);
				drum.topKm = Math.max(drum.topKm, z + reachKm);
			});
		return drum;
	});

const drumOfWheel = (
	wheel: NonNullable<StationProxy["wheels"]>[number],
): Drum => {
	let rimKm = 0;
	let sideKm = 0;
	for (const p of wheel.solids)
		eachExtreme(p, (x, y, z, reachKm) => {
			rimKm = Math.max(rimKm, Math.hypot(y, z) + reachKm);
			sideKm = Math.max(sideKm, Math.abs(wheel.x + x) + reachKm);
		});
	return {
		radiusKm: Math.hypot(sideKm, rimKm),
		bottomKm: wheel.z - rimKm,
		topKm: wheel.z + rimKm,
	};
};

const drumOfProxy = (proxy: StationProxy): Drum =>
	once(proxy, () => {
		const { spinning, static: still } = proxySolids(proxy);
		return [
			drumOfList(spinning),
			drumOfList(still),
			...(proxy.wheels ?? []).map(drumOfWheel),
		].reduce(join, EMPTY);
	});

/**
 * The drum round everything solid at a station, through any turn of the
 * spinning member and the wheels. It has no spin and no angle to it, so a way
 * round it holds while the station turns.
 */
export const stationDrum = ({ proxy, staged }: StationObstacles): Drum =>
	join(drumOfProxy(proxy), drumOfList(staged));

/** How far past the hull's own reach the ship's centre keeps from the drum, km. */
export const DRUM_CLEARANCE_KM = 0.03;
/** How much wider than that it aims when it rounds the drum's rim, km. */
export const RIM_ROOM_KM = 0.25;

/** Whether a point is in the drum. */
export const within = (d: Drum, { x, y, z }: Vec3): boolean =>
	Math.hypot(x, y) < d.radiusKm && z > d.bottomKm && z < d.topKm;

/** Whether the straight way from `a` to `b` stays out of the drum. */
export function clears(d: Drum, a: Vec3, b: Vec3): boolean {
	const run = sub(b, a);
	let enter = 0;
	let leave = 1;
	if (run.z === 0) {
		if (a.z <= d.bottomKm || a.z >= d.topKm) return true;
	} else {
		const at = [(d.bottomKm - a.z) / run.z, (d.topKm - a.z) / run.z];
		enter = Math.max(enter, Math.min(...at));
		leave = Math.min(leave, Math.max(...at));
	}
	const outside = a.x * a.x + a.y * a.y - d.radiusKm * d.radiusKm;
	const square = run.x * run.x + run.y * run.y;
	if (square === 0) return outside >= 0 || enter >= leave;
	const half = a.x * run.x + a.y * run.y;
	const root = half * half - square * outside;
	// Stryker disable next-line EqualityOperator: a line that only touches the side enters and leaves at one point, which is clear either way
	if (root <= 0) return true;
	enter = Math.max(enter, (-half - Math.sqrt(root)) / square);
	leave = Math.min(leave, (-half + Math.sqrt(root)) / square);
	return enter >= leave;
}

function wayRound(keepOut: Drum, from: Vec3, entry: Vec3): Vec3[] {
	const roomy = grown(keepOut, RIM_ROOM_KM / 2);
	const d = within(roomy, from) ? keepOut : roomy;
	if (clears(d, from, entry)) return [entry];
	const wide = grown(keepOut, RIM_ROOM_KM);
	const r = Math.hypot(from.x, from.y);
	const out = r > 0 ? scale(v3(from.x, from.y), 1 / r) : v3(1);
	const rim = (z: number) => add(scale(out, wide.radiusKm), v3(0, 0, z));
	const top = rim(wide.topKm);
	return clears(d, from, top) ? [top, entry] : [rim(wide.bottomKm), top, entry];
}

const lengthOf = (from: Vec3, way: readonly Vec3[]): number =>
	way.reduce((sum, to, i) => sum + length(sub(to, i ? way[i - 1] : from)), 0);

function staticFrame(frame: ApertureFrame) {
	const { x, y, z } = proxyPoses(frame, v3()).static;
	return {
		world: (p: Vec3): Vec3 =>
			add(add(scale(x, p.x), scale(y, p.y)), scale(z, p.z)),
		local: (p: Vec3): Vec3 => v3(dot(p, x), dot(p, y), dot(p, z)),
	};
}

const EXITS = 48;
const GOLDEN_ANGLE_RAD = 2.399963;
const EXIT_DIRECTIONS: readonly Vec3[] = Array.from(
	{ length: EXITS },
	(_, i) => {
		const z = 1 - (2 * i + 1) / EXITS;
		const r = Math.sqrt(1 - z * z);
		const turn = i * GOLDEN_ANGLE_RAD;
		return v3(r * Math.cos(turn), r * Math.sin(turn), z);
	},
);
/** How long past its rehearsal an exit is flown before it is given up, s. */
export const EXIT_SLACK_S = 2;
const EXIT_NOSE_COS = Math.cos((2 * Math.PI) / 180);
/** How far ahead on the line of an exit the ship aims, km. */
export const EXIT_LOOK_KM = 0.3;

/** The room an exit is looked for with on every side of the hull, km, the most
 *  first: a flight never lands on its rehearsal exactly, and what turns with
 *  the station moves on meanwhile. The bare hull is the last resort. */
export const EXIT_ROOMS_KM = [0.025, 0.01, 0];

/**
 * How many seconds of flight are rehearsed for each second flown, before the
 * search goes on in the next tick. Flight and not wall clock, so at one frame
 * rate a search finds the same exit however fast the machine is.
 */
export const SEARCH_RATE = 60;
/** What a rehearsal costs of that budget however soon it ends, s. */
export const REHEARSAL_START_S = 0.1;

interface Exit {
	curve?: boolean;
	from: Vec3;
	to: Vec3;
	bare: boolean;
}

function exitLeg(exit: Exit, frame: ApertureFrame, rel: Vec3, nose: Vec3): Leg {
	const { world, local } = staticFrame(frame);
	const here = local(rel);
	const leftKm = length(sub(exit.to, here));
	if (exit.curve) return { aim: world(exit.to), pathKm: leftKm };
	const line = sub(exit.to, exit.from);
	const km = length(line);
	const alongKm = dot(sub(here, exit.from), line) / km;
	const aheadKm = Math.min(km, Math.max(0, alongKm) + EXIT_LOOK_KM);
	const aim = world(add(exit.from, scale(line, aheadKm / km)));
	const way = sub(aim, rel);
	// Stryker disable next-line EqualityOperator: a nose at exactly the angle is one direction among all
	const settled = dot(nose, way) >= EXIT_NOSE_COS * length(way);
	return { aim, pathKm: settled ? leftKm : 0 };
}

function exitsFrom(here: Vec3, keepOut: Drum, entry: Vec3): Exit[] {
	const pastKm = 2 * (keepOut.radiusKm + keepOut.topKm - keepOut.bottomKm);
	const ways = EXIT_DIRECTIONS.map((d) => {
		let near = 0;
		let far = pastKm;
		// Stryker disable next-line EqualityOperator: one more halving moves the edge by less than a hull's skin
		for (let i = 0; i < 20; i++) {
			const mid = (near + far) / 2;
			if (within(keepOut, add(here, scale(d, mid)))) near = mid;
			else far = mid;
		}
		const edge = add(here, scale(d, far));
		return {
			to: add(here, scale(d, pastKm)),
			km: far + lengthOf(edge, wayRound(keepOut, edge, entry)),
		};
	});
	ways.sort((a, b) => a.km - b.km);
	return [
		{ curve: true, from: here, to: entry, bare: true },
		{ from: here, to: entry, bare: false },
		...ways.map(({ to }): Exit => ({ from: here, to, bare: false })),
	];
}

/** How a rehearsal went: the most room it kept all the way, km, or `null` when
 *  even the bare hull met something; and how much flight it took. */
export interface Rehearsal {
	roomKm: number | null;
	seconds: number;
}

type Among = (rel: Vec3, vRel: Vec3, frame: ApertureFrame) => boolean;

/** One step's question of the route. `rehearse` flies a leg ahead of time
 *  against the solids until `done`, which is told the station's frame as it
 *  stands at that moment of the flight, with the most room of `roomsKm` that
 *  stays clear; `hullReachKm` is the hull's furthest point
 *  from its centre, and it drifts on for `driftS` of its speed while it stops. */
export interface RouteAsk {
	frame: ApertureFrame;
	rel: Vec3;
	nose: Vec3;
	up: Vec3;
	gameTime: number;
	dt: number;
	obstacles: StationObstacles;
	hullReachKm: number;
	vRel: Vec3;
	driftS: number;
	rehearse: (
		leg: (frame: ApertureFrame, rel: Vec3, nose: Vec3) => Leg,
		done: Among,
		roomsKm: readonly number[],
	) => Rehearsal;
}

/** How long an exit with no room to spare is flown before it is rehearsed
 *  again, seconds. */
export const RECHECK_S = 0.25;
/** Speed below which a braking ship can resume its search, km/s. */
export const STOP_SPEED_KMS = 1e-6;

interface Flown {
	exit: Exit;
	coasted: boolean;
	until: number;
	checkAt: number;
}

const flownFrom = (
	{ gameTime }: RouteAsk,
	exit: Exit,
	seconds: number,
	coasted: boolean,
): Flown => ({
	exit,
	coasted,
	until: gameTime + seconds + EXIT_SLACK_S,
	checkAt: gameTime + RECHECK_S,
});

interface Search {
	untried: Exit[];
	tight: { exit: Exit; roomKm: number }[];
	again: boolean;
}

const tried = (exit: Exit, ask: RouteAsk, among: Among): Rehearsal =>
	ask.rehearse(
		(frame, rel, nose) => exitLeg(exit, frame, rel, nose),
		(rel, vRel, frame) => !among(rel, vRel, frame),
		exit.bare ? [0] : EXIT_ROOMS_KM,
	);

/**
 * How the docking computer gets round a station to the corridor (node #1753,
 * `docking.md` §7). One per computer, `reset` when it is engaged.
 *
 * **Outside the station's drum the way is arithmetic:** straight to the
 * corridor entry where that line clears the drum, else past the drum's rim on
 * the ship's own side. It thrusts only along a nose that clears the drum, which
 * a nose still coming round may not.
 *
 * **Inside it the way out is rehearsed.** Candidate exits are flown ahead of
 * time against the solids themselves: the curve the line-up would fly anyway,
 * then straight lines, the shortest way first. The first with the most room to
 * spare is flown; exits with less are rehearsed again once all have been tried,
 * because the station has turned since. The ship brakes while the search goes
 * on over several ticks. With no way out `leg` is `null` only once stopped.
 *
 * **A ship engaged on a course that would coast into the drum** tries that curve
 * at once, because stopping first may be what carries it in, and flies it until
 * the entry is in clear view. If that curve is unsafe, it brakes in its held
 * attitude before searching again from rest.
 *
 * An exit in a straight line waits for the nose to settle on it, and then
 * follows the line, so that it is the line that was rehearsed at any frame rate.
 * An exit with no room to spare is rehearsed again as it is flown, because the
 * frame rate may change under it, and given up for a new search when it no
 * longer comes out clear.
 */
export class ApproachRoute {
	#exit: Flown | null = null;
	#search: Search | null = null;
	#among: StationObstacles | null = null;
	#fresh = true;
	#stopping = false;
	#braking = false;

	get braking(): boolean {
		return this.#braking;
	}

	reset(): void {
		this.#forget();
		this.#fresh = true;
		this.#stopping = false;
		this.#braking = false;
	}

	#forget(): void {
		this.#exit = null;
		this.#search = null;
	}

	leg(ask: RouteAsk): Leg | null {
		this.#braking = false;
		const { frame, rel, nose, obstacles } = ask;
		const keepOut = grown(
			stationDrum(obstacles),
			ask.hullReachKm + DRUM_CLEARANCE_KM,
		);
		const { world, local } = staticFrame(frame);
		const entry = v3(0, 0, frame.planeKm + COMPUTER_STANDOFF_KM);
		const here = local(rel);
		const inside: Among = (p, _, at) =>
			within(keepOut, staticFrame(at).local(p));
		const coasts = (drum: Drum, at: Vec3, v: Vec3) =>
			!clears(drum, at, add(at, scale(v, ask.driftS)));
		const roomy = grown(keepOut, RIM_ROOM_KM / 2);
		const unsettled: Among = (p, v, at) => {
			const then = staticFrame(at);
			const there = then.local(p);
			return (
				coasts(roomy, there, then.local(v)) || !clears(roomy, there, entry)
			);
		};
		if (
			this.#among?.proxy !== obstacles.proxy ||
			this.#among.staged !== obstacles.staged
		)
			this.#forget();
		this.#among = obstacles;
		const outside = !within(keepOut, here);
		const moving = length(ask.vRel) > STOP_SPEED_KMS;
		if (
			this.#fresh &&
			moving &&
			(!outside || coasts(keepOut, here, local(ask.vRel)))
		) {
			const curve = { curve: true, from: here, to: entry, bare: true };
			const { roomKm, seconds } = tried(
				curve,
				ask,
				outside ? unsettled : inside,
			);
			if (roomKm !== null) this.#exit = flownFrom(ask, curve, seconds, outside);
			else this.#stopping = true;
		}
		this.#fresh = false;
		if (this.#stopping && moving) return this.#brake(ask);
		this.#stopping = false;
		const among = this.#exit?.coasted ? unsettled : inside;
		if (this.#exit && !this.#holds(this.#exit, ask, among)) this.#exit = null;
		if (outside && !(this.#exit?.coasted && unsettled(rel, ask.vRel, frame))) {
			this.#forget();
			const way = wayRound(keepOut, here, entry);
			const reachKm = length(sub(way[0], here));
			const ahead = add(here, scale(local(nose), reachKm));
			return {
				aim: world(way[0]),
				pathKm: clears(keepOut, here, ahead) ? lengthOf(here, way) : 0,
			};
		}

		if (!this.#exit) {
			this.#search ??= {
				untried: exitsFrom(here, keepOut, entry),
				tight: [],
				again: false,
			};
			const found = this.#look(this.#search, ask, here, inside);
			if (found === "looking") return this.#brake(ask);
			this.#forget();
			if (!found) {
				this.#stopping = moving;
				return moving ? this.#brake(ask) : null;
			}
			this.#exit = found;
		}
		return exitLeg(this.#exit.exit, frame, rel, nose);
	}

	#brake(ask: RouteAsk): Leg {
		this.#braking = true;
		return { aim: add(ask.rel, ask.nose), pathKm: 0, up: ask.up };
	}

	#holds(flown: Flown, ask: RouteAsk, among: Among): boolean {
		if (ask.gameTime > flown.until) return false;
		if (!flown.exit.bare || ask.gameTime < flown.checkAt) return true;
		flown.checkAt = ask.gameTime + RECHECK_S;
		return tried(flown.exit, ask, among).roomKm !== null;
	}

	#look(
		search: Search,
		ask: RouteAsk,
		here: Vec3,
		among: Among,
	): Flown | "looking" | null {
		for (let flownS = 0; flownS < SEARCH_RATE * ask.dt; ) {
			if (search.untried.length === 0 && !search.again) {
				search.again = true;
				search.untried = search.tight
					.sort((a, b) => b.roomKm - a.roomKm)
					.map(({ exit, roomKm }) => ({ ...exit, bare: roomKm === 0 }));
			}
			const next = search.untried.shift();
			if (!next) return null;
			const exit = { ...next, from: here };
			const { roomKm, seconds } = tried(exit, ask, among);
			const enoughKm = search.again || exit.bare ? 0 : EXIT_ROOMS_KM[0];
			if (roomKm !== null && roomKm >= enoughKm)
				return flownFrom(ask, { ...exit, bare: roomKm === 0 }, seconds, false);
			if (roomKm !== null) search.tight.push({ exit, roomKm });
			flownS += REHEARSAL_START_S + seconds;
		}
		return "looking";
	}
}
