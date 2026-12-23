import { memoryIncidentId } from "../src/missing-shipment-rows";
import { incidentIdOf } from "./helpers/shipment-incident";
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
	INCIDENT_MEMORY_LIMIT,
	parseIncidentMemory,
	incidentMemoryLines,
	rememberIncident,
	transferIncidentCopy,
} from "../src/incident-memory";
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

const sale = (
	world: SaveEnvelope["world"],
	overrides: Partial<Parameters<typeof transferIncidentCopy>[1]> = {},
) => ({
	galaxy: 0,
	incidentId: incidentIdOf(world, 0),
	fact: "fire",
	buyer: "refinery",
	atS: world.gameTime,
	paidCr: 12,
	exclusive: true,
	...overrides,
});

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
	const row = save.world.galaxies[0].missingShipments[0]!;
	save.world = rememberIncident(save.world, 0, incidentIdOf(save.world, 0), {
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
	expect(restored.world.galaxies[0].missingShipments[0]!.memory).toEqual(
		save.world.galaxies[0].missingShipments[0]!.memory,
	);
	expect(
		incidentMemoryLines(restored.world.galaxies[0].missingShipments[0]!),
	).toEqual([
		"Mara: incoming fire (Mara, observed " +
			Math.round(save.world.galaxies[0].missingShipments[0]!.binding.lossAtS) +
			" s).",
		"Passage for Mara to home station: pending.",
	]);
});
test("losing the local copy preserves an independent witness and promise through death", () => {
	const save = learned();
	const checkpoint = roundTrip(save);
	save.world = transferIncidentCopy(save.world, sale(save.world));
	const restored = holdingsAfterDeath(
		checkpoint.commander,
		roundTrip(save),
		"destroyed",
		undefined,
		checkpoint.world,
	);
	const memory = restored.world.galaxies[0].missingShipments[0]!.memory!;
	expect(memory.copies).toEqual([]);
	expect(memory.facts[0].knower).toBe("Mara");
	expect(memory.receipts).toHaveLength(1);
	expect(memory.promises[0].status).toBe("pending");
	expect(
		incidentMemoryLines(restored.world.galaxies[0].missingShipments[0]!)[0],
	).toContain("Mara: incoming fire");
	expect(transferIncidentCopy(restored.world, sale(save.world))).toBe(
		restored.world,
	);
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
		save.world = transferIncidentCopy(
			save.world,
			sale(save.world, { exclusive: false }),
		);
		const malformed = structuredClone(save);
		mutate(malformed.world.galaxies[0].missingShipments[0]!.memory);
		expect(() => roundTrip(malformed)).toThrow(/incident memory/);
		expect(
			save.world.galaxies[0].missingShipments[0]!.memory!.facts,
		).toHaveLength(1);
	});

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
			world: transferIncidentCopy(s.world, sale(s.world)),
		}),
		adopt: (s: SaveEnvelope) => {
			state = s;
		},
	};
	expect(await store.commit(transfer)).toBe("failed");
	expect(state.world.galaxies[0].missingShipments[0]!.memory!.receipts).toEqual(
		[],
	);
	backend.writeMany = write;
	expect(await store.commit(transfer)).toBe("committed");
	expect(await store.commit(transfer)).toBe("stale");
	const restored = await store.revertToLastDocked(
		{ permadeath: false },
		"destroyed",
	);
	expect(
		restored!.world.galaxies[0].missingShipments[0]!.memory!.receipts,
	).toHaveLength(1);
	expect(
		shipmentHandoffs(restored!.world, null, restored!.world.gameTime)[0].lines,
	).toContain("Passage for Mara to home station: pending.");
	expect(
		parseSave(await backend.read("memory", "live")).world.galaxies[0]
			.missingShipments[0]!.memory!.copies,
	).toEqual([]);
});

test("exclusive promises refuse other buyers and settled promises cannot reopen", () => {
	const save = learned();
	const memory = save.world.galaxies[0].missingShipments[0]!.memory!;
	const promise = {
		id: "exclusive",
		kind: "exclusive" as const,
		subject: "fire",
		beneficiary: "refinery",
		destination: "refinery",
		atS: save.world.gameTime,
		status: "pending" as const,
	};
	const world = rememberIncident(save.world, 0, incidentIdOf(save.world, 0), {
		...memory,
		promises: [...memory.promises, promise],
	});
	expect(
		transferIncidentCopy(world, {
			galaxy: 0,
			incidentId: incidentIdOf(fixtureWorld, 0),
			fact: "fire",
			buyer: "rival",
			atS: world.gameTime,
			paidCr: 2,
			exclusive: false,
		}),
	).toBe(world);
	const settled = rememberIncident(world, 0, incidentIdOf(world, 0), {
		...world.galaxies[0].missingShipments[0]!.memory!,
		promises: [...memory.promises, { ...promise, status: "settled" }],
	});
	expect(() =>
		rememberIncident(settled, 0, incidentIdOf(settled, 0), {
			...memory,
			promises: [...memory.promises, promise],
		}),
	).toThrow(/incident memory/);
	expect(() =>
		rememberIncident(world, 0, incidentIdOf(world, 0), {
			...memory,
			facts: [],
		}),
	).toThrow(/incident memory/);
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
			commitWorld: (world) => transferIncidentCopy(world, sale(world)),
		},
	);
	expect(result.violations.map(describeViolation)).toEqual([]);
	expect(result.observed.committed).toBeGreaterThan(0);
	expect(result.observed.launchRestores).toBeGreaterThan(0);
}, 600_000);

test("shared copies circulate once per buyer; an exclusive transfer refuses prior circulation", () => {
	const save = learned();
	const receipt = sale(save.world, { exclusive: false });
	const world = transferIncidentCopy(save.world, receipt);
	expect(world.galaxies[0].missingShipments[0]!.memory!.copies).toEqual([
		"fire",
	]);
	expect(transferIncidentCopy(world, receipt)).toBe(world);
	const shared = transferIncidentCopy(world, {
		...receipt,
		buyer: "second buyer",
	});
	expect(
		roundTrip({ ...save, world: shared }).world.galaxies[0].missingShipments[0]!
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
	const memory = save.world.galaxies[0].missingShipments[0]!.memory!;
	expect(() =>
		rememberIncident(save.world, 0, incidentIdOf(save.world, 0), {
			...memory,
			contacts: [],
			promises: [],
		}),
	).toThrow(/incident memory/);
	expect(() =>
		rememberIncident(save.world, 0, incidentIdOf(save.world, 0), {
			...memory,
			copies: Array.from({ length: 17 }, () => "fire"),
		}),
	).toThrow(/incident memory/);
	const blob = serializeSave(save);
	memory.facts[0].subject = "changed";
	expect(
		parseSave(blob).world.galaxies[0].missingShipments[0]!.memory!.facts[0]
			.subject,
	).toBe("incoming fire");
});

test("memory validation rejects malformed fields and timestamp boundaries", () => {
	const save = learned();
	const row = save.world.galaxies[0].missingShipments[0]!;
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
		expect(() => parseIncidentMemory(memory, row, now)).toThrow(
			/incident memory/,
		);
	}
	for (const invalid of [null, [], 1, "memory"])
		expect(() => parseIncidentMemory(invalid, row, now)).toThrow(
			/incident memory/,
		);
	expect(() =>
		parseIncidentMemory(valid, { ...row, phase: "scheduled" }, now),
	).toThrow(/incident memory/);
	const detached = parseIncidentMemory(valid, row, now)!;
	detached.facts[0].source = "other";
	expect(valid.facts[0].source).toBe("Mara");
});

test("receipt validation requires independent, dated, finite transfers and consistent promises", () => {
	const save = learned();
	const world = transferIncidentCopy(save.world, sale(save.world));
	const row = world.galaxies[0].missingShipments[0]!;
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
		expect(() => parseIncidentMemory(memory, row, world.gameTime)).toThrow(
			/incident memory/,
		);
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

test("all collections accept their exact bound and reject one additional valid row", () => {
	const save = learned();
	const row = save.world.galaxies[0].missingShipments[0]!;
	const atS = row.binding.lossAtS;
	const memory = structuredClone(row.memory!);
	memory.facts = Array.from({ length: 16 }, (_, i) => ({
		id: `f${i}`,
		source: "x".repeat(128),
		knower: "witness",
		subject: "fire",
		atS,
	}));
	memory.copies = memory.facts.map((f) => f.id);
	memory.contacts = memory.facts.map((f) => ({ name: f.id, fact: f.id, atS }));
	memory.promises = memory.contacts.map((c) => ({
		id: c.name,
		kind: "passage",
		subject: c.name,
		beneficiary: c.name,
		destination: "home",
		atS,
		status: "pending",
	}));
	memory.receipts = memory.facts.map((f) => ({
		fact: f.id,
		buyer: "buyer",
		atS,
		paidCr: 0,
		exclusive: false,
	}));
	expect(parseIncidentMemory(memory, row, save.world.gameTime)).toEqual(memory);
	const additions = {
		facts: { ...memory.facts[0], id: "extra" },
		copies: "f0",
		contacts: { ...memory.contacts[0], name: "extra" },
		promises: { ...memory.promises[0], id: "extra", status: "broken" },
		receipts: { ...memory.receipts[0], buyer: "extra" },
	};
	for (const [key, item] of Object.entries(additions)) {
		const next = structuredClone(memory) as any;
		next[key].push(item);
		expect(() => parseIncidentMemory(next, row, save.world.gameTime)).toThrow(
			/incident memory/,
		);
	}
});

test("ordered references and promise exclusivity are checked independently", () => {
	const save = learned();
	const row = save.world.galaxies[0].missingShipments[0]!;
	const atS = row.binding.lossAtS;
	const memory = structuredClone(row.memory!);
	memory.facts.push({
		...memory.facts[0],
		id: "other",
		atS: save.world.gameTime,
	});
	memory.contacts.push({
		name: "other witness",
		fact: "other",
		atS: save.world.gameTime,
	});
	const exclusive = {
		id: "deal",
		kind: "exclusive" as const,
		subject: "fire",
		beneficiary: "buyer",
		destination: "buyer",
		atS,
		status: "pending" as const,
	};
	memory.promises.push(exclusive);
	expect(parseIncidentMemory(memory, row, save.world.gameTime)).toEqual(memory);
	const mutations: ((m: any) => void)[] = [
		(m) => {
			m.facts[0].atS = String(atS);
		},
		(m) => {
			m.contacts[1].atS = atS;
		},
		(m) => {
			m.contacts[0].atS = save.world.gameTime;
			m.promises[0].atS = atS;
		},
		(m) => {
			m.promises[1].subject = "missing";
		},
		(m) => {
			m.promises[1].subject = "other";
		},
		(m) => {
			m.promises.push({
				...m.promises[1],
				id: "another",
				beneficiary: "rival",
			});
		},
		(m) => {
			m.receipts.push({
				fact: "other",
				buyer: "buyer",
				atS,
				paidCr: 0,
				exclusive: false,
			});
		},
	];
	for (const mutate of mutations) {
		const next = structuredClone(memory);
		mutate(next);
		expect(() => parseIncidentMemory(next, row, save.world.gameTime)).toThrow(
			/incident memory/,
		);
	}
	memory.promises.push({ ...exclusive, id: "broken deal", status: "broken" });
	memory.receipts.push({
		fact: "fire",
		buyer: "buyer",
		atS,
		paidCr: 0,
		exclusive: false,
	});
	expect(parseIncidentMemory(memory, row, save.world.gameTime)).toEqual(memory);
	expect(
		incidentMemoryLines({ ...row, memory }).filter((s) =>
			s.startsWith("Passage"),
		),
	).toHaveLength(1);
	const unrelated = {
		...exclusive,
		id: "other fact",
		subject: "other",
		atS: save.world.gameTime,
		beneficiary: "rival",
	};
	memory.promises.push(unrelated);
	expect(parseIncidentMemory(memory, row, save.world.gameTime)).toEqual(memory);
});

test("retention rejects valid-looking edits while allowing a genuine settlement", () => {
	const save = learned();
	const original = save.world.galaxies[0].missingShipments[0]!.memory!;
	const extra = {
		id: "extra",
		source: "other",
		knower: "other",
		subject: "other",
		atS: save.world.gameTime,
	};
	let world = rememberIncident(save.world, 0, incidentIdOf(save.world, 0), {
		...original,
		facts: [...original.facts, extra],
		contacts: [
			...original.contacts,
			{ name: "other", fact: "extra", atS: save.world.gameTime },
		],
	});
	world = transferIncidentCopy(world, {
		galaxy: 0,
		incidentId: incidentIdOf(fixtureWorld, 0),
		fact: "fire",
		buyer: "buyer",
		atS: world.gameTime,
		paidCr: 1,
		exclusive: false,
	});
	const memory = world.galaxies[0].missingShipments[0]!.memory!;
	expect(
		rememberIncident(world, 0, incidentIdOf(world, 0), memory).galaxies[0]
			.missingShipments[0]!.memory,
	).toEqual(memory);
	const changes: ((m: any) => void)[] = [
		(m) => {
			m.facts[1].source = "changed";
		},
		(m) => {
			m.facts.pop();
			m.contacts.pop();
		},
		(m) => {
			m.contacts.pop();
		},
		(m) => {
			m.contacts[1].atS -= 1;
		},
		(m) => {
			m.receipts = [];
		},
		(m) => {
			m.receipts[0].paidCr = 2;
		},
		...["id", "beneficiary", "destination"].map((key) => (m: any) => {
			m.promises[0][key] = "changed";
		}),
		(m) => {
			m.promises[0].subject = "other";
		},
		(m) => {
			m.promises[0].kind = "exclusive";
			m.promises[0].subject = "fire";
		},
		(m) => {
			m.promises[0].atS -= 1;
			m.contacts[0].atS -= 2;
		},
	];
	for (const change of changes) {
		const next = structuredClone(memory);
		change(next);
		expect(() =>
			rememberIncident(world, 0, incidentIdOf(world, 0), next),
		).toThrow(/incident memory/);
	}
	const settled = rememberIncident(world, 0, incidentIdOf(world, 0), {
		...memory,
		promises: memory.promises.map((p) => ({ ...p, status: "settled" })),
	});
	expect(
		rememberIncident(
			settled,
			0,
			incidentIdOf(settled, 0),
			settled.galaxies[0].missingShipments[0]!.memory!,
		).galaxies[0].missingShipments[0]!.memory!.promises[0].status,
	).toBe("settled");
});

test("empty worlds refuse transfers; unrelated facts and broken promises permit shared transfer", () => {
	const save = learned();
	const world = fixture().world;
	expect(
		transferIncidentCopy(world, {
			galaxy: 0,
			incidentId: incidentIdOf(fixtureWorld, 0),
			fact: "fire",
			buyer: "buyer",
			atS: world.gameTime,
			paidCr: 0,
			exclusive: false,
		}),
	).toBe(world);
	world.galaxies[0].missingShipments = [];
	expect(
		rememberIncident(
			world,
			0,
			incidentIdOf(world, 0),
			save.world.galaxies[0].missingShipments[0]!.memory!,
		),
	).toBe(world);
	expect(
		transferIncidentCopy(world, {
			galaxy: 0,
			incidentId: incidentIdOf(fixtureWorld, 0),
			fact: "fire",
			buyer: "buyer",
			atS: world.gameTime,
			paidCr: 0,
			exclusive: false,
		}),
	).toBe(world);
	expect(
		incidentMemoryLines(fixture().world.galaxies[0].missingShipments[0]!),
	).toEqual([]);
	const memory = save.world.galaxies[0].missingShipments[0]!.memory!;
	const extra = { ...memory.facts[0], id: "other" };
	const expanded = rememberIncident(
		save.world,
		0,
		incidentIdOf(save.world, 0),
		{
			...memory,
			facts: [...memory.facts, extra],
			copies: ["fire", "other"],
			promises: [
				...memory.promises,
				{
					id: "deal",
					kind: "exclusive",
					subject: "fire",
					beneficiary: "rival",
					destination: "home",
					atS: save.world.gameTime,
					status: "broken",
				},
			],
		},
	);
	const receipt = {
		galaxy: 0,
		incidentId: incidentIdOf(fixture().world, 0),
		fact: "fire",
		buyer: "buyer",
		atS: expanded.gameTime,
		paidCr: 1,
		exclusive: false,
	};
	const sold = transferIncidentCopy(expanded, receipt);
	expect(sold.galaxies[0].missingShipments[0]!.memory!.receipts).toHaveLength(
		1,
	);
	const exclusive = transferIncidentCopy(expanded, {
		...receipt,
		exclusive: true,
	});
	expect(exclusive.galaxies[0].missingShipments[0]!.memory!.copies).toEqual([
		"other",
	]);
	const unrelated = transferIncidentCopy(sold, { ...receipt, fact: "other" });
	expect(
		unrelated.galaxies[0].missingShipments[0]!.memory!.receipts,
	).toHaveLength(2);
});

test("promise identity checks do not depend on a missing reference or a clock refusal", () => {
	const save = learned();
	const row = save.world.galaxies[0].missingShipments[0]!;
	const atS = row.binding.lossAtS;
	const memory = structuredClone(row.memory!);
	memory.contacts = [{ name: "fire", fact: "fire", atS }];
	memory.promises = [
		{
			id: "trip",
			kind: "passage",
			subject: "fire",
			beneficiary: "pilot",
			destination: "home",
			atS: atS + 1,
			status: "pending",
		},
	];
	const world = rememberIncident(
		fixture().world,
		0,
		incidentIdOf(fixture().world, 0),
		memory,
	);
	for (const update of [{ kind: "exclusive" }, { atS: atS + 2 }]) {
		const next = structuredClone(memory);
		Object.assign(next.promises[0], update);
		expect(
			parseIncidentMemory(
				{ ...next, incidentId: memoryIncidentId(row) },
				row,
				world.gameTime,
			),
		).toBeDefined();
		expect(() =>
			rememberIncident(world, 0, incidentIdOf(world, 0), next),
		).toThrow(/incident memory/);
	}
	const invalid = structuredClone(memory) as any;
	invalid.promises[0].kind = "other";
	expect(() => parseIncidentMemory(invalid, row, world.gameTime)).toThrow(
		/incident memory/,
	);
	const disguised = Object.assign(() => {}, memory);
	expect(() => parseIncidentMemory(disguised, row, world.gameTime)).toThrow(
		/incident memory/,
	);
});

test("independent facts do not acquire another copy's exclusivity or passage promise", () => {
	const save = learned();
	const row = save.world.galaxies[0].missingShipments[0]!;
	const atS = row.binding.lossAtS;
	const memory = structuredClone(row.memory!);
	memory.facts.push({ ...memory.facts[0], id: "other" });
	memory.contacts.push({ name: "fire", fact: "fire", atS });
	memory.copies.push("other");
	memory.promises = [
		{
			id: "trip",
			kind: "passage",
			subject: "fire",
			beneficiary: "rival",
			destination: "home",
			atS,
			status: "pending",
		},
		{
			id: "sale",
			kind: "exclusive",
			subject: "other",
			beneficiary: "rival",
			destination: "home",
			atS,
			status: "pending",
		},
	];
	const world = rememberIncident(
		fixture().world,
		0,
		incidentIdOf(fixture().world, 0),
		memory,
	);
	const receipt = {
		galaxy: 0,
		incidentId: incidentIdOf(fixture().world, 0),
		fact: "fire",
		buyer: "buyer",
		atS,
		paidCr: 1,
		exclusive: false,
	};
	const sold = transferIncidentCopy(world, receipt);
	expect(sold.galaxies[0].missingShipments[0]!.memory!.receipts).toHaveLength(
		1,
	);
	const ownBuyer = transferIncidentCopy(world, {
		...receipt,
		fact: "other",
		buyer: "rival",
	});
	expect(
		ownBuyer.galaxies[0].missingShipments[0]!.memory!.receipts,
	).toHaveLength(1);
	const separate = structuredClone(memory);
	separate.promises = [];
	separate.copies = ["other"];
	separate.receipts = [
		{ fact: "fire", buyer: "buyer", atS, paidCr: 1, exclusive: true },
		{ fact: "other", buyer: "rival", atS, paidCr: 1, exclusive: false },
	];
	expect(parseIncidentMemory(separate, row, save.world.gameTime)).toEqual(
		separate,
	);
});

for (const collection of ["promises", "receipts"] as const) {
	test(`null ${collection} elements receive the normal save refusal`, () => {
		const save = learned();
		save.world = transferIncidentCopy(save.world, {
			galaxy: 0,
			incidentId: incidentIdOf(fixtureWorld, 0),
			fact: "fire",
			buyer: "refinery",
			atS: save.world.gameTime,
			paidCr: 12,
			exclusive: true,
		});
		const row = save.world.galaxies[0].missingShipments[0]!;
		for (const position of [0, 1]) {
			const memory = structuredClone(row.memory!) as any;
			memory[collection].splice(position, 0, null);
			expect(() =>
				parseIncidentMemory(memory, row, save.world.gameTime),
			).toThrow("incident memory: inconsistent record");
			expect(() =>
				roundTrip({
					...save,
					world: {
						...save.world,
						galaxies: save.world.galaxies.map((g, i) =>
							i === 0
								? {
										...g,
										missingShipments: [{ ...row, memory }],
									}
								: g,
						),
					},
				}),
			).toThrow("incident memory: inconsistent record");
		}
	});
}
