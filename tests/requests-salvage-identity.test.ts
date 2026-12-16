import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { generateGalaxy } from "../src/galaxy";
import { derelictSlots } from "../src/derelict-slots";
import { bindSalvage, type SalvageTarget } from "../src/jobs";
import { salvageTargetsOf } from "../src/salvage-jobs";
import { emptyRequests, parseRequests, requestAction } from "../src/requests";
import { generateContents } from "../src/system";
import { makeSystem } from "../src/sim";
import { materializeDerelict, newWorld } from "../src/world-state";
import { boardContext, firstOffer } from "./helpers/job-board";

const SEED = 0x5ee11e;
const systems = generateGalaxy(SEED, 0).systems;
const record = systems.find(
	(r) =>
		generateContents(r).stations.filter((s) => s.type !== "outpost").length > 1,
)!;
const system = makeSystem(record, 160);
const key = derelictSlots(record.index, record.government)[0].key;
const at = 160;
const world = materializeDerelict(newWorld(SEED), 0, key, at);
world.galaxies[0].derelicts[key] = {
	instanceOrdinal: 0,
	lostAt: 100,
	containers: [{ kind: "good", id: "Food", tonnes: 4, left: 4 }],
};
const targets: SalvageTarget[] = salvageTargetsOf(world, system, at);
const target = targets.find((t) => t.slotKey === key)!;
const station = system.contents.stations.find(
	(s) => carrierKey(record.index, s.localCarrierId) === target.homeStationKey,
)!;
const offer = bindSalvage({
	...boardContext(systems, record, station),
	gameTimeMin: at / 60,
	salvageTargets: targets,
	holdT: 20,
})[0];
const accepted = () =>
	requestAction(emptyRequests(), [offer], "accept", offer.id, {
		now: at,
		docked: offer.requester,
		cargo: {},
		holdRoomT: 20,
		holdCapacityT: 20,
		standing: "clean",
		equipment: [],
	}).state;

const mutated = (change: (terms: any) => void) => {
	const requests = accepted();
	change(requests.byId[offer.id].terms);
	return requests;
};

test("the first wreck's Salvage offer has identity zero and parses unchanged", () => {
	expect(offer.episode).toBe(0);
	expect((offer.operand as any).instanceOrdinal).toBe(0);
	const requests = accepted();
	expect(parseRequests(requests, at)).toEqual(requests);
});

test("a Salvage instance ordinal must be a non-negative integer", () => {
	for (const bad of [-1, 1.5]) {
		expect(() =>
			parseRequests(
				mutated((t) => {
					t.operand.instanceOrdinal = bad;
				}),
				at,
			),
		).toThrow("invalid Requests journal");
	}
	const later = mutated((t) => {
		t.operand.instanceOrdinal = 3;
	});
	expect(parseRequests(later, at)).toEqual(later);
});

test("a Salvage episode must be a non-negative integer; other families start at 1", () => {
	for (const bad of [-1, 1.5]) {
		expect(() =>
			parseRequests(
				mutated((t) => {
					t.episode = bad;
				}),
				at,
			),
		).toThrow("invalid Requests journal");
	}
	const later = mutated((t) => {
		t.episode = 2;
	});
	expect(parseRequests(later, at)).toEqual(later);
});

test("a Courier offer with episode 0 is still rejected", () => {
	const courier = firstOffer(systems, "courier").offer;
	const requests = requestAction(
		emptyRequests(),
		[courier],
		"retain",
		courier.id,
		{
			now: 7200,
			docked: courier.requester,
			cargo: {},
			holdRoomT: 20,
			holdCapacityT: 20,
			standing: "clean",
			equipment: [],
		},
	).state;
	expect(parseRequests(requests, 7200)).toEqual(requests);
	requests.leadsById[courier.id] = { ...courier, episode: 0 };
	expect(() => parseRequests(requests, 7200)).toThrow(
		"invalid Requests journal",
	);
});
