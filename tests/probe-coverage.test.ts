import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transformWithEsbuild } from "vite";
import { COVERAGE_ENV, withCoverage } from "../scripts/lib/probe-coverage.mjs";
import {
	decodeMappings,
	gameMembers,
	membersRun,
	reduceCoverageRecords,
} from "../scripts/lib/probe-coverage-map.mjs";

const dirs: string[] = [];
afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const tempDir = () => {
	const dir = mkdtempSync(join(tmpdir(), "probe-coverage-"));
	dirs.push(dir);
	return dir;
};

const MAIN = `import { helper } from "./helper";
const boot = () => new Game();
class Game {
	private ready = false;
	onTick = () => this.alpha(1);
	constructor() {
		this.ready = true;
	}
	alpha(n: number): number {
		return [n].map((x) => x + 1)[0];
	}
	beta(): void {
		helper();
	}
	get gamma(): number {
		return 1;
	}
	set gamma(value: number) {
		this.ready = value > 0;
	}
	private delta(): void {}
}
boot();
`;

async function devModule(text: string) {
	const out = await transformWithEsbuild(text, "main.ts", { sourcemap: true });
	const map = { ...out.map, sourcesContent: [text] };
	return `${out.code}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString("base64")}`;
}

const startOf = (code: string, needle: string) => {
	const at = code.indexOf(needle);
	if (at < 0) throw new Error(`${needle} not in generated code`);
	return at;
};

test("decodes VLQ mappings into absolute per-line segments", () => {
	expect(decodeMappings("AAAA;AACA,EAAE")).toEqual([
		[[0, 0, 0, 0]],
		[
			[0, 0, 1, 0],
			[2, 0, 1, 2],
		],
	]);
});

test("names Game's members, setters apart from getters, and skips bodiless ones", () => {
	const names = gameMembers(MAIN)?.members.map((m) => m.name);
	expect(names).toEqual([
		"ready",
		"onTick",
		"constructor",
		"alpha",
		"beta",
		"gamma",
		"set gamma",
		"delta",
	]);
});

test("a covered function maps through the source map to the member that holds it", async () => {
	const code = await devModule(MAIN);
	const fns = [
		[startOf(code, "alpha(n)"), 0],
		[startOf(code, "(x) =>"), 0],
		[startOf(code, "set gamma("), 0],
		[startOf(code, "() => this.alpha"), 0],
		[startOf(code, "() => new Game"), 0],
	];
	expect(membersRun(code, fns).run).toEqual(["alpha", "onTick", "set gamma"]);
});

test("an uncovered member stays out, and a nested callback alone marks its method run", async () => {
	const code = await devModule(MAIN);
	expect(membersRun(code, [[startOf(code, "(x) =>"), 0]]).run).toEqual([
		"alpha",
	]);
	expect(membersRun(code, [[startOf(code, "constructor("), 0]]).run).toEqual([
		"constructor",
	]);
	expect(membersRun(code, [[startOf(code, "ready = false"), 0]]).run).toEqual([
		"(fields)",
	]);
});

test("records merge per probe, an unfetched source is a problem, and two main.ts versions refuse", async () => {
	const code = await devModule(MAIN);
	const other = await devModule(MAIN.replace("return 1;", "return 2;"));
	const sources: Record<string, string> = { a: code, b: other };
	const url = "http://127.0.0.1:1/src/main.ts";
	const records = [
		{
			probe: "probe-x.mjs",
			scripts: {
				[url]: { sha: "a", functions: [[startOf(code, "alpha(n)"), 0]] },
			},
		},
		{
			probe: "probe-x.mjs",
			scripts: {
				[url]: { sha: "a", functions: [[startOf(code, "beta("), 0]] },
			},
		},
		{
			probe: "probe-y.mjs",
			scripts: { [url]: { sha: "unfetched: 404", functions: [] } },
		},
	];
	const reduced = reduceCoverageRecords(records, (sha: string) => sources[sha]);
	expect(reduced.probes).toEqual({
		"probe-x.mjs": ["alpha", "beta"],
		"probe-y.mjs": [],
	});
	expect(reduced.problems).toHaveLength(1);
	expect(reduced.original).toBe(MAIN);
	expect(() =>
		reduceCoverageRecords(
			[
				...records,
				{
					probe: "probe-z.mjs",
					scripts: { [url]: { sha: "b", functions: [] } },
				},
			],
			(sha: string) => sources[sha],
		),
	).toThrow(/different main.ts/);
});

test("with the flag unset the browser is returned untouched", () => {
	const newPage = () => {};
	const browser = { newPage, newContext: newPage, close: newPage };
	expect(withCoverage(browser, {}, "probe-x.mjs")).toBe(browser);
	expect(browser.newPage).toBe(newPage);
	expect(browser.close).toBe(newPage);
});

test("with the flag set every page records covered main.ts functions and writes them on close", async () => {
	const dir = tempDir();
	const sent: string[] = [];
	const session = {
		send: async (method: string) => {
			sent.push(method);
			if (method !== "Profiler.takePreciseCoverage") return {};
			return {
				result: [
					{
						url: "http://h/src/main.ts?t=1",
						functions: [
							{ ranges: [{ startOffset: 10, endOffset: 20, count: 1 }] },
							{ ranges: [{ startOffset: 30, endOffset: 40, count: 0 }] },
						],
					},
					{
						url: "http://h/src/sim.ts",
						functions: [
							{ ranges: [{ startOffset: 1, endOffset: 2, count: 1 }] },
						],
					},
				],
			};
		},
	};
	const listeners: Array<(p: unknown) => void> = [];
	const context = {
		on: (_: string, fn: (p: unknown) => void) => listeners.push(fn),
		newPage: async () => page,
		newCDPSession: async () => session,
		close: async () => {},
	};
	const page: Record<string, unknown> = {
		context: () => context,
		goto: async () => {},
		reload: async () => {},
		close: async () => {},
	};
	const browser = {
		newPage: async () => page,
		newContext: async () => context,
		close: async () => {},
	};
	withCoverage(browser, { [COVERAGE_ENV]: dir }, "probe-x.mjs", {
		fetchText: async () => "generated source",
		poll: 60_000,
	});
	const opened = await browser.newPage();
	await (opened as { goto: () => Promise<void> }).goto();
	await browser.close();
	expect(sent.slice(0, 2)).toEqual([
		"Profiler.enable",
		"Profiler.startPreciseCoverage",
	]);
	const record = JSON.parse(
		readFileSync(join(dir, `probe-x.mjs.${process.pid}.json`), "utf8"),
	);
	expect(record.probe).toBe("probe-x.mjs");
	expect(Object.keys(record.scripts)).toEqual(["http://h/src/main.ts?t=1"]);
	expect(record.scripts["http://h/src/main.ts?t=1"].functions).toEqual([
		[10, 20],
	]);
	const sha = record.scripts["http://h/src/main.ts?t=1"].sha;
	expect(readFileSync(join(dir, "sources", `${sha}.js`), "utf8")).toBe(
		"generated source",
	);
});

test("two browsers in one probe process write one record holding both pages' coverage", async () => {
	const dir = tempDir();
	const fakeBrowser = (start: number) => {
		const session = {
			send: async (method: string) =>
				method === "Profiler.takePreciseCoverage"
					? {
							result: [
								{
									url: "http://h/src/main.ts",
									functions: [
										{
											ranges: [
												{ startOffset: start, endOffset: start + 1, count: 1 },
											],
										},
									],
								},
							],
						}
					: {},
		};
		const context = {
			on: () => {},
			newPage: async () => page,
			newCDPSession: async () => session,
			close: async () => {},
		};
		const page = {
			context: () => context,
			goto: async () => {},
			reload: async () => {},
			close: async () => {},
		};
		return {
			newPage: async () => page,
			newContext: async () => context,
			close: async () => {},
		};
	};
	for (const start of [5, 7]) {
		const browser = fakeBrowser(start);
		withCoverage(browser, { [COVERAGE_ENV]: dir }, "probe-two.mjs", {
			fetchText: async () => "src",
			poll: 60_000,
		});
		await browser.newPage();
		await browser.close();
	}
	const record = JSON.parse(
		readFileSync(join(dir, `probe-two.mjs.${process.pid}.json`), "utf8"),
	);
	expect(record.scripts["http://h/src/main.ts"].functions).toEqual([
		[5, 6],
		[7, 8],
	]);
});
