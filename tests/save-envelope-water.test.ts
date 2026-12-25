import { describe, expect, test } from "bun:test";
import {
	accountOf,
	type CommodityAccount,
	encodeAccount,
} from "../src/commodity-pools";
import { deathWreckRow } from "../src/death-wreck";
import { depositKey, type DepositRow } from "../src/deposit-state";
import { generateGalaxy } from "../src/galaxy";
import { liveFields, liveRocks } from "../src/live-fields";
import { fnv1a } from "../src/rng";
import {
	newCommanderRecord,
	parseSave,
	type SaveRecordBody,
	serializeSave,
} from "../src/save-envelope";
import { newCommander, scoopCargo } from "../src/station-commerce";
import { generateContents } from "../src/system";
import { WATER } from "../src/water";
import { newWorld, withDeathWreck, type WorldState } from "../src/world-state";

const SEED = 0x5ee11e;
const loaded = (...goods: string[]) => {
	let state = newCommander("courier");
	for (const good of goods) state = scoopCargo(state, good, 4, 0).commander;
	return { ...newCommanderRecord("courier"), state };
};
const save = (commander = loaded(), world: WorldState = newWorld(SEED)) =>
	serializeSave({ world, commander });
type Body = Omit<SaveRecordBody, "integrity">;
const reseal = (
	record: SaveRecordBody,
	version: number,
	edit: (body: any) => void = () => {},
) => {
	const { integrity: _, ...rest } = JSON.parse(JSON.stringify(record));
	const body = { ...(rest as Body), saveSchemaVersion: version };
	edit(body);
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
};

const withGalaxy = (patch: object): WorldState => {
	const world = newWorld(SEED);
	return {
		...world,
		gameTime: 100,
		galaxies: world.galaxies.map((g, i) => (i === 0 ? { ...g, ...patch } : g)),
	};
};
const deposits = (row: DepositRow) => {
	for (const record of generateGalaxy(SEED, 0).systems) {
		const plan = liveFields(record, generateContents(record))[0];
		if (!plan) continue;
		const key = depositKey(
			record.index,
			plan.id,
			liveRocks(record, plan)[0].slot,
		);
		return withGalaxy({ deposits: { rows: { [key]: row } } });
	}
	throw new Error("no field");
};
const wreckOf = (...goods: string[]) => {
	for (let gameTime = 100; gameTime < 400; gameTime++) {
		const row = deathWreckRow(
			{ ...newWorld(SEED), gameTime },
			loaded(...goods),
			"destroyed",
		);
		const kept = row?.containers.map((c) => c.id) ?? [];
		if (goods.every((g) => kept.includes(g)))
			return withDeathWreck({ ...newWorld(SEED), gameTime }, 0, row, gameTime);
	}
	throw new Error("no wreck kept every good");
};

describe("cargo water", () => {
	test("needs schema 25", () => {
		const record = save(loaded(WATER));
		expect(parseSave(reseal(record, 25)).commander.state.cargo[WATER]).toBe(4);
		expect(() => parseSave(reseal(record, 24))).toThrow(
			/Water requires whole tonnes in schema 25/,
		);
	});

	test("needs whole tonnes", () => {
		const record = reseal(save(loaded(WATER)), 25, (b) => {
			b.commander.state.cargo[WATER] = 1.5;
		});
		expect(() => parseSave(record)).toThrow(
			/Water requires whole tonnes in schema 25/,
		);
	});

	test("other cargo in an older record still loads", () => {
		const record = reseal(save(loaded("Food")), 24);
		expect(parseSave(record).commander.state.cargo.Food).toBe(4);
	});
});

describe("accounting water", () => {
	const account = accountOf(newCommander("courier"));
	const nothing = { heldMass: 0n, knownMass: 0n, cost: 0n, legacyCost: 0n };
	const carrying = [
		{ ...account, basis: { [WATER]: nothing } },
		{
			...account,
			pools: {
				...account.pools,
				[WATER]: { ...account.pools[WATER], totalMass: 5n },
			},
		},
		{
			...account,
			pools: {
				...account.pools,
				[WATER]: { ...account.pools[WATER], unrecoveredCost: 5n },
			},
		},
	];

	test("a basis, a pool mass or a pool cost alone is refused before schema 25", () => {
		for (const water of carrying as unknown as CommodityAccount[]) {
			const record = reseal(save(), 24, (b) => {
				b.commander.state.accounting = encodeAccount(water);
			});
			expect(() => parseSave(record)).toThrow(
				/legacy accounting contains water/,
			);
		}
	});
});

describe("world water", () => {
	const old = (world: WorldState) => () =>
		parseSave(reseal(save(loaded(), world), 24));

	test("a water debit is refused before schema 25", () => {
		const world = deposits({ water: 3, at: 100 });
		expect(old(world)).toThrow(/legacy world contains water/);
		expect(() => parseSave(save(loaded(), world))).not.toThrow();
	});

	test("a wreck holding water among other goods is refused", () => {
		expect(old(wreckOf("Food", WATER))).toThrow(/legacy world contains water/);
	});

	test("an older world without water loads", () => {
		expect(old(deposits({ surface: 3, at: 100 }))).not.toThrow();
		expect(old(wreckOf("Food"))).not.toThrow();
	});
});
