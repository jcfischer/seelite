import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const thrown of [
	'new Error("fixture boot failed")',
	'"fixture boot failed"',
]) {
	test(`an aborted yard measurement records its failure (${thrown})`, () => {
		const root = mkdtempSync(join(tmpdir(), "yard-measurement-"));
		mkdirSync(join(root, "dist/assets"), { recursive: true });
		const script = new URL(
			"../scripts/measure-yard-structure.mjs",
			import.meta.url,
		).href;
		const lock = new URL("../scripts/lib/probe-lock.mjs", import.meta.url).href;
		const driver = `
import { mock } from "bun:test";
import { writeFileSync } from "node:fs";
mock.module(${JSON.stringify(import.meta.resolve("vite"))}, () => ({
  build: async () => {},
  preview: async () => { throw ${thrown}; },
}));
const actualLock = await import(${JSON.stringify(lock)});
mock.module(${JSON.stringify(lock)}, () => ({
  ...actualLock,
  holdProbeLockOrExit: async () => () => writeFileSync("released", "yes"),
}));
await import(${JSON.stringify(script)});
`;
		try {
			const run = spawnSync("bun", ["--eval", driver], {
				cwd: root,
				env: { ...process.env, OUT: root },
				encoding: "utf8",
			});
			expect(run.status).not.toBe(0);
			expect(run.stderr).toContain("fixture boot failed");
			const report = JSON.parse(
				readFileSync(join(root, "measurement.json"), "utf8"),
			);
			expect(report.errors).toEqual(["fixture boot failed"]);
			expect(report.passed).toBe(false);
			expect(Number.isNaN(Date.parse(report.ended))).toBe(false);
			expect(readFileSync(join(root, "released"), "utf8")).toBe("yes");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
}
