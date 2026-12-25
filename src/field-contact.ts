import { ringDistance } from "./ring-field";
/** Field centres are contacts, never masses (node #971, #949 D6). */
import {
	type FieldPlan,
	fieldCentre,
	fieldCentreVelocity,
} from "./asteroid-field";
import { liveFields } from "./live-fields";
import type { DisplayContact } from "./display-contact";
import { type FieldDiscoveries, fieldIsKnown } from "./field-discovery";
import type { System } from "./sim";
import { type Vec3, length, sub, add, v3 } from "./vec3";

const systems = new WeakMap<
	System,
	{
		plans: FieldPlan[];
		contacts: DisplayContact[];
		at: number;
	}
>();

function rowAt(system: System, gameTime: number) {
	let row = systems.get(system);
	if (!row) {
		const plans = liveFields(system.record, system.contents);
		row = {
			plans,
			contacts: plans.map((plan) => ({
				id: plan.id,
				name:
					plan.label ??
					(plan.profile === "charted"
						? "Asteroid field"
						: "Rare asteroid field"),
				kind: "field",
				pos: v3(),
				// A point endpoint: the 50 km arrival radius clears the whole field.
				radiusKm: 0,
				color: 0xaaa090,
				velocity: v3(),
				standing: null,
				scannerClass: "unknown",
			})),
			at: NaN,
		};
		systems.set(system, row);
	}
	if (row.at !== gameTime) {
		for (let i = 0; i < row.plans.length; i++) {
			const p = row.plans[i];
			const centre = fieldCentre(p, gameTime);
			row.contacts[i].pos = p.arrivalOffsetKm
				? add(centre, p.arrivalOffsetKm)
				: centre;
			row.contacts[i].velocity = fieldCentreVelocity(row.plans[i], gameTime);
		}
		row.at = gameTime;
	}
	return row;
}

/** Stable objects for the selection cache, evaluated at the current clock.
 * A new System (jump/restore) gets its own set; departed sets can be collected.
 * No rock generation, body mutation, or saved state is involved.
 */
export function fieldContactsAt(
	system: System,
	gameTime: number,
	known: FieldDiscoveries,
): DisplayContact[] {
	const row = rowAt(system, gameTime);
	return row.contacts.filter(
		(_, i) =>
			!row.plans[i].hidden &&
			fieldIsKnown(known, system.record.index, row.plans[i]),
	);
}

/** The index of the point nearest `pos` and strictly closer than
 *  `withinKm`, the first on a tie, or `-1`. */
export function nearestIndexWithin(
	points: readonly Vec3[],
	pos: Vec3,
	withinKm: number,
): number {
	let best = -1;
	let bestKm = withinKm;
	for (let i = 0; i < points.length; i++) {
		const km = length(sub(points[i], pos));
		if (km < bestKm) {
			best = i;
			bestKm = km;
		}
	}
	return best;
}

/** The field whose centre or ring plane is nearest `pos` and closer than `withinKm`, or
 *  `null` (#1139). The local frame's field: a frame is a velocity, so a field
 *  can be one and still never be a mass (#949 D6). */
export function nearestFieldPlan(
	system: System,
	pos: Vec3,
	gameTime: number,
	withinKm: number,
): FieldPlan | null {
	const row = rowAt(system, gameTime);
	let best: FieldPlan | null = null;
	for (const [i, plan] of row.plans.entries()) {
		const centre = plan.arrivalOffsetKm
			? fieldCentre(plan, gameTime)
			: row.contacts[i].pos;
		const d = plan.ring
			? ringDistance(plan, pos, gameTime)
			: length(sub(centre, pos));
		if (d < withinKm) {
			withinKm = d;
			best = plan;
		}
	}
	return best;
}
