import type { HullId } from "../../src/hull";
import { stagedHull } from "../../src/staged-hulls";
import type { StationFormId } from "../../src/station";
import { stagedPose } from "../../src/station-activity";
import { scale } from "../../src/vec3";
import {
	FIXTURE_AXIS as axis,
	FIXTURE_REFERENCE as reference,
	type FlightOptions,
} from "./fly-the-computer";
import { direction } from "./route-fixtures";
import { requireStagedShip } from "./staged-yard";

export function shipyardStart(
	form: StationFormId,
	hull: HullId,
	i: number,
	km: number,
	kms: number,
): FlightOptions {
	const way = direction(i, 120);
	return {
		type: "shipyard",
		hull,
		axis,
		reference,
		spinRpm: 0,
		axisSwingRadPerS: 0,
		from: scale(way, km),
		vel: scale(way, -kms),
		stationPlan: { formId: form, berthSeed: 1, assemblySeed: 0 },
		staged: stagedHull("yard", stagedPose(requireStagedShip("shipyard", form))),
		coastAfterRefusal: true,
	};
}
