import { DOMAIN } from "./domains";
import { GALAXY_RADIUS_LY, type SystemRecord, stream } from "./galaxy";
import { systemCoreBearing } from "./galaxy-frame";
import {
	type EquirectEnvironment,
	equirectEnvironment,
	gasParamsFrom,
	type SkyBakeParams,
} from "./light-rig";
import type { Vec3 } from "./vec3";

/** The bake parameters a system's sky is drawn from, and whether a nebula
 *  bake will replace its gas. */
export type SystemSky = SkyBakeParams & { nebula: boolean };

/**
 * Derive a system's sky bake parameters (node #433) from its record and its
 * star's colour alone, so the jump charge can derive the destination's before
 * the ship arrives there (node #1663).
 *
 * The haze grows stronger with the system's distance from the cluster centre,
 * so a central system sees an almost even sky and a rim system a bright core
 * direction. `core` is returned beside the sky because the Core mark on the
 * glass draws from the same bearing (node #478), so the glow and the mark
 * cannot disagree.
 */
export function systemSky(
	record: SystemRecord,
	starColor: number,
	nebula: boolean,
): { sky: SystemSky; core: Vec3 | null } {
	const core = systemCoreBearing(record);
	const rLy = Math.hypot(record.pos.x, record.pos.y, record.pos.z);
	const strength = Math.min(1, rLy / GALAXY_RADIUS_LY);
	const gas = gasParamsFrom(starColor, stream(record.seed, DOMAIN.GAS));
	return {
		sky: {
			haze: core ? { coreBearing: [core.x, core.y, core.z], strength } : null,
			gas: nebula ? null : gas,
			nebula,
		},
		core,
	};
}

/** An equirect image baked ahead of time, with the parameters it was baked from. */
export interface PreparedSky {
	key: string;
	image: EquirectEnvironment;
}

function keyOf(sky: SkyBakeParams): string {
	const params: Required<SkyBakeParams> = { haze: sky.haze, gas: sky.gas };
	return JSON.stringify(params);
}

/** Bake `sky` now, for {@link takeSky} to hand over later. */
export function prepareSky(sky: SkyBakeParams): PreparedSky {
	return { key: keyOf(sky), image: equirectEnvironment(sky) };
}

/**
 * The equirect image for `sky`: the prepared one when it was baked from the
 * same parameters, and a fresh bake otherwise.
 */
export function takeSky(
	prepared: PreparedSky | null,
	sky: SkyBakeParams,
): EquirectEnvironment {
	if (prepared && prepared.key === keyOf(sky)) return prepared.image;
	return equirectEnvironment(sky);
}
