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
	"armMissingShipment",
	"compactWorld",
	"departShipmentSystem",
	"discoverNearbyFields",
	"identifyMissingShipment",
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
	"recordDestinationReport",
	"recordShipmentClue",
	"rememberIncident",
	"repairCapability",
	"reserveMissingShipment",
	"setDepositRow",
	"setLegalAssaulted",
	"setLegalHeat",
	"setLegalWitnesses",
	"settleIncident",
	"visit",
	"withRefineryQueue",
	"withShipment",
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
		]);
		const writers = [...worldWritersIn(ROOT)].flatMap(([module, names]) =>
			names.map((name) => ({ module, name })),
		);
		const undecided = writers
			.filter(({ name }) => !decided.has(name))
			.map(
				({ module, name }) =>
					`src/${module}.ts exports ${name}: if a pilot's act applies it, list it in HOLDINGS_ONLY (scripts/eslint/holdings-only.mjs) and call it from a hold event; otherwise list it in OUTSIDE_HOLDINGS`,
			);
		expect(undecided).toEqual([]);
		const names = writers.map(({ name }) => name);
		expect(OUTSIDE_HOLDINGS.filter((name) => !names.includes(name))).toEqual(
			[],
		);
	});
});

test("worldWriters reads functions and arrows, and only exported ones", () => {
	const text = [
		"export function a(w: WorldState): WorldState { return w; }",
		"export const b = (w: WorldState): WorldState => w;",
		"function c(w: WorldState): WorldState { return w; }",
		"export function d(w: WorldState): number { return 1; }",
		"export const e = (w: WorldState): WorldState | null => w;",
	].join("\n");
	expect(worldWriters(text)).toEqual(["a", "b", "e"]);
});
