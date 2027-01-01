import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Linter } from "eslint";
import {
	CREDIT_STEPS,
	HOLDINGS_ONLY,
	holdingsLint,
} from "../scripts/eslint/holdings-only.mjs";
import { seeliteLint } from "../scripts/eslint/seelite.mjs";
import { worldWriters, worldWritersIn } from "./helpers/world-writers";

const ROOT = join(import.meta.dir, "..");

const OUTSIDE_HOLDINGS = [
	"advanceTo",
	"advanceWorldSteps",
	"armMissingShipment",
	"assaulted",
	"called",
	"chargeOffence",
	"commitFreight",
	"dispatchFreight",
	"unloadFreight",
	"settleFreightAway",
	"settleFreightLoad",
	"loseFreight",
	"loseLoad",
	"compactWorld",
	"departShipmentSystem",
	"discoverNearbyFields",
	"endTrap",
	"freeAttacked",
	"handOverIncident",
	"hearIncidents",
	"identifyDerelicts",
	"identifyMissingShipment",
	"leaveIncident",
	"loseAttacked",
	"loseRecording",
	"rejoinTraffic",
	"relayBreaches",
	"materializeDerelict",
	"newWorld",
	"observe",
	"observeDerelict",
	"observeDocking",
	"observeScan",
	"observeSystemRelay",
	"parseWorld",
	"passageTaken",
	"quoteShipmentClaim",
	"reconcileRescueBerths",
	"recordBeaconSweep",
	"recordBeltSweep",
	"recordCarrierRelay",
	"hearOverdue",
	"recordDestinationReport",
	"recordShipmentClue",
	"rememberContact",
	"rememberIncident",
	"rememberTalk",
	"repairCapability",
	"reserveMissingShipment",
	"setDepositRow",
	"setLegalAssaulted",
	"setLegalHeat",
	"setLegalWitnesses",
	"settleIncident",
	"shotDown",
	"stationRemembers",
	"visit",
	"visitStation",
	"withLiveScene",
	"withRefineryQueue",
	"withShipment",
	"writePerson",
];

const READERS_OF_UNDECLARED_RESULT = [
	"capabilityAvailability",
	"derelictReadings",
	"holdOf",
	"liveDerelicts",
	"missingShipmentWreck",
	"scoopShipmentItem",
	"shipmentHeldItems",
	"shipmentHeldTonnes",
];

const linter = new Linter({ configType: "flat" });

function refused(file: string, code: string): string[] {
	return linter
		.verify(
			code,
			[{ files: ["**/*.ts"], ...seeliteLint }, ...holdingsLint],
			file,
		)
		.filter((m) => m.ruleId === "no-restricted-imports")
		.map((m) => /'(\w+)' import/.exec(m.message)?.[1] ?? m.message);
}

describe("only Holdings applies what a pilot's act writes", () => {
	test("a module that settles a payment or a pilot's world write is refused", () => {
		const code = [
			'import { changeCash, mass } from "./commodity-pools";',
			'import { ladderAfterSettlement } from "./ladder";',
			'import { advanceTo, countShipmentJump } from "../world-state";',
		].join("\n");
		expect(refused("src/main.ts", code)).toEqual([
			"changeCash",
			"ladderAfterSettlement",
			"countShipmentJump",
		]);
		expect(refused("src/holdings.ts", code)).toEqual([]);
		for (const step of CREDIT_STEPS)
			expect(refused(step, code)).toEqual([
				"ladderAfterSettlement",
				"countShipmentJump",
			]);
	});

	test("the raider's payout is refused too, and the station's quotes are not", () => {
		const code = [
			'import { bankRaiderCash, raiderKillPayCr } from "./raider-cash";',
			'import { hullOffer, transactAtStation } from "./station-commerce";',
		].join("\n");
		expect(refused("src/main.ts", code)).toEqual(["bankRaiderCash"]);
		expect(refused("src/holdings.ts", code)).toEqual([]);
	});

	test("every restricted name is still exported by its module", () => {
		for (const [module, names] of Object.entries(HOLDINGS_ONLY)) {
			const text = readFileSync(join(ROOT, "src", `${module}.ts`), "utf8");
			for (const name of names)
				expect(text).toMatch(
					new RegExp(`^export (?:function|const) ${name}\\b`, "m"),
				);
		}
	});

	test("every exported world writer is classified", () => {
		const decided = new Set([
			...Object.values(HOLDINGS_ONLY).flat(),
			...OUTSIDE_HOLDINGS,
			...READERS_OF_UNDECLARED_RESULT,
		]);
		const writers = [...worldWritersIn(ROOT)].flatMap(([module, names]) =>
			names.map((name) => ({ module, name })),
		);
		const undecided = writers
			.filter(({ name }) => !decided.has(name))
			.map(
				({ module, name }) =>
					`src/${module}.ts exports ${name}: if a pilot's act applies it, list it in HOLDINGS_ONLY (scripts/eslint/holdings-only.mjs) and call it from a hold event; otherwise list it in OUTSIDE_HOLDINGS. If it only reads the world, declare its result`,
			);
		expect(undecided).toEqual([]);
		const names = writers.map(({ name }) => name);
		expect(
			[...OUTSIDE_HOLDINGS, ...READERS_OF_UNDECLARED_RESULT].filter(
				(name) => !names.includes(name),
			),
		).toEqual([]);
	});
});

test("worldWriters reads every exported function that may return a world", () => {
	const text = [
		"export function a(w: WorldState): WorldState { return w; }",
		"export const b = (w: WorldState): WorldState => w;",
		"function c(w: WorldState): WorldState { return w; }",
		"export function d(w: WorldState): number { return 1; }",
		"export const e = (w: WorldState): null | WorldState => w;",
		"export const f = (w: WorldState) => ({ ...w });",
		"export const g = (n: number) => n;",
		"export function h(): { world: WorldState } { return x; }",
	].join("\n");
	expect(worldWriters(text)).toEqual(["a", "b", "e", "f", "h"]);
});
