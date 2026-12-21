/** Derelict pose and tethers: the row is persistence, never a canister lifetime.
 * Finding and the entrusted job item belong to their own builds. */
import type { CarrierKey } from "./carrier-key";
import { carrierInstanceSeed } from "./carrier-standing";
import { DOMAIN } from "./domains";
import { HULL_SPECS, type HullId, PURCHASABLE_HULL_IDS } from "./hull";
import { relayPosition, relayVelocity } from "./pirate-relay";
import { PLANET_APPROACH_RADIUS } from "./planet-approach-boundary";
import { CANISTER_SCOOP_RADIUS_KM } from "./raider-wreck";
import { RELAY_LOCAL_CARRIER_ID, relayPlan } from "./relay-slot"; // glossary-ignore: slot
import { seededRand } from "./rng";
import { bodyVelocity, type System } from "./sim";
import { placeBodies } from "./system";
import { add, length, rotateAbout, scale, type Vec3, v3 } from "./vec3";
import type { DeathWreckRow } from "./world-state";

export const DERELICT_TUMBLE_RAD_S = 0.012;
/** Starting placement, km above the chosen body. Never an orbital path of its own. */
export const DERELICT_ALTITUDE_KM = [100, 500] as const;
const hullRadius = (id: HullId) => {
	const { env, envCentre: c } = HULL_SPECS[id];
	return (
		Math.hypot(env.beamKm / 2, env.heightKm / 2, env.lengthKm / 2) +
		Math.hypot(c.rightKm, c.upKm, c.foreKm)
	);
};
const PILOT_REACH_KM = Math.max(...PURCHASABLE_HULL_IDS.map(hullRadius));
/** The scoop sphere clears the wreck for the largest flyable pilot, even with
 * either hull turned. Containers share approach space; they are not solids. */
export function tetherOffset(hull: HullId, index: number): Vec3 {
	const angle =
		(index * Math.PI * 2) / 5 +
		Math.floor(index / 5) * Math.PI * (3 - Math.sqrt(5));
	const reach =
		hullRadius(hull) + PILOT_REACH_KM + CANISTER_SCOOP_RADIUS_KM + 0.02;
	return v3(Math.cos(angle) * reach, Math.sin(angle) * reach, 0);
}
/** Retain both ends of the current step. Every wreck at a clock shares one
 * orbital placement, and the post-step scoop and draw reuse the end pose. */
const poseFrames = new WeakMap<
	System,
	Map<
		number,
		{
			bodies: ReturnType<typeof placeBodies>;
			byId: Map<string, ReturnType<typeof placeBodies>[number]>;
			framePoses: Map<string, { pos: Vec3; vel: Vec3 }>;
			poses: Map<string, DerelictPose>;
		}
	>
>();
const relayPlans = new WeakMap<System, ReturnType<typeof relayPlan>>();

function posesAt(system: System, at: number) {
	let frames = poseFrames.get(system);
	if (!frames) {
		frames = new Map();
		poseFrames.set(system, frames);
	}
	let frame = frames.get(at);
	if (!frame) {
		const bodies = placeBodies(system.contents, at);
		frame = {
			bodies: bodies.filter((b) => b.kind === "planet" || b.kind === "moon"),
			byId: new Map(bodies.map((b) => [b.id, b])),
			framePoses: new Map(),
			poses: new Map(),
		};
		frames.set(at, frame);
		if (frames.size > 2) frames.delete(frames.keys().next().value!);
	}
	return frame;
}
export interface DerelictPose {
	bodyId: string;
	hull: HullId;
	offset: Vec3;
	pos: Vec3;
	vel: Vec3;
	nose: Vec3;
	up: Vec3;
}
/** The translating frame may be a body, the star, or the relay's own orbit. */
export function wreckFramePose(system: System, bodyId: string, at: number) {
	const frame = posesAt(system, at);
	const cached = frame.framePoses.get(bodyId);
	if (cached) return cached;
	if (bodyId === RELAY_LOCAL_CARRIER_ID) {
		if (!relayPlans.has(system))
			relayPlans.set(system, relayPlan(system.contents, system.record.seed));
		const plan = relayPlans.get(system);
		if (!plan) throw Error("death wreck has no relay frame");
		const pose = {
			pos: relayPosition(plan, system.contents, at),
			vel: relayVelocity(plan, system.contents, at),
		};
		frame.framePoses.set(bodyId, pose);
		return pose;
	}
	const body = frame.byId.get(bodyId);
	if (!body) throw Error("death wreck has no body frame");
	const pose = { pos: body.pos, vel: bodyVelocity(system, bodyId, at) };
	frame.framePoses.set(bodyId, pose);
	return pose;
}
export function deathWreckPose(
	system: System,
	row: Pick<DeathWreckRow, "bodyId" | "offset" | "hull" | "lostAt">,
	at: number,
): DerelictPose {
	const frame = wreckFramePose(system, row.bodyId, at);
	const unit = scale(v3(0.3, 0.8, 0.5), 1 / Math.hypot(0.3, 0.8, 0.5));
	const phase = (at - row.lostAt) * DERELICT_TUMBLE_RAD_S;
	return {
		bodyId: row.bodyId,
		hull: row.hull,
		offset: row.offset,
		pos: add(frame.pos, row.offset),
		vel: frame.vel,
		nose: rotateAbout(v3(0, 0, -1), unit, phase),
		up: rotateAbout(v3(0, 1, 0), unit, phase),
	};
}
export function derelictPose(
	system: System,
	key: CarrierKey,
	ordinal: number,
	at: number,
): DerelictPose {
	const frame = posesAt(system, at);
	const id = key + ":" + ordinal;
	const cached = frame.poses.get(id);
	if (cached) return cached;
	const rand = seededRand(
		carrierInstanceSeed(system.record.seed, key, ordinal, DOMAIN.DERELICT_POSE),
	);
	const bodies = frame.bodies;
	if (!bodies.length) throw Error("derelict has no local body");
	const body = bodies[Math.floor(rand() * bodies.length)];
	const hull =
		PURCHASABLE_HULL_IDS[Math.floor(rand() * PURCHASABLE_HULL_IDS.length)];
	const azimuth = rand() * Math.PI * 2;
	const z = rand() * 2 - 1;
	const radial = Math.sqrt(1 - z * z);
	const offset = scale(
		v3(radial * Math.cos(azimuth), z, radial * Math.sin(azimuth)),
		body.radiusKm * (body.kind === "planet" ? PLANET_APPROACH_RADIUS : 1) +
			DERELICT_ALTITUDE_KM[0] +
			rand() * (DERELICT_ALTITUDE_KM[1] - DERELICT_ALTITUDE_KM[0]),
	);
	const phase = rand() * Math.PI * 2 + at * DERELICT_TUMBLE_RAD_S;
	const axis = v3(0.3, 0.8, 0.5);
	const unit = scale(axis, 1 / length(axis));
	const pose = {
		bodyId: body.id,
		hull,
		offset,
		pos: add(body.pos, offset),
		vel: bodyVelocity(system, body.id, at),
		nose: rotateAbout(v3(0, 0, -1), unit, phase),
		up: rotateAbout(v3(0, 1, 0), unit, phase),
	};
	frame.poses.set(id, pose);
	return pose;
}
/** Tethers stay in the body's translating frame; the hull alone tumbles. */
export const tetherPose = (
	wreck: ReturnType<typeof derelictPose>,
	index: number,
) => ({ pos: add(wreck.pos, tetherOffset(wreck.hull, index)), vel: wreck.vel });
