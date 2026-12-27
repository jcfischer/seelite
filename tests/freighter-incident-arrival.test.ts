import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import type { missingShipmentThread } from "../src/missing-shipment-thread";
import { makeSystem } from "../src/sim";
import { generateContents } from "../src/system";
import * as worldState from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { binding, INCIDENT, reserved } from "./helpers/incident-game";
import { arrival as expecting } from "./helpers/trap-case";
import { gameMethods } from "./lib/game-methods";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[8];
const actorsOf = (system: number) =>
	buildHaulerPlans(galaxy, system, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
const elsewhere = { record, actors: actorsOf(8), world: reserved, facts: {} };

type Search = Parameters<typeof missingShipmentThread>[0];

function arrival(now: number, at: typeof elsewhere = elsewhere) {
	const { record, actors, world, facts } = at;
	const answers: (() => Promise<void>)[] = [];
	const game = Object.assign(
		Object.create(
			gameMethods(["arriveShipmentSystem", "worldAtClock", "lossFacts"], {
				...worldState,
				missingShipmentThread: (search: Search) => {
					const { promise: found, resolve } =
						Promise.withResolvers<ReturnType<typeof selectMissingShipment>>();
					answers.push(async () => {
						resolve(selectMissingShipment(search));
						await found;
					});
					return { found, close() {} };
				},
			}),
		),
		{
			freighterIncident: idleIncident(),
			attackFacts: () => facts,
			commerceWorld: world,
			world: {
				gameTime: now,
				system: { record },
				ship: { pos: { x: 1e12, y: 0, z: 0 } },
			},
			trafficEngagements: new Map(),
			trafficContacts: new Map(),
			trafficActors: actors,
			trafficCandidates: () => actors,
			shipmentSelection: null,
			shipmentSeenAlive: new Set(),
			adoptWorld(world: worldState.WorldState) {
				this.commerceWorld = world;
			},
		},
	);
	game.arriveShipmentSystem();
	return { game, answer: () => answers[0]() };
}

test("arriving settles the system left behind at the clock of the arrival", () => {
	const early = arrival(binding.lossAtS - 1).game.commerceWorld.galaxies[0];
	expect(early.missingShipments).toEqual([]);
	expect(early.freedShortages).toBeUndefined();
	const late = arrival(binding.lossAtS).game.commerceWorld.galaxies[0];
	expect(late.missingShipments).toEqual([]);
	expect(late.freedShortages).toHaveLength(1);
});

test("the worker's answer lands on the world and the clock of that moment", async () => {
	const { game, answer } = arrival(binding.lossAtS);
	const during = structuredClone(game.commerceWorld);
	during.galaxies[0].fieldDiscoveries = ["8:field-01"];
	game.commerceWorld = during;
	game.world.gameTime = INCIDENT.due;
	await answer();
	const { galaxies, gameTime } = game.commerceWorld;
	expect(gameTime).toBe(INCIDENT.due);
	expect(galaxies[0].fieldDiscoveries).toEqual(["8:field-01"]);
	expect(galaxies[0].freedShortages).toEqual([]);
	expect(Object.keys(galaxies[0].deficits)).toHaveLength(1);
	expect(game.shipmentSelection).toBeNull();
});

test("an answer in time starts the new system's incident", async () => {
	const { game, answer } = arrival(binding.lossAtS);
	await answer();
	const [row] = game.commerceWorld.galaxies[0].missingShipments;
	expect(row.phase).toBe("scheduled");
	expect(row.binding.system).toBe(8);
});

test.each([
	["in open flight", true],
	["docked or in a fight", false],
])("a pilot %s: the false call comes: %p", async (_, free) => {
	const world = expecting(null);
	const at = {
		record: galaxy.systems[2],
		actors: actorsOf(2),
		world,
		facts: {
			near: {
				system: makeSystem(galaxy.systems[2], world.gameTime),
				free,
				scene: null,
			},
		},
	};
	const { game, answer } = arrival(world.gameTime, at);
	await answer();
	expect(
		game.commerceWorld.galaxies[0].missingShipments.map(
			({ phase, attack }: MissingShipmentRow) => [phase, attack!.trap],
		),
	).toEqual(free ? [["attacked", true]] : []);
});
