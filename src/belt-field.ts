import {
	FIELD_PROFILE,
	type FieldPlan,
	fieldId,
	fieldRocks,
	latticeRocks,
	type Rock,
	rotateByQuat,
} from "./asteroid-field";
import { DOMAIN } from "./domains";
import { type SystemRecord, stream } from "./galaxy";
import { mix } from "./rng";
import { orbitalPeriodS, type SystemContents } from "./system";
import { AU_KM } from "./units";
import { v3 } from "./vec3";

const sites = [
	["Kiln", false],
	["Needle", true],
	["Shoal", false],
	["Cairn", false],
	["Spire", true],
	["Gulf", false],
	["Anvil", false],
	["Keel", true],
	["Embers", false],
	["Foundry", false],
	["Mesa", true],
	["Tarn", false],
] as const;
const firstSlot = 2;
export const BELT_FIELD_IDS: readonly string[] = sites.map((_, i) =>
	fieldId(firstSlot + i),
);

export function beltFields(
	record: SystemRecord,
	contents: SystemContents,
): FieldPlan[] {
	const belt = contents.belt;
	if (!belt) return [];
	const refinery = contents.stations.find((s) => s.type === "refinery");
	if (!refinery) return [];
	return sites.map(([name, giant], i) => {
		const slot = firstSlot + i;
		const roll = stream(mix(record.seed, slot), DOMAIN.ASTEROID_FIELD);
		const radius = belt.aAu + (2 * roll() - 1) * belt.halfWidthAu;
		const phase = (2 * Math.PI * (i + 0.8 + 0.4 * roll())) / (sites.length + 1);
		const halfTurn = Math.PI * roll();
		return {
			id: BELT_FIELD_IDS[i],
			slot,
			kind: "belt-site",
			profile: "rare",
			label: giant ? name + " · Giant asteroid" : name + " · Belt cluster",
			orbit: {
				...refinery.orbit,
				radiusKm: radius * AU_KM,
				theta0: refinery.orbit.theta0 + phase,
				periodS: orbitalPeriodS(radius, contents.star.massSolar),
			},
			rotation: { x: 0, y: 0, z: Math.sin(halfTurn), w: Math.cos(halfTurn) },
			offPlaneKm: 0,
			hostId: null,
		};
	});
}

export const beltCluster = (plan: FieldPlan): boolean =>
	plan.kind === "belt-site" && !plan.hidden && !sites[plan.slot - firstSlot][1];

const banks = [v3(-113, 13, -5), v3(154, -17, 8)];

export function beltNeighbours(belt: readonly FieldPlan[]): FieldPlan[] {
	return belt.filter(beltCluster).flatMap((parent) =>
		banks.map((offset, index): FieldPlan => {
			const slot = 100 + 2 * (parent.slot - firstSlot) + index;
			return {
				...parent,
				slot,
				id: fieldId(slot),
				profile: "charted",
				hidden: true,
				offsetKm: rotateByQuat(parent.rotation, offset),
			};
		}),
	);
}

export function beltRocks(record: SystemRecord, plan: FieldPlan): Rock[] {
	if (plan.hidden) return fieldRocks(record, plan, FIELD_PROFILE.charted);
	const site = sites[plan.slot - firstSlot];
	if (!site) throw new RangeError("Unknown belt site");
	const profile = { ...FIELD_PROFILE.rare, occupancy: 1 };
	if (!site[1]) return fieldRocks(record, plan, profile);
	const radius =
		6 + 12 * stream(mix(record.seed, plan.slot), DOMAIN.ASTEROID_ROCKS)();
	return latticeRocks(record, plan, {
		...profile,
		semiKm: [radius, radius, radius],
		cellKm: 2 * radius,
		rockRadiusKm: [radius, radius],
	});
}
