import { expect, test } from "bun:test";
import {
	addMissing,
	judgeTimings,
	timingsReport,
	unitShardCount,
} from "../scripts/lib/unit-timings.mjs";

const NEW_HEAVY = "tests/new-heavy.test.ts";
const NEW_LIGHT = "tests/new-light.test.ts";
const GONE = "tests/gone.test.ts";

const listed = Object.fromEntries(
	[1, 2, 3, 4].flatMap((shard) =>
		["a", "b"].map((name) => [`tests/${name}${shard}.test.ts`, 50_000]),
	),
);

const shardsAt = (speeds: number[], extra: Record<string, number> = {}) =>
	speeds.map((slowdown, i) => ({
		shard: i + 1,
		files: Object.fromEntries(
			Object.entries({
				[`tests/a${i + 1}.test.ts`]: 50_000,
				[`tests/b${i + 1}.test.ts`]: 50_000,
				...(i === 2 ? extra : {}),
			}).map(([file, ms]) => [file, ms * slowdown]),
		),
	}));

const judge = (
	extra: Record<string, number>,
	{ speeds = [1, 1, 1, 1], committed = listed, gone = [] as string[] } = {},
) =>
	judgeTimings({
		committed,
		shards: shardsAt(speeds, extra),
		exists: (file: string) => !gone.includes(file),
	});

const report = (
	extra: Record<string, number>,
	{ changed = [NEW_HEAVY], pullRequest = true, gone = [] as string[] } = {},
) =>
	timingsReport({
		verdict: judge(extra, {
			gone,
			committed: gone.length ? { ...listed, [GONE]: 9_000 } : listed,
		}),
		changed: new Set(changed),
		pullRequest,
		runId: "123",
	});

test("a heavy file without an entry fails the pull request that brings it, by name, time and command", () => {
	const { lines, failed } = report({ [NEW_HEAVY]: 20_000 });
	expect(failed).toBe(true);
	expect(lines).toHaveLength(1);
	expect(lines[0]).toStartWith(`::error file=${NEW_HEAVY}`);
	expect(lines[0]).toContain(`${NEW_HEAVY} took 20.0 s`);
	expect(lines[0]).toContain("npm run test:timings -- --missing 123");
});

test("a light file without an entry causes no message", () => {
	expect(report({ [NEW_LIGHT]: 1_000 }, { changed: [NEW_LIGHT] })).toEqual({
		lines: [],
		failed: false,
	});
});

test("a listed file causes no message however heavy it is", () => {
	expect(report({}, { changed: Object.keys(listed) })).toEqual({
		lines: [],
		failed: false,
	});
});

test("an entry for a deleted file is reported and fails nothing", () => {
	const { lines, failed } = report({}, { gone: [GONE] });
	expect(failed).toBe(false);
	expect(lines).toHaveLength(1);
	expect(lines[0]).toStartWith("::warning file=tests/timings.json");
	expect(lines[0]).toContain(GONE);
});

test("a heavy file another change left out warns, and main never fails", () => {
	for (const options of [{ changed: [] }, { pullRequest: false }]) {
		const { lines, failed } = report({ [NEW_HEAVY]: 20_000 }, options);
		expect(failed).toBe(false);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toStartWith(`::warning file=${NEW_HEAVY}`);
	}
});

test("a slow runner changes neither the verdict nor the figure to commit", () => {
	for (const speeds of [
		[1, 1, 1, 1],
		[2, 2, 2, 2],
		[1, 1, 3.5, 1],
		[3.5, 3.5, 1, 3.5],
	]) {
		const verdict = judge(
			{ [NEW_HEAVY]: 6_000, [NEW_LIGHT]: 4_000 },
			{ speeds },
		);
		expect(verdict.limitMs).toBeCloseTo(5_000, 6);
		expect(verdict.heavy).toMatchObject([{ file: NEW_HEAVY }]);
		expect(verdict.heavy[0].listMs).toBeCloseTo(6_000, 6);
	}
});

test("the fix adds the heavy file in the list's own scale, drops stale entries and keeps the rest", () => {
	const committed = { ...listed, [GONE]: 9_000 };
	const verdict = judge(
		{ [NEW_HEAVY]: 20_000, [NEW_LIGHT]: 1_000 },
		{ speeds: [2, 2, 2, 2], committed, gone: [GONE] },
	);
	const files = addMissing(committed, verdict);
	expect(files).toEqual({ ...listed, [NEW_HEAVY]: 20_000 });
	expect(judge({ [NEW_HEAVY]: 20_000 }, { committed: files })).toMatchObject({
		heavy: [],
		stale: [],
	});
});

test("a shard with no listed file to compare with is refused, not judged", () => {
	expect(() =>
		judgeTimings({
			committed: listed,
			shards: [{ shard: 1, files: { [NEW_HEAVY]: 20_000 } }],
			exists: () => true,
		}),
	).toThrow("shard 1");
});

test("the shard count is the unit job's own, whatever another job's matrix says", () => {
	const job = (name: string, total: number) =>
		`  ${name}:\n    strategy:\n      matrix:\n\n        total: [${total}]\n`;
	const mutation = job("mutation-changed", 6);
	const unit = job("unit", 4);
	expect(unitShardCount(`jobs:\n${mutation}${unit}`)).toBe(4);
	expect(unitShardCount(`jobs:\n${unit}${mutation}`)).toBe(4);
	expect(
		unitShardCount(`jobs:\n  unit:\n    steps: []\n${mutation}`),
	).toBeNaN();
});
