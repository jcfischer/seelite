import { describe, expect, test } from "bun:test";
import {
	addArgv,
	addedNode,
	bisect,
	type Commit,
	type Deps,
	daily,
	budgetDeadlines,
	existingNode,
	FILING_RESERVE_MS,
	failedProbes,
	groupNarrowed,
	type Group,
	NotFinished,
	nodeBody,
	nodeTitle,
	notFinishedLine,
	OutOfTime,
	onceMarker,
	PARENT,
	trackedBy,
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
	test("an open daily-probes node naming the culprit sha, manual ones included, dedupes the filing", () => {
		const open = [
			{
				url: "https://github.com/jcfischer/seelite/issues/1582",
				body: `The culprit merge is ${commits[3].sha} (#1552)`,
			},
			{
				url: "https://github.com/jcfischer/seelite/issues/1583",
				body: `Probes (1):\n- probe-b.mjs\nred at ${commits[0].sha}`,
			},
		];
		const [byC, byF, before] = groupNarrowed(narrowed);
		expect(existingNode(open, byC)).toBe(
			"https://github.com/jcfischer/seelite/issues/1582",
		);
		expect(existingNode(open, byF)).toBeUndefined();
		expect(existingNode(open, before)).toBeUndefined();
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
	const details: string[] = [];
	const filed: Group[] = [];
	const greens: string[] = [];
	const d: Deps = {
		now: () => clock.t,
		deadline: 100,
		probeDeadline: 100,
		openNodes: async () => [],
		head: async () => head,
		suite: async () => ({ code: 0, log: "137/137 gating probes passed" }),
		rerun: async () => [],
		window: async () => commits,
		file: async (g) => {
			filed.push(g);
			return `https://github.com/jcfischer/seelite/issues/${2000 + filed.length}`;
		},
		mail: async (l, detail) => {
			mails.push(l);
			details.push(detail);
		},
		saveGreen: (h) => void greens.push(h),
		...over,
	};
	return { d, mails, details, filed, greens, clock };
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
			"seelite daily probes: RED at 99999999, 3 probe(s) from 2 cause(s): filed #2001 (probe-x.mjs, probe-z.mjs; culprit cccccccc), #2002 (probe-y.mjs; culprit ffffffff)",
		);
		expect(t.details[0]).toContain(
			"- #2001 https://github.com/jcfischer/seelite/issues/2001: probe-x.mjs, probe-z.mjs; culprit cccccccc (merge c)",
		);
		expect(t.details[0]).toContain(
			"- #2002 https://github.com/jcfischer/seelite/issues/2002: probe-y.mjs; culprit ffffffff (merge f)",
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
			"seelite daily probes: RED at 99999999, 3 probe(s) from 2 cause(s): filed #2001 (probe-y.mjs; culprit ffffffff); NOT FILED: cccccccc (soma graph add exited 1)",
		);
		expect(t.mails).toEqual([r.line]);
	});
	test("the budget running out before any narrowing round reports every still-red probe unnarrowed and exits 2", async () => {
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
			"seelite daily probes: RED at 99999999, 2 probe(s): not narrowed before the time budget ran out: probe-x.mjs (red at 99999999), probe-y.mjs (red at 99999999); flake: probe-z.mjs",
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

const issue = (n: number) => `https://github.com/jcfischer/seelite/issues/${n}`;
const tracking = [
	{ url: issue(1641), body: "Probes (1):\n- probe-x.mjs\n" },
	{ url: issue(1642), body: "Probes (2):\n- probe-y.mjs\n- probe-q.mjs\n" },
];

describe("probes an open daily-probes node already lists (F1)", () => {
	test("trackedBy names the open node that lists a probe, whatever its culprit", () => {
		expect(trackedBy(tracking, "probe-x.mjs")).toBe(issue(1641));
		expect(trackedBy(tracking, "probe-q.mjs")).toBe(issue(1642));
		expect(trackedBy(tracking, "probe-z.mjs")).toBeUndefined();
		expect(
			trackedBy([{ url: issue(1), body: "- probe-x.mjsx" }], "probe-x.mjs"),
		).toBeUndefined();
	});
	test("tracked probes are neither narrowed nor filed, and the line names their nodes", async () => {
		const r1 = redFrom({
			"probe-x.mjs": "0",
			"probe-y.mjs": "0",
			"probe-z.mjs": "c",
		});
		const t = deps({
			...redSuite,
			openNodes: async () => tracking,
			rerun: (sha, probes) => r1.run(sha, probes),
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(0);
		expect(t.filed.map((g) => g.probes)).toEqual([["probe-z.mjs"]]);
		expect(
			r1.runs.slice(1).every((x) => x.probes.join() === "probe-z.mjs"),
		).toBe(true);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 3 probe(s) from 1 cause(s): filed #2001 (probe-z.mjs; culprit cccccccc); already tracked: probe-x.mjs by #1641, probe-y.mjs by #1642",
		);
		expect(t.details[0]).toContain(
			`- probe-x.mjs: already tracked by #1641 ${issue(1641)}`,
		);
	});
	test("when every still-red probe is tracked, nothing is narrowed or filed", async () => {
		const runs: string[] = [];
		const t = deps({
			suite: async () => ({
				code: 1,
				log: "FAILED: probe-x.mjs · probe-y.mjs",
			}),
			openNodes: async () => tracking,
			rerun: async (sha, probes) => (runs.push(sha), probes),
			window: async () => {
				throw new Error("the window is not needed");
			},
		});
		const r = await daily(t.d);
		expect(r).toEqual({
			line: "seelite daily probes: RED at 99999999, 2 probe(s): already tracked: probe-x.mjs by #1641, probe-y.mjs by #1642",
			exitCode: 0,
		});
		expect(runs).toEqual([head]);
		expect(t.filed).toEqual([]);
	});
	test("a group whose culprit an open node names is reported as that node, not filed again", async () => {
		const r1 = redFrom({ "probe-z.mjs": "c" });
		const t = deps({
			suite: async () => ({ code: 1, log: "FAILED: probe-z.mjs" }),
			openNodes: async () => [
				{ url: issue(1582), body: `The culprit merge is ${commits[3].sha}` },
			],
			rerun: (sha, probes) => r1.run(sha, probes),
		});
		const r = await daily(t.d);
		expect(t.filed).toEqual([]);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 1 probe(s) from 1 cause(s): already open #1582 (probe-z.mjs; culprit cccccccc)",
		);
	});
});

describe("the time budget leaves room to file and mail (F2)", () => {
	test("narrowing stops at a reserve before the budget, which never exceeds it", () => {
		expect(budgetDeadlines(1000, 285)).toEqual({
			deadline: 1000 + 285 * 60_000,
			probeDeadline: 1000 + 285 * 60_000 - FILING_RESERVE_MS,
		});
		const short = budgetDeadlines(0, 4);
		expect(short.deadline).toBe(240_000);
		expect(short.probeDeadline).toBeGreaterThan(0);
		expect(short.probeDeadline).toBeLessThan(short.deadline);
	});
	test("filing after the narrowing deadline but inside the budget is a verdict, not NOT FINISHED", async () => {
		const clock = { t: 0 };
		const r1 = redFrom({ "probe-x.mjs": "c" });
		const t = deps({
			clock,
			deadline: 100,
			probeDeadline: 60,
			suite: async () => ({ code: 1, log: "FAILED: probe-x.mjs" }),
			rerun: async (sha, probes) => ((clock.t += 5), r1.run(sha, probes)),
			file: async (g) => {
				clock.t = 90;
				t.filed.push(g);
				return issue(2001);
			},
		});
		const r = await daily(t.d);
		expect(r).toEqual({
			line: "seelite daily probes: RED at 99999999, 1 probe(s) from 1 cause(s): filed #2001 (probe-x.mjs; culprit cccccccc)",
			exitCode: 0,
		});
	});
	test("a narrowing round that would overrun the narrowing deadline is not started", async () => {
		const clock = { t: 0 };
		const shas: string[] = [];
		const t = deps({
			clock,
			deadline: 100,
			probeDeadline: 50,
			suite: async () => ({ code: 1, log: "FAILED: probe-x.mjs" }),
			rerun: async (sha, probes) => {
				shas.push(sha);
				clock.t += 20;
				return probes;
			},
		});
		const r = await daily(t.d);
		expect(shas.length).toBe(2);
		expect(clock.t).toBe(40);
		expect(r.exitCode).toBe(2);
		expect(r.line).toBe(
			`seelite daily probes: RED at 99999999, 1 probe(s): not narrowed before the time budget ran out: probe-x.mjs (red at ${commits[3].sha.slice(0, 8)})`,
		);
		expect(t.mails).toEqual([r.line]);
	});
	test("a group not yet filed when the whole budget is spent is named NOT FILED, and the run exits 2", async () => {
		const clock = { t: 0 };
		const r1 = redFrom({ "probe-x.mjs": "c", "probe-y.mjs": "f" });
		const t = deps({
			clock,
			deadline: 100,
			probeDeadline: 60,
			suite: async () => ({
				code: 1,
				log: "FAILED: probe-x.mjs · probe-y.mjs",
			}),
			rerun: (sha, probes) => r1.run(sha, probes),
			file: async (g) => {
				clock.t = 100;
				t.filed.push(g);
				return issue(2001);
			},
		});
		const r = await daily(t.d);
		expect(t.filed.length).toBe(1);
		expect(r.exitCode).toBe(2);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 2 probe(s) from 2 cause(s): filed #2001 (probe-x.mjs; culprit cccccccc); NOT FILED: ffffffff (the time budget ran out before filing)",
		);
		expect(t.mails).toEqual([r.line]);
	});
});

test("addedNode reads the node soma graph add --json printed (F3)", () => {
	const out = JSON.stringify(
		{ repo: "jcfischer/seelite", node: "1695", parent: "460", existing: false },
		null,
		2,
	);
	expect(addedNode(out)).toBe(issue(1695));
	expect(addedNode(`created ${issue(1700)}`)).toBe(issue(1700));
	expect(addedNode("nothing here")).toBeUndefined();
});

describe("narrowing cut short by the budget still files what it narrowed (F2)", () => {
	test("bisect returns the probes still open as unnarrowed on OutOfTime, with their green and red ends", async () => {
		const r = redFrom({ "probe-x.mjs": "a", "probe-y.mjs": "e" });
		let rounds = 0;
		const out = await bisect(
			["probe-x.mjs", "probe-y.mjs"],
			commits,
			r.run,
			() => {
				if (++rounds > 4) throw new OutOfTime("the time budget ran out");
			},
		);
		expect(out).toEqual([
			{
				kind: "culprit",
				probe: "probe-x.mjs",
				culprit: commits[1],
				greenAt: commits[0].sha,
			},
			{
				kind: "unnarrowed",
				probe: "probe-y.mjs",
				redAt: commits[5].sha,
				greenAt: commits[3].sha,
			},
		]);
	});
	test("a run killed by the budget mid-round leaves its probes unnarrowed", async () => {
		const out = await bisect(["probe-x.mjs"], commits, async () => {
			throw new OutOfTime("the time budget ran out during npm run probe");
		});
		expect(out).toEqual([
			{ kind: "unnarrowed", probe: "probe-x.mjs", redAt: commits[7].sha },
		]);
	});
	test("daily files the narrowed groups, names the unnarrowed probes and exits 2", async () => {
		const clock = { t: 0 };
		const r1 = redFrom({ "probe-x.mjs": "a", "probe-y.mjs": "e" });
		const t = deps({
			clock,
			deadline: 1000,
			probeDeadline: 50,
			suite: async () => ({
				code: 1,
				log: "FAILED: probe-x.mjs · probe-y.mjs",
			}),
			rerun: async (sha, probes) => ((clock.t += 10), r1.run(sha, probes)),
		});
		const r = await daily(t.d);
		expect(r.exitCode).toBe(2);
		expect(t.filed.map((g) => g.probes)).toEqual([["probe-x.mjs"]]);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 2 probe(s) from 1 cause(s): filed #2001 (probe-x.mjs; culprit aaaaaaaa); not narrowed before the time budget ran out: probe-y.mjs (green at cccccccc, red at eeeeeeee)",
		);
		expect(t.details[0]).toContain(
			"- probe-y.mjs: not narrowed before the time budget ran out; green at cccccccc, red at eeeeeeee",
		);
	});
});

describe("the open nodes cannot be read", () => {
	test("one failed lookup is retried", async () => {
		let calls = 0;
		const t = deps({
			suite: async () => ({ code: 1, log: "FAILED: probe-x.mjs" }),
			rerun: async (_sha, probes) => probes,
			openNodes: async () => {
				if (++calls === 1) throw new Error("gh: timeout");
				return tracking;
			},
		});
		const r = await daily(t.d);
		expect(calls).toBe(2);
		expect(r.line).toContain("probe-x.mjs by #1641");
	});
	test("two failed lookups still narrow, and name every group NOT FILED with the error", async () => {
		const r1 = redFrom({ "probe-x.mjs": "c" });
		const t = deps({
			suite: async () => ({ code: 1, log: "FAILED: probe-x.mjs" }),
			rerun: (sha, probes) => r1.run(sha, probes),
			openNodes: async () => {
				throw new Error("gh: timeout");
			},
		});
		const r = await daily(t.d);
		expect(t.filed).toEqual([]);
		expect(r.exitCode).toBe(1);
		expect(r.line).toBe(
			"seelite daily probes: RED at 99999999, 1 probe(s) from 1 cause(s): the open daily-probes nodes could not be read (gh: timeout); NOT FILED: cccccccc (the open daily-probes nodes could not be read)",
		);
	});
});

test("a failed lookup is named even when nothing was narrowed", async () => {
	const t = deps({
		...redSuite,
		rerun: async (sha) =>
			sha === head ? ["probe-x.mjs"] : Promise.reject(new OutOfTime("late")),
		openNodes: async () => {
			throw new Error("gh: timeout");
		},
	});
	const r = await daily(t.d);
	expect(r.exitCode).toBe(2);
	expect(r.line).toBe(
		"seelite daily probes: RED at 99999999, 1 probe(s): not narrowed before the time budget ran out: probe-x.mjs (red at 99999999); the open daily-probes nodes could not be read (gh: timeout); flake: probe-y.mjs, probe-z.mjs",
	);
});
