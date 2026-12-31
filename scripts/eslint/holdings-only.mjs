/**
 * What only a Holdings act may call, by the module that exports it: the writers
 * of a pilot's credits and Ladder, and the world writers a pilot's act applies
 * together with them. `CONTEXT.md`, **Holdings**, owns the rule.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const HOLDINGS_ONLY = Object.freeze({
	"commodity-pools": ["changeCash"],
	ladder: ["ladderAfterSettlement"],
	"incident-memory": ["transferIncidentCopy"],
	"missing-shipment-handoff": ["shipmentHandedOver"],
	"missing-shipment-state": ["restoreMissingShipmentCustody"],
	"missing-shipment-wreck": ["identifyShipmentWreck"],
	"people-talk": ["rememberDeclinedTip"],
	"raider-cash": ["awardRaiderKill", "bankRaiderCash"],
	"survivor-passage": ["endOpenPassages"],
	"world-state": [
		"applyTransition",
		"recordMarketStock",
		"countShipmentJump",
		"recordShipmentDeparture",
		"scoopDerelict",
		"setDeficits",
		"withDeathWreck",
	],
});

/**
 * The modules besides Holdings that compute a payment. `raider-cash` is called
 * by Holdings alone. `station-commerce` stays open: the Shipyard and Outfitting
 * quote from `hullOffer` and `transactAtStation`, whose result changes nothing
 * until a hold event adopts it.
 */
export const CREDIT_STEPS = ["src/raider-cash.ts", "src/station-commerce.ts"];

const restrict = (modules) => ({
	"no-restricted-imports": [
		"error",
		{
			patterns: Object.entries(modules).map(([module, importNames]) => ({
				regex: `(?:^|/)${module}(?:\\.ts)?$`,
				importNames,
				message:
					"Only src/holdings.ts applies this. Add or extend a hold event there and adopt its outcome once, so the credits, the Ladder and the world move together.",
			})),
		},
	],
});

const { "commodity-pools": _credits, ...withoutCredits } = HOLDINGS_ONLY;

/**
 * Keeps `HOLDINGS_ONLY` out of every module but its owner.
 * @type {import("eslint").Linter.Config[]}
 */
export const holdingsLint = [
	{
		files: ["src/**/*.ts"],
		ignores: ["src/holdings.ts", ...CREDIT_STEPS],
		rules: restrict(HOLDINGS_ONLY),
	},
	{ files: CREDIT_STEPS, rules: restrict(withoutCredits) },
];
