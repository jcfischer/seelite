import { describe, expect, test } from "bun:test";
import { type SolidMotion, shipPose } from "../src/collision";
import { lostShipCamera } from "../src/death-presentation";
import { deathCamera, ejectCamera } from "../src/death-sequence";
import { generateGalaxy } from "../src/galaxy";
import { explosionCloudKm } from "../src/kill-explosion";
import { makeSystem } from "../src/sim";
import { type Vec3, add, cross, scale, v3 } from "../src/vec3";

const system = makeSystem(generateGalaxy(0, 0).systems[0], 0);
const pos = v3(5e10, 0, 0);
const nose = v3(0, 0, 1);
const up = v3(0, 1, 0);
const reachKm = 0.05;
const distance = 2 * explosionCloudKm(reachKm);

const ball = (id: string, at: Vec3): { id: string; motion: SolidMotion } => ({
	id,
	motion: {
		primitives: [{ kind: "sphere", centre: v3(0, 0, 0), radiusKm: 0.01 }],
		start: shipPose(at, nose, up),
		end: shipPose(at, nose, up),
		velStart: v3(0, 0, 0),
		velEnd: v3(0, 0, 0),
	},
});

const lost = (over: Partial<Parameters<typeof lostShipCamera>[0]> = {}) => ({
	system,
	gameTime: 0,
	pos,
	reachKm,
	nose,
	up,
	derelicts: [],
	fleet: [],
	...over,
});

const scene = {
	pos,
	reachKm,
	right: cross(nose, up),
	up,
	back: scale(nose, -1),
};

describe("the lost ship's outside camera", () => {
	test("in open space a destroyed ship is watched from astern", () => {
		const camera = lostShipCamera(lost());
		expect(camera).toEqual(deathCamera(scene));
		expect(camera?.pos).toEqual(add(pos, scale(scene.back, distance)));
	});

	test("an eject follows the pod's path, which starts dorsal", () => {
		const camera = lostShipCamera(lost(), undefined, "eject");
		expect(camera).toEqual(ejectCamera(scene));
		expect(camera?.startPos).toBeDefined();
	});

	test("a solid where the astern eye would stand moves the eye to the next axis", () => {
		const blocker = ball("raider:1", add(pos, scale(scene.back, distance)));
		const camera = lostShipCamera(lost({ fleet: [blocker] }));
		expect(camera?.pos).toEqual(add(pos, scale(scene.right, distance)));
	});

	test("a derelict blocks the eye as a fleet ship does", () => {
		const blocker = ball("derelict:1", add(pos, scale(scene.back, distance)));
		const camera = lostShipCamera(lost({ derelicts: [blocker] }));
		expect(camera?.pos).toEqual(add(pos, scale(scene.right, distance)));
	});

	test("a ship rammed by another is watched from the side away from it", () => {
		const rammer = ball("raider:2", add(pos, v3(0, -0.4, 0)));
		const destruction = { kind: "ship-collision", name: "Raider" } as const;
		const camera = lostShipCamera(
			lost({ fleet: [rammer], impactBodyId: "raider:2" }),
			destruction,
		);
		expect(camera?.pos).toEqual(add(pos, scale(up, distance)));
	});

	test("an impact that was not the cause does not steer the eye", () => {
		const rammer = ball("raider:2", add(pos, v3(0, -0.4, 0)));
		const camera = lostShipCamera(
			lost({ fleet: [rammer], impactBodyId: "raider:2" }),
			{ kind: "gunfire", name: "Raider" },
		);
		expect(camera).toEqual(deathCamera(scene));
	});
});
