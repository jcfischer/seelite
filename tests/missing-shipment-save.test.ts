import { carrierKey } from "../src/carrier-key";
import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import {
	lossRecord,
	missingShipmentPhaseAt,
	type MissingShipmentRow,
} from "../src/missing-shipment-state";
import { holdingsAfterDeath } from "../src/holdings";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import { generateContents } from "../src/system";
import { advanceTo, newWorld } from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
)
	.filter((p) => p.vocation === "local")
	.map((p) => ({ actor: p.actor, instance: 0 }));
const { lossPos: _pos, ...binding } = selectMissingShipment({
	galaxy: 0,
	record,
	roster,
	searchStartAtS: 0,
})!;
const row = (): MissingShipmentRow => ({
	binding: { ...binding },
	boundAtS: 0,
	phase: "scheduled",
	observations: [],
	items: {
		pod: { name: "Mara", sealed: true, state: "wreck" },
		cargo: { tonnes: 1, state: "wreck" },
		recorder: { partial: true, state: "wreck" },
	},
});
const lostRow = (): MissingShipmentRow => ({
	...row(),
	phase: "lost",
	loss: { pos: { ..._pos }, ...lossRecord(undefined) },
});
const envelope = (incident = row()): SaveEnvelope => {
	const world = newWorld(47);
	world.gameTime =
		incident.phase === "scheduled" ? 0 : binding.completedAtS + 10;
	world.galaxies[0].missingShipments = [incident];
	return { world, commander: newCommanderRecord("courier") };
};
const roundTrip = (save: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(save))));

test("the real envelope retains a bound voyage before discovery without coordinates", () => {
	const save = envelope();
	expect(roundTrip(save).world.galaxies[0].missingShipments[0]).toEqual(row());
	expect(JSON.stringify(serializeSave(save))).not.toContain("lossPos");
});

test("independent custody survives a galaxy switch, partial settlement and all outcomes", () => {
	const incident = lostRow();
	incident.marketAppliedAtS = binding.lossAtS;
	incident.observations = [{ source: "beacon", atS: binding.lossAtS }];
	incident.identifiedAtS = binding.lossAtS;
	incident.items.pod.state = "held";
	const save = envelope(incident);
	save.commander.galaxyIndex = 1;
	expect(roundTrip(save).world.galaxies[0].missingShipments[0]).toEqual(
		incident,
	);
	incident.items.pod.state = "handed-over";
	incident.items.cargo.state = "held";
	expect(roundTrip(save).world.galaxies[0].missingShipments[0]).toEqual(
		incident,
	);
	incident.items.cargo.state = "handed-over";
	incident.items.recorder.state = "handed-over";
	incident.resolvedAtS = save.world.gameTime;
	expect(roundTrip(save).world.galaxies[0].missingShipments[0]).toEqual(
		incident,
	);
});

test("absent optional domain loads empty and unknown versions still refuse", () => {
	const save = envelope();
	save.world.galaxies[0].missingShipments = [];
	expect(
		roundTrip(save).world.galaxies.every(
			(g) => g.missingShipments.length === 0,
		),
	).toBe(true);
	const raw = serializeSave(save) as any;
	raw.saveSchemaVersion = 999;
	expect(() => parseSave(raw)).toThrow(/migration|version/i);
});

for (const resolved of [false, true])
	test(`refuses structurally ordered but unflown times (${resolved ? "resolved" : "scheduled"})`, () => {
		const incident = resolved ? lostRow() : row();
		if (resolved) {
			incident.observations = [{ source: "scan", atS: binding.lossAtS }];
			incident.identifiedAtS = binding.lossAtS;
			for (const item of Object.values(incident.items))
				item.state = "handed-over";
			incident.resolvedAtS = binding.completedAtS;
		}
		const save = envelope(incident);
		expect(() => roundTrip(save)).not.toThrow();
		incident.binding.completedAtS += 1;
		expect(() => roundTrip(save)).toThrow(/missing shipment/i);
	});

for (const [name, mutate] of Object.entries({
	identity: (r: any) => {
		r.binding.key = "3:station-trade/traffic-00";
	},
	station: (r: any) => {
		r.binding.to = "station-trade";
	},
	cargo: (r: any) => {
		r.binding.good = "Narcotics";
	},
	manifest: (r: any) => {
		r.binding.tonnes++;
	},
	time: (r: any) => {
		r.binding.lossAtS = Infinity;
	},
	voyage: (r: any) => {
		r.binding.voyage = -1;
	},
	count: (r: any) => {
		r.items.cargo.tonnes = 2;
	},
	custody: (r: any) => {
		r.items.pod.state = "held";
	},
	duplicate: (r: any) => {
		r.items.pod.held = true;
	},
	phase: (r: any) => {
		r.phase = "lost";
	},
	resolved: (r: any) => {
		r.resolvedAtS = 0;
	},
	observation: (r: any) => {
		r.observations = [{ source: "beacon", atS: -1 }];
	},
}))
	test(`refuses inconsistent ${name} in the real envelope`, () => {
		const save = envelope();
		mutate(save.world.galaxies[0].missingShipments[0]);
		expect(() => roundTrip(save)).toThrow(/missing shipment/i);
	});

import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";

const lost = () => {
	const incident = lostRow();
	incident.observations = [{ source: "scan", atS: binding.lossAtS }];
	incident.identifiedAtS = binding.lossAtS;
	return incident;
};

test("a lost incident is refused without the place it was lost", () => {
	const save = envelope(lost());
	expect(roundTrip(save).world.galaxies[0].missingShipments[0]).toEqual(lost());
	delete save.world.galaxies[0].missingShipments[0].loss;
	expect(() => roundTrip(save)).toThrow(/missing shipment/i);
});

test("Holdings restores checkpoint custody and keeps committed handovers for either death cause", () => {
	const checkpoint = envelope(lost());
	checkpoint.world.galaxies[0].missingShipments[0]!.items.recorder.state =
		"held";
	const dying = structuredClone(checkpoint);
	const items = dying.world.galaxies[0].missingShipments[0]!.items;
	items.pod.state = "handed-over";
	items.cargo.state = "held";
	items.recorder.state = "wreck";
	for (const cause of ["destroyed", "eject"] as const) {
		const restored = holdingsAfterDeath(
			checkpoint.commander,
			dying,
			cause,
			undefined,
			checkpoint.world,
		);
		expect(restored.world.galaxies[0].missingShipments[0]!.items).toEqual({
			pod: { name: "Mara", sealed: true, state: "handed-over" },
			cargo: { tonnes: 1, state: "wreck" },
			recorder: { partial: true, state: "held" },
		});
	}
	expect(items.cargo.state).toBe("held");
	const firstLife = holdingsAfterDeath(
		checkpoint.commander,
		dying,
		"destroyed",
	);
	expect(
		firstLife.world.galaxies[0].missingShipments[0]!.items.cargo.state,
	).toBe("wreck");
});

test("a malformed commit candidate is refused before any backend write or adoption", async () => {
	const state = envelope();
	const backend = memorySaveBackend();
	let writes = 0;
	let adoptions = 0;
	backend.writeMany = async () => {
		writes++;
	};
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		slot: "malformed-shipment",
		current: () => state,
		schedule: () => () => {},
	});
	await expect(
		store.commit({
			txSeq: 0,
			checkpoint: true,
			apply: (save) => {
				const next = structuredClone(save);
				next.world.galaxies[0].missingShipments[0]!.binding.to =
					"station-trade";
				return next;
			},
			adopt: () => {
				adoptions++;
			},
		}),
	).rejects.toThrow(/missing shipment/i);
	expect(writes).toBe(0);
	expect(adoptions).toBe(0);
	expect(await backend.read("malformed-shipment", "live")).toBeNull();
	expect(await backend.read("malformed-shipment", "lastDocked")).toBeNull();
	expect(state.commander.txSeq).toBe(0);
});

test("failed commit, retry, repeated txSeq and death cannot duplicate or lose a handover", async () => {
	const incident = lost();
	incident.items.pod.state = "held";
	let state = envelope(incident);
	state.commander.dockedAt = carrierKey(0, "station-trade");
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		slot: "shipment",
		current: () => state,
		schedule: () => () => {},
	});
	await store.flush("dock");
	const realWrite = backend.writeMany;
	backend.writeMany = async () => {
		throw new Error("test write failure");
	};
	const transfer = {
		txSeq: 0,
		checkpoint: true,
		apply: (save: SaveEnvelope) => {
			const next = structuredClone(save);
			next.world.galaxies[0].missingShipments[0]!.items.pod.state =
				"handed-over";
			return next;
		},
		adopt: (save: SaveEnvelope) => {
			state = save;
		},
	};
	expect(await store.commit(transfer)).toBe("failed");
	expect(state.world.galaxies[0].missingShipments[0]!.items.pod.state).toBe(
		"held",
	);
	backend.writeMany = realWrite;
	expect(await store.commit(transfer)).toBe("committed");
	expect(await store.commit(transfer)).toBe("stale");
	state.world.galaxies[0].missingShipments[0]!.items.cargo.state = "held";
	state.commander.dockedAt = null;
	const restored = await store.revertToLastDocked(
		{ permadeath: false },
		"destroyed",
	);
	expect(restored!.world.galaxies[0].missingShipments[0]!.items).toEqual({
		pod: { name: "Mara", sealed: true, state: "handed-over" },
		cargo: { tonnes: 1, state: "wreck" },
		recorder: { partial: true, state: "wreck" },
	});
	expect(
		parseSave(await backend.read("shipment", "live")).world.galaxies[0]
			.missingShipments[0],
	).toEqual(restored!.world.galaxies[0].missingShipments[0]);
});

import {
	checkSaveRestoreTrace,
	describeViolation,
	UNIT_PROFILES,
} from "./helpers/save-restore-model";

for (const trace of [
	[
		"dock",
		"write-ok",
		"commit",
		"write-fail",
		"commit",
		"write-ok",
		"undock",
		"write-ok",
		"cross",
		"death",
		"read-back",
		"write-ok",
	],
	[
		"dock",
		"write-ok",
		"commit",
		"write-lands-ack-lost",
		"commit-timeout",
		"read-back",
		"write-ok",
		"commit",
		"write-ok",
		"undock",
		"write-ok",
		"cross",
		"death",
		"read-back",
		"write-ok",
	],
])
	test(`checkpoint model: ${trace.join(", ")}`, async () => {
		const result = await checkSaveRestoreTrace(UNIT_PROFILES.commit, trace, {
			initial: () => {
				const incident = lost();
				incident.items.pod.state = "held";
				incident.items.cargo.state = "held";
				return envelope(incident);
			},
			commitWorld: (world) => {
				const next = structuredClone(world);
				const items = next.galaxies[0].missingShipments[0]!.items;
				if (items.pod.state === "held") items.pod.state = "handed-over";
				else items.cargo.state = "handed-over";
				return next;
			},
		});
		expect(result.violations.map(describeViolation)).toEqual([]);
		expect(result.observed.committed).toBeGreaterThan(0);
		expect(result.observed.launchRestores).toBeGreaterThan(0);
	}, 600_000);

test("serialized custody is detached from later live changes", () => {
	const save = envelope(lost());
	const blob = serializeSave(save);
	save.world.galaxies[0].missingShipments[0]!.items.pod.state = "held";
	expect(
		parseSave(blob).world.galaxies[0].missingShipments[0]!.items.pod.state,
	).toBe("wreck");
});

test("a bound schedule becomes lost on the clock without inventing market application or discovery", () => {
	const save = envelope();
	save.world = advanceTo(save.world, binding.lossAtS);
	const incident = roundTrip(save).world.galaxies[0].missingShipments[0]!;
	expect(incident.phase).toBe("lost");
	expect(incident.marketAppliedAtS).toBeUndefined();
	expect(incident.observations).toEqual([]);
});

test("clock advancement and parsing agree immediately before, at and after loss", () => {
	for (const offset of [-0.001, 0, 0.001]) {
		const at = binding.lossAtS + offset;
		const expected = offset < 0 ? "scheduled" : "lost";
		expect(missingShipmentPhaseAt(binding.lossAtS, at)).toBe(expected);
		const save = envelope();
		save.world = advanceTo(save.world, at);
		const advanced = save.world.galaxies[0].missingShipments[0]!;
		expect(advanced.phase).toBe(expected);
		expect(advanced.loss).toEqual(
			offset < 0
				? undefined
				: {
						pos: _pos,
						damage: "pirate",
						observation: { complete: false, attacker: "unidentified" },
					},
		);
		expect(roundTrip(save).world.galaxies[0].missingShipments[0]).toEqual(
			advanced,
		);
	}
});

test("a refinery-home return voyage validates against the flown outbound destination", () => {
	const home = galaxy.systems[0];
	const actor = buildHaulerPlans(galaxy, 0, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.actor.key === "0:station-refinery/traffic-02")!.actor;
	const selected = selectMissingShipment({
		galaxy: 0,
		record: home,
		roster: [{ actor, instance: 0 }],
		searchStartAtS: 0,
	})!;
	const { lossPos: _lossPos, ...bound } = selected;
	const incident = row();
	incident.binding = bound;
	expect(
		roundTrip(envelope(incident)).world.galaxies[0].missingShipments[0]!.binding
			.direction,
	).toBe("return");
});

test("a pre-feature commander fixture still loads with empty incidents", async () => {
	const { readFileSync } = await import("node:fs");
	const raw = JSON.parse(
		readFileSync(
			new URL(
				"./fixtures/save-generator-v7-relocated-shipyard.json",
				import.meta.url,
			),
			"utf8",
		),
	);
	expect(
		parseSave(raw).world.galaxies.every((g) => g.missingShipments.length === 0),
	).toBe(true);
});

test("saved loss facts require their full shape and the projected wreck position", () => {
	const save = envelope();
	save.world = advanceTo(save.world, binding.lossAtS);
	expect(roundTrip(save).world).toEqual(save.world);
	for (const loss of [
		null,
		{},
		{
			pos: null,
			damage: "pirate",
			observation: { complete: false, attacker: "unidentified" },
		},
		{
			pos: _pos,
			damage: "collision",
			observation: { complete: false, attacker: "unidentified" },
		},
		{
			pos: _pos,
			damage: "pirate",
			observation: { complete: true, attacker: "unidentified" },
		},
		{
			pos: { ..._pos, x: _pos.x + 1 },
			damage: "pirate",
			observation: { complete: false, attacker: "unidentified" },
		},
	]) {
		const malformed = structuredClone(save);
		(malformed.world.galaxies[0].missingShipments[0] as any).loss = loss;
		expect(() => roundTrip(malformed)).toThrow(/missing shipment/);
	}
});
