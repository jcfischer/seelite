import { expect, test } from "bun:test";
import { flyFreighter, freighterManifest } from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { lossPoint, missingShipmentCargo } from "../src/missing-shipment";
import {
	advanceMissingShipment,
	MISSING_SHIPMENT_OBSERVATION_LIMIT,
	type MissingShipmentRow,
	missingShipmentPhaseAt,
	parseMissingShipment,
	rememberPassed,
	restoreMissingShipmentCustody,
} from "../src/missing-shipment-state";
import { generateContents } from "../src/system";
import { newWorld } from "../src/world-state";

const SEED = 47;
const galaxy = generateGalaxy(SEED, 0);
const record = galaxy.systems[2];
const actors = buildHaulerPlans(galaxy, record.index, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);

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
		return {
			...identity,
			galaxy: 0,
			good: line?.good as string,
			tonnes: line?.tonnes as number,
			lossAtS: loss.lossAtS,
		};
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

test("the clock alone moves a bound voyage from scheduled to lost", () => {
	expect(missingShipmentPhaseAt(10, 9)).toBe("scheduled");
	expect(missingShipmentPhaseAt(10, 10)).toBe("lost");
	const scheduled = { ...row(), phase: "scheduled" as const };
	expect(advanceMissingShipment(scheduled, lossAtS)!.phase).toBe("lost");
	expect(advanceMissingShipment(scheduled, lossAtS - 1)).toBe(scheduled);
	expect(advanceMissingShipment(undefined, lossAtS)).toBeUndefined();
});

test("an absent row reads empty and a valid row is returned as a copy", () => {
	expect(parse(undefined)).toBeUndefined();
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
		delete r.identifiedAtS;
	}, 5);
	accepts((r) => {
		r.boundAtS = 10;
		r.phase = "scheduled";
		r.observations = [];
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
		if (incident) made.galaxies[0].missingShipment = incident;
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
		expect("missingShipment" in restored.galaxies[1]).toBe(false);
		return Object.values(restored.galaxies[0].missingShipment!.items).map(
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
