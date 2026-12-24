import { expect, test } from "bun:test";
import { coldRingCache } from "./helpers/cold-ring-pieces";

test("cold ring prebuild skips warm families, names malformed ice and keeps a tick's intervening result", async () => {
	expect(await coldRingCache()).toEqual([0, 2, 3, 4]);
});
