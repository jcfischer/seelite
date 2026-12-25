import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Every TypeScript file under `root/src`, named relative to it, in name order. */
export function sourceFiles(root: string): { file: string; text: string }[] {
	return readdirSync(join(root, "src"), { recursive: true })
		.map(String)
		.filter((file) => file.endsWith(".ts"))
		.sort()
		.map((file) => ({
			file,
			text: readFileSync(join(root, "src", file), "utf8"),
		}));
}
