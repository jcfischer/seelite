import { ringHeightfield } from "./ring-ice";
import type { DepositKey, DepositRow } from "./deposit-state";
import { debitAt, depositKey } from "./deposit-state";
import { rockArchetype } from "./field-lod";
import type { BeamTarget, RockShape } from "./rock-extraction";
import { radiusAt, type RockHeightfields } from "./rock-heightfields";
import { type RockContents, rockContents } from "./rock-survey";
import {
	type FieldRocks,
	resolveRock,
	ROCK_DROP_KM,
	rockDirectionNow,
	rockLocalVector,
	type RockRef,
} from "./rock-target";
import type { Vec3 } from "./vec3";
import { waterYieldT } from "./water";

/** The current system's rocks, and what the pilot has taken from and learned about them. */
export interface RockSite {
	fields: readonly FieldRocks[];
	system: { index: number; seed: number };
	rows: Readonly<Record<DepositKey, DepositRow>>;
}

/** The rock an id names, or `null` when no rock has it or it is too far to hold on to. */
export function rockInReach(
	site: RockSite,
	id: string,
	shipPos: Vec3,
	now: number,
): RockRef | null {
	const ref = resolveRock(site.fields, id, shipPos, now);
	return ref && ref.distKm <= ROCK_DROP_KM ? ref : null;
}

export const siteDepositKey = (site: RockSite, ref: RockRef): DepositKey =>
	depositKey(site.system.index, ref.plan.id, ref.rock.slot);

export const siteDepositRow = (
	site: RockSite,
	ref: RockRef,
): DepositRow | undefined => site.rows[siteDepositKey(site, ref)];

export const siteContents = (site: RockSite, ref: RockRef): RockContents =>
	rockContents(site.system.seed, ref.plan.slot, ref.plan.profile, ref.rock);

/** Tonnes still in one of a rock's deposits, after what was taken has partly grown back; `water` is what its ice will still give. */
export function reserveLeftT(
	site: RockSite,
	ref: RockRef,
	kind: "deep" | "surface" | "water",
	now: number,
): number {
	const contents = siteContents(site, ref);
	const { [kind]: debit, at = 0 }: DepositRow = siteDepositRow(site, ref) ?? {};
	const stockT = {
		deep: contents.deepT,
		surface: contents.surfaceT,
		water: waterYieldT(contents.surfaceT),
	}[kind];
	return stockT - (debit === undefined ? 0 : debitAt(debit, at, now));
}

/** The drawn surface of a rock at `now`, as a ray meets it. */
export function rockShapeAt(
	ref: RockRef,
	now: number,
	shapes: RockHeightfields,
): RockShape {
	const field =
		ref.plan.kind === "ring-ice"
			? ringHeightfield(ref.rock)
			: shapes.fields[rockArchetype(ref.rock)];
	return {
		toLocal: (v) => rockLocalVector(ref, v, now),
		toWorld: (v) => rockDirectionNow(ref, v, now),
		radiusAt: (d) => radiusAt(field, [d.x, d.y, d.z]),
	};
}

export const rockBeamTargets = (
	refs: readonly RockRef[],
	now: number,
	shapes: RockHeightfields,
): BeamTarget[] =>
	refs.map((r) => ({
		id: r.id,
		pos: r.pos,
		vel: r.vel,
		radiusKm: r.rock.radiusKm,
		shape: rockShapeAt(r, now, shapes),
	}));
