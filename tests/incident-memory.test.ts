import { expect, test } from "bun:test";
import { incident } from "./helpers/shipment-incident";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import { holdingsAfterDeath } from "../src/holdings";
import {
	incidentMemoryLines,
	rememberIncident,
	transferIncidentCopy,
} from "../src/incident-memory";

const fixtureWorld = incident(47, 2).lost;
const fixture = () => {
	const save: SaveEnvelope = {
		world: structuredClone(fixtureWorld),
		commander: newCommanderRecord("courier"),
	};
	return save;
};
const roundTrip = (s: SaveEnvelope) => parseSave(serializeSave(s));
function learned() {
	const save = fixture();
	const row = save.world.galaxies[0].missingShipment!;
	save.world = rememberIncident(save.world, 0, {
		facts: [
			{
				id: "fire",
				source: "Mara",
				atS: row.binding.lossAtS,
				knower: "Mara",
				subject: "incoming fire",
			},
		],
		copies: ["fire"],
		contacts: [{ name: "Mara", fact: "fire", atS: save.world.gameTime }],
		promises: [
			{
				id: "home",
				kind: "passage",
				subject: "Mara",
				beneficiary: "Mara",
				destination: "home station",
				atS: save.world.gameTime,
				status: "pending",
			},
		],
		receipts: [],
	});
	return save;
}
test("legacy absence and partial knowledge with pending passage survive a galaxy switch", () => {
	expect(roundTrip(fixture()).world).toEqual(fixture().world);
	const save = learned();
	save.commander.galaxyIndex = 1;
	const restored = roundTrip(save);
	expect(restored.world.galaxies[0].missingShipment!.memory).toEqual(
		save.world.galaxies[0].missingShipment!.memory,
	);
	expect(
		incidentMemoryLines(restored.world.galaxies[0].missingShipment!),
	).toEqual([
		"Mara: incoming fire (Mara, observed " +
			save.world.galaxies[0].missingShipment!.binding.lossAtS +
			" s).",
		"Passage for Mara to home station: pending.",
	]);
});
test("losing the local copy preserves an independent witness and promise through death", () => {
	const save = learned();
	const checkpoint = roundTrip(save);
	save.world = transferIncidentCopy(save.world, {
		galaxy: 0,
		fact: "fire",
		buyer: "refinery",
		atS: save.world.gameTime,
		paidCr: 12,
		exclusive: true,
	});
	const restored = holdingsAfterDeath(
		checkpoint.commander,
		roundTrip(save),
		"destroyed",
		undefined,
		checkpoint.world,
	);
	const memory = restored.world.galaxies[0].missingShipment!.memory!;
	expect(memory.copies).toEqual([]);
	expect(memory.facts[0].knower).toBe("Mara");
	expect(memory.receipts).toHaveLength(1);
	expect(memory.promises[0].status).toBe("pending");
	expect(
		incidentMemoryLines(restored.world.galaxies[0].missingShipment!)[0],
	).toContain("Mara: incoming fire");
	expect(
		transferIncidentCopy(restored.world, {
			galaxy: 0,
			fact: "fire",
			buyer: "refinery",
			atS: save.world.gameTime,
			paidCr: 12,
			exclusive: true,
		}),
	).toBe(restored.world);
});
for (const [name, mutate] of Object.entries({
	time: (m: any) => {
		m.facts[0].atS = Infinity;
	},
	reference: (m: any) => {
		m.contacts[0].fact = "missing";
	},
	custody: (m: any) => {
		m.copies.push("missing");
	},
	duplicate: (m: any) => {
		m.receipts.push(m.receipts[0]);
	},
	contradictory: (m: any) => {
		m.promises.push({ ...m.promises[0], destination: "elsewhere" });
	},
	generation: (m: any) => {
		m.incidentId = "old voyage";
	},
}))
	test(`refuses ${name} without altering the source`, () => {
		const save = learned();
		save.world = transferIncidentCopy(save.world, {
			galaxy: 0,
			fact: "fire",
			buyer: "refinery",
			atS: save.world.gameTime,
			paidCr: 12,
			exclusive: false,
		});
		const malformed = structuredClone(save);
		mutate(malformed.world.galaxies[0].missingShipment!.memory);
		expect(() => roundTrip(malformed)).toThrow(/incident memory/);
		expect(save.world.galaxies[0].missingShipment!.memory!.facts).toHaveLength(
			1,
		);
	});

import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import {
	checkSaveRestoreTrace,
	describeViolation,
	UNIT_PROFILES,
} from "./helpers/save-restore-model";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";

test("failed durable transfer retries once and death retains the buyer receipt", async () => {
	let state = learned();
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		slot: "memory",
		current: () => state,
		schedule: () => () => {},
	});
	await store.flush("dock");
	const write = backend.writeMany;
	backend.writeMany = async () => {
		throw new Error("forced write failure");
	};
	const transfer = {
		txSeq: 0,
		checkpoint: true,
		apply: (s: SaveEnvelope) => ({
			...s,
			world: transferIncidentCopy(s.world, {
				galaxy: 0,
				fact: "fire",
				buyer: "refinery",
				atS: s.world.gameTime,
				paidCr: 12,
				exclusive: true,
			}),
		}),
		adopt: (s: SaveEnvelope) => {
			state = s;
		},
	};
	expect(await store.commit(transfer)).toBe("failed");
	expect(state.world.galaxies[0].missingShipment!.memory!.receipts).toEqual([]);
	backend.writeMany = write;
	expect(await store.commit(transfer)).toBe("committed");
	expect(await store.commit(transfer)).toBe("stale");
	const restored = await store.revertToLastDocked(
		{ permadeath: false },
		"destroyed",
	);
	expect(
		restored!.world.galaxies[0].missingShipment!.memory!.receipts,
	).toHaveLength(1);
	expect(
		shipmentHandoffs(restored!.world, null, restored!.world.gameTime)[0].lines,
	).toContain("Passage for Mara to home station: pending.");
	expect(
		parseSave(await backend.read("memory", "live")).world.galaxies[0]
			.missingShipment!.memory!.copies,
	).toEqual([]);
});

test("exclusive promises refuse other buyers and settled promises cannot reopen", () => {
	const save = learned();
	const memory = save.world.galaxies[0].missingShipment!.memory!;
	const promise = {
		id: "exclusive",
		kind: "exclusive" as const,
		subject: "fire",
		beneficiary: "refinery",
		destination: "refinery",
		atS: save.world.gameTime,
		status: "pending" as const,
	};
	const world = rememberIncident(save.world, 0, {
		...memory,
		promises: [...memory.promises, promise],
	});
	expect(
		transferIncidentCopy(world, {
			galaxy: 0,
			fact: "fire",
			buyer: "rival",
			atS: world.gameTime,
			paidCr: 2,
			exclusive: false,
		}),
	).toBe(world);
	const settled = rememberIncident(world, 0, {
		...world.galaxies[0].missingShipment!.memory!,
		promises: [...memory.promises, { ...promise, status: "settled" }],
	});
	expect(() =>
		rememberIncident(settled, 0, {
			...memory,
			promises: [...memory.promises, promise],
		}),
	).toThrow(/incident memory/);
	expect(() => rememberIncident(world, 0, { ...memory, facts: [] })).toThrow(
		/incident memory/,
	);
});

test("checkpoint model replays uncertain information transfer across a save and death", async () => {
	const result = await checkSaveRestoreTrace(
		UNIT_PROFILES.commit,
		[
			"dock",
			"write-ok",
			"commit",
			"write-lands-ack-lost",
			"commit-timeout",
			"read-back",
			"write-ok",
			"undock",
			"write-ok",
			"cross",
			"death",
			"read-back",
			"write-ok",
		],
		{
			initial: learned,
			commitWorld: (world) =>
				transferIncidentCopy(world, {
					galaxy: 0,
					fact: "fire",
					buyer: "refinery",
					atS: world.gameTime,
					paidCr: 12,
					exclusive: true,
				}),
		},
	);
	expect(result.violations.map(describeViolation)).toEqual([]);
	expect(result.observed.committed).toBeGreaterThan(0);
	expect(result.observed.launchRestores).toBeGreaterThan(0);
}, 600_000);

test("shared copies circulate once per buyer; an exclusive transfer refuses prior circulation", () => {
	const save = learned();
	const receipt = {
		galaxy: 0,
		fact: "fire",
		buyer: "refinery",
		atS: save.world.gameTime,
		paidCr: 12,
		exclusive: false,
	};
	const world = transferIncidentCopy(save.world, receipt);
	expect(world.galaxies[0].missingShipment!.memory!.copies).toEqual(["fire"]);
	expect(transferIncidentCopy(world, receipt)).toBe(world);
	const shared = transferIncidentCopy(world, {
		...receipt,
		buyer: "second buyer",
	});
	expect(
		roundTrip({ ...save, world: shared }).world.galaxies[0].missingShipment!
			.memory!.receipts,
	).toHaveLength(2);
	expect(
		transferIncidentCopy(world, {
			...receipt,
			buyer: "second buyer",
			exclusive: true,
		}),
	).toBe(world);
});

test("memory is bounded, detached and retains contacts until obligations settle", () => {
	const save = learned();
	const memory = save.world.galaxies[0].missingShipment!.memory!;
	expect(() =>
		rememberIncident(save.world, 0, { ...memory, contacts: [], promises: [] }),
	).toThrow(/incident memory/);
	expect(() =>
		rememberIncident(save.world, 0, {
			...memory,
			copies: Array.from({ length: 17 }, () => "fire"),
		}),
	).toThrow(/incident memory/);
	const blob = serializeSave(save);
	memory.facts[0].subject = "changed";
	expect(
		parseSave(blob).world.galaxies[0].missingShipment!.memory!.facts[0].subject,
	).toBe("incoming fire");
});

import {
	INCIDENT_MEMORY_LIMIT,
	memoryIncidentId,
	parseIncidentMemory,
} from "../src/incident-memory";

test("memory validation rejects malformed fields and timestamp boundaries", () => {
	const save = learned();
	const row = save.world.galaxies[0].missingShipment!;
	const now = save.world.gameTime;
	const valid = row.memory!;
	expect(INCIDENT_MEMORY_LIMIT).toBe(16);
	expect(memoryIncidentId(row)).toBe(
		`${row.binding.galaxy}:${row.binding.key}:${row.binding.instance}:${row.binding.voyage}`,
	);
	expect(parseIncidentMemory(undefined, row, now)).toBeUndefined();
	expect(parseIncidentMemory(valid, row, now)).toEqual(valid);
	const mutations: ((m: any) => void)[] = [
		(m) => {
			m.extra = true;
		},
		(m) => {
			m.incidentId += "x";
		},
		...["facts", "copies", "contacts", "promises", "receipts"].flatMap(
			(key) => [
				(m: any) => {
					m[key] = null;
				},
				(m: any) => {
					m[key] = Array.from({ length: 17 }, () => m[key][0]);
				},
			],
		),
		...["id", "source", "knower", "subject"].flatMap((key) => [
			(m: any) => {
				m.facts[0][key] = "";
			},
			(m: any) => {
				m.facts[0][key] = " ";
			},
			(m: any) => {
				m.facts[0][key] = "x".repeat(129);
			},
			(m: any) => {
				m.facts[0][key] = 1;
			},
		]),
		(m) => {
			m.facts.push(m.facts[0]);
		},
		(m) => {
			m.copies.push("fire");
		},
		(m) => {
			m.contacts.push(m.contacts[0]);
		},
		(m) => {
			m.facts[0].extra = true;
		},
		(m) => {
			m.contacts[0].extra = true;
		},
		(m) => {
			m.contacts[0].name = "";
		},
		(m) => {
			m.promises[0].extra = true;
		},
		...["id", "subject", "beneficiary", "destination"].map(
			(key) => (m: any) => {
				m.promises[0][key] = "";
			},
		),
		(m) => {
			m.promises[0].kind = "other";
		},
		(m) => {
			m.promises[0].status = "other";
		},
		(m) => {
			m.promises[0].subject = "unknown survivor";
		},
		...[
			null,
			"100",
			NaN,
			Infinity,
			-1,
			row.binding.lossAtS - 0.001,
			now + 0.001,
		].flatMap((atS) => [
			(m: any) => {
				m.facts[0].atS = atS;
			},
			(m: any) => {
				m.contacts[0].atS = atS;
			},
			(m: any) => {
				m.promises[0].atS = atS;
			},
		]),
	];
	for (const mutate of mutations) {
		const memory = structuredClone(valid);
		mutate(memory);
		expect(() => parseIncidentMemory(memory, row, now)).toThrow();
	}
	for (const invalid of [null, [], 1, "memory"])
		expect(() => parseIncidentMemory(invalid, row, now)).toThrow();
	expect(() =>
		parseIncidentMemory(valid, { ...row, phase: "scheduled" }, now),
	).toThrow();
	const detached = parseIncidentMemory(valid, row, now)!;
	detached.facts[0].source = "other";
	expect(valid.facts[0].source).toBe("Mara");
});

test("receipt validation requires independent, dated, finite transfers and consistent promises", () => {
	const save = learned();
	const world = transferIncidentCopy(save.world, {
		galaxy: 0,
		fact: "fire",
		buyer: "refinery",
		atS: save.world.gameTime,
		paidCr: 12,
		exclusive: true,
	});
	const row = world.galaxies[0].missingShipment!;
	const valid = row.memory!;
	const mutations: ((m: any) => void)[] = [
		(m) => {
			m.receipts[0].extra = true;
		},
		(m) => {
			m.receipts[0].fact = "missing";
		},
		(m) => {
			m.receipts[0].buyer = "";
		},
		(m) => {
			m.receipts[0].paidCr = -1;
		},
		(m) => {
			m.receipts[0].paidCr = Infinity;
		},
		(m) => {
			m.receipts[0].paidCr = "12";
		},
		(m) => {
			m.receipts[0].atS = world.gameTime + 1;
		},
		(m) => {
			m.receipts[0].atS = row.binding.lossAtS - 1;
		},
		(m) => {
			m.receipts[0].exclusive = "yes";
		},
		(m) => {
			m.copies = ["fire"];
		},
		(m) => {
			m.receipts.push({ ...m.receipts[0], buyer: "other", exclusive: false });
		},
		(m) => {
			m.promises.push({
				id: "deal",
				kind: "exclusive",
				subject: "fire",
				beneficiary: "other",
				destination: "other",
				atS: world.gameTime,
				status: "pending",
			});
		},
	];
	for (const mutate of mutations) {
		const memory = structuredClone(valid);
		mutate(memory);
		expect(() => parseIncidentMemory(memory, row, world.gameTime)).toThrow();
	}
	const zero = structuredClone(valid);
	zero.receipts[0].paidCr = 0;
	expect(
		parseIncidentMemory(zero, row, world.gameTime)!.receipts[0].paidCr,
	).toBe(0);
	const broken = structuredClone(valid);
	broken.promises.push({
		id: "deal",
		kind: "exclusive",
		subject: "fire",
		beneficiary: "other",
		destination: "other",
		atS: world.gameTime,
		status: "broken",
	});
	expect(
		parseIncidentMemory(broken, row, world.gameTime)!.promises[1].status,
	).toBe("broken");
});
