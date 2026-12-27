import { expect, test } from "bun:test";
import { SHIPYARD_COLLISION_PERCHES } from "../scripts/lib/collision-perches.mjs";
import { hullBox, impactDamage, RESTITUTION } from "../src/collision";
import { slotBasis, V_GATE_KMS } from "../src/docking";
import { HULL_SPECS } from "../src/hull";
import {
	bodyVelocity,
	flightPerformance,
	type HullAttitude,
	makeWorldAtSystem,
	speedDemand,
	stationApertureFrame,
	stepWorld,
} from "../src/sim";
import { MAX_DT } from "../src/units";
import { add, cross, dot, length, scale, sub } from "../src/vec3";

for (const { system, formId, what, perch } of SHIPYARD_COLLISION_PERCHES) {
	test(`collision probe: ${what} presents one head-on contact to the Courier`, () => {
		const world = makeWorldAtSystem(42, system);
		const id = "station-shipyard";
		const station = world.system.contents.stations.find((s) => s.id === id);
		if (!station) throw new Error(`no ${id} in system ${system}`);
		expect(formId).toBe(station.formId);
		const frame = stationApertureFrame(world.system, id, world.gameTime);
		const projected = sub(
			frame.reference,
			scale(frame.axis, dot(frame.reference, frame.axis)),
		);
		const across = scale(projected, 1 / length(projected));
		const up = cross(frame.axis, across);
		const nose = scale(frame.axis, -1);
		const body = world.system.byId.get(id)!;
		world.ship.pos = add(
			body.pos,
			add(
				add(scale(across, perch.acrossKm), scale(up, perch.upKm)),
				scale(frame.axis, perch.axialKm),
			),
		);
		world.ship.vel = add(
			bodyVelocity(world.system, id, world.gameTime),
			scale(nose, V_GATE_KMS),
		);
		let attitude: HullAttitude = {
			nose,
			up: slotBasis(frame).up,
			rates: { pitch: 0, yaw: 0, roll: 0 },
		};
		const { env, envCentre } = HULL_SPECS.courier;
		const impacts = [];
		let outwardAfterKms = 0;
		let metAt: number | null = null;
		const limit = Math.round((0.6 / V_GATE_KMS + 2) / MAX_DT);
		for (let i = 0; i < limit; i++) {
			const t = world.gameTime;
			const step = stepWorld(
				world,
				attitude,
				{
					stick: { pitch: 0, yaw: 0, roll: 0 },
					turnAssist: true,
					translation: {
						demand: speedDemand(0),
						assist: false,
						frame: {
							start: bodyVelocity(world.system, id, t),
							end: bodyVelocity(world.system, id, t + MAX_DT),
						},
					},
				},
				MAX_DT,
				flightPerformance("courier"),
				[hullBox(env, envCentre)],
			);
			attitude = { nose: step.nose, up: step.up, rates: step.rates };
			impacts.push(...step.impacts);
			if (metAt === null && impacts.length > 0) {
				metAt = i * MAX_DT;
				outwardAfterKms = dot(
					sub(world.ship.vel, bodyVelocity(world.system, id, world.gameTime)),
					frame.axis,
				);
			}
			if (metAt !== null && i * MAX_DT > metAt + 1) break;
		}
		expect(impacts).toHaveLength(1);
		const [impact] = impacts;
		expect(impact.bodyId).toBe(id);
		expect(dot(impact.normal, frame.axis)).toBeGreaterThan(0.99);
		expect(Math.abs(impact.closingKms / V_GATE_KMS - 1)).toBeLessThan(0.05);
		expect(
			Math.abs(outwardAfterKms / (RESTITUTION * impact.closingKms) - 1),
		).toBeLessThan(0.15);
		expect(impact.side).toBe("fore");
		expect(Math.abs(impact.damage / impactDamage(V_GATE_KMS) - 1)).toBeLessThan(
			0.1,
		);
	});
}
