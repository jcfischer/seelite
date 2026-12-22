import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
	copyFileSync,
	symlinkSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spikePaths, strykerConfig } from "./mutation-changed";

test("Stryker keeps public metadata while excluding downloaded audio assets", () => {
	const root = mkdtempSync(join(tmpdir(), "seelite-mutation-public-"));
	try {
		for (const dir of [
			"src",
			"tests",
			"public/music-samples",
			"public/voice-model",
		])
			mkdirSync(join(root, dir), { recursive: true });
		symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
		writeFileSync(join(root, "package.json"), '{"type":"module"}');
		writeFileSync(join(root, "src/value.ts"), "export const value = 1;");
		writeFileSync(join(root, "public/_headers"), "/assets/*\n");
		for (const dir of ["music-samples", "voice-model"])
			writeFileSync(join(root, "public", dir, "large.bin"), "not needed");
		writeFileSync(
			join(root, "tests/value.test.ts"),
			`
import { expect, test } from "bun:test";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { value } from "../src/value";
test("public metadata survives sandbox assembly", () => {
  expect(value).toBe(1);
  expect(readdirSync("public")).toEqual(["_headers"]);
  expect(readFileSync("public/_headers", "utf8")).toBe("/assets/*\\n");
  expect(existsSync("public/music-samples/large.bin")).toBe(false);
  expect(existsSync("public/voice-model/large.bin")).toBe(false);
});
`,
		);
		writeFileSync(
			join(root, "stryker.json"),
			JSON.stringify({
				...strykerConfig(
					"src/value.ts",
					[{ start: 1, end: 1 }],
					["tests/value.test.ts"],
					"reports/value",
				),
				dryRunOnly: true,
			}),
		);
		const result = spawnSync(
			"node",
			[
				resolve("node_modules/@stryker-mutator/core/bin/stryker.js"),
				"run",
				"stryker.json",
			],
			{ cwd: root, encoding: "utf8" },
		);
		expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);

test("Stryker's sandbox holds the spike files the tests reach and none of the rest", () => {
	const root = mkdtempSync(join(tmpdir(), "seelite-mutation-spikes-"));
	try {
		const files: Record<string, string> = {
			"package.json": '{"type":"module"}',
			"src/value.ts": "export const value = 1;",
			"scripts/lib/compare.ts":
				'export { organic } from "../../spikes/field/organic";',
			"spikes/field/organic.ts": "export const organic = 2;",
			"spikes/field/evidence.png": "not needed",
			"spikes/stations/kit/prepare.ts": "export const prepare = 3;",
			"spikes/stations/huge.blend": "not needed",
			"spikes/hull/hull.glb": "fixture",
			"spikes/unrelated/large.bin": "not needed",
			"tests/value.test.ts": `
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { value } from "../src/value";
import { organic } from "../scripts/lib/compare";
test("spikes the tests reach survive sandbox assembly", async () => {
  expect(value + organic).toBe(3);
  const { prepare } = await import(new URL("../spikes/stations/kit/prepare.ts", import.meta.url).href);
  expect(prepare).toBe(3);
  expect(readFileSync("spikes/hull/hull.glb", "utf8")).toBe("fixture");
  for (const gone of ["field/evidence.png", "stations/huge.blend", "unrelated/large.bin"])
    expect(existsSync(\`spikes/\${gone}\`)).toBe(false);
});
`,
		};
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(join(root, path, ".."), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
		const inRoot = (path: string) =>
			statSync(join(root, path), { throwIfNoEntry: false });
		const spikes = spikePaths(["tests/value.test.ts"], {
			read: (path) => files[path],
			isFile: (path) => inRoot(path)?.isFile() ?? false,
			isDir: (path) => inRoot(path)?.isDirectory() ?? false,
		});
		writeFileSync(
			join(root, "stryker.json"),
			JSON.stringify({
				...strykerConfig(
					"src/value.ts",
					[{ start: 1, end: 1 }],
					["tests/value.test.ts"],
					"reports/value",
					{ spikes },
				),
				dryRunOnly: true,
			}),
		);
		const result = spawnSync(
			"node",
			[
				resolve("node_modules/@stryker-mutator/core/bin/stryker.js"),
				"run",
				"stryker.json",
			],
			{ cwd: root, encoding: "utf8" },
		);
		expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
		expect(existsSync(join(root, "spikes/unrelated/large.bin"))).toBe(true);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);

test("real CLI reports a weak assertion's survivor, kills it with boundary assertions, and leaves source bytes alone", () => {
	const root = mkdtempSync(join(tmpdir(), "seelite-mutation-control-"));
	const run = (args: string[], expected = 0, base = "HEAD^") => {
		const result = spawnSync(args[0], args.slice(1), {
			cwd: root,
			encoding: "utf8",
			env: {
				...process.env,
				GIT_AUTHOR_NAME: "Mutation control",
				GIT_AUTHOR_EMAIL: "mutation-control@example.invalid",
				GIT_COMMITTER_NAME: "Mutation control",
				GIT_COMMITTER_EMAIL: "mutation-control@example.invalid",
				MUTATION_BASE_REF: base,
				MUTATION_HEAD_REF: "HEAD",
				MUTATION_CONCURRENCY: "2",
				MUTATION_SHARD: "1/1",
				MUTATION_BUDGET_MINUTES: "10",
			},
		});
		expect(
			result.status,
			`${args.join(" ")}\n${result.stdout}\n${result.stderr}`,
		).toBe(expected);
		return result;
	};
	const git = (...args: string[]) =>
		run(["git", "-c", "core.hooksPath=/dev/null", ...args]);
	const write = (path: string, text: string) =>
		writeFileSync(join(root, path), text);
	try {
		for (const dir of ["src", "tests", "scripts"]) mkdirSync(join(root, dir));
		symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
		copyFileSync(
			"scripts/mutation-changed.ts",
			join(root, "scripts/mutation-changed.ts"),
		);
		write(".gitignore", "node_modules\nreports/\n.stryker-tmp/\n");
		write(
			"package.json",
			JSON.stringify({
				type: "module",
				scripts: { "test:mutation:changed": "bun scripts/mutation-changed.ts" },
			}),
		);
		write(
			"src/positive.ts",
			"export const untouched = 42;\nexport function positive(value: number) { return value >= 1; }\n",
		);
		write(
			"tests/positive.test.ts",
			'import { expect, test } from "bun:test";\nimport { positive } from "../src/positive";\ntest("positive", () => expect(typeof positive(1)).toBe("boolean"));\n',
		);
		git("init", "--quiet");
		git("add", ".");
		git("commit", "--quiet", "-m", "Control base");
		const source =
			"export const untouched = 42;\nexport function positive(value: number) { return value > 0; }\n";
		write("src/positive.ts", source);
		git("add", ".");
		git("commit", "--quiet", "-m", "Control changed predicate");
		const missing = run(
			["npm", "run", "test:mutation:changed"],
			2,
			"missing-mutation-base",
		);
		expect(missing.stderr).toContain("missing-mutation-base");
		expect(missing.stderr).not.toContain("Fetch origin/main");
		expect(
			run(["npm", "run", "test:mutation:changed"], 2, "origin/main").stderr,
		).toContain("Fetch origin/main");
		write(
			"tests/positive.test.ts",
			`${readFileSync(join(root, "tests/positive.test.ts"), "utf8")}\n`,
		);
		const dirty = run(["npm", "run", "test:mutation:changed"], 2);
		expect(dirty.stderr).toContain("clean checkout");
		expect(dirty.stderr).not.toContain("Fetch");
		git("add", ".");
		git("commit", "--quiet", "-m", "Control dirty checkout diagnostic");
		const weak = run(["npm", "run", "test:mutation:changed"], 1, "HEAD~2");
		expect(weak.stderr).toContain(
			"src/positive.ts:2 EqualityOperator -> value >= 0",
		);
		const reportDir = join(root, "reports/mutation/changed");
		expect(
			JSON.parse(
				readFileSync(join(reportDir, "src_positive_ts.config.json"), "utf8"),
			).concurrency,
		).toBe(2);
		const summary = JSON.parse(
			readFileSync(join(reportDir, "summary.json"), "utf8"),
		);
		expect(summary.checked[0].survivors.length).toBeGreaterThan(0);
		const report = JSON.parse(
			readFileSync(join(reportDir, "src_positive_ts.json"), "utf8"),
		);
		expect(
			report.files["src/positive.ts"].mutants.every(
				(m: { location: { start: { line: number } } }) =>
					m.location.start.line === 2,
			),
		).toBe(true);
		expect(readFileSync(join(root, "src/positive.ts"), "utf8")).toBe(source);
		write(
			"tests/positive.test.ts",
			'import { expect, test } from "bun:test";\nimport { positive } from "../src/positive";\ntest("positive", () => { expect(positive(1)).toBe(true); expect(positive(0)).toBe(false); expect(positive(-1)).toBe(false); });\n',
		);
		git("add", ".");
		git("commit", "--quiet", "-m", "Control boundary assertions");
		run(["npm", "run", "test:mutation:changed"], 0, "HEAD~3");
		const killed = JSON.parse(
			readFileSync(join(reportDir, "summary.json"), "utf8"),
		);
		console.log(
			JSON.stringify({
				control: {
					weak: {
						mutants: summary.checked[0].mutants,
						survivors: summary.checked[0].survivors.length,
						wallSeconds: summary.wallSeconds,
						survivingMutants: summary.checked[0].survivors,
					},
					strong: {
						mutants: killed.checked[0].mutants,
						survivors: killed.checked[0].survivors.length,
						wallSeconds: killed.wallSeconds,
					},
				},
			}),
		);
		expect(killed.checked[0].mutants).toBeGreaterThan(0);
		expect(killed.checked[0].survivors).toEqual([]);
		expect(readFileSync(join(root, "src/positive.ts"), "utf8")).toBe(source);
		expect(git("status", "--porcelain").stdout.trim()).toBe("");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 180_000);
