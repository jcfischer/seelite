import { expect, test } from "bun:test";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { replayMissingShipment } from "../src/missing-shipment";
import { advanceSystem, makeWorld } from "../src/sim";
import { projectSystemTrafficAuthority } from "../src/station-route";
import * as stationTraffic from "../src/station-traffic";
import { generateContents } from "../src/system";
import * as presentation from "../src/traffic-presentation";
import { length, sub } from "../src/vec3";
import { newWorld, reserveMissingShipment } from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { gameWith } from "./lib/game-methods";

function guidedStart() {
	const world = makeWorld(1);
	const { record } = world.system;
	const actors = buildHaulerPlans(world.galaxy, record.index, (i) =>
		generateContents(world.galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(newWorld(1), record, actors);
	const { binding } = reserved.galaxies[0].missingShipments[0];
	const actor = actors.find((a) => a.key === binding.key)!;
	const stop = new Error("stop before GPU presentation");
	const game = gameWith(
		[
			"lossFacts",
			"worldAtClock",
			"render",
			"renderLastDockedFrame",
			"updateTrafficPresentation",
		],
		{ ...stationTraffic, ...presentation },
	);
	Object.assign(game, {
		world,
		commerceWorld: reserved,
		freighterIncident: idleIncident(),
		firstDay: "guided",
		dock: { phase: "docked", stationId: binding.from },
		dockedStillFrame: false,
		trafficEngagements: new Map(),
		trafficContacts: new Map(),
		trafficCandidates: () => actors,
		trafficActorByKey: () => actor,
		attackFacts: () => ({}),
		trafficRoutes: [
			projectSystemTrafficAuthority({ record, actor, gameTime: 0 }),
		],
		trafficPreviousRoutes: new Map(),
		trafficProjectionAtS: 0,
		trafficPreviousProjectionAtS: 0,
		trafficExactParked: new Map(),
		trafficMeshes: new Map([[binding.key, { parent: null }]]),
		trafficWarming: new Set([binding.key]),
		shipmentSeenAlive: new Set(),
		leg: { selectableCache: null },
		trafficShown: () => true,
		interiorOf: () => undefined,
		drawnName: () => actor.callsign,
		recordedStanding: () => null,
		registerContact() {},
		unregisterContact() {},
		applyViewFov() {},
		openingCamera: () => null,
		cameraPos: () => world.ship.pos,
		cameraRotation: () => null,
		updateTrafficRifts() {},
		updateEncounterPresentation() {},
		updateRelayPresentation() {},
		updateDerelictPresentation() {},
		updateTenderPresentation() {},
		killExplosions: {
			update() {
				throw stop;
			},
		},
	});
	world.ship.pos = { ...world.system.byId.get(binding.from)!.pos };
	return { game, binding, actor, stop };
}

test.each([false, true])(
	"loss decisions ignore render history at the guided start (near loss: %p)",
	(near) => {
		const { game, binding, actor, stop } = guidedStart();
		const { world } = game;
		const lossPos = replayMissingShipment(
			world.system.record,
			actor,
			binding,
			binding.lossAtS,
		).pos;
		const berthPos = { ...world.ship.pos };
		expect(length(sub(lossPos, berthPos))).toBeGreaterThan(
			stationTraffic.TRAFFIC_DEMATERIALIZE_KM,
		);
		const decision = () => {
			world.gameTime = binding.lossAtS;
			world.ship.pos = near ? lossPos : berthPos;
			const result = game.worldAtClock();
			world.gameTime = 0;
			world.ship.pos = berthPos;
			return result;
		};
		const headless = decision();
		expect(headless.galaxies[0].missingShipments[0]?.phase).toBe(
			near ? undefined : "lost",
		);
		expect(() => game.renderLastDockedFrame(0)).toThrow(stop);
		expect(decision()).toEqual(headless);
		expect(() => game.render()).toThrow(stop);
		expect(game.trafficContacts.has(binding.key)).toBe(true);
		expect(decision()).toEqual(headless);
		advanceSystem(world.system, binding.lossAtS);
		expect(() => game.renderLastDockedFrame(0)).toThrow(stop);
		expect(decision()).toEqual(headless);
	},
);
