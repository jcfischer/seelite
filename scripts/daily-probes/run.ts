import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** How to call the runner. Printed by --help and on a usage error. */
export const USAGE = `Seelite daily full probe run on origin/main (O15, A2, O44, O46).

Usage: bun scripts/daily-probes/run.ts send|preview [options]
  send                 file fix nodes and send the mail
  preview              everything except filing and mailing; both are printed
  --budget-min N       the whole run ends within N minutes (default 285): narrowing stops
                       up to 5 minutes before, filing and the mail use the rest;
                       a run that cannot finish mails NOT FINISHED and exits 2
  --mail-to ADDR       recipient of the one-line result (required for send)
  --mail-account NAME  account of the email CLI that sends it (required for send)
  --full-log PATH      skip the full suite and read its FAILED line from this log
  --fake-red P@SHA     pretend probe P fails at SHA and every later commit (dry runs)
  --fake-slow-ms N     each fake probe batch takes N ms (dry runs of the deadline path)

Environment: SEELITE_DAILY_PROBES_STATE (default ~/.local/state/seelite-daily-probes),
SOMA_BIN (default ~/.local/bin/soma), EMAIL_BIN (default ~/.local/bin/email).
Exit 0: a verdict (green, flake, red with its nodes filed). Exit 2: NOT RUN or
NOT FINISHED. Exit 1: any other failure. Every outcome mails one line.`;

const HOME = process.env.HOME ?? "";
const REPO = "jcfischer/seelite";
/** The map the fix nodes are filed under: #460, since #1 is at GitHub's sub-issue limit. */
export const PARENT = "460";
/** The label every fix node carries, and that dedupe reads. */
export const LABEL = "daily-probes";
export const LOCK_EXIT = 75;
/** The end of the budget held back from narrowing, so filing and the mail finish inside it. */
export const FILING_RESERVE_MS = 5 * 60_000;
const PROBE_FILE = /^[\w.-]+\.m?js$/;

export type Commit = { sha: string; subject: string };
export type Narrowed =
	| { kind: "culprit"; probe: string; culprit: Commit; greenAt: string }
	| { kind: "before-window"; probe: string; base: string }
	| { kind: "no-merges"; probe: string; head: string };
/** A probe the narrowing ran out of time on: red at redAt, green at greenAt when a run showed it. */
export type Unnarrowed = {
	kind: "unnarrowed";
	probe: string;
	redAt: string;
	greenAt?: string;
};
/** Probes the narrowing pins to one cause: one culprit merge, one window base, or one head with no merges. */
export type Group = {
	kind: Narrowed["kind"];
	sha: string;
	subject: string;
	greenAt?: string;
	probes: string[];
};
export type Verdict =
	| { kind: "green"; head: string }
	| { kind: "not-run"; head: string; why: string }
	| { kind: "flake"; head: string; flaky: string[] }
	| {
			kind: "red";
			head: string;
			flaky: string[];
			stillRed: string[];
			causes: number;
			filed: Filed[];
			tracked: Tracked[];
			unnarrowed: Unnarrowed[];
			lookupError?: string;
	  };
/** A group's node: filed by this run, or an open one that already names its culprit. */
export type Filed = { group: Group; node: string; already: boolean };
/** A still-red probe an open daily-probes node already lists. */
export type Tracked = { probe: string; node: string };

/** "#N" for an issue URL; anything else, such as a dry run's note, as it is. */
export function nodeRef(node: string): string {
	const n = /\/issues\/(\d+)$/.exec(node)?.[1];
	return n ? `#${n}` : node;
}

function causeText(g: Group): string {
	const at = g.sha.slice(0, 8);
	switch (g.kind) {
		case "culprit":
			return `culprit ${at}`;
		case "before-window":
			return `red before ${at}`;
		case "no-merges":
			return `red at ${at}, no merge`;
	}
}

function filedText(f: Filed): string {
	return `${nodeRef(f.node)} (${f.group.probes.join(", ")}; ${causeText(f.group)})`;
}

/** The mail's lines under the result: each node with its URL, probes and culprit, and each tracked probe. */
export function mailDetail(v: Verdict): string {
	if (v.kind !== "red") return "";
	return [
		...v.filed.map((f) => {
			const ref = nodeRef(f.node);
			const url = ref === f.node ? "" : ` ${f.node}`;
			const subject = f.group.subject ? ` (${f.group.subject})` : "";
			const open = f.already ? "; already open" : "";
			return `- ${ref}${url}: ${f.group.probes.join(", ")}; ${causeText(f.group)}${subject}${open}`;
		}),
		...v.tracked.map(
			(t) => `- ${t.probe}: already tracked by ${nodeRef(t.node)} ${t.node}`,
		),
		...v.unnarrowed.map(
			(u) =>
				`- ${u.probe}: not narrowed before the time budget ran out; ${rangeText(u)}`,
		),
	].join("\n");
}

function rangeText(u: Unnarrowed): string {
	const red = `red at ${u.redAt.slice(0, 8)}`;
	return u.greenAt ? `green at ${u.greenAt.slice(0, 8)}, ${red}` : red;
}

/** The message of a thrown value, whatever was thrown. */
export function errorText(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/** Work stopped before it could finish: the deadline, the probe lock, or a kill. */
export class NotFinished extends Error {
	constructor(readonly reason: string) {
		super(reason);
	}
}

/** The narrowing's share of the budget ran out: what is narrowed so far is still filed. */
export class OutOfTime extends NotFinished {}

/** Probe files named on the suite's last "FAILED: a · b" line. */
export function failedProbes(log: string): string[] {
	const line = [...log.matchAll(/^FAILED: (.+)$/gm)].at(-1)?.[1] ?? "";
	return line
		.split("·")
		.map((s) => s.trim())
		.filter((s) => PROBE_FILE.test(s));
}

/** Runs probes together at one commit and returns the ones that failed. */
export type RunBatch = (sha: string, probes: string[]) => Promise<string[]>;

/**
 * Bisect each probe over commits [base, m1, ..., head]; every probe is red at head.
 * Each round tests the midpoint of the widest open interval with every probe whose
 * interval contains it, so probes with one cause share their runs. An OutOfTime from
 * beforeRound or a run ends the bisection: the probes still open come back unnarrowed.
 */
export async function bisect(
	probes: string[],
	commits: Commit[],
	run: RunBatch,
	beforeRound: () => void = () => {},
): Promise<(Narrowed | Unnarrowed)[]> {
	const n = commits.length - 1;
	if (n <= 0)
		return probes.map((probe) => ({
			kind: "no-merges" as const,
			probe,
			head: commits[0]?.sha ?? "",
		}));
	const lo = new Map(probes.map((p) => [p, -1]));
	const hi = new Map(probes.map((p) => [p, n]));
	const width = (p: string) => (hi.get(p) as number) - (lo.get(p) as number);
	const open = () => probes.filter((p) => width(p) > 1);
	let outOfTime = false;
	while (open().length) {
		try {
			beforeRound();
			const widest = open().sort((a, b) => width(b) - width(a))[0];
			const mid = Math.floor(
				((lo.get(widest) as number) + (hi.get(widest) as number)) / 2,
			);
			const batch = open().filter(
				(p) => (lo.get(p) as number) < mid && mid < (hi.get(p) as number),
			);
			const red = new Set(await run(commits[mid].sha, batch));
			for (const p of batch) (red.has(p) ? hi : lo).set(p, mid);
		} catch (e) {
			if (!(e instanceof OutOfTime)) throw e;
			outOfTime = true;
			break;
		}
	}
	return probes.map((probe): Narrowed | Unnarrowed => {
		const h = hi.get(probe) as number;
		const l = lo.get(probe) as number;
		if (outOfTime && h - l > 1)
			return {
				kind: "unnarrowed",
				probe,
				redAt: commits[h].sha,
				...(l >= 0 ? { greenAt: commits[l].sha } : {}),
			};
		if (h === 0) return { kind: "before-window", probe, base: commits[0].sha };
		return {
			kind: "culprit",
			probe,
			culprit: commits[h],
			greenAt: commits[h - 1].sha,
		};
	});
}

function causeSha(n: Narrowed): string {
	switch (n.kind) {
		case "culprit":
			return n.culprit.sha;
		case "before-window":
			return n.base;
		case "no-merges":
			return n.head;
	}
}

/** One group per culprit merge (or window base, or head), in the order first seen, probes sorted. */
export function groupNarrowed(narrowed: Narrowed[]): Group[] {
	const groups = new Map<string, Group>();
	for (const n of narrowed) {
		const sha = causeSha(n);
		const key = `${n.kind}:${sha}`;
		const group = groups.get(key) ?? {
			kind: n.kind,
			sha,
			subject: n.kind === "culprit" ? n.culprit.subject : "",
			...(n.kind === "culprit" ? { greenAt: n.greenAt } : {}),
			probes: [],
		};
		group.probes.push(n.probe);
		groups.set(key, group);
	}
	return [...groups.values()].map((g) => ({
		...g,
		probes: [...g.probes].sort(),
	}));
}

/** The open daily-probes node, manual ones included, that names this group's culprit merge. */
export function existingNode(
	open: readonly { url: string; body: string }[],
	g: Pick<Group, "kind" | "sha">,
): string | undefined {
	if (g.kind !== "culprit") return undefined;
	return open.find((issue) => issue.body.includes(g.sha))?.url;
}

/**
 * The open daily-probes node whose probe list names this probe, whatever its culprit:
 * a probe already tracked is neither narrowed nor filed again.
 */
export function trackedBy(
	open: readonly { url: string; body: string }[],
	probe: string,
): string | undefined {
	return open.find((issue) =>
		issue.body.split("\n").some((l) => l.trim() === `- ${probe}`),
	)?.url;
}

/** The budget's end, and the earlier end of narrowing that leaves the reserve for filing and the mail. */
export function budgetDeadlines(
	started: number,
	budgetMin: number,
): { deadline: number; probeDeadline: number } {
	const budget = budgetMin * 60_000;
	const deadline = started + budget;
	return {
		deadline,
		probeDeadline: deadline - Math.min(FILING_RESERVE_MS, budget / 4),
	};
}

export type Progress = {
	head: string;
	suiteDone: boolean;
	suiteReds: string[];
	stillRed?: string[];
};

/** The one line the principal gets for a finished run. */
export function summary(v: Verdict): string {
	const at = v.head.slice(0, 8);
	switch (v.kind) {
		case "green":
			return `seelite daily probes: green at ${at}`;
		case "not-run":
			return `seelite daily probes: NOT RUN at ${at} (${v.why})`;
		case "flake":
			return `seelite daily probes: flake at ${at}, green on re-run: ${v.flaky.join(", ")}`;
		case "red": {
			const flake = v.flaky.length ? `; flake: ${v.flaky.join(", ")}` : "";
			const tracked = v.tracked
				.map((t) => `${t.probe} by ${nodeRef(t.node)}`)
				.join(", ");
			const causes = v.causes ? ` from ${v.causes} cause(s)` : "";
			const unnarrowed = v.unnarrowed
				.map((u) => `${u.probe} (${rangeText(u)})`)
				.join(", ");
			const fresh = v.filed.filter((f) => !f.already).map(filedText);
			const open = v.filed.filter((f) => f.already).map(filedText);
			const parts = [
				fresh.length ? `filed ${fresh.join(", ")}` : "",
				open.length ? `already open ${open.join(", ")}` : "",
				tracked ? `already tracked: ${tracked}` : "",
				unnarrowed
					? `not narrowed before the time budget ran out: ${unnarrowed}`
					: "",
				v.lookupError
					? `the open daily-probes nodes could not be read (${v.lookupError})`
					: "",
			].filter(Boolean);
			return `seelite daily probes: RED at ${at}, ${v.stillRed.length} probe(s)${causes}${parts.length ? `: ${parts.join("; ")}` : ""}${flake}`;
		}
	}
}

/** The one line for a run that stopped before its verdict. */
export function notFinishedLine(reason: string, p: Progress): string {
	let reds = "unknown (the suite did not finish)";
	if (p.suiteReds.length) reds = p.suiteReds.join(", ");
	else if (p.suiteDone) reds = "none";
	const still =
		p.stillRed === undefined
			? ""
			: `; still red on re-run: ${p.stillRed.join(", ") || "none"}`;
	return `seelite daily probes: NOT FINISHED at ${p.head.slice(0, 8) || "?"}, ${reason}; reds so far: ${reds}${still}`;
}

export function nodeTitle(g: Group): string {
	const n = g.probes.length === 1 ? g.probes[0] : `${g.probes.length} probes`;
	switch (g.kind) {
		case "culprit":
			return `${n} broken by ${g.sha.slice(0, 8)} (${g.subject}) pass again`.slice(
				0,
				200,
			);
		case "before-window":
			return `${n} red on main since before ${g.sha.slice(0, 8)} pass again`;
		case "no-merges":
			return `${n} red on main at ${g.sha.slice(0, 8)} with no merge since the last green day pass again`;
	}
}

/** The --once marker: one per culprit sha and day. */
export function onceMarker(g: Group, date: string): string {
	return `<!-- seelite-daily-probes:${g.sha}@${date} -->`;
}

function whereText(g: Group): string {
	switch (g.kind) {
		case "culprit":
			return `The culprit merge is ${g.sha} (${g.subject}). The probes pass at ${(g.greenAt ?? "").slice(0, 8)}, the commit before it, and fail at ${g.sha.slice(0, 8)}.`;
		case "before-window":
			return `The probes are already red at ${g.sha}, the commit before this run's window, so the merge that turned them red predates the window. Find it with git bisect.`;
		case "no-merges":
			return `No merge landed since the last green day, and the probes are still red on re-run at ${g.sha}. Suspect the machine or a time-dependent fixture before the code.`;
	}
}

export function nodeBody(
	g: Group,
	logs: { full: string; rerun: string; narrowing: string },
	date: string,
): string {
	const where = whereText(g);
	return [
		`Filed by the daily full probe run on origin/main (O15, ${date}). These probes failed in the full suite and again when the reds were re-run.`,
		"",
		"## Why",
		"",
		where,
		"",
		`Probes (${g.probes.length}):`,
		...g.probes.map((p) => `- ${p}`),
		"",
		"Logs on the machine that ran it:",
		`- full suite: ${logs.full}`,
		`- re-run of the reds: ${logs.rerun}`,
		`- narrowing: ${logs.narrowing}`,
		"",
		"## Deliverable",
		"",
		"- Every probe listed above passes on main again: fix the code the culprit merge broke, or a probe if the merge changed what it should expect. State which, with the evidence.",
		"- A headless test pins the cause when it is arithmetic.",
		"",
		"## Acceptance criteria",
		"",
		`- \`npm run probe:one <name>\` is green on the PR's final head for each listed probe.`,
		"- No assertion is removed and no render window is shortened to make it pass.",
		"- `npx tsc --noEmit`, `format:check`, `lint`, `lint:comments` and the bun suite are green; Sage reviewed the final head; CI is green.",
		"",
		"## Touches",
		"",
		`Repository: ${REPO}`,
	].join("\n");
}

/** The soma graph add arguments for one group: parent 460, propose, the daily-probes label and the group's marker. */
export function addArgv(
	soma: string,
	g: Group,
	bodyFile: string,
	date: string,
): string[] {
	return [
		soma,
		"graph",
		"add",
		PARENT,
		"--repo",
		REPO,
		"--title",
		nodeTitle(g),
		"--autonomy",
		"propose",
		"--kind",
		"build",
		"--checkpoint",
		`daily-probes-${g.sha.slice(0, 8)}-${date}`,
		"--label",
		LABEL,
		"--body-file",
		bodyFile,
		"--once",
		onceMarker(g, date),
		"--over-budget",
		"daily probe run fix pass (O15)",
		"--json",
	];
}

/** The issue URL of the node a `soma graph add --json` printed: a URL in its output, or its "node" number. */
export function addedNode(out: string): string | undefined {
	const url = /https:\/\/github\.com\/[^\s"]+\/issues\/\d+/.exec(out)?.[0];
	if (url) return url;
	const n = /"node":\s*"?(\d+)"?/.exec(out)?.[1];
	return n ? `https://github.com/${REPO}/issues/${n}` : undefined;
}

type Lookup = { open: { url: string; body: string }[] } | { error: string };

async function openNodesOrError(d: Deps): Promise<Lookup> {
	let error = "";
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			return { open: await d.openNodes() };
		} catch (e) {
			if (e instanceof NotFinished && !(e instanceof OutOfTime)) throw e;
			error = errorText(e);
		}
	}
	return { error };
}

async function redResult(
	d: Deps,
	run: { head: string; stillRed: string[]; flaky: string[] },
	rerun: RunBatch,
	check: () => void,
): Promise<{ line: string; detail: string; exitCode: number }> {
	const { head, stillRed, flaky } = run;
	const lookup = await openNodesOrError(d);
	const open = "error" in lookup ? [] : lookup.open;
	const tracked: Tracked[] = stillRed.flatMap((probe) => {
		const node = trackedBy(open, probe);
		return node ? [{ probe, node }] : [];
	});
	const untracked = stillRed.filter((r) => !tracked.some((t) => t.probe === r));
	const narrowed = untracked.length
		? await bisect(untracked, await d.window(head), rerun, check)
		: [];
	const unnarrowed = narrowed.filter(
		(n): n is Unnarrowed => n.kind === "unnarrowed",
	);
	const groups = groupNarrowed(
		narrowed.filter((n): n is Narrowed => n.kind !== "unnarrowed"),
	);
	const filing = await fileGroups(d, groups, lookup);
	const verdict: Verdict = {
		kind: "red",
		head,
		flaky,
		stillRed,
		causes: groups.length,
		filed: filing.filed,
		tracked,
		unnarrowed,
		...("error" in lookup ? { lookupError: lookup.error } : {}),
	};
	let line = summary(verdict);
	if (filing.failed.length)
		line = `${line}; NOT FILED: ${filing.failed.join("; ")}`;
	return {
		line,
		detail: mailDetail(verdict),
		exitCode: Math.max(
			filing.exitCode,
			"error" in lookup ? 1 : 0,
			unnarrowed.length ? 2 : 0,
		),
	};
}

async function fileGroups(
	d: Deps,
	groups: Group[],
	lookup: Lookup,
): Promise<{ filed: Filed[]; failed: string[]; exitCode: number }> {
	const filed: Filed[] = [];
	const failed: string[] = [];
	let exitCode = 0;
	const fail = (g: Group, why: string, code: number) => {
		failed.push(`${g.sha.slice(0, 8)} (${why})`.slice(0, 200));
		exitCode = Math.max(exitCode, code);
	};
	for (const g of groups) {
		if ("error" in lookup) {
			fail(g, "the open daily-probes nodes could not be read", 1);
			continue;
		}
		const already = existingNode(lookup.open, g);
		if (already) {
			filed.push({ group: g, node: already, already: true });
			continue;
		}
		if (d.now() >= d.deadline) {
			fail(g, "the time budget ran out before filing", 2);
			continue;
		}
		try {
			filed.push({ group: g, node: await d.file(g), already: false });
		} catch (e) {
			fail(g, errorText(e), e instanceof NotFinished ? 2 : 1);
		}
	}
	return { filed, failed, exitCode };
}

export type Deps = {
	now: () => number;
	deadline: number;
	probeDeadline: number;
	openNodes: () => Promise<{ url: string; body: string }[]>;
	head: () => Promise<string>;
	suite: (head: string) => Promise<{ code: number; log: string }>;
	rerun: RunBatch;
	window: (head: string) => Promise<Commit[]>;
	file: (g: Group) => Promise<string>;
	mail: (line: string, detail: string) => Promise<void>;
	saveGreen: (head: string) => void;
};

/**
 * One daily run. Every outcome mails one line. Exit 0: a verdict (green, flake or
 * red with its nodes filed). Exit 2: NOT RUN or NOT FINISHED. Exit 1: anything else.
 */
export async function daily(
	d: Deps,
): Promise<{ line: string; exitCode: number }> {
	const p: Progress = { head: "", suiteDone: false, suiteReds: [] };
	let lastRun = 0;
	const check = () => {
		if (d.now() >= d.probeDeadline)
			throw new OutOfTime("the time budget ran out");
		if (d.now() + lastRun > d.probeDeadline)
			throw new OutOfTime(
				"the time budget left no room for another narrowing round",
			);
	};
	const rerun: RunBatch = async (sha, probes) => {
		const t0 = d.now();
		try {
			return await d.rerun(sha, probes);
		} finally {
			lastRun = d.now() - t0;
		}
	};
	let line: string;
	let detail = "";
	let exitCode = 0;
	try {
		p.head = await d.head();
		check();
		const s = await d.suite(p.head);
		if (s.code === LOCK_EXIT) {
			line = summary({
				kind: "not-run",
				head: p.head,
				why: /NOT RUN[^\n]*/.exec(s.log)?.[0] ?? "the probe lock wait ran out",
			});
			exitCode = 2;
		} else {
			const reds = failedProbes(s.log);
			if (s.code !== 0 && reds.length === 0)
				throw new Error(
					`the full suite exited ${s.code} without a FAILED line`,
				);
			p.suiteDone = true;
			p.suiteReds = reds;
			if (reds.length === 0) {
				d.saveGreen(p.head);
				line = summary({ kind: "green", head: p.head });
			} else {
				check();
				const red = new Set(await rerun(p.head, reds));
				const stillRed = reds.filter((r) => red.has(r));
				p.stillRed = stillRed;
				const flaky = reds.filter((r) => !red.has(r));
				if (stillRed.length === 0)
					line = summary({ kind: "flake", head: p.head, flaky });
				else {
					({ line, detail, exitCode } = await redResult(
						d,
						{ head: p.head, stillRed, flaky },
						rerun,
						check,
					));
				}
			}
		}
	} catch (e) {
		const finished = e instanceof NotFinished;
		line = notFinishedLine(
			finished ? e.reason : `the run failed: ${errorText(e)}`.slice(0, 300),
			p,
		);
		exitCode = finished ? 2 : 1;
	}
	try {
		await d.mail(line, detail);
	} catch (e) {
		line = `${line} (mail failed: ${errorText(e)})`;
		exitCode = exitCode || 1;
	}
	return { line, exitCode };
}

type Run = { code: number; out: string; stdout: string };
let child: ReturnType<typeof Bun.spawn> | null = null;
let stopReason: string | null = null;
let probeDeadlineAt = Number.POSITIVE_INFINITY;

function stop(reason: string) {
	stopReason ??= reason;
	const c = child;
	if (c) {
		c.kill("SIGTERM");
		setTimeout(() => c.kill("SIGKILL"), 60_000).unref?.();
	}
}

async function sh(
	argv: string[],
	cwd: string,
	logFile?: string,
	env: Record<string, string> = {},
	killAt = probeDeadlineAt,
): Promise<Run> {
	if (stopReason) throw new NotFinished(stopReason);
	const proc = Bun.spawn(argv, {
		cwd,
		stdout: "pipe",
		stderr: "pipe",
		env: { ...process.env, ...env },
	});
	child = proc;
	const left = killAt - Date.now();
	let outOfTime = false;
	const timer = Number.isFinite(left)
		? setTimeout(
				() => {
					outOfTime = true;
					proc.kill("SIGTERM");
					setTimeout(() => proc.kill("SIGKILL"), 60_000).unref?.();
				},
				Math.max(0, left),
			)
		: null;
	try {
		const [out, err, code] = await Promise.all([
			new Response(proc.stdout).text(),
			new Response(proc.stderr).text(),
			proc.exited,
		]);
		const all = out + (err ? `\n${err}` : "");
		if (logFile) writeFileSync(logFile, all, { flag: "a" });
		const during = argv.slice(0, 3).join(" ");
		if (stopReason) throw new NotFinished(`${stopReason} during ${during}`);
		if (outOfTime)
			throw new OutOfTime(`the time budget ran out during ${during}`);
		return { code, out: all, stdout: out };
	} finally {
		if (timer) clearTimeout(timer);
		child = null;
	}
}

async function must(
	argv: string[],
	cwd: string,
	logFile?: string,
): Promise<string> {
	const r = await sh(argv, cwd, logFile);
	if (r.code !== 0)
		throw new Error(
			`${argv.slice(0, 3).join(" ")} exited ${r.code}: ${r.out.slice(-400)}`,
		);
	return r.stdout;
}

function repoDir(): string {
	const here = dirname(fileURLToPath(import.meta.url));
	const r = Bun.spawnSync(
		["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
		{ cwd: here },
	);
	if (r.exitCode !== 0) throw new Error(`git rev-parse failed in ${here}`);
	return dirname(r.stdout.toString().trim());
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const mode = args[0];
	const value = (flag: string) =>
		args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
	const mailTo = value("--mail-to");
	const mailAccount = value("--mail-account");
	if (
		args.includes("--help") ||
		(mode !== "send" && mode !== "preview") ||
		(mode === "send" && (!mailTo || !mailAccount))
	) {
		console.error(USAGE);
		process.exit(args.includes("--help") ? 0 : 1);
	}
	const preview = mode === "preview";
	const budgetMin = Number(value("--budget-min") ?? 285);
	if (!Number.isFinite(budgetMin) || budgetMin <= 0) {
		console.error(USAGE);
		process.exit(1);
	}
	const fullLogArg = value("--full-log");
	const fakeSlowMs = Number(value("--fake-slow-ms") ?? 0);
	const fakes = args
		.flatMap((a, i) => (a === "--fake-red" ? [args[i + 1]] : []))
		.map((s) => {
			const [probe, sha] = s.split("@");
			return { probe, sha };
		});
	const SEELITE = repoDir();
	const WORKTREE = join(SEELITE, ".worktrees/daily-probes");
	const STATE_DIR =
		process.env.SEELITE_DAILY_PROBES_STATE ??
		join(HOME, ".local/state/seelite-daily-probes");
	const STATE = join(STATE_DIR, "state.json");
	const SOMA = process.env.SOMA_BIN ?? join(HOME, ".local/bin/soma");
	const EMAIL = process.env.EMAIL_BIN ?? join(HOME, ".local/bin/email");
	const started = Date.now();
	const { deadline, probeDeadline } = budgetDeadlines(started, budgetMin);
	probeDeadlineAt = probeDeadline;
	const date = new Date(started).toISOString().slice(0, 10);
	const dir = join(STATE_DIR, "runs", `${date}-${started}`);
	mkdirSync(dir, { recursive: true });
	const logs = {
		full: join(dir, "full.log"),
		rerun: join(dir, "rerun.log"),
		narrowing: join(dir, "narrowing.log"),
		setup: join(dir, "setup.log"),
	};
	for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
		process.on(sig, () => stop(`the runner got ${sig}`));
	let installedLock: string | null = null;
	let reruns = 0;

	const checkout = async (sha: string): Promise<void> => {
		if (!existsSync(WORKTREE))
			await must(
				["git", "worktree", "add", "--detach", WORKTREE, sha],
				SEELITE,
				logs.setup,
			);
		await must(
			["git", "checkout", "--detach", "--force", sha],
			WORKTREE,
			logs.setup,
		);
		await must(["git", "clean", "-fd"], WORKTREE, logs.setup);
		const lfs = await sh(
			[
				"git",
				"grep",
				"-q",
				"-F",
				"filter=lfs",
				"HEAD",
				"--",
				":(glob)**/.gitattributes",
			],
			WORKTREE,
		);
		if (lfs.code === 0)
			await must(["git", "lfs", "pull", "origin"], WORKTREE, logs.setup);
		const lock = readFileSync(join(WORKTREE, "package-lock.json"), "utf8");
		if (lock !== installedLock || !existsSync(join(WORKTREE, "node_modules"))) {
			await must(
				["npm", "ci", "--no-audit", "--no-fund"],
				WORKTREE,
				logs.setup,
			);
			installedLock = lock;
		}
	};
	const readState = (): { lastGreen?: string } =>
		existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};

	const isAncestor = async (a: string, b: string) =>
		(await sh(["git", "merge-base", "--is-ancestor", a, b], SEELITE)).code ===
		0;

	const window = async (head: string): Promise<Commit[]> => {
		const lastGreen = readState().lastGreen;
		const known =
			lastGreen !== undefined && (await isAncestor(lastGreen, head));
		const range = known
			? [`${lastGreen}..${head}`]
			: ["--since=26 hours ago", head];
		const out = await must(
			["git", "log", "--first-parent", "--reverse", "--format=%H %s", ...range],
			SEELITE,
		);
		const merges = out
			.trim()
			.split("\n")
			.filter(Boolean)
			.map((l) => ({ sha: l.slice(0, 40), subject: l.slice(41) }));
		if (merges.length === 0) return [{ sha: head, subject: "" }];
		const parent = (
			await must(["git", "rev-parse", `${merges[0].sha}^`], SEELITE)
		).trim();
		return [{ sha: parent, subject: "(window base)" }, ...merges];
	};

	const rerun: RunBatch = async (sha, probes) => {
		const log = reruns++ === 0 ? logs.rerun : logs.narrowing;
		if (fakes.length) {
			if (fakeSlowMs) await sh(["sleep", String(fakeSlowMs / 1000)], SEELITE);
			const red: string[] = [];
			for (const p of probes) {
				const f = fakes.find((x) => x.probe === p);
				if (f && (await isAncestor(f.sha, sha))) red.push(p);
			}
			writeFileSync(
				log,
				`[fake] ${sha} ${probes.join(",")}: red ${red.join(",") || "none"}\n`,
				{ flag: "a" },
			);
			return red;
		}
		await checkout(sha);
		writeFileSync(log, `\n=== ${probes.join(", ")} at ${sha}\n`, { flag: "a" });
		const r = await sh(["npm", "run", "probe"], WORKTREE, log, {
			PROBE_CONCURRENCY: "2",
			PROBE_SELECTION: "1",
			PROBE_FILES: probes.join(","),
		});
		if (r.code === LOCK_EXIT)
			throw new NotFinished(
				`the probe lock wait ran out at ${sha.slice(0, 8)}`,
			);
		if (r.code === 0) return [];
		const red = failedProbes(r.out).filter((p) => probes.includes(p));
		if (red.length === 0)
			throw new Error(
				`the re-run at ${sha.slice(0, 8)} exited ${r.code} without a FAILED line; see ${log}`,
			);
		return red;
	};

	const openNodes = async (): Promise<{ url: string; body: string }[]> =>
		JSON.parse(
			await must(
				[
					"gh",
					"issue",
					"list",
					"-R",
					REPO,
					"--label",
					LABEL,
					"--state",
					"open",
					"--limit",
					"200",
					"--json",
					"url,body",
				],
				SEELITE,
			),
		);

	const { line, exitCode } = await daily({
		now: () => Date.now(),
		deadline,
		probeDeadline,
		openNodes,
		head: async () => {
			await must(["git", "fetch", "-q", "origin", "main"], SEELITE, logs.setup);
			return (await must(["git", "rev-parse", "origin/main"], SEELITE)).trim();
		},
		suite: async (head) => {
			if (fullLogArg) {
				const log = readFileSync(fullLogArg, "utf8");
				writeFileSync(logs.full, log);
				return { code: failedProbes(log).length ? 1 : 0, log };
			}
			await checkout(head);
			const r = await sh(["npm", "run", "probe"], WORKTREE, logs.full);
			return { code: r.code, log: r.out };
		},
		rerun,
		window,
		file: async (g) => {
			const bodyFile = join(dir, `node-${g.sha.slice(0, 8)}.md`);
			writeFileSync(bodyFile, nodeBody(g, logs, date));
			const argv = addArgv(SOMA, g, bodyFile, date);
			const fileLog = join(dir, "file.log");
			const soma = (a: string[]) =>
				sh(a, SEELITE, fileLog, {}, Number.POSITIVE_INFINITY);
			if (preview) {
				const r = await soma([...argv, "--dry-run"]);
				return `(dry run, exit ${r.code})`;
			}
			const r = await soma(argv);
			if (r.code === 0) return addedNode(r.out) ?? `(filed; see ${fileLog})`;
			const check = await soma([...argv, "--dry-run"]);
			const url = addedNode(check.out);
			if (!/"found":\s*true/.test(check.out) || url === undefined)
				throw new Error(
					`soma graph add exited ${r.code}: ${r.out.slice(-300)}`,
				);
			return url;
		},
		mail: async (text, detail) => {
			const body = join(dir, "mail.md");
			writeFileSync(
				body,
				[
					text,
					"",
					...(detail ? [detail, ""] : []),
					`Logs: ${dir}`,
					"",
					"Sent by the seelite-daily-probes job (scripts/daily-probes/run.ts).",
				].join("\n"),
			);
			if (preview) return;
			const mail = Bun.spawn(
				[
					EMAIL,
					"send",
					"--account",
					mailAccount as string,
					"--to",
					mailTo as string,
					"--subject",
					text.slice(0, 150),
					"--file",
					body,
				],
				{ stdout: "inherit", stderr: "inherit" },
			);
			if ((await mail.exited) !== 0)
				throw new Error("the email command failed");
		},
		saveGreen: (head) => {
			if (preview) return;
			writeFileSync(
				STATE,
				JSON.stringify(
					{
						...readState(),
						lastGreen: head,
						lastGreenAt: new Date().toISOString(),
					},
					null,
					2,
				),
			);
		},
	});
	const result = `${line} (logs ${dir})`;
	if (process.env.RANGER_JOB_RESULT_FILE)
		writeFileSync(process.env.RANGER_JOB_RESULT_FILE, result);
	console.log(`RESULT: ${result}`);
	process.exit(exitCode);
}
