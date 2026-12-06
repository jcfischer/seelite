/**
 * #89's D5: a save is `{ world, commander }` under **one** integrity hash.
 *
 * The obligations here are that node's, numbered as it numbered them: the
 * round trip across the commander boundary (1), the hash spanning both halves
 * so a graft fails (2), version refusal that leaves the record readable (4),
 * and truncation/graft failing distinguishably rather than reading as absent
 * rows (5).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { arcAction } from "../src/arc-journal";
import { emptyRequests, type RequestsState } from "../src/requests";
import {
	bindStep,
	envelope as arcEnvelope,
	finish,
	opened,
	sealed,
} from "./helpers/arc-journal";
import { pairLegacyWorldFixture } from "./legacy-world-fixture";
import { carrierKey, localCarrierIdOfKey } from "../src/carrier-key";
import { fnv1a } from "../src/rng";
import { recordTrade } from "../src/deficits";
import { HOLD_REFERENCE_T } from "../src/market";
import {
	type CommanderRecord,
	newCommanderRecord,
	parseSave,
	LEGACY_SAVE_SCHEMA_VERSIONS,
	SAVE_SCHEMA_VERSION,
	serializeSave,
} from "../src/save-envelope";
import { withFirst } from "../src/music-firsts";
import { LOCAL_CARRIER_ID } from "../src/station";
import { restoreWorld } from "../src/sim";
import {
	enumerateCarriers,
	newWorld,
	setDeficits,
	visit,
	WORLD_GENERATOR_VERSION,
} from "../src/world-state";

function legacySaveFixture(raw: unknown): any {
	const o = structuredClone(raw) as any;
	delete o.commander.state.accounting;
	delete o.commander.requests.arcsById;
	o.world.worldSchemaVersion = 3;
	for (const env of o.world.galaxies) delete env.capabilityTime;
	const { integrity: old, ...worldBody } = o.world;
	o.world = { ...worldBody, integrity: fnv1a(JSON.stringify(worldBody)) };
	const { integrity, ...body } = o;
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
}
const SEED = 0x5ee11e;
const KEY = carrierKey(3, LOCAL_CARRIER_ID.trade);

/** A world with something in it, so an absent row and a dropped row differ. */
const world = () => {
	const w = visit(newWorld(SEED), 0, 3);
	return setDeficits(
		w,
		0,
		recordTrade({}, KEY, {
			goodName: "Food",
			units: 20,
			gameTimeMin: 100,
			holdT: HOLD_REFERENCE_T,
		}),
		6000,
	);
};

/** A commander who has been somewhere and bought something. */
const commander = (): CommanderRecord => {
	const base = newCommanderRecord("courier", { permadeath: true });
	return {
		...base,
		state: { ...base.state, credits: 742, cargo: { Food: 11 } },
		galaxyIndex: 0,
		systemIndex: 3,
		dockedAt: KEY,
		chargeAu: 7.5,
		flight: {
			pos: [1, 2, 3],
			vel: [-0.5, 0, 0.25],
			orientation: [0, 0, 0, 1],
			regime: "cruise",
			throttle: 1,
			rates: [0.1, -0.2, 0.3],
		},
	};
};

describe("#89 D5 — the save envelope", () => {
	test("a version-7 docked save retains its shipyard key and deficit after host relocation", () => {
		// Serialized by the unmodified version-7 code from a dock-consistent
		// state before #590. System 92's
		// shipyard orbited planet-4 then; the new host is planet-2. The saved
		// deficit and dockedAt both name the carrier key, never its old position.
		// This checks parse/migration and the regenerated host, not Game's
		// load-time ship placement.
		const raw = JSON.parse(
			readFileSync(
				new URL(
					"./fixtures/save-generator-v7-relocated-shipyard.json",
					import.meta.url,
				),
				"utf8",
			),
		);
		expect(raw.world.worldGeneratorVersion).toBe(7);
		const loaded = parseSave(raw);
		const key = carrierKey(92, LOCAL_CARRIER_ID.shipyard);
		expect(raw.commander.ladders.visited[0].systems).toContain(92);
		expect(raw.commander.ladders.visited[0].stations).toContain(key);
		expect(loaded.world.worldGeneratorVersion).toBe(WORLD_GENERATOR_VERSION);
		expect(loaded.commander.dockedAt).toBe(key);
		expect(loaded.commander.ladders.visited[0]?.stations).toContain(key);
		expect(loaded.world.galaxies[0].deficits[key]).toBeDefined();
		const restored = restoreWorld(47, 0, 92, loaded.world.gameTime);
		const shipyard = restored.system.contents.stations.find(
			(station) => station.localCarrierId === LOCAL_CARRIER_ID.shipyard,
		);
		expect(shipyard?.id).toBe(LOCAL_CARRIER_ID.shipyard);
		expect(shipyard?.parentId).toBe("planet-2");
	});

	test("localCarrierIdOfKey resolves a dockedAt key back to the station that made it", () => {
		// Node #658: `restoreDockedAt` splits the key and finds the station by
		// its local carrier id. This row proves the split and the lookup agree.
		const key = carrierKey(42, LOCAL_CARRIER_ID.trade);
		const localId = localCarrierIdOfKey(key);
		expect(localId).toBe(LOCAL_CARRIER_ID.trade);
		const restored = restoreWorld(47, 0, 42, 0);
		const station = restored.system.contents.stations.find(
			(s) => s.localCarrierId === localId,
		);
		expect(station).toBeDefined();
		expect(station?.type).toBe("trade");
	});

	test("obligation 1: every field of both halves survives a round trip", () => {
		const save = { world: world(), commander: commander() };
		const back = parseSave(serializeSave(save));
		expect(back.commander).toMatchObject(save.commander);
		expect(back.world.gameTime).toBe(6000);
		expect(back.world.galaxies[0].visited).toEqual([3]);
		expect(back.world.galaxies[0].deficits[KEY]?.goods.Food).toBeCloseTo(
			20,
			10,
		);
	});

	test("obligation 2: the hash spans both halves, so a graft fails", () => {
		const a = serializeSave({ world: world(), commander: commander() }) as {
			world: unknown;
			commander: unknown;
		};
		const other = { ...commander(), credits: 1, chargeAu: 0.5 };
		const b = serializeSave({ world: world(), commander: other }) as {
			commander: unknown;
		};
		// Each half loads on its own. It is the *pair* that is refused — which
		// is the only thing that makes D5's one-hash-over-two-halves mean
		// anything, and a per-half hash would permit exactly this.
		expect(() => parseSave({ ...a, commander: b.commander })).toThrow(
			/integrity/i,
		);
		expect(() => parseSave(a)).not.toThrow();
	});

	test("the outer checksum fails before either malformed half is parsed", () => {
		const raw = serializeSave({ world: world(), commander: commander() });
		for (const patch of [
			{ commander: { state: { hull: "battlecruiser" } } },
			{ world: { worldSchemaVersion: 5 } },
		])
			expect(() => parseSave({ ...raw, ...patch })).toThrow(
				/^save: integrity check failed/,
			);
	});

	test("obligation 4: a version mismatch refuses, and the record is untouched", () => {
		const raw = serializeSave({
			world: world(),
			commander: commander(),
		}) as Record<string, unknown>;
		const before = structuredClone(raw);
		const stale = { ...raw, saveSchemaVersion: 999 };
		expect(() => parseSave(stale)).toThrow(/saveSchemaVersion/);
		// **Proven non-destructive, not merely proven to throw** (#89's wording).
		// The refusal is the only path by which a player can still export the
		// save, so a parser that normalised in place would destroy it.
		expect(raw).toEqual(before);
		expect(() => parseSave(raw)).not.toThrow();
	});

	test("a save holding a version-6 world loads, and the record is untouched (#351)", () => {
		// The player's path to the generator migration: the envelope's hash is
		// over the version-6 body as stored, and the relabel happens on a copy.
		const w = world();
		w.worldGeneratorVersion = 6;
		const raw = legacySaveFixture({
			...serializeSave({ world: w, commander: commander() }),
			saveSchemaVersion: 17,
		});
		const before = structuredClone(raw);
		const loaded = parseSave(raw);
		expect(loaded.world.worldGeneratorVersion).toBe(WORLD_GENERATOR_VERSION);
		expect(
			loaded.world.galaxies.map(({ capabilityTime, ...env }) => env),
		).toEqual(w.galaxies.map(({ capabilityTime, ...env }) => env));
		expect(
			loaded.world.galaxies.every(
				(env) => env.capabilityTime.genesisAt === w.gameTime,
			),
		).toBe(true);
		expect(raw).toEqual(before);
		expect(raw.world.worldGeneratorVersion).toBe(6);
	});

	test("obligation 5: truncation and graft fail distinguishably — at the top level", () => {
		// **Named for what it shows.** A *missing half* is caught before the
		// hash and reports which half; a truncation *inside* a half is caught by
		// the hash and reports the checksum, because a 32-bit FNV-1a knows the
		// bytes changed and nothing about how. The message says so rather than
		// naming a graft it cannot establish, which is what it did for a round.
		const raw = serializeSave({
			world: world(),
			commander: commander(),
		}) as Record<string, unknown>;
		const truncated: Record<string, unknown> = { ...raw };
		delete truncated.commander;
		expect(() => parseSave(truncated)).toThrow(/commander/);
		// Not "reads as absent rows": a missing commander is an error, never a
		// fresh one.
		expect(() => parseSave({ ...raw, world: undefined })).toThrow(/world/);
	});

	test("the commander record refuses a hull the roster does not have", () => {
		const raw = serializeSave({
			world: world(),
			commander: commander(),
		}) as Record<string, unknown>;
		const bad = structuredClone(raw) as {
			commander: { state: { hull: string } };
		};
		bad.commander.state.hull = "battlecruiser";
		// The integrity hash catches the edit first; that is the point — but a
		// hand-built record with no hash must still be refused on the field.
		expect(() => parseSave(bad)).toThrow(/integrity|hull/i);
		expect(() =>
			parseSave(
				serializeSave({
					world: world(),
					commander: {
						...commander(),
						state: { ...commander().state, hull: "battlecruiser" as never },
					},
				}),
			),
		).toThrow(/hull/);
	});

	test("the commander record refuses a cargo key that is not a commodity", () => {
		// #443. The quantity was validated and the name was not, so a good the
		// table does not have survived the load and threw the first time
		// anything asked what unit it was in — which since the hold projection
		// is every console update while docked. Refused at the boundary, the
		// way the hull two rows above is.
		expect(() =>
			parseSave(
				serializeSave({
					world: world(),
					commander: {
						...commander(),
						state: { ...commander().state, cargo: { Unobtainium: 3 } },
					},
				}),
			),
		).toThrow(/is not a commodity/);
		// The control: the same shape with a real good loads.
		expect(() =>
			parseSave(
				serializeSave({
					world: world(),
					commander: {
						...commander(),
						state: { ...commander().state, cargo: { Textiles: 3 } },
					},
				}),
			),
		).not.toThrow();
	});

	test("obligation 3: the save's size is bounded by the carrier count", () => {
		// #89's obligation 3, and **the count is the load-bearing half**: a
		// generator change that collided two carrier keys would shrink the store
		// while every byte figure still looked healthy, and `parseWorld` cannot
		// see it — a collided row is a perfectly well-formed row that happens to
		// have overwritten another.
		//
		// **This is the one-galaxy tier, not T1.** Saturating all eight takes
		// about a minute, which is not a thing to put on every push; the
		// saturated ceiling is `scripts/measure-save-size.ts`'s and is run by
		// hand. Which half is gated and which is an instrument is stated here
		// rather than left for a reader to infer (the map's constraint from
		// #28).
		let w = newWorld(SEED);
		const keys = [...enumerateCarriers(SEED, 0)].map((c) => c.key);
		const env = w.galaxies[0];
		for (const key of keys)
			env.deficits[key] = { goods: { Food: -63.4 }, updatedAt: 0 };
		w = { ...w, galaxies: w.galaxies.map((e, i) => (i === 0 ? env : e)) };
		expect(Object.keys(env.deficits).length).toBe(keys.length);
		const sizeOf = (rows: number) => {
			const cut = { ...env, deficits: {} as typeof env.deficits };
			for (const key of keys.slice(0, rows))
				cut.deficits[key] = { goods: { Food: -63.4 }, updatedAt: 0 };
			return JSON.stringify(
				serializeSave({
					world: {
						...w,
						galaxies: w.galaxies.map((e, i) => (i === 0 ? cut : e)),
					},
					commander: commander(),
				}),
			).length;
		};
		// **The size is linear in the row count, which is the claim #89's tiers
		// rest on.** A byte ceiling asserted here would be this test predicting
		// the instrument's answer, and a prediction stated as a measurement is
		// what `economy-trade.md` already got wrong once; the saturated figure
		// belongs to the script and nowhere else. What is checkable without
		// re-running it is the shape: halve the rows, halve the growth.
		const empty = sizeOf(0);
		const half = sizeOf(Math.floor(keys.length / 2)) - empty;
		const full = sizeOf(keys.length) - empty;
		expect(full / half).toBeGreaterThan(1.9);
		expect(full / half).toBeLessThan(2.1);
		const json = JSON.stringify(
			serializeSave({ world: w, commander: commander() }),
		);
		expect(
			parseSave(JSON.parse(json)).world.galaxies[0].deficits[keys[0]],
		).toBeTruthy();
	});

	test("an index that parses but cannot be restored is refused here", () => {
		// `restoreWorld` throws on a galaxy outside 0..7 or a system the galaxy
		// does not have, and the boot builds the game from what `parseSave`
		// returns — so a record that parses and then will not restore is one
		// that kills every boot at that origin. `importSlot` validates a file
		// with `parseSave` and nothing else, which makes an imported file the
		// way in. Finite is not enough.
		const bad = (patch: Record<string, unknown>) =>
			serializeSave({
				world: world(),
				commander: { ...commander(), ...patch } as CommanderRecord,
			});
		expect(() => parseSave(bad({ galaxyIndex: 8 }))).toThrow(/galaxy index/);
		expect(() => parseSave(bad({ galaxyIndex: -1 }))).toThrow(/galaxy index/);
		expect(() => parseSave(bad({ galaxyIndex: 1.5 }))).toThrow(/galaxy index/);
		expect(() => parseSave(bad({ systemIndex: -1 }))).toThrow(/system index/);
		expect(() => parseSave(bad({ systemIndex: 2.5 }))).toThrow(/system index/);
		expect(() => parseSave(bad({ systemIndex: 256 }))).toThrow(/system index/);
		expect(() => parseSave(bad({ systemIndex: 999 }))).toThrow(/system index/);
	});

	test("permadeath round-trips, and a new commander defaults to off", () => {
		expect(newCommanderRecord("courier").permadeath).toBe(false);
		const save = {
			world: world(),
			commander: { ...commander(), permadeath: true },
		};
		expect(parseSave(serializeSave(save)).commander.permadeath).toBe(true);
	});

	test("a docked-at that is not a carrier key is refused", () => {
		expect(() =>
			parseSave(
				serializeSave({
					world: world(),
					commander: { ...commander(), dockedAt: carrierKey(3, "") },
				}),
			),
		).toThrow(/carrier key/);
	});
});

/** Re-seal a serialized envelope after an edit, as its writer would have. */
const resealed = (
	raw: unknown,
	edit: (body: Record<string, any>) => void,
): unknown => {
	const { integrity: _, ...body } = JSON.parse(JSON.stringify(raw));
	edit(body);
	if (body.saveSchemaVersion < 18) {
		body.world.worldGeneratorVersion = 10;
		return legacySaveFixture(body);
	}
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
};

test("an omitted dockedAt is truncated rather than an undocked commander", () => {
	const raw = serializeSave({ world: world(), commander: commander() });
	const truncated = resealed(raw, (body) => {
		delete body.commander.dockedAt;
	});
	expect(() => parseSave(truncated)).toThrow(/carrier key/);
	const undocked = resealed(raw, (body) => {
		body.commander.dockedAt = null;
	});
	expect(parseSave(undocked).commander.dockedAt).toBeNull();
});

test("commander producer and cargo key order cannot change serialized bytes", () => {
	const save = { world: world(), commander: commander() };
	const { flight, ...record } = save.commander;
	const { hull, ...state } = save.commander.state;
	const a = serializeSave({
		...save,
		commander: {
			...save.commander,
			state: { ...save.commander.state, cargo: { Food: 11, Textiles: 3 } },
		},
	});
	const b = serializeSave({
		...save,
		commander: {
			flight,
			...record,
			state: { hull, ...state, cargo: { Textiles: 3, Food: 11 } },
		},
	});
	expect(JSON.stringify(a)).toBe(JSON.stringify(b));
	expect(parseSave(a).commander.state.cargo).toEqual({ Food: 11, Textiles: 3 });
});

// Node #943 (#936 D4): the transaction sequence number on the commander record.
describe("#936 D4 — txSeq in the save envelope", () => {
	const save = () => ({ world: world(), commander: commander() });

	test("txSeq arrived at 16, which is read beside 15", () => {
		expect(SAVE_SCHEMA_VERSION).toBe(23);
		expect(LEGACY_SAVE_SCHEMA_VERSIONS).toContain(15);
	});

	test("a new commander starts at 0", () => {
		expect(newCommanderRecord("courier").txSeq).toBe(0);
	});

	test("txSeq round-trips, and the hash covers it", () => {
		const record = { ...commander(), txSeq: 7 };
		expect(
			parseSave(serializeSave({ ...save(), commander: record })).commander
				.txSeq,
		).toBe(7);
		// The field is in the hashed body: two records differing only in txSeq
		// serialize to different bytes, so a swapped-in txSeq fails the hash.
		const bytes = serializeSave({ ...save(), commander: record }) as {
			commander: { txSeq: number };
			integrity: number;
		};
		// Edited without re-sealing: the stored checksum still describes the
		// bytes with txSeq 7, so a swapped-in value fails the hash rather than
		// riding through it.
		const tampered = structuredClone(bytes) as {
			commander: { txSeq: number };
		};
		tampered.commander.txSeq = 8;
		expect(() => parseSave(tampered)).toThrow(/integrity/i);
	});

	test("a v15 record loads with txSeq 0", () => {
		const v15 = resealed(serializeSave(save()), (body) => {
			body.saveSchemaVersion = 15;
			delete body.commander.txSeq;
		});
		expect(parseSave(v15).commander.txSeq).toBe(0);
	});

	test("a v15 record carrying txSeq was assembled, and is refused", () => {
		const grafted = resealed(serializeSave(save()), (body) => {
			body.saveSchemaVersion = 15;
		});
		expect(() => parseSave(grafted)).toThrow(
			'saveSchemaVersion 15 cannot contain "txSeq"',
		);
	});

	test("a v16 record without txSeq is truncated, and is refused", () => {
		const truncated = resealed(serializeSave(save()), (body) => {
			delete body.commander.txSeq;
		});
		expect(() => parseSave(truncated)).toThrow(/txSeq/);
	});

	test("a negative, fractional or unsafe txSeq fails parseSave", () => {
		for (const bad of [-1, 2.5, 2 ** 53]) {
			const raw = resealed(serializeSave(save()), (body) => {
				body.commander.txSeq = bad;
			});
			expect(() => parseSave(raw)).toThrow(/txSeq/);
		}
	});
});

describe("the saved music firsts (#589 D13, node #771)", () => {
	const commander = () => newCommanderRecord("courier");

	test("the set survives a round trip", () => {
		const c = {
			...commander(),
			musicFirsts: withFirst(withFirst([], "holst-mars"), "hull-bought"),
		};
		const back = parseSave(serializeSave({ world: newWorld(7), commander: c }));
		expect(back.commander.musicFirsts).toEqual(["hull-bought", "holst-mars"]);
	});

	test("a record written without the field loads with the empty set: no migration", () => {
		const raw = serializeSave({ world: newWorld(7), commander: commander() });
		expect(JSON.stringify(raw)).not.toContain("musicFirsts");
		expect(parseSave(raw).commander.musicFirsts).toEqual([]);
	});
});

describe("raider cash in the save (node #1338)", () => {
	const withCash = (raiderCash: unknown) => {
		const base = commander();
		return {
			...base,
			state: { ...base.state, raiderCash },
		} as unknown as CommanderRecord;
	};
	const load = (raiderCash: unknown) =>
		parseSave(
			serializeSave({ world: world(), commander: withCash(raiderCash) }),
		).commander.state.raiderCash;
	const loadRaw = (raiderCash: unknown) => {
		const raw = structuredClone(
			serializeSave({ world: world(), commander: commander() }),
		) as any;
		raw.commander.state.raiderCash = raiderCash;
		const { integrity, ...body } = raw;
		return parseSave({ ...body, integrity: fnv1a(JSON.stringify(body)) });
	};
	const AWARDED = { "1/3:raider-00": 2, "0/3:raider-01": 0 };

	test("a pending total and its ledger round-trip, in a canonical key order", () => {
		const forward = serializeSave({
			world: world(),
			commander: withCash({ pendingCr: 7, awarded: AWARDED }),
		});
		const reversed = serializeSave({
			world: world(),
			commander: withCash({
				pendingCr: 7,
				awarded: Object.fromEntries(Object.entries(AWARDED).reverse()),
			}),
		});
		expect(JSON.stringify(reversed)).toBe(JSON.stringify(forward));
		const back = parseSave(forward).commander.state.raiderCash;
		expect(back).toEqual({ pendingCr: 7, awarded: AWARDED });
		expect(Object.keys(back?.awarded ?? {})).toEqual([
			"0/3:raider-01",
			"1/3:raider-00",
		]);
	});

	test("a pending total with an empty ledger, and a ledger with nothing pending, both persist", () => {
		expect(load({ pendingCr: 5, awarded: {} })).toEqual({
			pendingCr: 5,
			awarded: {},
		});
		expect(load({ pendingCr: 0, awarded: AWARDED })).toEqual({
			pendingCr: 0,
			awarded: AWARDED,
		});
	});

	test("an empty record writes no bytes, and an absent one loads as nothing", () => {
		expect(load({ pendingCr: 0, awarded: {} })).toBeUndefined();
		expect(load(undefined)).toBeUndefined();
		const bytes = JSON.stringify(
			serializeSave({
				world: world(),
				commander: withCash({ pendingCr: 0, awarded: {} }),
			}),
		);
		expect(bytes).not.toContain("raiderCash");
	});

	test("a malformed record is refused by name", () => {
		expect(() => loadRaw("x")).toThrow(
			/commander\.state\.raiderCash is not an object/,
		);
		for (const pendingCr of [-1, 1.5, "7", null])
			expect(() =>
				load({ pendingCr, awarded: { "0/3:raider-00": 0 } }),
			).toThrow(/raiderCash: pendingCr is not a whole number/);
		expect(() => load({ pendingCr: -1, awarded: {} })).toThrow(
			/raiderCash: pendingCr is not a whole number/,
		);
		expect(() => loadRaw({ pendingCr: 1, awarded: [] })).toThrow(
			/commander\.state\.raiderCash\.awarded is not an object/,
		);
		for (const [key, ordinal] of [
			["raider-00", 1],
			["x/3:raider-00", 1],
			["0/raider-00", 1],
			["0/3:raider-00", -1],
			["0/3:raider-00", 0.5],
			["0/3:raider-00", "1"],
		] as const)
			expect(() => load({ pendingCr: 0, awarded: { [key]: ordinal } })).toThrow(
				new RegExp(
					`raiderCash: ${key.replace(/\W/g, ".")} is not a paid instance`,
				),
			);
	});
});

describe("the arc journal in the save (node #1342)", () => {
	const wire = (requests: RequestsState) =>
		JSON.parse(JSON.stringify(serializeSave(arcEnvelope(requests))));
	const reseal = (raw: { integrity?: unknown }) => {
		const { integrity: _, ...body } = raw;
		pairLegacyWorldFixture(body);
		return sealed(body);
	};
	const legacy = (version: number, requests: unknown) => {
		const raw = wire(finish(emptyRequests(), "origin"));
		raw.saveSchemaVersion = version;
		raw.commander.requests = requests;
		return { ...raw };
	};

	test("a legacy save whose journal is not an object is refused by name", () => {
		const raw = legacy(22, []);
		const { integrity: _, ...body } = raw;
		expect(() => parseSave(sealed(body))).toThrow(
			"save: Requests journal is not an object",
		);
	});

	test("a legacy journal carrying arcsById is refused by name", () => {
		const raw = wire(finish(emptyRequests(), "origin"));
		raw.saveSchemaVersion = 22;
		const { integrity: _, ...body } = raw;
		expect(() => parseSave(sealed(body))).toThrow(
			"save: legacy Requests journal cannot contain arcsById",
		);
		delete body.commander.requests.arcsById;
		expect(parseSave(sealed(body)).commander.requests.arcsById).toEqual({});
	});

	test("arcs are written in id order whatever order they were added in", () => {
		const receipt = (question: string) => ({
			status: "answered" as const,
			question,
			answer: "Found.",
			stepCount: 0,
		});
		const requests = {
			...emptyRequests(),
			arcsById: { b: receipt("B?"), a: receipt("A?") },
		};
		const written = serializeSave(arcEnvelope(requests)) as unknown as {
			commander: { requests: { arcsById: Record<string, unknown> } };
		};
		expect(Object.keys(written.commander.requests.arcsById)).toEqual([
			"a",
			"b",
		]);
	});

	test("a schema 4 journal with a reported job lifts its cargo into an operand", () => {
		const requests = finish(emptyRequests(), "origin");
		const raw = wire(requests);
		raw.saveSchemaVersion = 4;
		raw.commander.state.ownedEquipment = [];
		delete raw.commander.state.loadout;
		delete raw.commander.sweepReadings;
		delete raw.commander.firstDay;
		delete raw.commander.ladders;
		delete raw.commander.flight?.rates;
		delete raw.commander.txSeq;
		const terms = raw.commander.requests.byId.origin.terms;
		terms.goodName = terms.operand.goodName;
		terms.tonnes = terms.operand.tonnes;
		terms.entrusted = terms.operand.entrusted;
		delete terms.operand;
		const loaded = parseSave(reseal(raw)).commander.requests;
		expect(loaded.byId.origin.terms.operand).toEqual(
			requests.byId.origin.terms.operand,
		);
		expect(loaded.arcsById).toEqual({});
	});

	test("open, stepping, answered and dropped arcs round trip through the save", () => {
		let requests = finish(opened(), "other");
		requests = opened(requests, "other");
		requests = bindStep(requests, "origin", "step");
		requests = finish(requests, "third");
		requests = opened(requests, "third");
		requests = arcAction(requests, {
			kind: "answer",
			id: "third",
			answer: "Found.",
		}).state;
		requests = finish(requests, "fourth");
		requests = opened(requests, "fourth");
		requests = arcAction(requests, { kind: "drop", id: "fourth" }).state;
		expect(Object.values(requests.arcsById).map((arc) => arc.status)).toEqual([
			"open",
			"open",
			"answered",
			"dropped",
		]);
		const back = parseSave(serializeSave(arcEnvelope(requests)));
		expect(back.commander.requests).toEqual(requests);
	});

	test("an open arc whose lead names a station the galaxy lacks is refused", () => {
		const raw = wire(opened());
		raw.commander.requests.arcsById.origin.current.requester = {
			galaxyIndex: 0,
			carrierKey: "3:station-missing",
		};
		expect(() => parseSave(reseal(raw))).toThrow(
			"save: Requests arc lead station 3:station-missing does not exist in galaxy 0",
		);
	});
});

describe("legacy request journals", () => {
	const withoutRequests = (raw: any) => {
		const { integrity: _, ...body } = raw;
		delete body.commander.requests;
		return { ...body, integrity: fnv1a(JSON.stringify(body)) };
	};

	const legacy = (version: 2 | 3, requests?: unknown) => {
		const raw = serializeSave({ world: world(), commander: commander() });
		return resealed(raw, (body) => {
			body.saveSchemaVersion = version;
			body.commander.state.ownedEquipment = [];
			delete body.commander.state.loadout;
			delete body.commander.sweepReadings;
			delete body.commander.firstDay;
			delete body.commander.ladders;
			delete body.commander.flight.rates;
			delete body.commander.txSeq;
			if (requests === undefined) delete body.commander.requests;
			else body.commander.requests = requests;
		});
	};

	test("schema 2 reads as an empty journal", () => {
		expect(
			parseSave(withoutRequests(legacy(2, {}))).commander.requests,
		).toEqual(emptyRequests());
	});

	test("schema 3 migrates an empty journal and refuses a populated one", () => {
		expect(
			parseSave(legacy(3, { byId: {}, leadsById: {}, trackedRequestId: null }))
				.commander.requests,
		).toEqual(emptyRequests());
		expect(() =>
			parseSave(legacy(3, { byId: { x: { offerId: "x" } }, leadsById: {} })),
		).toThrow(/retired fixture trial/);
	});
});
