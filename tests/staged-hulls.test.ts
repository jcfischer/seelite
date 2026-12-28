import { afterAll, describe, expect, test } from "bun:test";
import { impactDamage } from "../src/collision";
import { installAuthoredHull } from "../src/ship-mesh";
import { SHIPYARD_FORMS } from "../src/shipyard-flight";
import { projectActivity } from "../src/station-activity";
import { stationSilhouetteKm } from "../src/station-mesh";
import { add, scale, sub, type Vec3, v3 } from "../src/vec3";
import { coast, type StagedPort, stagedPort } from "./helpers/staged-yard";

type Form = (typeof SHIPYARD_FORMS)[number];

const CLOSING_KMS = 0.12;
const APPROACHES: readonly Vec3[] = [
	v3(1, 0, 0),
	v3(-1, 0, 0),
	v3(0, 1, 0),
	v3(0, -1, 0),
	v3(0, 0, 1),
	v3(0, 0, -1),
];

afterAll(() => {
	installAuthoredHull("dreadnought", undefined);
	installAuthoredHull("carrier", undefined);
});

const berthOf = (form: Form) => {
	const { pos } = projectActivity({
		type: "shipyard",
		seed: 0,
		time: 0,
		distanceKm: 1,
		silhouetteKm: stationSilhouetteKm("shipyard", form),
		traffic: [],
		authoredYard: form,
	}).find((m) => m.kind === "yard")!;
	return v3(pos.x, pos.y, pos.z);
};

const RUN_IN_KM = 0.3;
const flyAt = (port: StagedPort, target: Vec3, from: Vec3, solid: boolean) =>
	coast(
		port,
		add(target, scale(from, RUN_IN_KM)),
		scale(from, -CLOSING_KMS),
		RUN_IN_KM / CLOSING_KMS,
		{ solid },
	);

describe("a pilot who flies into the megaship staged in a shipyard", () => {
	test.each([...SHIPYARD_FORMS])(
		"form %s: hits its hull, as they hit the station's own structure",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			const berth = berthOf(form);
			const open = APPROACHES.filter(
				(from) => flyAt(port, berth, from, false).impacts.length === 0,
			);
			expect(open.length).toBeGreaterThan(1);
			for (const from of open) {
				const { impacts, end } = flyAt(port, berth, from, true);
				expect({ from, met: impacts.map((i) => i.bodyId) }).toEqual({
					from,
					met: [port.id],
				});
				const [{ closingKms, damage }] = impacts;
				expect(closingKms).toBeCloseTo(CLOSING_KMS, 2);
				expect(damage).toBe(impactDamage(closingKms));
				const { x, y, z } = sub(end, berth);
				expect(Math.hypot(x, y, z)).toBeGreaterThan(0.03);
			}
		},
		60_000,
	);
});
