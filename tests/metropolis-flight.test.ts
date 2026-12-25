import {
	makeWorld,
	stationEndAt,
	advanceWorldClock,
	flightPerformance,
	stepWorld,
	speedDemand,
	bodyVelocity,
	markShipPlaced,
} from "../src/sim";
import { expect, test } from "bun:test";
import { shipPose, sweepShip } from "../src/collision";
import { apertureFrame } from "../src/docking";
import { proxyPoses, stationMotions, stationProxy } from "../src/station-proxy";
import { add, sub, dot, scale, v3 } from "../src/vec3";
import { hullSolid } from "./helpers/hull-solid";

const proxy = stationProxy("trade", "f", 1, 47)!;
function at(gameTime: number) {
	return {
		gameTime,
		frame: apertureFrame("trade", v3(0, 0, 1), 1.13, v3(1, 0, 0)),
		origin: v3(),
		vel: v3(),
	};
}
for (const [side, x, r, rate] of [
	["left", -2.61, 1.48, 0.025],
	["right", 2.46, 0.87, -0.035],
] as const) {
	const sign = Math.sign(x);
	function cross(time: number, angle: number, radius: number, direction = 1) {
		const nose = v3(sign * direction, 0, 0),
			up = v3(0, 1, 0);
		const pose = (dx: number) =>
			shipPose(
				v3(
					x + nose.x * dx,
					radius * Math.sin(angle),
					-0.5 - sign * radius * Math.cos(angle),
				),
				nose,
				up,
			);
		const vel = v3(8 * nose.x, 0, 0);
		return sweepShip(
			{
				primitives: hullSolid("courier"),
				start: pose(-0.4),
				end: pose(0.4),
				velStart: vel,
				velEnd: vel,
			},
			stationMotions(proxy, at(time), at(time + 0.1)),
			0.1,
		);
	}
	test(
		side +
			" wheel admits a courier through every rotating gap from either direction",
		() => {
			for (const t of [0, 11, 217])
				for (let i = 0; i < 8; i++)
					for (const dir of [-1, 1]) {
						const result = cross(
							t,
							rate * t + ((i + 0.5) * Math.PI) / 4,
							r * 0.55,
							dir,
						);
						expect(result.impacts).toHaveLength(0);
						expect(result.ghosts).toHaveLength(0);
						expect(result.pos.x).toBeCloseTo(x + sign * dir * 0.4);
					}
		},
	);
	test(
		side +
			" wheel stops a courier at its hub, rim and current spoke, then clears that route",
		() => {
			for (const t of [0, 11, 217]) {
				const angle = t * rate;
				for (const distance of [0.1, 0.55 * r, r - 0.1])
					expect(cross(t, angle, distance).impacts.length).toBeGreaterThan(0);
				expect(
					cross(t + Math.PI / 8 / Math.abs(rate), angle, 0.55 * r).impacts,
				).toHaveLength(0);
			}
		},
	);
}

for (const [x, r, rate] of [
	[-2.61, 1.48, 0.025],
	[2.46, 0.87, -0.035],
])
	test(
		"live Courier clears the wheel at " + x + " km while the station moves",
		() => {
			const world = makeWorld(66);
			const station = world.system.contents.stations.find(
				(s) => s.type === "trade" && s.formId === "f",
			)!;
			advanceWorldClock(world, 11);
			const id = station.id,
				sign = Math.sign(x);
			const end = stationEndAt(world.system, id, world.gameTime);
			const base = proxyPoses(end.frame, end.origin).static;
			const nose = scale(base.x, sign);
			const azimuth = (world.gameTime + 2) * rate + Math.PI / 8;
			const offset = add(
				scale(base.x, x - sign * 0.4),
				add(
					scale(base.y, 0.55 * r * Math.sin(azimuth)),
					scale(base.z, -0.5 - sign * 0.55 * r * Math.cos(azimuth)),
				),
			);
			world.ship.pos = add(end.origin, offset);
			world.ship.vel = add(end.vel, scale(nose, 0.2));
			markShipPlaced(world);
			const zero = { pitch: 0, yaw: 0, roll: 0 };
			let attitude = { nose, up: base.y, rates: zero };
			const dt = 1 / 60;
			const hull = hullSolid("courier"),
				perf = flightPerformance("courier");
			for (let i = 0; i < 240; i++) {
				const t = world.gameTime;
				const step = stepWorld(
					world,
					attitude,
					{
						stick: zero,
						turnAssist: true,
						translation: {
							assist: false,
							demand: speedDemand(0),
							frame: {
								start: bodyVelocity(world.system, id, t),
								end: bodyVelocity(world.system, id, t + dt),
							},
						},
					},
					dt,
					perf,
					hull,
				);
				expect(step.impacts).toHaveLength(0);
				expect(step.ghosts).toHaveLength(0);
				attitude = { nose: step.nose, up: step.up, rates: step.rates };
			}
			const rel = sub(world.ship.pos, world.system.byId.get(id)!.pos);
			expect(dot(rel, nose) - Math.abs(x)).toBeGreaterThan(0.35);
		},
	);
