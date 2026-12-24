import { readFileSync } from "node:fs";

export const hyperdriveSave = () =>
	JSON.parse(
		readFileSync(
			new URL("../fixtures/save-v12-galactic-hyperdrive.json", import.meta.url),
			"utf8",
		),
	);
