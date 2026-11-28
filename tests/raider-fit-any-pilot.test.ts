import { describe, expect, test } from "bun:test";
import { HULL_IDS, HULL_SPECS } from "../src/hull";
import { type FittedShip, strength } from "../src/kill-credit";
import { type Loadout, makeModule, stockLoadout } from "../src/loadout";
import { npcLoadout } from "../src/npc-loadout";
import {
	STARTER_SURVIVAL_MAX_S,
	SURVIVAL_MIN_S,
	isStarterPilot,
	judgeFit,
	lighteningChain,
	selectRaiderFit,
	selectRaiderFitFromChain,
	stockCourierShip,
	survivalSeconds,
} from "../src/raider-strength-match";
import { RAIDER_HULL_ID } from "../src/raider-slots";

const plant = makeModule("power-plant", 1);
const nonStock: Record<string, FittedShip> = {
	"courier stripped": { hull: "courier", loadout: { plant } },
	"courier mining only": {
		hull: "courier",
		loadout: { ...stockLoadout("courier"), h1: makeModule("mining-laser", 1) },
	},
	"courier beam": {
		hull: "courier",
		loadout: { ...stockLoadout("courier"), h1: makeModule("beam-laser", 1) },
	},
	"courier armour only": {
		hull: "courier",
		loadout: { plant, i1: makeModule("armour-plating", 1) },
	},
	"courier shield only": {
		hull: "courier",
		loadout: { plant, u1: makeModule("shield-booster", 1) },
	},
	"interceptor beam and shield": {
		hull: "interceptor",
		loadout: {
			...stockLoadout("interceptor"),
			h1: makeModule("beam-laser", 2),
			u1: makeModule("shield-booster", 1),
		},
	},
};
const pilots: Record<string, FittedShip> = {
	...Object.fromEntries(
		HULL_IDS.map((hull) => [
			`${hull} stock`,
			{ hull, loadout: stockLoadout(hull) },
		]),
	),
	...nonStock,
};
const describeFit = (loadout: Loadout) =>
	Object.entries(loadout)
		.map(([slot, m]) => `${slot}:${m.module}/${m.size}${m.grade}`)
		.join(",");

describe("any pilot floor sweep", () => {
	test("covers every stock hull and weaker non-stock pilots", () => {
		for (const hull of HULL_IDS)
			expect(pilots[`${hull} stock`]).toEqual({
				hull,
				loadout: stockLoadout(hull),
			});
		expect(strength(nonStock["courier stripped"])).toBeLessThan(
			strength(stockCourierShip()),
		);
	});

	test("reports each pilot and every seeded floor grade against its survival window", () => {
		const floors = new Map<string, Loadout>();
		for (let seed = 0; seed < 1000; seed++) {
			const floor = lighteningChain(npcLoadout(RAIDER_HULL_ID, seed)).at(-1)!;
			floors.set(describeFit(floor), floor);
		}
		expect([...floors.values()].map((floor) => floor.h1.grade).sort()).toEqual([
			"A",
			"D",
			"E",
		]);
		const reports = Object.entries(pilots).flatMap(([name, pilot]) => {
			const starter = isStarterPilot(pilot);
			return [...floors].map(([fit, floor]) => {
				const survivalS = survivalSeconds(floor, pilot);
				const minimum = survivalS >= SURVIVAL_MIN_S;
				const maximum = !starter || survivalS <= STARTER_SURVIVAL_MAX_S;
				const verdict = judgeFit(floor, pilot);
				let maximumLabel = "n/a";
				if (starter) maximumLabel = maximum ? "PASS" : "FAIL";
				const report = `pilot ${name} [${describeFit(pilot.loadout)}] raider [${fit}] survival=${survivalS}s min=${minimum ? "PASS" : "FAIL"} starter-max=${maximumLabel} verdict=${verdict.reason}`;
				console.log(report);
				return { report, verdict, survivalS, minimum, maximum };
			});
		});
		for (const { report, verdict, survivalS, minimum, maximum } of reports) {
			expect(verdict.survivalS, report).toBe(survivalS);
			expect(verdict.ok, report).toBe(minimum && maximum);
			expect(verdict.ok, report).toBe(true);
		}
	});

	test("selected fits pass for the non-stock pilots over 1000 seeds", () => {
		for (const [name, pilot] of Object.entries(nonStock)) {
			for (let seed = 0; seed < 1000; seed++) {
				const pick = selectRaiderFit(seed, pilot);
				const report = `pilot ${name} [${describeFit(pilot.loadout)}] seed ${seed} raider [${describeFit(pick.loadout)}] survival=${pick.verdict.survivalS}s`;
				expect(pick.verdict.ok, report).toBe(true);
				expect(pick.verdict.kind, report).toBe("matched");
			}
		}
	});
});

describe("exhausted candidate chain policy", () => {
	const courier = stockCourierShip();
	const tooStrong: Loadout = {
		plant,
		h1: makeModule("military-laser", 2, "A"),
		h2: makeModule("military-laser", 1, "A"),
	};
	const unarmed: Loadout = { plant };

	test("production selection retains the floor for a synthetic weak interceptor hull", () => {
		const original = HULL_SPECS.interceptor;
		Object.defineProperty(HULL_SPECS, "interceptor", {
			value: { ...original, integrity: 40, shieldPool: 40 },
		});
		try {
			const pilot: FittedShip = {
				hull: "interceptor",
				loadout: stockLoadout("interceptor"),
			};
			for (let seed = 0; seed < 1000; seed++) {
				const chain = lighteningChain(npcLoadout(RAIDER_HULL_ID, seed));
				const pick = selectRaiderFit(seed, pilot);
				const report = `synthetic weak interceptor [${describeFit(pilot.loadout)}] seed ${seed} raider [${describeFit(pick.loadout)}] survival=${pick.verdict.survivalS}s`;
				expect(
					chain.every((fit) => !judgeFit(fit, pilot).ok),
					report,
				).toBe(true);
				expect(pick.loadout, report).toEqual(chain.at(-1)!);
				expect(pick.step, report).toBe(chain.length - 1);
				expect(pick.verdict, report).toEqual({
					...judgeFit(pick.loadout, pilot),
					ok: false,
					kind: "floor-retained",
				});
				expect(pick.verdict.reason, report).toBe("short");
				expect(pick.verdict.survivalS, report).toBeGreaterThan(0);
				expect(pick.verdict.survivalS, report).toBeLessThan(SURVIVAL_MIN_S);
			}
		} finally {
			Object.defineProperty(HULL_SPECS, "interceptor", { value: original });
		}
	});

	test("retains the final candidate and its failed verdict when none passes", () => {
		const pick = selectRaiderFitFromChain([tooStrong, unarmed], courier);
		expect(pick.loadout).toBe(unarmed);
		expect(pick.step).toBe(1);
		expect(pick.kept).toBe(false);
		expect(pick.verdict).toEqual({
			...judgeFit(unarmed, courier),
			ok: false,
			kind: "floor-retained",
		});
		expect(pick.verdict.ok).toBe(false);
		expect(pick.verdict.reason).toBe("long");
		expect(pick.verdict.survivalS).toBe(Number.POSITIVE_INFINITY);
	});

	test("a one-candidate chain also records retention rather than success", () => {
		const pick = selectRaiderFitFromChain([tooStrong], courier);
		expect(pick.loadout).toBe(tooStrong);
		expect(pick.kept).toBe(true);
		expect(pick.step).toBe(0);
		expect(pick.verdict.kind).toBe("floor-retained");
		expect(pick.verdict.reason).toBe("strength");
	});

	test("retention preserves a finite survival time below the minimum", () => {
		const pilot = nonStock["interceptor beam and shield"];
		const racked: Loadout = {
			plant,
			h1: makeModule("pulse-laser", 2, "D"),
			h2: makeModule("missile-rack", 1),
		};
		const pick = selectRaiderFitFromChain([racked], pilot);
		expect(pick.verdict.kind).toBe("floor-retained");
		expect(pick.verdict.reason).toBe("short");
		expect(pick.verdict.survivalS).toBe(survivalSeconds(racked, pilot));
		expect(pick.verdict.survivalS).toBeGreaterThan(0);
		expect(pick.verdict.survivalS).toBeLessThan(SURVIVAL_MIN_S);
	});

	test("stops at the first passing candidate and records a match", () => {
		const floor = lighteningChain(tooStrong).at(-1)!;
		const pick = selectRaiderFitFromChain([tooStrong, floor, unarmed], courier);
		expect(pick.loadout).toBe(floor);
		expect(pick.step).toBe(1);
		expect(pick.verdict).toEqual({
			...judgeFit(floor, courier),
			ok: true,
			kind: "matched",
		});
	});
});
