import { Group, MathUtils, Matrix4, Vector3 } from "three";
import type { Primitive } from "./collision";
import type { ShipQuality } from "./ship-detail";
import type { BerthedSolid } from "./sim";
import type { StationType } from "./station";
import { activityModel, CARGO_CYCLE } from "./station-crews";
import type { ShipyardForm } from "./station-mesh";
import { type StagedHull, type StagedPose, stagedHull } from "./staged-hulls";
import type { Vec3 } from "./vec3";

interface Approach {
	type: StationType;
	seed: number;
	time: number;
	distanceKm: number;
	silhouetteKm: number;
	traffic: readonly { pos: Vec3; reachKm: number }[];
	eye?: Vec3;
	parent?: Vec3;
	shortage?: boolean;
	threat?: boolean;
	scale?: number;
	quality?: ShipQuality;
	authoredYard?: ShipyardForm;
	stationId?: string;
}

export const ACTIVITY_RANGE_KM = 16;
const reach = {
	utility: 0.019,
	orbital: 0.02,
	carrier: 0.24,
	yard: 0.26,
	tug: 0.041,
	miner: 0.048,
	freighter: 0.046,
	interceptor: 0.037,
	tow: 0.11,
};
export type ActivityKind = keyof typeof reach;
interface Movement {
	kind: ActivityKind;
	pos: Vector3;
	direction: Vector3;
	crown?: Vector3;
	berthed: boolean;
	reachKm: number;
	clear: boolean;
}
const activityClock = (a: Approach) => a.time + (a.seed % 997);
const turn = Math.PI * 2;
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);

export const TENDER_PERIOD_S = 240;
const YARD_WORK = {
	a: {
		pos: vec(0.076, 0.138, -0.624),
		bow: vec(0, 0, -1),
		crown: vec(0, 1, 0),
		tender: {
			centre: vec(0.076, 0.31, -0.65),
			along: vec(0, 0, 0.07),
			across: vec(0.09, 0, 0),
		},
	},
	b: {
		pos: vec(0.152, 0.4345, -0.49),
		bow: vec(0, 0, -1),
		crown: vec(0, 1, 0),
		tender: {
			centre: vec(0.312, 0.43, -0.54),
			along: vec(0, 0, 0.15),
			across: vec(0.018, 0, 0),
		},
	},
	c: {
		pos: vec(0, -0.535, -0.273),
		bow: vec(0, -1, 0),
		crown: vec(0, 0, 1),
		tender: {
			centre: vec(0, -0.62, -0.273),
			along: vec(0.16, 0, 0),
			across: vec(0, 0, 0.16),
		},
	},
} as const satisfies Record<ShipyardForm, unknown>;

export function projectActivity(a: Approach): Movement[] {
	const { time, seed, type, silhouetteKm, traffic } = a;
	const fleet: Movement[] = [];
	if (
		!(a.distanceKm < ACTIVITY_RANGE_KM) ||
		!(silhouetteKm > 0) ||
		!Number.isFinite(time + seed + silhouetteKm) ||
		!traffic
	)
		return fleet;
	const clock = activityClock(a);
	const edge = Math.max(0.26, silhouetteKm);
	function place(kind: ActivityKind, pos: Vector3, direction: Vector3) {
		const reachKm = reach[kind];
		if (!(Math.hypot(pos.x, pos.y) >= edge + reachKm)) return;
		if (fleet.some((b) => b.pos.distanceTo(pos) < reachKm + b.reachKm + 0.005))
			return;
		add(kind, pos, direction, { berthed: false });
	}
	function add(
		kind: ActivityKind,
		pos: Vector3,
		direction: Vector3,
		{ berthed, crown }: Pick<Movement, "berthed" | "crown">,
	) {
		const reachKm = reach[kind];
		if (!Number.isFinite(pos.lengthSq())) return;
		const clear = traffic.every(
			(b) =>
				Math.hypot(pos.x - b.pos.x, pos.y - b.pos.y, pos.z - b.pos.z) >
				reachKm + b.reachKm + 0.035,
		);
		fleet.push({
			kind,
			pos,
			direction: direction.normalize(),
			crown,
			berthed,
			reachKm,
			clear,
		});
	}
	function circuit(
		kind: ActivityKind,
		offset: number,
		period: number,
		start: number,
		lift: number,
	) {
		const angle = turn * (clock / period + start),
			s = Math.sin(angle),
			c = Math.cos(angle),
			r = edge + offset;
		place(
			kind,
			vec(r * c, r * s, 0.21 + lift * s),
			vec(-r * s, r * c, lift * c).multiplyScalar(Math.sign(period)),
		);
	}
	function yardWork(form: ShipyardForm) {
		const { pos, bow, crown, tender } = YARD_WORK[form];
		add("yard", pos.clone(), bow.clone(), { berthed: true, crown });
		const t = (turn * clock) / TENDER_PERIOD_S;
		const { centre, along, across } = tender;
		add(
			"tug",
			centre
				.clone()
				.addScaledVector(along, Math.cos(t))
				.addScaledVector(across, Math.sin(t)),
			along
				.clone()
				.multiplyScalar(-Math.sin(t))
				.addScaledVector(across, Math.cos(t)),
			{ berthed: true },
		);
	}
	function escortConvoy() {
		const t = (turn * clock) / 181;
		for (const side of [0, -1, 1]) {
			const r = edge + 0.22 + side * 0.12;
			place(
				side === 0 ? "freighter" : "interceptor",
				vec(r * Math.cos(t), r * Math.sin(t), 0.26 - 0.08 * Math.abs(side)),
				vec(-Math.sin(t), Math.cos(t), 0),
			);
		}
	}
	function tradeLanes() {
		const surface = a.parent && clock % 600 >= 300;
		const axis = vec(1, 0, 0);
		if (surface && a.parent) axis.copy(a.parent).normalize();
		else place("carrier", vec(edge + 0.68, 0, 0.12), vec(0, 1, 0));
		const outward = vec(axis.x, axis.y, 0);
		if (outward.lengthSq() < 1e-8) outward.set(1, 0, 0);
		outward.normalize();
		const lateral = vec(-outward.y, outward.x, 0);
		const count = a.shortage ? 2 : 6;
		for (let i = 0; i < count; i++) {
			const side = i % 2 === 0 ? 1 : -1;
			const t = turn * (clock / (57 + 3 * i) + i * 0.367);
			const span = surface ? 1.9 : 0.36;
			const track = axis.clone();
			const pos = outward.clone().multiplyScalar(edge + 0.056);
			pos.z = 0.12;
			pos.addScaledVector(lateral, side * (0.053 + 0.056 * Math.floor(i / 2)));
			pos.addScaledVector(track, span * (1 - Math.cos(t)) * 0.5);
			const bend = lateral.clone().multiplyScalar(0.007);
			pos.addScaledVector(bend, Math.sin(t));
			place(
				i % 3 === 0 ? "utility" : "orbital",
				pos,
				track
					.multiplyScalar(span * 0.5 * Math.sin(t))
					.addScaledVector(bend, Math.cos(t)),
			);
		}
		if (!a.shortage) {
			circuit("utility", 0.13, 151, 0.51, 0.63);
			circuit("orbital", 0.22, -139, 0.21, 0.28);
		}
	}
	const available = () => fleet.filter((p) => p.clear);
	if (type === "outpost") circuit("utility", 0.065, 113, 0, 0.18);
	if (type === "trade") {
		if (a.threat) {
			escortConvoy();
			if (fleet.some((p) => !p.clear)) return [];
		} else {
			tradeLanes();
		}
	}
	if (type === "shipyard") {
		if (a.authoredYard) yardWork(a.authoredYard);
		else circuit("tug", 0.075, 206, 0.35, 0.09);
		circuit("tug", 0.17, -236, 0.7, 0.18);
		circuit("orbital", 0.26, 128, 0.48, 0.43);
		if (!a.shortage) circuit("utility", 0.36, 175, 0.17, 0.27);
	}
	if (type === "refinery") {
		for (let i = 0; i < (a.shortage ? 1 : 3); i++)
			place(
				"miner",
				vec(
					-edge - 0.095,
					0.15 * i - 0.14 + 0.019 * Math.sin(clock / 11 + i),
					0.11 + i * 0.09,
				),
				vec(0, -1, -0.6),
			);
		const t =
			turn *
			MathUtils.smoothstep(
				clock % CARGO_CYCLE.period,
				CARGO_CYCLE.departS,
				CARGO_CYCLE.arriveS,
			);
		place(
			"tow",
			vec(edge + 0.2, 0.34 * Math.sin(t), 0.16 + 0.17 * Math.cos(t)),
			vec(0, 0.34 * Math.cos(t), -0.17 * Math.sin(t)),
		);
		circuit("freighter", 0.39, 189, 0.17, 0.66);
		if (!a.shortage) circuit("freighter", 0.54, 213, 0.64, 0.85);
	}
	return available();
}

const upright = ({ x, y }: Vec3) => {
	const flat = Math.hypot(x, y);
	return flat > 0 ? vec(-y / flat, x / flat, 0) : vec(0, 1, 0);
};

/** The pose a staged craft is drawn in: its own crown, or upright on its heading. */
export const stagedPose = ({
	pos,
	direction,
	crown = upright(direction),
}: Pick<Movement, "pos" | "direction" | "crown">): StagedPose => ({
	pos,
	bow: direction,
	crown,
});

const poolKey = (kind: ActivityKind, index: number) => `${kind}${index}`;
const heading = new Matrix4();
const starboard = new Vector3();

export class StationActivity {
	private readonly frame = new Group();
	private readonly pool = new Map<string, ReturnType<typeof activityModel>>();
	private readonly berths = new Map<string, readonly Primitive[]>();
	private solid: BerthedSolid | null = null;
	drawnSolids(): readonly BerthedSolid[] {
		return this.solid && this.frame.parent ? [this.solid] : [];
	}
	private berthed(kind: StagedHull, movement: Movement) {
		const key = [kind, ...movement.pos.toArray()].join();
		let hull = this.berths.get(key);
		if (!hull) {
			hull = stagedHull(kind, stagedPose(movement));
			this.berths.set(key, hull);
		}
		return hull;
	}
	detach() {
		this.frame.removeFromParent();
	}
	servicedShips(): Group[] {
		const ship = this.pool.get(poolKey("yard", 0))?.root;
		return ship?.visible && this.frame.parent ? [ship] : [];
	}
	detachFrom(station: Group) {
		if (this.frame.parent === station) this.detach();
	}
	update(station: Group, a: Approach) {
		const moves = projectActivity(a);
		this.solid = null;
		if (!moves.length) {
			for (const { root } of this.pool.values()) root.visible = false;
			this.detach();
			return;
		}
		if (this.frame.parent !== station) station.add(this.frame);
		this.frame.name = "Station activity";
		this.frame.scale.setScalar((a.scale ?? 1) / station.scale.x);
		for (const { root } of this.pool.values()) root.visible = false;
		const counts = new Map<ActivityKind, number>();
		for (const m of moves) {
			const index = counts.get(m.kind) ?? 0;
			counts.set(m.kind, index + 1);
			const key = poolKey(m.kind, index);
			let model = this.pool.get(key);
			if (!model) {
				model = activityModel(m.kind);
				this.pool.set(key, model);
				this.frame.add(model.root);
			}
			const { root, animate, solidHull } = model;
			root.visible = true;
			root.position.copy(m.pos);
			if (m.crown) {
				starboard.crossVectors(m.direction, m.crown);
				heading.makeBasis(m.direction, m.crown, starboard);
				root.quaternion.setFromRotationMatrix(heading);
			} else {
				const { x, y, z } = m.direction;
				root.rotation.set(
					0,
					-Math.atan2(z, Math.hypot(x, y)),
					Math.atan2(y, x),
					"ZYX",
				);
			}
			const eye = a.eye;
			const distance = eye
				? Math.hypot(m.pos.x - eye.x, m.pos.y - eye.y, m.pos.z - eye.z)
				: a.distanceKm;
			animate(
				activityClock(a) + index * 0.73,
				distance,
				a.quality ?? "high",
				a.seed,
			);
			const solid = solidHull();
			if (a.stationId && solid)
				this.solid = {
					id: a.stationId,
					primitives: this.berthed(solid, m),
				};
		}
	}
}
