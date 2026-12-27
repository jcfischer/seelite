import { expect, test } from "bun:test";
import { accountingSaveCases } from "../scripts/lib/accounting-save-cases";
import { accountOf, emptyAccount, encodeAccount } from "../src/commodity-pools";
import { mass, money } from "../src/exact-amount";
import { parseSave, serializeSave } from "../src/save-envelope";

test("every accounting save case serializes and parses, with the widest case filling every pool", () => {
	const cases = accountingSaveCases();
	const parsed = new Map(
		cases.map(({ name, save }) => [
			name,
			parseSave(JSON.parse(JSON.stringify(serializeSave(save)))),
		]),
	);
	expect([...parsed.keys()]).toEqual([
		"migrated-save19",
		"typical-50-systems",
		"actual-generator-saturation",
		"structural-wide-accounting-and-recovery",
	]);
	const widest = parsed.get("structural-wide-accounting-and-recovery");
	if (!widest) throw new Error("missing widest accounting save case");
	const account = accountOf(widest.commander.state);
	const poolNames = Object.keys(emptyAccount().pools);
	expect(Object.keys(encodeAccount(account).pools)).toEqual(poolNames);
	for (const name of poolNames) {
		expect(account.pools[name]).toEqual({
			totalMass: mass.fromTicks(mass.maxTicks),
			unknownMass: mass.fromTicks(mass.maxTicks),
			unrecoveredCost: money.fromTicks(money.maxTicks),
		});
	}
});
