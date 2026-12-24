import { readFileSync } from "node:fs";
import { setRockShapeSource } from "../../src/field-collision";
import { decodeRockHeightfields } from "../../src/rock-heightfields";

let decoded: ReturnType<typeof decodeRockHeightfields> | undefined;
/** The authored rock heightfields, read from the file the game inlines. */
export const rockHeightfields = () => {
	decoded ??= decodeRockHeightfields(
		new Uint8Array(readFileSync("src/models/rock-heightfields.bin")),
	);
	return decoded;
};
setRockShapeSource(rockHeightfields);
