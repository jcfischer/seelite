import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { accountOf, encodeAccount, parseAccount } from "../src/commodity-pools";
import { readDeficit } from "../src/deficits";
import { depositKey, type DepositRow } from "../src/deposit-state";
import { generateGalaxy } from "../src/galaxy";
import { holdingsAfterDeath } from "../src/holdings";
import { TOP_RUNGS } from "../src/ladder";
import { liveFields, liveRocks } from "../src/live-fields";
import {
	CARGO_COMMODITIES,
	COMMODITIES,
	commodity,
	marketRow,
	marketStationOf,
	type StationTypeKey,
} from "../src/market";
import { type LaserFacts, MiningRig } from "../src/mining-rig";
import { ORE_GOODS, oreGood, oreTonnes } from "../src/ore-goods";
import { cargoWeights } from "../src/raider-wreck";
import {
	beginCut,
	debitSurface,
	debitWater,
	stepCut,
} from "../src/rock-extraction";
import { reserveLeftT, type RockSite, siteContents } from "../src/rock-site";
import { rockContents, surveyLine, surveyReading } from "../src/rock-survey";
import { type RockRef, rockTargetId } from "../src/rock-target";
import { rockPose } from "../src/asteroid-field";
import {
	LEGACY_SAVE_SCHEMA_VERSIONS,
	newCommanderRecord,
	parseSave,
	SAVE_SCHEMA_VERSION,
	type SaveEnvelope,
	type SaveRecordBody,
	serializeSave,
} from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import {
	commanderHold,
	commanderOreBay,
	flownMassT,
	newCommander,
	scoopCargo,
	transactAtStation,
	type ConsoleInput,
} from "../src/station-commerce";
import { generateContents } from "../src/system";
import { add, scale, sub, v3 } from "../src/vec3";
import { isIceDeposit, iceLeftT, WATER, waterYieldT } from "../src/water";
import { newWorld } from "../src/world-state";
import { fnv1a } from "../src/rng";
import { rockHeightfields } from "./setup/rock-shapes";

const SEED = 0x5ee11e;
const systems = generateGalaxy(SEED, 0).systems;

function ringSite() {
	for (const record of systems) {
		const contents = generateContents(record);
		const plan = liveFields(record, contents).find(
			(p) => p.kind === "ring-ice",
		);
		if (!plan) continue;
		const rocks = liveRocks(record, plan);
		const of = (rock: (typeof rocks)[number]) =>
			rockContents(record.seed, plan.slot, plan.profile, rock);
		const ice = rocks.find((r) => of(r).family === "silicate");
		const ore = rocks.find((r) => of(r).family === "metallic");
		if (ice && ore) return { record, plan, rocks, ice, ore };
	}
	throw new Error("no ringed system");
}
const ring = ringSite();
const T = 1000;
const refOf = (rock: (typeof ring.rocks)[number]): RockRef => ({
	id: rockTargetId(ring.plan, rock.slot),
	plan: ring.plan,
	rock,
	...rockPose(ring.plan, rock, T),
	distKm: 0,
});
const keyOf = (ref: RockRef) =>
	depositKey(ring.record.index, ring.plan.id, ref.rock.slot);
const siteWith = (rows: Record<string, DepositRow>): RockSite => ({
	fields: [{ plan: ring.plan, rocks: ring.rocks }],
	system: ring.record,
	rows,
});

describe("conversion", () => {
	test("five tonnes of ice give four of water, rounded down", () => {
		for (const [ice, water] of [
			[0, 0],
			[1, 0],
			[2, 1],
			[5, 4],
			[9, 7],
			[50000, 40000],
		])
			expect(waterYieldT(ice)).toBe(water);
	});

	test("the ice left is the ice less what the water taken used, rounded up", () => {
		expect(iceLeftT(50, 0)).toBe(50);
		expect(iceLeftT(50, 1)).toBe(48);
		expect(iceLeftT(50, 4)).toBe(45);
		expect(iceLeftT(50, 40)).toBe(0);
	});

	test("only a silicate fragment of a ring is ice", () => {
		expect(isIceDeposit("ring-ice", "silicate")).toBe(true);
		for (const family of ["metallic", "gold", "platinum", "gem"])
			expect(isIceDeposit("ring-ice", family)).toBe(false);
		expect(isIceDeposit(undefined, "silicate")).toBe(false);
		expect(isIceDeposit("belt-site", "silicate")).toBe(false);
	});
});

describe("the catalogue", () => {
	test("Water is appended: every earlier id and the seeded pool stay put", () => {
		expect(CARGO_COMMODITIES.map((c) => c.name)).toEqual([
			...COMMODITIES.map((c) => c.name),
			...ORE_GOODS.map((o) => o.name),
			WATER,
		]);
		expect(commodity(WATER)).toMatchObject({ unit: "t", sellOnly: true });
		expect(oreGood(WATER)).toBeUndefined();
		expect(cargoWeights(0).map((w) => w.good.name)).not.toContain(WATER);
		expect(CARGO_COMMODITIES.filter((c) => c.name === "Ice")).toHaveLength(0);
	});
});

const port = (type: StationTypeKey) =>
	marketStationOf(
		{ type, localCarrierId: `station-${type}`, blackMarket: false },
		47,
	);

describe("demand", () => {
	test("a propellant producer pays most, then a life-support supplier, then a trade post", () => {
		const price = (type: StationTypeKey) =>
			marketRow(commodity(WATER), 3, port(type), 0);
		expect(price("refinery")).toMatchObject({ priceCr: 8, quantity: 0 });
		expect(price("shipyard")).toMatchObject({ priceCr: 7, quantity: 0 });
		expect(price("trade")).toMatchObject({ priceCr: 5, quantity: 0 });
		expect(marketRow(commodity(WATER), 0, port("refinery"), 9999).priceCr).toBe(
			8,
		);
	});
});

const input = (commander = newCommander("courier")): ConsoleInput => ({
	commander,
	station: port("refinery"),
	stationKey: carrierKey(0, "station-refinery"),
	deficits: {},
	economy: 3,
	gameTimeMin: 0,
	displayTL: 1,
	entrustedT: 0,
	rungs: TOP_RUNGS,
	hullReach: () => ({ ok: true, systems: 1 }),
});

describe("hold and sale", () => {
	test("Water takes hold space and mass, on a Longwall in the general hold", () => {
		for (const hull of ["courier", "miner"] as const) {
			const empty = newCommander(hull);
			const taken = scoopCargo(empty, WATER, 3, 0);
			expect(taken.accepted).toBe(true);
			const after = taken.commander;
			expect(commanderHold(after, 0).usedT).toBe(
				commanderHold(empty, 0).usedT + 3,
			);
			expect(flownMassT(hull, after, 0)).toBe(flownMassT(hull, empty, 0) + 3);
			expect(oreTonnes(after.cargo)).toBe(0);
			expect(commanderOreBay(after)?.usedT ?? 0).toBe(0);
		}
	});

	test("a full hold refuses and a near-full hold takes only what fits", () => {
		const capacity = commanderHold(newCommander("courier"), 0).capacityT;
		const nearly = scoopCargo(
			newCommander("courier"),
			WATER,
			capacity - 1,
			0,
		).commander;
		expect(scoopCargo(nearly, WATER, 5, 0).tonnes).toBe(1);
		const full = scoopCargo(nearly, WATER, 1, 0).commander;
		expect(scoopCargo(full, WATER, 1, 0).accepted).toBe(false);
	});

	test("a station buys it for the quoted credits and sells none", () => {
		const loaded = scoopCargo(newCommander("courier"), WATER, 10, 0).commander;
		const sold = transactAtStation({
			...input(loaded),
			action: { type: "sell-commodity", commodity: WATER, quantity: 10 },
		});
		if (!sold.accepted) throw new Error(sold.reason);
		expect(sold.commander.cargo[WATER]).toBeUndefined();
		expect(sold.commander.credits).toBeCloseTo(loaded.credits + 72, 9);
		expect(
			readDeficit(sold.deficits, carrierKey(0, "station-refinery"), WATER, 0),
		).toBe(-10);
		const bought = transactAtStation({
			...input(),
			action: { type: "buy-commodity", commodity: WATER },
		});
		expect(bought.accepted).toBe(false);
	});
});

describe("saves", () => {
	const mixed = () => {
		const ref = refOf(ring.ice);
		let commander = newCommander("miner");
		for (const [good, t] of [
			[WATER, 7],
			["Food", 2],
			["Metallic ore RICH", 30],
		] as const)
			commander = scoopCargo(commander, good, t, 0).commander;
		const rows = {
			[keyOf(ref)]: debitWater(undefined, T, 7),
			[keyOf(refOf(ring.ore))]: debitSurface(undefined, T, 3),
		};
		const world = newWorld(SEED);
		return {
			commander,
			rows,
			world: {
				...world,
				gameTime: T,
				galaxies: world.galaxies.map((g, i) =>
					i === 0 ? { ...g, deposits: { rows } } : g,
				),
			},
		};
	};

	test("a mixed hold and its ice debit round-trip", () => {
		const { commander, rows, world } = mixed();
		const loaded = parseSave(
			serializeSave({
				world,
				commander: { ...newCommanderRecord("miner"), state: commander },
			}),
		);
		expect(loaded.commander.state.cargo).toEqual(commander.cargo);
		expect(loaded.world.galaxies[0].deposits.rows).toEqual(rows);
		expect(
			parseAccount(encodeAccount(accountOf(loaded.commander.state))),
		).toEqual(accountOf(commander));
	});

	test("an account holding no water encodes as it did before water", () => {
		const encoded = encodeAccount(accountOf(newCommander("courier")));
		expect(Object.keys(encoded.pools)).toHaveLength(17);
		expect(Object.keys(encoded.pools)).not.toContain(WATER);
	});

	test("a pre-water record loads, and may not carry water", () => {
		expect(SAVE_SCHEMA_VERSION).toBe(25);
		expect([...LEGACY_SAVE_SCHEMA_VERSIONS]).toContain(24);
		const reseal = ({ integrity: _, ...rest }: SaveRecordBody) => {
			const body = { ...rest, saveSchemaVersion: 24 };
			return { ...body, integrity: fnv1a(JSON.stringify(body)) };
		};
		const dry = serializeSave({
			world: newWorld(SEED),
			commander: newCommanderRecord("courier"),
		});
		expect(parseSave(reseal(dry)).commander.state.cargo).toEqual({});
		const { commander, world } = mixed();
		expect(() =>
			parseSave(
				reseal(
					serializeSave({
						world: newWorld(SEED),
						commander: { ...newCommanderRecord("miner"), state: commander },
					}),
				),
			),
		).toThrow(/water/i);
		expect(() =>
			parseSave(
				reseal(
					serializeSave({ world, commander: newCommanderRecord("miner") }),
				),
			),
		).toThrow(/water/i);
	});

	test("death takes the water aboard and leaves the deposit debited", () => {
		const { commander, rows, world } = mixed();
		const dying = {
			world,
			commander: { ...newCommanderRecord("miner"), state: commander },
		};
		for (const cause of ["eject", "destroyed"] as const) {
			const after = parseSave(
				serializeSave(
					holdingsAfterDeath(newCommanderRecord("miner"), dying, cause),
				),
			);
			expect(after.commander.state.cargo[WATER]).toBeUndefined();
			expect(after.world.galaxies[0].deposits.rows).toEqual(rows);
			const ref = refOf(ring.ice);
			expect(
				reserveLeftT(
					siteWith(after.world.galaxies[0].deposits.rows),
					ref,
					"water",
					T,
				),
			).toBe(waterYieldT(siteContents(siteWith({}), ref).surfaceT) - 7);
		}
	});
});

describe("interrupted transactions", () => {
	test("a failed or repeated sale neither duplicates water nor loses credits", async () => {
		const state = scoopCargo(newCommander("courier"), WATER, 10, 0).commander;
		let live: SaveEnvelope = {
			world: newWorld(SEED),
			commander: { ...newCommanderRecord("courier"), state, txSeq: 0 },
		};
		const backend = memorySaveBackend();
		const store = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			schedule: () => () => {},
			current: () => live,
		});
		const sale = {
			txSeq: 0,
			apply: ({ world, commander }: SaveEnvelope): SaveEnvelope => {
				const sold = transactAtStation({
					...input(commander.state),
					action: {
						type: "sell-commodity",
						commodity: WATER,
						quantity: 10,
					},
				});
				if (!sold.accepted) throw new Error(sold.reason);
				return { world, commander: { ...commander, state: sold.commander } };
			},
			adopt: (committed: SaveEnvelope) => {
				live = committed;
			},
		};
		backend.failNextWrite();
		expect(await store.commit(sale)).toBe("failed");
		expect(live.commander.state).toEqual(state);
		expect(await store.commit(sale)).toBe("committed");
		expect(await store.commit(sale)).toBe("stale");
		const reloaded = parseSave(serializeSave(live)).commander.state;
		expect(reloaded.cargo[WATER]).toBeUndefined();
		expect(reloaded.credits).toBeCloseTo(state.credits + 72, 9);
	});
});

describe("the survey", () => {
	const surveyed: DepositRow = { surveyedAt: T };

	test("shows ice, the water it will give and the core ore", () => {
		const ref = refOf(ring.ice);
		const contents = siteContents(siteWith({}), ref);
		const reading = surveyReading(contents, surveyed, T, 24);
		if (!reading) throw new Error("no reading");
		const s = contents.surfaceT;
		expect(surveyLine(reading, true)).toStartWith(
			`ICE ${s} T → WATER ${waterYieldT(s)} T · CORE SILICATE `,
		);
		const cut = surveyReading(
			contents,
			{ ...surveyed, water: 4, at: T },
			T,
			24,
		);
		if (!cut) throw new Error("no reading");
		expect(surveyLine(cut, true)).toStartWith(
			`ICE ${s - 5} T → WATER ${waterYieldT(s) - 4} T · `,
		);
		expect(cut.surfaceLeftT).toBe(s);
	});

	test("an ore rock reads as before", () => {
		const contents = siteContents(siteWith({}), refOf(ring.ore));
		const reading = surveyReading(contents, surveyed, T, 24);
		if (!reading) throw new Error("no reading");
		expect(surveyLine(reading, false)).toStartWith("METALLIC ");
		expect(surveyLine(reading, false)).not.toContain("WATER");
	});
});

describe("mining", () => {
	const cutFor = (
		rock: (typeof ring.rocks)[number],
		seconds: number,
		rows: Record<string, DepositRow> = {},
		rate = 4,
	) => {
		const rig = new MiningRig(rockHeightfields);
		const ref = refOf(rock);
		const origin = add(ref.pos, v3(0, 0, rock.radiusKm * 3));
		const facts = (): LaserFacts => ({
			now: T,
			ship: { pos: origin, vel: ref.vel },
			site: siteWith(rows),
			fired: [
				{
					muzzleIndex: 0,
					origin,
					aim: scale(sub(origin, ref.pos), -1 / (rock.radiusKm * 3)),
					grade: "E",
					extractionTPerS: rate,
				},
			],
			hold: { usedT: 0, capacityT: 100 },
			gear: { scoopRadiusKm: 0, scoopSpeedKms: 0 },
			energyE: 100,
		});
		for (let i = 0; i < seconds * 10; i++) {
			const { deposit } = rig.stepLaser(0.1, facts());
			if (deposit) rows[keyOf(deposit.rock)] = deposit.row;
		}
		const again = () => {
			rig.fragments = [];
			for (let i = 0; i < 20; i++) rig.stepLaser(0.1, facts());
		};
		return { rig, rows, ref, again };
	};
	test("an E laser at 4 t/s releases water at 1.6 t/s and leaves ore alone", () => {
		const { rig, rows, ref } = cutFor(ring.ice, 10.05);
		const water = rig.fragments.filter((f) => f.ore === "water").length;
		expect(water).toBe(16);
		expect(rows[keyOf(ref)]).toMatchObject({ water: 16 });
		expect(rows[keyOf(ref)].surface).toBeUndefined();
	});

	test("a metallic ring fragment still releases ore", () => {
		const { rig, rows, ref } = cutFor(ring.ore, 2.05);
		expect(rig.fragments.some((f) => f.ore === "water")).toBe(false);
		expect(rows[keyOf(ref)].surface).toBeGreaterThan(0);
		expect(rows[keyOf(ref)].water).toBeUndefined();
	});

	test("extraction stops at the water the ice holds, and partial work stays", () => {
		const rock = ring.ice;
		const full = waterYieldT(siteContents(siteWith({}), refOf(rock)).surfaceT);
		const ref = refOf(rock);
		const rows = { [keyOf(ref)]: debitWater(undefined, T, full - 2) };
		const { rig, again } = cutFor(rock, 5, rows);
		expect(rig.fragments.filter((f) => f.ore).length).toBe(2);
		expect(rows[keyOf(ref)].water).toBe(full);
		again();
		expect(rig.notice.text).toBe("ICE EXHAUSTED · WASTE ONLY");
		expect(reserveLeftT(siteWith(rows), ref, "water", T + 3600)).toBe(10);
	});

	test("cutting progress rounds down to whole tonnes", () => {
		const step = stepCut(beginCut(), "r", 1, 0.4, 2, 100);
		expect(step.ore).toBe(0);
		expect(stepCut(step.cut, "r", 1, 0.4, 0.6, 100).ore).toBe(1);
	});

	test("a water fragment lands in the general hold, past a full ore bay", () => {
		const rig = new MiningRig(rockHeightfields);
		const ref = refOf(ring.ice);
		rig.fragments = ["a", "b"].map((id) => ({
			id,
			rockId: ref.id,
			ore: "water" as const,
			offset: v3(),
			ejectVel: v3(),
			bornAt: T,
			expiresAt: T + 60,
		}));
		const { scoopedNames } = rig.stepLaser(0, {
			now: T,
			ship: { pos: ref.pos, vel: ref.vel },
			site: siteWith({}),
			fired: [],
			hold: { usedT: 3000, capacityT: 3000 },
			waterHold: { usedT: 39, capacityT: 40 },
			gear: { scoopRadiusKm: 0.2, scoopSpeedKms: 0.1 },
			energyE: 100,
		});
		expect(scoopedNames).toEqual([WATER]);
		expect(rig.notice.text).toBe("HOLD FULL · FRAGMENT LEFT");
	});
});
