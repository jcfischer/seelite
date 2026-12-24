import { describe, expect, test } from "bun:test";
import {
	addArgv,
	bisect,
	type Commit,
	type Deps,
	daily,
	existingNode,
	failedProbes,
	groupNarrowed,
	type Group,
	NotFinished,
	nodeBody,
	nodeTitle,
	notFinishedLine,
	onceMarker,
	PARENT,
} from "../scripts/daily-probes/run.ts";

const c = (x: string): Commit => ({ sha: x.repeat(40), subject: `merge ${x}` });
const commits = ["0", "a", "b", "c", "d", "e", "f", "9"].map(c);
const index = (sha: string) => commits.findIndex((k) => k.sha === sha);
const redFrom = (first: Record<string, string>) => {
	const runs: { sha: string; probes: string[] }[] = [];
	return {
		runs,
		run: async (sha: string, probes: string[]) => {
			runs.push({ sha, probes });
			return probes.filter((p) => index(sha) >= index(first[p].repeat(40)));
		},
	};
};

describe("bisect", () => {
	test("finds each probe's culprit in log2 rounds, sharing runs", async () => {
		const r = redFrom({ "probe-x.mjs": "c", "probe-y.mjs": "c" });
		const out = await bisect(["probe-x.mjs", "probe-y.mjs"], commits, r.run);
		expect(out).toEqual([
			{
				kind: "culprit",
				probe: "probe-x.mjs",
				culprit: commits[3],
				greenAt: commits[2].sha,
			},
			{
				kind: "culprit",
				probe: "probe-y.mjs",
				culprit: commits[3],
				greenAt: commits[2].sha,
			},
		]);
		expect(r.runs.length).toBeLessThanOrEqual(3);
		expect(r.runs.every((x) => x.probes.length === 2)).toBe(true);
	});
	test("different culprits are each found", async () => {
		const r = redFrom({ "probe-x.mjs": "a", "probe-y.mjs": "f" });
		const out = await bisect(["probe-x.mjs", "probe-y.mjs"], commits, r.run);
		expect(
			out.map((n) => (n.kind === "culprit" ? n.culprit.sha[0] : n.kind)),
		).toEqual(["a", "f"]);
	});
	test("a probe red at the window's base predates the window", async () => {
		const r = redFrom({ "probe-x.mjs": "0" });
		expect(await bisect(["probe-x.mjs"], commits, r.run)).toEqual([
			{ kind: "before-window", probe: "probe-x.mjs", base: commits[0].sha },
		]);
	});
	test("a window of only the head has no merges", async () => {
		expect(await bisect(["probe-x.mjs"], [commits[7]], async () => [])).toEqual(
			[{ kind: "no-merges", probe: "probe-x.mjs", head: commits[7].sha }],
		);
	});
	test("beforeRound can stop the bisection", async () => {
		const r = redFrom({ "probe-x.mjs": "c" });
		let rounds = 0;
		const stop = () => {
			if (++rounds > 1) throw new NotFinished("the time budget ran out");
		};
		await expect(bisect(["probe-x.mjs"], commits, r.run, stop)).rejects.toThrow(
			"the time budget ran out",
		);
		expect(r.runs.length).toBe(1);
	});
});

describe("one node per culprit merge", () => {
	const narrowed = [
		{
			kind: "culprit" as const,
			probe: "probe-z.mjs",
			culprit: commits[3],
			greenAt: commits[2].sha,
		},
		{
			kind: "culprit" as const,
			probe: "probe-x.mjs",
			culprit: commits[6],
			greenAt: commits[5].sha,
		},
		{
			kind: "culprit" as const,
			probe: "probe-a.mjs",
			culprit: commits[3],
			greenAt: commits[2].sha,
		},
		{
			kind: "before-window" as const,
			probe: "probe-b.mjs",
			base: commits[0].sha,
		},
	];
	test("groups probes by the merge the narrowing pins them to", () => {
		const groups = groupNarrowed(narrowed);
		expect(groups.map((g) => [g.kind, g.sha[0], g.probes])).toEqual([
			["culprit", "c", ["probe-a.mjs", "probe-z.mjs"]],
			["culprit", "f", ["probe-x.mjs"]],
			["before-window", "0", ["probe-b.mjs"]],
		]);
		expect(groups[0]).toMatchObject({
			subject: "merge c",
			greenAt: commits[2].sha,
		});
	});
	test("the add is a propose node under #460 with the daily-probes label and a sha@date marker", () => {
		const g = groupNarrowed(narrowed)[0];
		const argv = addArgv("soma", g, "/tmp/body.md", "2026-12-24");
		expect(PARENT).toBe("460");
		expect(argv.slice(0, 4)).toEqual(["soma", "graph", "add", "460"]);
		expect(argv[argv.indexOf("--autonomy") + 1]).toBe("propose");
		expect(argv[argv.indexOf("--label") + 1]).toBe("daily-probes");
		expect(argv[argv.indexOf("--once") + 1]).toBe(
			`<!-- seelite-daily-probes:${commits[3].sha}@2026-12-24 -->`,
		);
		expect(argv).not.toContain("--probe");
		expect(onceMarker(g, "2026-12-24")).toBe(argv[argv.indexOf("--once") + 1]);
	});
	test("the body lists every probe of the group, the culprit sha and the logs", () => {
		const g = groupNarrowed(narrowed)[0];
		const body = nodeBody(
			g,
			{
				full: "/l/full.log",
				rerun: "/l/rerun.log",
				narrowing: "/l/narrowing.log",
			},
			"2026-12-24",
		);
		for (const s of [
			"- probe-a.mjs",
			"- probe-z.mjs",
			commits[3].sha,
			"/l/full.log",
			"/l/rerun.log",
			"## Deliverable",
			"## Acceptance criteria",
			"Repository: jcfischer/seelite",
		])
			expect(body).toContain(s);
		expect(nodeTitle(g)).toBe(
			"2 probes broken by cccccccc (merge c) pass again",
		);
	});
	test("an open daily-probes node naming the sha, manual ones included, dedupes the filing", () => {
		const open = [
			{
				url: "https://github.com/jcfischer/seelite/issues/1582",
				body: `The culprit merge is ${commits[3].sha} (#1552)`,
			},
			{
				url: "https://github.com/jcfischer/seelite/issues/1583",
				body: "Probes (2):\n- probe-b.mjs\n- probe-q.mjs\n",
			},
		];
		const [byC, byF, before] = groupNarrowed(narrowed);
		expect(existingNode(open, byC)).toBe(
			"https://github.com/jcfischer/seelite/issues/1582",
		);
		expect(existingNode(open, byF)).toBeUndefined();
		expect(existingNode(open, before)).toBe(
			"https://github.com/jcfischer/seelite/issues/1583",
		);
		expect(existingNode(open, { ...before, sha: "1".repeat(40) })).toBe(
			"https://github.com/jcfischer/seelite/issues/1583",
		);
		expect(
			existingNode(open, {
				...before,
				probes: ["probe-b.mjs", "probe-new.mjs"],
			}),
		).toBeUndefined();
	});
});

test("failedProbes reads the suite's last FAILED line", () => {
	expect(
		failedProbes("ok\nFAILED: probe-a.mjs · probe-b.mjs\n     A red that..."),
	).toEqual(["probe-a.mjs", "probe-b.mjs"]);
	expect(failedProbes("3/3 gating probes passed")).toEqual([]);
});

const head = commits[7].sha;
function deps(over: Partial<Deps> & { clock?: { t: number } } = {}) {
	const clock = over.clock ?? { t: 0 };
	const mails: string[] = [];
	const filed: Group[] = [];
	const greens: string[] = [];
	const d: Deps = {
		now: () => clock.t,
		deadline: 100,
		head: async () => head,
		suite: async () => ({ code: 0, log: "137/137 gating probes passed" }),
		rerun: async () => [],
		window: async () => commits,
		file: async (g) => {
			filed.push(g);
			return `https://github.com/jcfischer/seelite/issues/${2000 + filed.length}`;
		},
		mail: async (l) => void mails.push(l),
		saveGreen: (h) => void greens.push(h),
		...over,
	};
	return { d, mails, filed, greens, clock };
}
const redSuite = {
	suite: async () => ({
		code: 1,
		log: "FAILED: probe-x.mjs · probe-y.mjs · probe-z.mjs",
	}),
};

describe("daily", () => {
	test("green mails, saves the head and exits 0", async () => {
		const t = deps();
		expect(await daily(t.d)).toEqual({
			line: "seelite daily probes: green at 99999999",
			exitCode: 0,
		});
		expect(t.mails).toEqual(["seelite daily probes: green at 99999999"]);
		expect(t.greens).toEqual([head]);
	});
	test("reds that pass on re-run are a flake and file nothing", async () => {
		const t = deps({ ...redSuite, rerun: async () => [] });
		const r = await daily(t.d);
		expect(r).toEqual({
			line: "seelite daily probes: flake at 99999999, green on re-run: probe-x.mjs, probe-y.mjs, probe-z.mjs",
			exitCode: 0,
		});
		expect(t.filed).toEqual([]);
	});
	test("still-red probes from two culprits file two nodes, one per merge", async () => {
		const r1 = redFrom({
			"probe-x.mjs": "c",
			"probe-y.mjs": "f",
			"probe-z.mjs": "c",
		});
		const t = deps({
			...redSuite,
			rerun: (sha, probes) => r1.run(sha, probes),
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(0);
		expect(t.filed.map((g) => [g.sha[0], g.probes])).toEqual([
			["c", ["probe-x.mjs", "probe-z.mjs"]],
			["f", ["probe-y.mjs"]],
		]);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 3 probe(s) from 2 cause(s): https://github.com/jcfischer/seelite/issues/2001, https://github.com/jcfischer/seelite/issues/2002",
		);
	});
	test("a group that cannot be filed is named, the others are still filed, and the run exits 1", async () => {
		const r1 = redFrom({
			"probe-x.mjs": "c",
			"probe-y.mjs": "f",
			"probe-z.mjs": "c",
		});
		const filed: string[] = [];
		const t = deps({
			...redSuite,
			rerun: (sha, probes) => r1.run(sha, probes),
			file: async (g) => {
				if (g.sha.startsWith("c")) throw new Error("soma graph add exited 1");
				filed.push(g.sha);
				return "https://github.com/jcfischer/seelite/issues/2001";
			},
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(1);
		expect(filed).toEqual([commits[6].sha]);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 3 probe(s) from 2 cause(s): https://github.com/jcfischer/seelite/issues/2001; NOT FILED: cccccccc (soma graph add exited 1)",
		);
		expect(t.mails).toEqual([r.line]);
	});
	test("the budget running out during the bisection mails NOT FINISHED with the reds so far and exits 2", async () => {
		const clock = { t: 0 };
		const t = deps({
			clock,
			...redSuite,
			rerun: async (sha) => (
				(clock.t += 60), sha === head ? ["probe-x.mjs", "probe-y.mjs"] : []
			),
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(2);
		expect(r.line).toBe(
			"seelite daily probes: NOT FINISHED at 99999999, the time budget ran out; reds so far: probe-x.mjs, probe-y.mjs, probe-z.mjs; still red on re-run: probe-x.mjs, probe-y.mjs",
		);
		expect(t.mails).toEqual([r.line]);
		expect(t.filed).toEqual([]);
	});
	test("a suite killed at the deadline mails NOT FINISHED and exits 2", async () => {
		const t = deps({
			suite: async () => {
				throw new NotFinished("the time budget ran out during npm run probe");
			},
		});
		const r = await daily(t.d);
		expect(r).toEqual({
			line: "seelite daily probes: NOT FINISHED at 99999999, the time budget ran out during npm run probe; reds so far: unknown (the suite did not finish)",
			exitCode: 2,
		});
		expect(t.mails).toEqual([r.line]);
	});
	test("a runner killed by a signal is NOT FINISHED, not a verdict", async () => {
		const t = deps({
			...redSuite,
			rerun: async () => {
				throw new NotFinished("the runner got SIGTERM during npm run probe");
			},
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(2);
		expect(r.line).toContain(
			"NOT FINISHED at 99999999, the runner got SIGTERM",
		);
	});
	test("the probe lock wait running out is NOT RUN and exits 2", async () => {
		const t = deps({
			suite: async () => ({
				code: 75,
				log: "NOT RUN: the probe lock is held by pid 1",
			}),
		});
		expect(await daily(t.d)).toEqual({
			line: "seelite daily probes: NOT RUN at 99999999 (NOT RUN: the probe lock is held by pid 1)",
			exitCode: 2,
		});
	});
	test("any other error mails and exits 1", async () => {
		const t = deps({
			suite: async () => ({ code: 1, log: "Segmentation fault" }),
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(1);
		expect(r.line).toContain(
			"the run failed: the full suite exited 1 without a FAILED line",
		);
		expect(t.mails).toEqual([r.line]);
	});
	test("a failed mail turns a verdict into exit 1", async () => {
		const t = deps({
			mail: async () => {
				throw new Error("smtp down");
			},
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(1);
		expect(r.line).toContain("mail failed: smtp down");
	});
});

test("notFinishedLine before the head is known", () => {
	expect(
		notFinishedLine("x", { head: "", suiteDone: false, suiteReds: [] }),
	).toBe(
		"seelite daily probes: NOT FINISHED at ?, x; reds so far: unknown (the suite did not finish)",
	);
});
