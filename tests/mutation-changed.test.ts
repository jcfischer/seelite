import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	changedRanges,
	contendedTimeoutFactor,
	diskTree,
	measureContention,
	mergeShards,
	moduleIndex,
	mutableReason,
	mutateWithin,
	mutationBudget,
	mutationConcurrency,
	mutationJobs,
	mutationShard,
	quickestFirst,
	quickTests,
	readShardSummary,
	runDirs,
	runWithin,
	shardRanges,
	spikeIgnorePatterns,
	spikePaths,
	strykerConfig,
	survivors,
	testsFor,
} from "../scripts/mutation-changed";
import { commandOf, parseWorkflow } from "./lib/workflow-scan";

const mutationJob = () => {
	const lines = readFileSync(".github/workflows/ci.yml", "utf8").split("\n");
	const start = lines.indexOf("  mutation-changed:");
	const end = lines.findIndex((line, i) => i > start && /^  \S/.test(line));
	return lines.slice(start, end).filter((l) => !/^\s*#/.test(l));
};

describe("changed-line mutation selection", () => {
	test("yard custody stays selected for commerce and save mutations when shorter tests fill the limit", () => {
		const yard = "tests/yard-custody.test.ts";
		const sources = ["src/station-commerce.ts", "src/save-envelope.ts"];
		const paths = [
			yard,
			...sources,
			...sources.map((s) =>
				s.replace("src/", "tests/").replace(".ts", ".test.ts"),
			),
		];
		const files = new Map(paths.map((p) => [p, readFileSync(p, "utf8")]));
		for (let i = 0; i < 10; i++)
			files.set(
				`tests/a${i}.test.ts`,
				sources.map((s) => `import "../${s.slice(0, -3)}"`).join("\n"),
			);
		const index = moduleIndex(files);
		for (const source of sources)
			expect(
				testsFor(source, index, { changedTests: new Set(files.keys()) }),
			).toContain(yard);
	});

	test("custody integration tests supplement same-stem tests without side-effect imports", () => {
		const paths = [
			"src/hold.ts",
			"src/holdings.ts",
			"src/requests.ts",
			"tests/hold.test.ts",
			"tests/holdings.test.ts",
			"tests/requests.test.ts",
			"tests/missing-shipment-pickup.test.ts",
		];
		const index = moduleIndex(
			new Map(paths.map((path) => [path, readFileSync(path, "utf8")])),
		);
		for (const source of paths.slice(0, 3)) {
			expect(testsFor(source, index)).toContain(
				"tests/missing-shipment-pickup.test.ts",
			);
		}
		for (const path of paths.slice(3, 6)) {
			expect(readFileSync(path, "utf8")).not.toContain(
				'import "./missing-shipment-pickup.test"',
			);
		}
	});
	test("field-collision selects its fast same-stem file instead of the flight timing rows", () => {
		const paths = [
			"src/field-collision.ts",
			"tests/field-flight-collision.test.ts",
			"tests/field-collision.test.ts",
			"tests/lib/field-rock-fixtures.ts",
		];
		const index = moduleIndex(
			new Map(paths.map((path) => [path, readFileSync(path, "utf8")])),
		);
		expect(testsFor("src/field-collision.ts", index)).toEqual([
			"tests/field-collision.test.ts",
		]);
	});

	test("CI runs mutation only on PRs, blocks on failure and uploads reports even on survivors", () => {
		const workflow = parseWorkflow(".github/workflows/ci.yml");
		const job = workflow.jobs.find((job) => job.name === "mutation-changed");
		expect(job?.condition).toBe("${{ github.event_name == 'pull_request' }}");
		expect(job?.continueOnError).toBeUndefined();
		expect(job?.needs ?? []).toEqual([]);
		const steps = workflow.steps.filter(
			(step) => step.job === "mutation-changed",
		);
		expect(steps.map(commandOf)).toContain("npm run test:mutation:changed");
		expect(steps.map(commandOf)).toContain("npm run test:mutation:control");
		expect(
			steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"))
				?.condition,
		).toBe("always()");
	});
	test("uses head line ranges, including additions, but no deleted lines", () => {
		const diff = [
			"+++ b/src/a.ts",
			"@@ -3,2 +3,3 @@",
			"-old",
			"+one",
			"+two",
			"+three",
			"@@ -10 +11 @@",
			"-old",
			"+new",
			"@@ -20,2 +20,0 @@",
			"-gone",
			"-gone too",
			"+++ /dev/null",
			"@@ -1 +0,0 @@",
			"-gone",
			"+++ b/src/new.ts",
			"@@ -0,0 +1 @@",
			"+new",
		].join("\n");
		expect([...changedRanges(diff)]).toEqual([
			[
				"src/a.ts",
				[
					{ start: 3, end: 5 },
					{ start: 11, end: 11 },
				],
			],
			["src/new.ts", [{ start: 1, end: 1 }]],
		]);
	});

	test("a trailing comment burn-down does not mutate untouched code", () => {
		expect([
			...changedRanges(
				"+++ b/src/a.ts\n@@ -1 +1 @@\n-const x = 1; // old\n+const x = 1;",
			),
		]).toEqual([]);
		expect([
			...changedRanges(
				'+++ b/src/a.ts\n@@ -1 +1 @@\n-const x = "// old";\n+const x = "// new";',
			),
		]).toHaveLength(1);
	});

	test("selects reaching colocated tests first; never trusts a matching filename alone", () => {
		const index = moduleIndex(
			new Map([
				["src/a.ts", "export const a = 1;"],
				["src/barrel.ts", 'export { a } from "./a";'],
				["tests/a.test.ts", 'import { a } from "../src/a";'],
				["tests/a-extra.test.ts", 'import { a } from "../src/barrel";'],
				["tests/a-unrelated.test.ts", "const a = 1;"],
				["tests/other.test.ts", 'import "../src/a";'],
			]),
		);
		expect(testsFor("src/a.ts", index)).toEqual([
			"tests/a.test.ts",
			"tests/a-extra.test.ts",
		]);
	});

	test("a change's own reaching tests join the same-stem ones, without crowding them out", () => {
		const files = new Map([
			["src/a.ts", "export const a = 1;"],
			["tests/a.test.ts", 'import "../src/a";'],
			["tests/voyage.test.ts", 'import "../src/a";'],
			["tests/unrelated.test.ts", "export {};"],
		]);
		const select = (...changed: string[]) =>
			testsFor("src/a.ts", moduleIndex(files), {
				changedTests: new Set(changed),
			});
		expect(select()).toEqual(["tests/a.test.ts"]);
		expect(select("tests/voyage.test.ts", "tests/unrelated.test.ts")).toEqual([
			"tests/a.test.ts",
			"tests/voyage.test.ts",
		]);
		for (let i = 0; i < 9; i++)
			files.set(`tests/v${i}.test.ts`, 'import "../src/a";');
		const many = select(...files.keys());
		expect(many).toHaveLength(8);
		expect(many[0]).toBe("tests/a.test.ts");
	});

	test("a changed test runs per mutant only when its recorded time is short", () => {
		const timings = {
			"tests/slow.test.ts": 5_001,
			"tests/fast.test.ts": 5_000,
		};
		expect([
			...quickTests(
				[
					"tests/slow.test.ts",
					"tests/fast.test.ts",
					"tests/new.test.ts",
					"tests/lib/x.ts",
					"",
				],
				timings,
			),
		]).toEqual(["tests/fast.test.ts", "tests/new.test.ts"]);
	});

	test("follows runtime imports, exports and dynamic imports, caps at eight, stops at depth three", () => {
		const files = new Map([
			["src/a.ts", "export const a = 1;"],
			["src/b.ts", 'export * from "./a.js";'],
			["src/c.ts", 'const a = import("./b");'],
			["src/d.ts", 'import "./c";'],
			["tests/deep.test.ts", 'import "../src/d";'],
			["tests/types.test.ts", 'import type { a } from "../src/a";'],
			["tests/comment.test.ts", '// import "../src/a";'],
		]);
		for (let i = 0; i < 10; i++)
			files.set(`tests/test-${i}.test.ts`, 'import "../src/c";');
		expect(testsFor("src/a.ts", moduleIndex(files))).toEqual(
			Array.from({ length: 8 }, (_, i) => `tests/test-${i}.test.ts`),
		);
		expect(testsFor("src/a.ts", moduleIndex(files), { maxDepth: 2 })).toEqual(
			[],
		);
	});

	test("includes tested pure src modules and excludes render, shader, DOM and browser dependencies", () => {
		const files = new Map([
			["src/market.ts", "export const price = 1;"],
			[
				"src/types-only.ts",
				'import type { Mesh } from "three"; export const price = 1;',
			],
			[
				"src/mesh.ts",
				'import { Mesh } from "three"; export const m = new Mesh();',
			],
			["src/wrapper.ts", 'export * from "./mesh";'],
			["src/dom.ts", 'export const el = document.createElement("div");'],
			[
				"src/canvas.ts",
				"export function draw(ctx: CanvasRenderingContext2D) { ctx.stroke(); }",
			],
			["src/star.glsl.ts", 'export const shader = "void main() {}";'],
			["src/effect-shaders.ts", 'export const shader = "void main() {}";'],
			["src/untested.ts", "export const price = 1;"],
			[
				"tests/pure.test.ts",
				'import "../src/market"; import "../src/types-only";',
			],
			[
				"tests/geometry.test.ts",
				'import "../src/wrapper"; import "../src/dom"; import "../src/canvas"; import "../src/star.glsl"; import "../src/effect-shaders";',
			],
		]);
		const index = moduleIndex(files);
		for (const file of ["src/market.ts", "src/types-only.ts"])
			expect(mutableReason(file, index)).toBeNull();
		for (const file of [
			"src/mesh.ts",
			"src/wrapper.ts",
			"src/dom.ts",
			"src/canvas.ts",
			"src/star.glsl.ts",
			"src/effect-shaders.ts",
			"src/untested.ts",
			"tests/pure.test.ts",
		])
			expect(mutableReason(file, index), file).not.toBeNull();
	});

	test("reports every survivor with location and replacement", () => {
		expect(
			survivors({
				files: {
					"src/a.ts": {
						mutants: [
							{
								status: "Killed",
								mutatorName: "BooleanLiteral",
								location: { start: { line: 1 } },
							},
							{
								status: "Survived",
								mutatorName: "EqualityOperator",
								replacement: "x < 1",
								location: { start: { line: 4 } },
							},
							{
								status: "Survived",
								mutatorName: "BlockStatement",
								replacement: "{}",
								location: { start: { line: 9 } },
							},
						],
					},
				},
			}),
		).toEqual([
			"src/a.ts:4 EqualityOperator -> x < 1",
			"src/a.ts:9 BlockStatement -> {}",
		]);
	});

	test("type-only named imports and exports do not create runtime edges, but mixed and default imports do", () => {
		const index = moduleIndex(
			new Map([
				["src/a.ts", "export const a = 1;"],
				["tests/types.test.ts", 'import { type a } from "../src/a";'],
				["src/types.ts", 'export { type a } from "./a";'],
				["tests/mixed.test.ts", 'import { type T, a } from "../src/a";'],
				["tests/default.test.ts", 'import a, { type T } from "../src/a";'],
				["src/mixed.ts", 'export { type T, a } from "./a";'],
				["src/empty.ts", 'export {} from "./a";'],
				["src/empty-import.ts", 'import {} from "./a";'],
			]),
		);
		for (const file of ["tests/types.test.ts", "src/types.ts"])
			expect(index.get(file)?.imports).toEqual([]);
		for (const file of [
			"tests/mixed.test.ts",
			"tests/default.test.ts",
			"src/mixed.ts",
			"src/empty.ts",
			"src/empty-import.ts",
		])
			expect(index.get(file)?.imports).toEqual(["src/a.ts"]);
	});

	test("mutation worker count defaults to one and accepts only positive safe integers", () => {
		expect(mutationConcurrency(undefined)).toBe(1);
		for (const value of ["1", "2", "3"])
			expect(mutationConcurrency(value)).toBe(Number(value));
		for (const value of [
			"",
			"0",
			"-1",
			"1.5",
			"NaN",
			"Infinity",
			"many",
			"9007199254740992",
		])
			expect(() => mutationConcurrency(value)).toThrow("MUTATION_CONCURRENCY");
		expect(
			strykerConfig(
				"src/a.ts",
				[{ start: 1, end: 1 }],
				["tests/a.test.ts"],
				"reports/a",
				{ concurrency: 2 },
			).concurrency,
		).toBe(2);
	});

	test("config uses only changed ranges and selected tests, no worktree mutation or coverage", () => {
		const config = strykerConfig(
			"src/a.ts",
			[{ start: 4, end: 6 }],
			["tests/a.test.ts"],
			"reports/mutation/changed/a",
		);
		expect(config.mutate).toEqual(["src/a.ts:4-6"]);
		expect(config.testRunner).toBe("command");
		expect(config.commandRunner.command).toBe(
			"bun test --bail --timeout=60000 'tests/a.test.ts'",
		);
		expect(config.coverageAnalysis).toBe("off");
		expect(config.concurrency).toBe(1);
		expect(config.reporters).toContain("html");
		expect(config.reporters).toContain("json");
		expect(config.cleanTempDir).toBe("always");
		expect(config.thresholds.break).toBeNull();
		expect(config.timeoutMS).toBe(10000);
	});
	test("a mutant's run stops at the first failing test and still fails", () => {
		const dir = mkdtempSync(join(tmpdir(), "mutation-bail-"));
		const marker = join(dir, "second-ran");
		writeFileSync(
			join(dir, "a.test.ts"),
			`import { test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
test("first", () => expect(1).toBe(2));
test("second", () => writeFileSync(${JSON.stringify(marker)}, "ran"));`,
		);
		const { command } = strykerConfig(
			"src/a.ts",
			[{ start: 1, end: 1 }],
			["a.test.ts"],
			"r",
		).commandRunner;
		const run = spawnSync("sh", ["-c", command], { cwd: dir });
		expect(run.status).not.toBe(0);
		expect(() => readFileSync(marker)).toThrow();
	});

	test("a mutant's run starts no other file once the first has failed, and fails if only a later one does", () => {
		const dir = mkdtempSync(join(tmpdir(), "mutation-order-"));
		const file = (name: string, passes: boolean) =>
			writeFileSync(
				join(dir, name),
				`import { test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(join(dir, `${name}.ran`))}, "");
test("one", () => expect(${passes}).toBe(true));`,
			);
		file("a.test.ts", true);
		file("b.test.ts", false);
		file("c.test.ts", true);
		const run = (...tests: string[]) => {
			const { command } = strykerConfig(
				"src/a.ts",
				[{ start: 1, end: 1 }],
				tests,
				"r",
			).commandRunner;
			return spawnSync("sh", ["-c", command], { cwd: dir }).status;
		};
		expect(run("b.test.ts", "a.test.ts")).not.toBe(0);
		expect(() => readFileSync(join(dir, "a.test.ts.ran"))).toThrow();
		expect(run("a.test.ts", "b.test.ts")).not.toBe(0);
		expect(run("a.test.ts", "c.test.ts", "b.test.ts")).not.toBe(0);
		expect(run("a.test.ts", "c.test.ts")).toBe(0);
		expect(run("a.test.ts")).toBe(0);
	});

	test("the quickest test runs first, and one without a timing before it", () => {
		const timings = { "slow.test.ts": 900, "quick.test.ts": 20 };
		expect(
			quickestFirst(["slow.test.ts", "quick.test.ts", "new.test.ts"], timings),
		).toEqual(["new.test.ts", "quick.test.ts", "slow.test.ts"]);
	});

	test("the budget is optional, in whole minutes, and positive", () => {
		expect(mutationBudget(undefined)).toBeUndefined();
		expect(mutationBudget("25")).toBe(25 * 60_000);
		for (const value of ["", "0", "-1", "1.5", "NaN", "Infinity", "soon"])
			expect(() => mutationBudget(value)).toThrow("MUTATION_BUDGET_MINUTES");
	});

	test("a run past its deadline is stopped and reported as timed out", () => {
		const started = performance.now();
		const run = runWithin(
			"node",
			["-e", "setTimeout(() => {}, 20000)"],
			Date.now() + 300.5,
		);
		expect(run.timedOut).toBe(true);
		expect(performance.now() - started).toBeLessThan(5000);
		expect(
			runWithin("node", ["-e", "process.exit(3)"], Date.now() + 10_000),
		).toEqual({
			status: 3,
			timedOut: false,
		});
		const missing = runWithin(
			"no-such-command-1480",
			[],
			Number.POSITIVE_INFINITY,
		);
		expect(missing.timedOut).toBe(false);
		expect(missing.error).toContain("ENOENT");
	});

	test("files the budget cannot reach fail by name; partial coverage never passes", () => {
		let now = 0;
		const seen: { file: string; remainingMs: number }[] = [];
		const results = mutateWithin(
			["src/a.ts", "src/b.ts", "src/c.ts"],
			100,
			() => now,
			(file, remainingMs) => {
				seen.push({ file, remainingMs });
				now += 60;
				return file === "src/b.ts"
					? { failures: [], timedOut: true }
					: { failures: [] };
			},
		);
		expect(seen).toEqual([
			{ file: "src/a.ts", remainingMs: 100 },
			{ file: "src/b.ts", remainingMs: 40 },
		]);
		expect(results.flatMap((r) => r.failures)).toEqual([
			"src/b.ts: not covered, the mutation budget ran out during this file",
			"src/c.ts: not covered, the mutation budget ran out before this file",
		]);
		expect(
			mutateWithin(
				["src/a.ts"],
				undefined,
				() => now,
				() => ({ failures: [] }),
			).flatMap((r) => r.failures),
		).toEqual([]);
	});

	test("CI gives the script a budget that ends before the job limit", () => {
		const job = mutationJob();
		const value = (key: string) =>
			Number(
				job
					.map((l) => l.match(new RegExp(`^\\s+${key}:\\s*"?(\\d+)"?`))?.[1])
					.find(Boolean),
			);
		const limit = value("timeout-minutes");
		const budget = value("MUTATION_BUDGET_MINUTES");
		expect(budget).toBeGreaterThan(0);
		expect(limit - budget).toBeGreaterThanOrEqual(4);
	});
	test("shards split the changed ranges so each lands in exactly one", () => {
		expect(mutationShard(undefined)).toBeUndefined();
		expect(mutationShard("2/4")).toEqual({ index: 2, total: 4 });
		for (const value of ["", "0/4", "5/4", "1/0", "1.5/4", "a/b", "2"])
			expect(() => mutationShard(value)).toThrow("MUTATION_SHARD");
		const span = (start: number, lines: number) => ({
			start,
			end: start + lines - 1,
		});
		const files = new Map([
			["big", [span(1, 30), span(40, 2), span(50, 90), span(200, 30)]],
			["a", [span(1, 3)]],
			["b", [span(5, 1), span(9, 1)]],
		]);
		const flat = (m: ReadonlyMap<string, { start: number; end: number }[]>) =>
			[...m].flatMap(([f, ranges]) =>
				ranges.map((r) => `${f}:${r.start}-${r.end}`),
			);
		for (const total of [1, 2, 3, 4, 9]) {
			const shards = Array.from({ length: total }, (_, i) =>
				shardRanges(files, { index: i + 1, total }),
			);
			expect(shards.flatMap(flat).sort()).toEqual(flat(files).sort());
		}
		const halves = [1, 2].map((index) =>
			flat(shardRanges(files, { index, total: 2 })),
		);
		expect(halves.map((h) => h.filter((r) => r.startsWith("big")))).toEqual([
			["big:50-139"],
			["big:1-30", "big:40-41", "big:200-229"],
		]);
		expect(shardRanges(files, undefined)).toEqual(files);
	});

	test("a diff too small to split keeps each file in one shard", () => {
		const files = new Map([
			[
				"a",
				[
					{ start: 1, end: 5 },
					{ start: 9, end: 12 },
				],
			],
		]);
		expect(shardRanges(files, { index: 1, total: 4 })).toEqual(files);
		expect(shardRanges(files, { index: 2, total: 4 }).size).toBe(0);
	});

	test("local jobs fill the cores at the run's concurrency, and MUTATION_JOBS overrides", () => {
		expect(mutationJobs(undefined, 4, 18)).toBe(4);
		expect(mutationJobs(undefined, 4, 4)).toBe(1);
		expect(mutationJobs(undefined, 4, 9)).toBe(2);
		expect(mutationJobs(undefined, 1, 18)).toBe(4);
		expect(mutationJobs(undefined, 16, 8)).toBe(1);
		expect(mutationJobs("1", 4, 18)).toBe(1);
		for (const value of ["", "0", "1.5", "x"])
			expect(() => mutationJobs(value, 4, 18)).toThrow("MUTATION_JOBS");
	});

	test("merged shards keep survivors and runner failures, and a silent shard is red", () => {
		const green = { checked: [], failures: [] };
		expect(mergeShards([{ index: 1, status: 0, summary: green }]).code).toBe(0);
		const survivor = "src/a.ts:1 BooleanLiteral";
		const red = mergeShards([
			{ index: 1, status: 1, summary: { checked: [], failures: [survivor] } },
			{ index: 2, status: null },
			{ index: 3, status: 1, summary: green },
		]);
		expect(red.code).toBe(1);
		expect(red.failures).toEqual([
			survivor,
			"shard 2: runner failed (exit null)",
			"shard 3: runner failed (exit 1)",
		]);
		expect(mergeShards([{ index: 1, status: 2 }]).code).toBe(2);
		expect(mergeShards([{ index: 1, status: 0 }]).code).toBe(1);
	});

	test("a run's deleted directories come from the shard index, never from a path", () => {
		const whole = {
			outDir: "reports/mutation/changed",
			tempDirName: ".stryker-tmp",
		};
		expect(runDirs(false, undefined)).toEqual(whole);
		expect(runDirs(false, { index: 2 })).toEqual(whole);
		expect(runDirs(true, undefined)).toEqual(whole);
		expect(runDirs(true, { index: 2 })).toEqual({
			outDir: "reports/mutation/changed/shard-2",
			tempDirName: ".stryker-tmp/shard-2",
		});
	});

	test("a half-written shard summary is a runner failure that keeps the other shards' results", () => {
		const dir = mkdtempSync(join(tmpdir(), "mutation-summary-"));
		const cut = join(dir, "cut.json");
		writeFileSync(cut, '{"checked": [');
		const survivor = "src/a.ts:1 BooleanLiteral";
		const merged = mergeShards([
			{ index: 1, status: 1, summary: { checked: [], failures: [survivor] } },
			{ index: 2, status: null, summary: readShardSummary(cut) },
		]);
		expect(merged.failures).toEqual([
			survivor,
			"shard 2: runner failed (exit null)",
		]);
		expect(readShardSummary(join(dir, "missing.json"))).toBeUndefined();
	});

	test("CI shards the job so a large diff's ranges mutate on separate runners", () => {
		const job = mutationJob().join("\n");
		expect(job).toMatch(/fail-fast: false/);
		const total = Number(/total: \[(\d+)\]/.exec(job)?.[1]);
		const shards = /shard: \[([\d, ]+)\]/
			.exec(job)?.[1]
			.split(", ")
			.map(Number);
		expect(total).toBeGreaterThan(1);
		expect(shards).toEqual(Array.from({ length: total }, (_, i) => i + 1));
		expect(job).toMatch(
			/MUTATION_SHARD: "\$\{\{ matrix\.shard \}\}\/\$\{\{ matrix\.total \}\}"/,
		);
	});
	test("the per-mutant timeout grows with the slowdown measured under the run's own load", () => {
		expect(contendedTimeoutFactor(10_000, 18_000)).toBeCloseTo(2.7);
		expect(contendedTimeoutFactor(10_000, 9_000)).toBe(1.5);
		expect(contendedTimeoutFactor(0, 9_000)).toBe(1.5);
		expect(contendedTimeoutFactor(10_000, Number.NaN)).toBe(1.5);
	});

	test("contention is timed as one run alone, then as many copies at once as there are workers", () => {
		const { soloMs, contendedMs } = measureContention(
			"sleep 0.3",
			4,
			Number.POSITIVE_INFINITY,
		);
		expect(soloMs).toBeGreaterThanOrEqual(290);
		expect(contendedMs).toBeGreaterThanOrEqual(290);
		expect(contendedMs).toBeLessThan(soloMs + 600);
		const serial = measureContention("sleep 0.3", 1, Number.POSITIVE_INFINITY);
		expect(serial.contendedMs).toBe(serial.soloMs);
	});
	test("a contention probe cut off by the deadline leaves none of its copies running", async () => {
		const dir = mkdtempSync(join(tmpdir(), "mutation-contention-"));
		const marker = join(dir, "copy-finished");
		const started = performance.now();
		const soloRan = join(dir, "solo-ran");
		measureContention(
			`[ -e '${soloRan}' ] || { touch '${soloRan}'; exit 0; }; sleep 2 && touch '${marker}'`,
			3,
			Date.now() + 800,
		);
		expect(readFileSync(soloRan)).toBeDefined();
		expect(performance.now() - started).toBeLessThan(1500);
		await Bun.sleep(2500);
		expect(() => readFileSync(marker)).toThrow();
	});
});

describe("spike files in the mutation sandbox", () => {
	const tree = (files: Record<string, string>) => {
		const dirs = new Set(
			Object.keys(files).flatMap((path) =>
				path
					.split("/")
					.slice(1)
					.map((_, i, parts) =>
						path
							.split("/")
							.slice(0, parts.length - i)
							.join("/"),
					),
			),
		);
		return {
			read: (path: string) => files[path],
			isFile: (path: string) => path in files,
			isDir: (path: string) => dirs.has(path),
		};
	};

	test("follows tests through scripts into spikes by import, URL and fixture path, and nothing else", () => {
		const repo = tree({
			"tests/goods.test.ts": 'import { rocks } from "../scripts/lib/compare";',
			"scripts/lib/compare.ts":
				'import { organic } from "../../spikes/field/organic";',
			"spikes/field/organic.ts": 'import { noise } from "./noise.mjs";',
			"spikes/field/noise.mjs": "export const noise = 1;",
			"spikes/field/evidence.png": "",
			"tests/kit.test.ts":
				'const prepare = new URL("../spikes/stations/kit/prepare.ts", import.meta.url);\nconst glb = "spikes/hull/hull.glb";\nconst all = "spikes/";',
			"spikes/stations/kit/prepare.ts":
				'const out = "/spikes/stations/kit/out";',
			"spikes/stations/kit/out/a.glb": "",
			"spikes/stations/huge.blend": "",
			"spikes/hull/hull.glb": "",
			"spikes/hull/hull.blend": "",
			"spikes/unrelated/big.glb": "",
		});
		expect(spikePaths(["tests/goods.test.ts"], repo)).toEqual([
			"spikes/field/noise.mjs",
			"spikes/field/organic.ts",
		]);
		expect(spikePaths(["tests/kit.test.ts"], repo)).toEqual([
			"spikes/hull/hull.glb",
			"spikes/stations/kit/out",
			"spikes/stations/kit/prepare.ts",
		]);
		expect(
			spikePaths(["tests/kit.test.ts", "tests/goods.test.ts"], repo),
		).toHaveLength(5);
	});

	test("a kept directory absorbs the paths inside it", () => {
		const repo = tree({
			"tests/a.test.ts":
				'import "../spikes/s/kit/a";\nconst dir = "spikes/s/kit";',
			"spikes/s/kit/a.ts": "",
		});
		expect(spikePaths(["tests/a.test.ts"], repo)).toEqual(["spikes/s/kit"]);
	});

	test("the real mining test reaches the field-shape spike that broke node #1436's dry run", () => {
		expect(spikePaths(["tests/mining-goods.test.ts"], diskTree)).toContain(
			"spikes/field-shape-1043/organic.ts",
		);
	});

	test("ignore rules re-include each kept path through its ancestors", () => {
		expect(spikeIgnorePatterns([])).toEqual(["spikes/*"]);
		expect(
			spikeIgnorePatterns([
				"spikes/field/organic.ts",
				"spikes/stations/kit/prepare.ts",
				"spikes/stations/kit/joints.ts",
			]),
		).toEqual([
			"spikes/*",
			"!spikes/field",
			"spikes/field/*",
			"!spikes/field/organic.ts",
			"!spikes/stations",
			"spikes/stations/*",
			"!spikes/stations/kit",
			"spikes/stations/kit/*",
			"!spikes/stations/kit/prepare.ts",
			"!spikes/stations/kit/joints.ts",
		]);
		const { ignorePatterns } = strykerConfig(
			"src/a.ts",
			[{ start: 1, end: 1 }],
			["tests/a.test.ts"],
			"r",
			{ spikes: ["spikes/field/organic.ts"] },
		);
		expect(ignorePatterns).not.toContain("spikes");
		expect(ignorePatterns).toContain("!spikes/field/organic.ts");
	});
});
