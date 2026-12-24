import {
	fieldCentre,
	fieldRocks,
	systemFields,
	FIELD_EXTENT_KM,
	type FieldPlan,
	type Rock,
} from "./asteroid-field";
import { beltFields, beltRocks } from "./belt-field";
import { debrisFields, debrisRocks } from "./debris-field";
import { ringFields, ringRocks } from "./ring-field";
import type { SystemRecord } from "./galaxy";
import type { SystemContents } from "./system";
import { ROCK_DROP_KM } from "./rock-target";
import { length, sub, type Vec3 } from "./vec3";

export function liveFields(
	record: SystemRecord,
	contents: SystemContents,
): FieldPlan[] {
	return [
		...systemFields(record, contents),
		...beltFields(record, contents),
		...ringFields(record, contents),
		...debrisFields(record, contents),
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

export function fieldInWindow(
	plan: FieldPlan,
	pos: Vec3,
	time: number,
	mounted: boolean,
): boolean {
	if (plan.kind === "debris-sector") {
		const d = sub(pos, fieldCentre(plan, time));
		const margin = mounted ? 12 : 0;
		return (
			Math.abs(d.z) <= ROCK_DROP_KM + 24 + margin &&
			Math.hypot(d.x, d.y) <=
				ROCK_DROP_KM + (plan.extentKm ?? FIELD_EXTENT_KM[plan.profile]) + margin
		);
	}
	if (plan.kind === "belt-site" || plan.kind === "ring-ice")
		return length(sub(pos, fieldCentre(plan, time))) <= (mounted ? 3000 : 2500);
	return true;
}
