import { expect, test } from "bun:test";
import { debitDeep } from "../src/rock-drill";

test("a deep cut rebases a water debit and adds none", () => {
	expect(debitDeep({ water: 30, at: 0 }, 3600, 2)).toStrictEqual({
		deep: 2,
		water: 20,
		at: 3600,
	});
	expect(debitDeep(undefined, 9, 2)).toStrictEqual({ deep: 2, at: 9 });
});
