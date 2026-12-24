import {
	fieldCentre,
	fieldRocks,
	systemFields,
	FIELD_EXTENT_KM,
	type FieldPlan,
	type Rock,
} from "./asteroid-field";
import { beltFields, beltNeighbours, beltRocks } from "./belt-field";
import { DEBRIS_SECTOR_KM, debrisFields, debrisRocks } from "./debris-field";
import { ringDistance, ringFields, ringRocks } from "./ring-field";
import type { SystemRecord } from "./galaxy";
import type { SystemContents } from "./system";
import { ROCK_DROP_KM } from "./rock-target";
import { length, sub, type Vec3 } from "./vec3";

export function liveFields(
	record: SystemRecord,
	contents: SystemContents,
): FieldPlan[] {
	const belt = beltFields(record, contents);
	return [
		...systemFields(record, contents),
		...belt,
		...ringFields(record, contents),
		...debrisFields(record, contents),
		...beltNeighbours(belt),
	];
}

export function liveRocks(record: SystemRecord, plan: FieldPlan): Rock[] {
	switch (plan.kind) {
		case "belt-site":
			return beltRocks(record, plan);
		case "ring-ice":
			return ringRocks(record, plan);
		case "debris-sector":
			return debrisRocks(record, plan);
		default:
			return fieldRocks(record, plan);
	}
}

const sectorReachKm = ROCK_DROP_KM + 1.5 * DEBRIS_SECTOR_KM;
const sectorReleaseMarginKm = 12;
const siteMountKm = 2500;
const siteReleaseKm = 3000;

export function fieldInWindow(
	plan: FieldPlan,
	pos: Vec3,
	time: number,
	mounted: boolean,
): boolean {
	if (plan.kind === "debris-sector") {
		const d = sub(pos, fieldCentre(plan, time));
		const margin = mounted ? sectorReleaseMarginKm : 0;
		if (plan.satelliteOrbit && !plan.hidden && length(d) <= 400 + margin)
			return true;
		return (
			Math.abs(d.z) <= sectorReachKm + margin &&
			Math.hypot(d.x, d.y) <=
				ROCK_DROP_KM + (plan.extentKm ?? FIELD_EXTENT_KM[plan.profile]) + margin
		);
	}
	if (plan.ring)
		return ringDistance(plan, pos, time) <= (mounted ? 4000 : 3600);
	if (plan.kind === "belt-site" || plan.kind === "ring-ice")
		return (
			length(sub(pos, fieldCentre(plan, time))) <=
			(mounted ? siteReleaseKm : siteMountKm)
		);
	return true;
}
