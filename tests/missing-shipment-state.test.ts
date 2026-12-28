import { expect, test } from "bun:test";
import { flyFreighter, freighterManifest } from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import {
	INCIDENT_INTERVENTION_S,
	INCIDENT_WRECK_S,
} from "../src/incident-time";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { lossPoint, missingShipmentCargo } from "../src/missing-shipment";
import {
	lossRecord,
	MISSING_SHIPMENT_OBSERVATION_LIMIT,
	type MissingShipmentRow,
	missingShipmentPhaseAt,
	parseMissingShipment,
	parseMissingShipments,
	rememberPassed,
	restoreMissingShipmentCustody,
} from "../src/missing-shipment-state";
import { generateContents } from "../src/system";
import type { Vec3 } from "../src/vec3";
import { newWorld } from "../src/world-state";
import { incident } from "./helpers/shipment-incident";

const SEED = 47;
const galaxy = generateGalaxy(SEED, 0);
const record = galaxy.systems[2];
const actors = buildHaulerPlans(galaxy, record.index, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);

const lossPositions = new Map<MissingShipmentRow["binding"], Vec3>();
function lossPosOf(bound: MissingShipmentRow["binding"]): Vec3 {
	const pos = lossPositions.get(bound);
	if (!pos)
		throw new Error("no loss position: this binding is not from bind()");
	return { ...pos };
}

function bind(
	carrier: string,
	{
		instance = 0,
		boundAtS = 0,
		destination = "refinery",
		cargo = true,
		afterVoyage = -1,
	} = {},
): MissingShipmentRow["binding"] {
	const actor = actors.find((a) => a.key === `2:${carrier}`)!;
	for (const flown of flyFreighter(record, actor, 8, {
		instance,
		searchStartAtS: boundAtS,
	}).legs) {
		const line = missingShipmentCargo(
			freighterManifest(record, actor, instance, flown.voyage),
		);
		if (flown.destinationType !== destination || !line === cargo) continue;
		if (flown.voyage <= afterVoyage) continue;
		const loss = lossPoint(record, actor, flown, boundAtS);
		if (!loss) continue;
		const { manifest: _manifest, ...identity } = flown;
		const bound = {
			...identity,
			galaxy: 0,
			good: line?.good as string,
			tonnes: line?.tonnes as number,
			lossAtS: loss.lossAtS,
		};
		lossPositions.set(bound, loss.lossPos);
		return bound;
	}
	throw new Error(`no leg for ${carrier}`);
}

const FREIGHTER = "station-trade/traffic-00";
const binding = bind(FREIGHTER);
const { lossAtS } = binding;
const NOW = binding.completedAtS + 10;
const REFUSED = /^missing shipment: inconsistent incident$/;

const row = (bound = binding, boundAtS = 0): MissingShipmentRow => ({
	binding: { ...bound },
	boundAtS,
	phase: "lost",
	loss: { pos: lossPosOf(bound), ...lossRecord(undefined) },
	observations: [{ source: "scan", atS: bound.lossAtS }],
	identifiedAtS: bound.lossAtS,
	items: {
		pod: { name: "Mara", sealed: true, state: "wreck" },
		cargo: { tonnes: 1, state: "wreck" },
		recorder: { partial: true, state: "wreck" },
	},
});
const parse = (raw: unknown, now = NOW, galaxyIndex = 0) =>
	parseMissingShipment(raw, SEED, galaxyIndex, now);
const changed = (change: (r: any) => void) => {
	const r = row();
	change(r);
	return r;
};
const refuses = (change: (r: any) => void, now = NOW) =>
	expect(() => parse(changed(change), now)).toThrow(REFUSED);
const accepts = (change: (r: any) => void, now = NOW) => {
	const r = changed(change);
	expect(parse(r, now)).toEqual(r);
};

test("loss facts retain the projected position and incomplete pirate observation", () => {
	const actor = actors.find((a) => a.key === binding.key)!;
	const flown = flyFreighter(record, actor, 8).legs.find(
		(leg) =>
			leg.voyage === binding.voyage && leg.direction === binding.direction,
	)!;
	const projected = lossPoint(record, actor, flown, 0)!;
	const raw = row();
	raw.loss = {
		pos: projected.lossPos,
		damage: "pirate",
		observation: { complete: false, attacker: "unidentified" },
	};
	expect(parse(raw)).toEqual(raw);
	for (const change of [
		(r: any) => {
			r.loss = null;
		},
		(r: any) => {
			r.loss.extra = true;
		},
		(r: any) => {
			r.loss.pos.extra = true;
		},
		(r: any) => {
			r.loss.observation.extra = true;
		},
		(r: any) => {
			r.loss.damage = "collision";
		},
		(r: any) => {
			r.loss.observation.complete = true;
		},
		(r: any) => {
			r.loss.observation.attacker = "identified";
		},
		...(["x", "y", "z"] as const).flatMap((axis) => [
			(r: any) => {
				r.loss.pos[axis] = Infinity;
			},
			(r: any) => {
				r.loss.pos[axis] += 1;
			},
		]),
	]) {
		const malformed = structuredClone(raw);
		change(malformed);
		expect(() => parse(malformed)).toThrow(REFUSED);
	}
	const scheduled = structuredClone(raw);
	scheduled.phase = "scheduled";
	scheduled.observations = [];
	delete scheduled.identifiedAtS;
	expect(() => parse(scheduled, 0)).toThrow(REFUSED);
});

test("a save bound while the freighter was on approach keeps its clamped loss", () => {
	const boundAtS = lossAtS + 1;
	const clamped = bind(FREIGHTER, { boundAtS });
	expect(clamped.voyage).toBe(binding.voyage);
	expect(clamped.lossAtS).toBeGreaterThan(boundAtS);
	const saved = row(clamped, boundAtS);
	expect(parse(saved, clamped.completedAtS + 10)).toEqual(saved);
});

test("a passed check is remembered for the last keys only", () => {
	const once = rememberPassed(2);
	const ran: string[] = [];
	const run = (key: string) => once(key, () => ran.push(key));
	for (const key of ["a", "b", "a", "b"]) run(key);
	expect(ran).toEqual(["a", "b"]);
	run("c");
	run("b");
	run("c");
	expect(ran).toEqual(["a", "b", "c"]);
	run("a");
	expect(ran).toEqual(["a", "b", "c", "a"]);
	const fails = () =>
		once("bad", () => {
			throw new Error("no");
		});
	expect(fails).toThrow("no");
	expect(fails).toThrow("no");
});

test("the phase boundary is the bound loss time", () => {
	expect(missingShipmentPhaseAt(10, 9)).toBe("scheduled");
	expect(missingShipmentPhaseAt(10, 10)).toBe("lost");
});

test("an absent row reads empty and a valid row is returned as a copy", () => {
	expect(
		parseMissingShipments({ list: undefined, single: undefined }, SEED, 0, NOW),
	).toEqual([]);
	const raw = row();
	const parsed = parse(raw)!;
	expect(parsed).toEqual(raw);
	expect(parsed).not.toBe(raw);
});

test("only plain records with known fields are read", () => {
	expect(() => parse(null)).toThrow(REFUSED);
	expect(() => parse(Object.assign([], row()))).toThrow(REFUSED);
	refuses((r) => {
		r.binding = null;
	});
	refuses((r) => {
		r.observations = [
			Object.assign(() => {}, { source: "scan", atS: lossAtS }),
		];
	});
	refuses((r) => {
		r.extra = 1;
	});
	refuses((r) => {
		r.binding.lossPos = { x: 0, y: 0, z: 0 };
	});
	refuses((r) => {
		r.observations[0].extra = 1;
	});
	refuses((r) => {
		r.items.extra = 1;
	});
	refuses((r) => {
		r.items.cargo.sealed = true;
	});
	refuses((r) => {
		r.items.recorder.name = "Mara";
	});
});

test("the galaxy, the binding time and the phase are checked before any flight", () => {
	expect(() => parse(row(), NOW, 1)).toThrow(REFUSED);
	for (const boundAtS of [-1, "0", null])
		refuses((r) => {
			r.boundAtS = boundAtS;
		});
	refuses((r) => {
		r.phase = "scheduled";
	});
	refuses((r) => {
		r.boundAtS = 10;
		r.phase = "scheduled";
		r.observations = [];
		delete r.loss;
		delete r.identifiedAtS;
	}, 5);
	accepts((r) => {
		r.boundAtS = 10;
		r.phase = "scheduled";
		r.observations = [];
		delete r.loss;
		delete r.identifiedAtS;
	}, 10);
});

test("events happen between the loss and now", () => {
	accepts((r) => {
		r.marketAppliedAtS = lossAtS;
	});
	accepts((r) => {
		r.marketAppliedAtS = NOW;
	});
	for (const at of [lossAtS - 1, NOW + 1, String(lossAtS)])
		refuses((r) => {
			r.marketAppliedAtS = at;
		});
	refuses((r) => {
		r.observations.push({ source: "scan", atS: NOW + 1 });
	});
});

test("observations are a bounded list of named sources", () => {
	const full = Array.from(
		{ length: MISSING_SHIPMENT_OBSERVATION_LIMIT },
		() => ({ source: "x".repeat(128), atS: lossAtS }),
	);
	accepts((r) => {
		r.observations = full;
	});
	refuses((r) => {
		r.observations = [...full, full[0]];
	});
	refuses((r) => {
		r.observations = "";
		delete r.identifiedAtS;
	});
	for (const source of ["", "  ", 5, ["scan"], "x".repeat(129)])
		refuses((r) => {
			r.observations[0].source = source;
		});
});

test("identification needs an observation made by then", () => {
	accepts((r) => {
		r.observations.push({ source: "scan", atS: NOW });
	});
	refuses((r) => {
		r.observations = [];
	});
	refuses((r) => {
		r.observations = [{ source: "scan", atS: NOW }];
	});
	refuses((r) => {
		r.identifiedAtS = lossAtS - 1;
	});
});

test("each item has one known state and is claimed only once identified", () => {
	accepts((r) => {
		r.items.pod.state = "held";
	});
	accepts((r) => {
		r.observations = [];
		delete r.identifiedAtS;
	});
	refuses((r) => {
		r.items.pod.state = "lost";
	});
	refuses((r) => {
		r.items.pod.state = "held";
		delete r.identifiedAtS;
	});
	refuses((r) => {
		r.items.pod.name = " ";
	});
	refuses((r) => {
		r.items.pod.sealed = false;
	});
	refuses((r) => {
		r.items.cargo.tonnes = 2;
	});
	refuses((r) => {
		r.items.recorder.partial = false;
	});
});

test("an incident is resolved exactly when everything is handed over", () => {
	const handOver = (r: any) => {
		for (const item of Object.values<any>(r.items)) item.state = "handed-over";
	};
	accepts((r) => {
		handOver(r);
		r.resolvedAtS = NOW;
	});
	accepts((r) => {
		r.items.pod.state = "handed-over";
	});
	refuses(handOver);
	refuses((r) => {
		r.resolvedAtS = NOW;
	});
	refuses((r) => {
		handOver(r);
		r.resolvedAtS = lossAtS - 1;
	});
});

test("the binding must name a voyage a local freighter flies", () => {
	refuses((r) => {
		r.binding.system = 100_000;
	});
	refuses((r) => {
		r.binding.key = "2:station-trade/traffic-99";
	});
	refuses((r) => {
		r.binding.voyage = -1;
	});
	expect(() =>
		parse(
			changed((r) => {
				r.binding.direction = "return";
			}),
		),
	).toThrow(/^missing shipment: binding from: expected /);
	refuses((r) => {
		r.binding.tonnes++;
	});
	refuses((r) => {
		r.binding.good = "Narcotics";
	});
	refuses((r) => {
		r.binding.lossAtS -= 0.001;
		r.observations[0].atS = lossAtS;
	});
	for (const unlawful of [
		bind("station-trade/traffic-01"),
		bind("station-refinery/traffic-01"),
		bind(FREIGHTER, { instance: -1 }),
		bind(FREIGHTER, { destination: "trade" }),
		bind("station-trade/traffic-06", { cargo: false }),
	])
		expect(() => parse(row(unlawful), unlawful.completedAtS)).toThrow();
	expect(() =>
		parse(
			changed((r) => {
				r.binding.completedAtS += 1;
			}),
		),
	).toThrow(/^missing shipment: binding completedAtS: expected /);
});

test("a leg with no loss point is refused when the save omits its loss time", () => {
	refuses((r) => {
		r.boundAtS = binding.completedAtS;
		delete r.binding.lossAtS;
		r.observations = [];
		delete r.identifiedAtS;
	});
});

test("a later voyage, another instance and a late binding all read back", () => {
	for (const [bound, boundAtS] of [
		[bind(FREIGHTER, { afterVoyage: binding.voyage }), 0],
		[bind(FREIGHTER, { instance: 1 }), 0],
		[bind(FREIGHTER, { boundAtS: 100_000 }), 100_000],
	] as const) {
		const raw = row(bound, boundAtS);
		expect(parse(raw, bound.completedAtS)).toEqual(raw);
	}
});

test("death restores checkpoint custody for the same voyage only", () => {
	const world = (incident?: MissingShipmentRow) => {
		const made = newWorld(SEED);
		if (incident) made.galaxies[0].missingShipments = [incident];
		return made;
	};
	const live = row();
	live.items.pod.state = "handed-over";
	live.items.cargo.state = "held";
	const saved = row();
	saved.items.cargo.state = "wreck";
	saved.items.recorder.state = "held";
	const states = (checkpoint?: MissingShipmentRow) => {
		const restored = restoreMissingShipmentCustody(
			world(live),
			checkpoint && world(checkpoint),
		);
		expect(restored.galaxies[1].missingShipments).toEqual([]);
		return Object.values(restored.galaxies[0].missingShipments[0]!.items).map(
			(i) => i.state,
		);
	};
	expect(states(saved).join()).toBe("handed-over,wreck,held");
	const fresh: (typeof saved.items.pod.state)[] = [
		"handed-over",
		"wreck",
		"wreck",
	];
	expect(states()).toEqual(fresh);
	for (const other of [
		{ key: "2:station-trade/traffic-06" as typeof binding.key },
		{ instance: 1 },
		{ voyage: binding.voyage + 1 },
	])
		expect(
			states({ ...saved, binding: { ...saved.binding, ...other } }),
		).toEqual(fresh);
	expect(live.items.cargo.state).toBe("held");
});

test("a clue keeps its channel and the time it was heard", () => {
	const saved = row();
	saved.observations = [
		{ source: "report", atS: lossAtS, channel: "report", heardAtS: NOW },
		{ source: "same instant", atS: NOW, channel: "sweep", heardAtS: NOW },
	];
	delete saved.identifiedAtS;
	expect(parseMissingShipment(saved, SEED, 0, NOW)!.observations).toEqual(
		saved.observations,
	);
});

test("a clue with an unknown channel or an impossible hearing is refused", () => {
	for (const bad of [
		{ channel: "rumour" },
		{ heardAtS: lossAtS - 1 },
		{ heardAtS: NOW + 1 },
		{ heardAtS: "soon" },
	]) {
		const saved = row();
		Object.assign(saved.observations[0], bad);
		expect(() => parseMissingShipment(saved, SEED, 0, NOW)).toThrow(REFUSED);
	}
});

test("a posted claim reward is a positive finite figure", () => {
	accepts((r) => {
		r.claim = { rewardCr: 0.01 };
	});
	for (const rewardCr of [0, -1, Number.POSITIVE_INFINITY, Number.NaN, "5"])
		refuses((r) => {
			r.claim = { rewardCr };
		});
	refuses((r) => {
		r.claim = { rewardCr: 1, paid: true };
	});
});

test("a rescue names a real port and only a landed pod has one", () => {
	const rescued = (rescue: Record<string, unknown>) => (r: any) => {
		r.items.pod.state = "handed-over";
		r.rescue = {
			galaxy: 0,
			system: 0,
			stationId: "station-trade",
			...rescue,
		};
	};
	accepts(rescued({}));
	accepts(rescued({ galaxy: 7, system: 255 }));
	for (const bad of [
		{ galaxy: 8 },
		{ galaxy: -1 },
		{ galaxy: 1.5 },
		{ system: 256 },
		{ system: -1 },
		{ system: 1.5 },
		{ stationId: " " },
		{ berth: 1 },
	])
		refuses(rescued(bad));
	refuses((r) => {
		r.rescue = { galaxy: 0, system: 0, stationId: "station-trade" };
	});
});

test("the incident parser validates optional memory before accepting the row", () => {
	const saved = row();
	saved.memory = {} as NonNullable<MissingShipmentRow["memory"]>;
	expect(() => parseMissingShipment(saved, SEED, 0, NOW)).toThrow(
		/incident memory/,
	);
});

const lostIn = (system: number) =>
	structuredClone(incident(SEED, system).lost.galaxies[0].missingShipments[0]!);
const [open2, open4, open0, open1] = [2, 4, 0, 1].map(lostIn);
const LATE = 1e5;
const list = (saved: { list?: unknown; single?: unknown }) =>
	parseMissingShipments(
		{ list: saved.list, single: saved.single },
		SEED,
		0,
		LATE,
	);
const resolved = (from: MissingShipmentRow): MissingShipmentRow => {
	const at = from.binding.lossAtS;
	const done = structuredClone(from);
	done.identifiedAtS = at;
	done.observations = [{ source: "scan", atS: at }];
	for (const item of Object.values(done.items)) item.state = "handed-over";
	done.resolvedAtS = at;
	return done;
};

test("the single row and the list read as a list, and never both", () => {
	expect(list({})).toEqual([]);
	expect(list({ single: open2 })).toEqual([open2]);
	expect(list({ list: [open2, open4, open0] })).toEqual([open2, open4, open0]);
	for (const both of [
		{ list: [open2], single: open4 },
		{ list: [], single: open4 },
	])
		expect(() => list(both)).toThrow(
			/^missing shipment: both a single incident and an incident list are saved$/,
		);
	for (const bad of [{}, null, "rows"])
		expect(() => list({ list: bad })).toThrow(
			/^missing shipment: the incidents are not a list$/,
		);
});

test("only unresolved incidents count against the open limit", () => {
	expect(() => list({ list: [open2, open4, open0, open1] })).toThrow(
		/^missing shipment: more than 3 incidents open in galaxy 0$/,
	);
	const rows = [open2, open4, open0, resolved(open1)];
	expect(list({ list: rows })).toEqual(rows);
});

test("one voyage is bound once, resolved or not", () => {
	for (const second of [open2, resolved(open2)])
		expect(() => list({ list: [open2, second] })).toThrow(
			`missing shipment: two incidents bound to voyage 0:${open2.binding.key}:${open2.binding.instance}:${open2.binding.voyage}`,
		);
});

test("a system holds one open incident beside any resolved ones", () => {
	const later = row(bind(FREIGHTER, { afterVoyage: binding.voyage }));
	const earlier = row();
	const now = later.binding.completedAtS + 10;
	const read = (rows: MissingShipmentRow[]) =>
		parseMissingShipments({ list: rows, single: undefined }, SEED, 0, now);
	expect(() => read([earlier, later])).toThrow(
		/^missing shipment: two incidents open in system 2$/,
	);
	expect(read([resolved(earlier), later])).toHaveLength(2);
});

test("a saved timeline is read only when it agrees with the loss and the clock", () => {
	const decidedAt = lossAtS + INCIDENT_INTERVENTION_S;
	const expiresAt = lossAtS + INCIDENT_WRECK_S;
	const late = expiresAt + 100;
	const decided = { intervention: "none", outcome: "lost" };
	const expired = { ...decided, expiredAtS: expiresAt };
	const heard = [{ source: "s", atS: lossAtS }];
	const set = (timeline: unknown) => (r: any) => {
		r.timeline = timeline;
		r.observations = heard;
	};
	const closed = (timeline: unknown) => (r: any) => {
		set(timeline)(r);
		r.resolvedAtS = expiresAt;
	};

	accepts(set({}));
	accepts(set(decided), decidedAt);
	accepts(closed(expired), expiresAt);
	accepts(closed(expired), late);
	const holding = (r: any) => {
		set(expired)(r);
		r.identifiedAtS = lossAtS;
		r.items.cargo.state = "held";
	};
	accepts(holding, late);
	refuses(holding, expiresAt - 1);

	refuses(set({ ...decided, extra: 1 }), late);
	refuses(set({ outcome: "lost" }), late);
	refuses(set({ intervention: "none" }), late);
	refuses(set({ intervention: "none", outcome: "saved" }), late);
	refuses(set({ intervention: "repelled", outcome: "lost" }), late);
	refuses(set(decided), decidedAt - 1);
	refuses(closed({ expiredAtS: expiresAt }), late);
	refuses(closed({ ...decided, expiredAtS: expiresAt - 1 }), late);
	refuses(closed(expired), expiresAt - 1);
	refuses((r) => {
		closed(expired)(r);
		r.observations = [];
	}, late);
	const heardAt =
		(...times: number[]) =>
		(r: any) => {
			closed(expired)(r);
			r.observations = times.map((heardAtS) => ({
				source: "s",
				atS: lossAtS,
				heardAtS,
			}));
		};
	accepts(heardAt(lossAtS, expiresAt + 1), late);
	accepts(heardAt(expiresAt - 1), late);
	refuses(heardAt(expiresAt), late);
	refuses(heardAt(expiresAt + 1), late);
	refuses(set(expired), late);
	refuses((r) => {
		closed(expired)(r);
		r.identifiedAtS = lossAtS;
		r.items.cargo.state = "held";
	}, late);
	refuses((r) => {
		set(decided)(r);
		r.resolvedAtS = expiresAt;
	}, late);
});
