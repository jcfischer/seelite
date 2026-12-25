import { expect, test } from "bun:test";
import { type LossFacts, lossAllowed } from "../src/freighter-incident";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	poseMatchesBinding,
	replayMissingShipment,
} from "../src/missing-shipment";
import { projectSystemTrafficAuthority } from "../src/station-route";
import { TRAFFIC_DEMATERIALIZE_KM } from "../src/station-traffic";
import { generateContents } from "../src/system";
import type { Vec3 } from "../src/vec3";
import { newWorld, reserveMissingShipment } from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[1];
const actors = buildHaulerPlans(galaxy, record.index, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const binding = reserveMissingShipment(newWorld(47), record, actors).galaxies[0]
	.missingShipments[0]!.binding;
const actor = actors.find((a) => a.key === binding.key)!;
const origin: Vec3 = { x: 0, y: 0, z: 0 };
const far: Vec3 = { x: TRAFFIC_DEMATERIALIZE_KM * 2, y: 0, z: 0 };

const facts = (over: Partial<LossFacts> = {}): LossFacts => ({
	world: newWorld(47),
	now: 0,
	record,
	shipPos: origin,
	engaged: new Set(),
	displayed: new Set(),
	actors: [actor],
	...over,
});

test("the live gate allows a loss exactly when the flown visit is in its loss phase", () => {
	expect(binding.homeBerthId).toBe("deck-deep");
	const subject = facts();
	const wrong: number[] = [];
	let allowed = 0;
	let baseDisagrees = 0;
	for (let t = binding.departureAtS; t <= binding.arrivalAtS + 10; t += 0.5) {
		const flown = poseMatchesBinding(
			replayMissingShipment(record, actor, binding, t),
			binding,
		);
		const base = projectSystemTrafficAuthority({ record, actor, gameTime: t });
		if (poseMatchesBinding(base, binding) !== flown) baseDisagrees++;
		if (flown) allowed++;
		if (lossAllowed(subject, { ...binding, lossAtS: t }, far) !== flown)
			wrong.push(t);
	}
	expect(baseDisagrees).toBeGreaterThan(0);
	expect(allowed).toBeGreaterThan(0);
	expect(wrong).toEqual([]);
});

test("the live gate still defers to what the pilot can see", () => {
	expect(lossAllowed(facts(), binding, far)).toBe(true);
	const seen = [
		facts({ engaged: new Set([binding.key]) }),
		facts({ displayed: new Set([binding.key]) }),
		facts({ actors: actors.filter((a) => a !== actor) }),
	];
	for (const subject of seen)
		expect(lossAllowed(subject, binding, far)).toBe(false);
	expect(lossAllowed(facts(), binding, origin)).toBe(false);
	const edge: Vec3 = { x: TRAFFIC_DEMATERIALIZE_KM, y: 0, z: 0 };
	expect(lossAllowed(facts(), binding, edge)).toBe(false);
	for (const elsewhere of [{ system: record.index + 1 }, { galaxy: 1 }])
		expect(lossAllowed(facts(), { ...binding, ...elsewhere }, origin)).toBe(
			true,
		);
});
