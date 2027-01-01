import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, join, posix, relative, resolve } from "node:path";
import { type SpawnSyncOptions, spawn, spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";
import ts from "typescript";

export interface LineRange {
	start: number;
	end: number;
}
export interface Mutant {
	status: string;
	mutatorName: string;
	replacement?: string;
	location: { start: { line: number } };
}
export interface MutationReport {
	files: Record<string, { mutants: Mutant[] }>;
}
interface Module {
	imports: string[];
	browser: boolean;
}
type ModuleIndex = Map<string, Module>;

const SOURCE = /^src\/.*\.ts$/;
const TEST = /\.test\.ts$/;
const SHADER = /(?:shaders?|\.glsl)(?:[./-]|$)/i;
const BROWSER =
	/^(?:window|document|navigator|localStorage|sessionStorage|indexedDB|fetch|requestAnimationFrame|cancelAnimationFrame|Image|Worker|Audio|AudioContext|OfflineAudioContext|AudioWorkletProcessor|HTMLElement|Element|HTML\w*Element|Canvas\w*|OffscreenCanvas|WebGL\w*|GPU\w*|BaseAudioContext|Audio\w*Node)$/;
const MAX_TEST_FILES = 8;
const QUICK_TEST_MS = 5_000;
const UNIT_TIMINGS = "tests/timings.json";
const OUT_DIR = "reports/mutation/changed";
const MAX_JOBS = 4;
const MIN_SPLIT_LINES = 20;
const FILE_SETUP_LINES = 20;

function onlyLostComment(removed: string, kept: string): boolean {
	const code = kept.trimEnd();
	return (
		code.trim() !== "" &&
		removed.startsWith(code) &&
		/^(?:\/\/.*|\/\*(?:(?!\*\/).)*\*\/)$/.test(
			removed.slice(code.length).trim(),
		) &&
		['"', "'", "`"].every((q) => code.split(q).length % 2 === 1)
	);
}

/** Added head ranges in a zero-context diff; deletions and comment-only removals have no mutants. */
export function changedRanges(diff: string): Map<string, LineRange[]> {
	const result = new Map<string, LineRange[]>();
	let file: string | undefined;
	let hunk:
		| {
				file: string;
				start: number;
				count: number;
				removed: string[];
				added: string[];
		  }
		| undefined;
	const flush = () => {
		if (!hunk) return;
		const ranges = result.get(hunk.file) ?? [];
		let unpaired = 0;
		for (let i = 0; i < hunk.count; i++) {
			const added = hunk.added[i];
			const match =
				added === undefined
					? -1
					: hunk.removed.findIndex(
							(line, k) => k >= unpaired && onlyLostComment(line, added),
						);
			if (match >= 0) {
				unpaired = match + 1;
				continue;
			}
			const line = hunk.start + i;
			const last = ranges.at(-1);
			if (last?.end === line - 1) last.end = line;
			else ranges.push({ start: line, end: line });
		}
		if (ranges.length) result.set(hunk.file, ranges);
		hunk = undefined;
	};
	for (const line of diff.split("\n")) {
		if (line.startsWith("+++ ")) {
			flush();
			file = line.startsWith("+++ b/") ? line.slice(6) : undefined;
			continue;
		}
		const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
		if (header) {
			flush();
			if (file)
				hunk = {
					file,
					start: Number(header[1]),
					count: header[2] === undefined ? 1 : Number(header[2]),
					removed: [],
					added: [],
				};
		} else if (hunk && line.startsWith("-")) hunk.removed.push(line.slice(1));
		else if (hunk && line.startsWith("+")) hunk.added.push(line.slice(1));
	}
	flush();
	return result;
}

function resolveImport(
	file: string,
	spec: string,
	has: (path: string) => boolean,
): string {
	if (!spec.startsWith(".")) return spec;
	const stem = posix.normalize(posix.join(posix.dirname(file), spec));
	return (
		[stem, `${stem}.ts`, `${stem}/index.ts`, stem.replace(/\.js$/, ".ts")].find(
			has,
		) ?? stem
	);
}

const allTypeOnly = (elements: readonly { isTypeOnly: boolean }[]) =>
	elements.length > 0 && elements.every((element) => element.isTypeOnly);

/** Runtime import edges only: declarations, re-exports, literal dynamic imports and require. */
export function moduleIndex(files: Map<string, string>): ModuleIndex {
	const result: ModuleIndex = new Map();
	for (const [file, text] of files) {
		const imports = new Set<string>();
		let browser = SHADER.test(file);
		const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
		if (
			(ast as ts.SourceFile & { parseDiagnostics: readonly unknown[] })
				.parseDiagnostics.length
		)
			browser = true;
		const add = (spec: ts.Expression | undefined) => {
			if (spec && ts.isStringLiteralLike(spec))
				imports.add(resolveImport(file, spec.text, (p) => files.has(p)));
			else browser = true;
		};
		const visit = (node: ts.Node) => {
			if (ts.isImportDeclaration(node)) {
				const clause = node.importClause;
				const bindings = clause?.namedBindings;
				if (
					clause?.isTypeOnly ||
					(!clause?.name &&
						bindings &&
						ts.isNamedImports(bindings) &&
						allTypeOnly(bindings.elements))
				)
					return;
				add(node.moduleSpecifier);
				return;
			}
			if (ts.isExportDeclaration(node)) {
				if (node.isTypeOnly) return;
				if (
					node.exportClause &&
					ts.isNamedExports(node.exportClause) &&
					allTypeOnly(node.exportClause.elements)
				)
					return;
				if (node.moduleSpecifier) add(node.moduleSpecifier);
				return;
			}
			if (
				ts.isCallExpression(node) &&
				(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
					(ts.isIdentifier(node.expression) &&
						node.expression.text === "require"))
			)
				add(node.arguments[0]);
			if (ts.isIdentifier(node) && BROWSER.test(node.text)) browser = true;
			ts.forEachChild(node, visit);
		};
		visit(ast);
		result.set(file, { imports: [...imports], browser });
	}
	return result;
}

/** Reaching tests within three edges: the hand-listed supplements, and at most eight others. Same-stem files come first, then the change's own tests, then the nearest importers when no file shares the stem. */
export function testsFor(
	source: string,
	index: ModuleIndex,
	{
		maxDepth = 3,
		changedTests = new Set(),
	}: { maxDepth?: number; changedTests?: ReadonlySet<string> } = {},
): string[] {
	const seen = new Set([source]);
	let frontier = [source];
	const found: { file: string; depth: number }[] = [];
	for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
		const next: string[] = [];
		for (const [file, module] of index) {
			if (seen.has(file) || !module.imports.some((p) => frontier.includes(p)))
				continue;
			seen.add(file);
			if (TEST.test(file)) found.push({ file, depth });
			else next.push(file);
		}
		frontier = next;
	}
	const stem = basename(source, ".ts");
	const colocated = found.filter(({ file }) => {
		const name = basename(file);
		return name.startsWith(`${stem}.`) || name.startsWith(`${stem}-`);
	});
	const nearest = found.filter(({ depth }) => depth === found[0]?.depth);
	const supplements: Record<string, string[]> = {
		"src/hold.ts": ["tests/missing-shipment-pickup.test.ts"],
		"src/incident-aid.ts": [
			"tests/incident-causes.test.ts",
			"tests/incident-radio.test.ts",
		],
		"src/incident-adrift.ts": [
			"tests/loss-en-route.test.ts",
			"tests/loss-on-approach-saves.test.ts",
		],
		"src/incident-resume.ts": [
			"tests/loss-en-route.test.ts",
			"tests/loss-on-approach-saves.test.ts",
		],
		"src/station-route.ts": ["tests/loss-en-route.test.ts"],
		"src/missing-shipment-clues.ts": [
			"tests/loss-en-route.test.ts",
			"tests/loss-on-approach-saves.test.ts",
		],
		"src/missing-shipment-handoff.ts": ["tests/rescue-berth.test.ts"],
		"src/missing-shipment-hold.ts": ["tests/rescue-berth.test.ts"],
		"src/missing-shipment-state.ts": [
			"tests/missing-shipment-overdue.test.ts",
			"tests/rescue-berth.test.ts",
			"tests/incident-causes.test.ts",
			"tests/missing-shipment-cadence.test.ts",
			"tests/loss-en-route.test.ts",
			"tests/loss-on-approach-saves.test.ts",
		],
		"src/missing-shipment.ts": [
			"tests/incident-causes.test.ts",
			"tests/missing-shipment-overdue.test.ts",
			"tests/loss-en-route.test.ts",
			"tests/loss-on-approach-saves.test.ts",
		],
		"src/missing-shipment-wreck.ts": [
			"tests/incident-causes.test.ts",
			"tests/loss-en-route.test.ts",
			"tests/loss-on-approach-saves.test.ts",
		],
		"src/traffic-engagement.ts": ["tests/incident-causes.test.ts"],
		"src/world-state.ts": [
			"tests/incident-handover.test.ts",
			"tests/missing-shipment-overdue.test.ts",
			"tests/incident-causes.test.ts",
			"tests/missing-shipment-cadence.test.ts",
			"tests/missing-shipment-loss.test.ts",
			"tests/missing-shipment-market.test.ts",
		],
		"src/station-commerce.ts": [
			"tests/rescue-berth.test.ts",
			"tests/yard-custody.test.ts",
		],
		"src/outfitting-view.ts": ["tests/rescue-berth.test.ts"],
		"src/outfitting.ts": ["tests/rescue-berth.test.ts"],
		"src/module-catalog.ts": ["tests/rescue-berth.test.ts"],
		"src/module-stock.ts": ["tests/rescue-berth.test.ts"],
		"src/save-envelope.ts": [
			"tests/rescue-berth.test.ts",
			"tests/yard-custody.test.ts",
		],
		"src/holdings.ts": [
			"tests/missing-shipment-overdue.test.ts",
			"tests/incident-causes.test.ts",
			"tests/rescue-berth.test.ts",
			"tests/missing-shipment-handoff.test.ts",
			"tests/missing-shipment-pickup.test.ts",
		],
		"src/requests.ts": ["tests/missing-shipment-pickup.test.ts"],
	};
	const shortestFirst = (tests: typeof found) =>
		tests
			.map(({ file }) => file)
			.sort((a, b) => a.length - b.length || a.localeCompare(b));
	const listed = shortestFirst(
		found.filter(({ file }) => supplements[source]?.includes(file)),
	);
	const chosen = new Set([
		...shortestFirst(colocated),
		...shortestFirst(found.filter(({ file }) => changedTests.has(file))),
		...(colocated.length ? [] : shortestFirst(nearest)),
	]);
	const others = [...chosen].filter((file) => !listed.includes(file));
	return [...listed, ...others.slice(0, MAX_TEST_FILES)];
}

/** The changed test files quick enough to run once per mutant, by the recorded unit timings; one with no timing yet counts as quick. */
export function quickTests(
	files: readonly string[],
	timings: Readonly<Record<string, number>>,
): Set<string> {
	return new Set(
		files.filter(
			(file) => TEST.test(file) && (timings[file] ?? 0) <= QUICK_TEST_MS,
		),
	);
}

/** The same tests, by recorded unit time: the quicker a test, the sooner it can end a mutant's run. One with no timing yet comes first. */
export const quickestFirst = (
	tests: readonly string[],
	timings: Readonly<Record<string, number>>,
): string[] => [...tests].sort((a, b) => (timings[a] ?? 0) - (timings[b] ?? 0));

/** Include tested src TypeScript with a headless runtime closure. Exclude shaders, DOM/canvas/audio/browser API references, external runtime packages (including Three), unresolved imports and their importers, even when geometry tests reach them. Type-only package imports are harmless. */
export function mutableReason(file: string, index: ModuleIndex): string | null {
	if (!SOURCE.test(file) || /(?:\.d|\.test)\.ts$/.test(file))
		return "outside headless src TypeScript";
	const seen = new Set<string>();
	const visit = (path: string): boolean => {
		if (seen.has(path)) return true;
		seen.add(path);
		const module = index.get(path);
		return !!module && !module.browser && module.imports.every(visit);
	};
	if (!visit(file))
		return "rendering, shader, browser API or unresolved runtime dependency";
	return testsFor(file, index).length
		? null
		: "no reaching Bun test within three import edges";
}

/** A location-bearing line for every surviving mutant; timeouts and runner failures are separate outcomes. */
export function survivors(report: MutationReport): string[] {
	return Object.entries(report.files).flatMap(([file, { mutants }]) =>
		mutants
			.filter((m) => m.status === "Survived")
			.map(
				(m) =>
					`${file}:${m.location.start.line} ${m.mutatorName}${m.replacement ? ` -> ${m.replacement}` : ""}`,
			),
	);
}

const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export function mutationConcurrency(value: string | undefined): number {
	const count = Number(value ?? 1);
	if (!Number.isSafeInteger(count) || count < 1)
		throw new Error("MUTATION_CONCURRENCY must be a positive safe integer");
	return count;
}

/** MUTATION_SHARD as "index/total", 1-based; unset means this run mutates every file. */
export function mutationShard(
	value: string | undefined,
): { index: number; total: number } | undefined {
	if (value === undefined) return undefined;
	const match = /^(\d+)\/(\d+)$/.exec(value);
	const index = Number(match?.[1]);
	const total = Number(match?.[2]);
	if (!match || total < 1 || index < 1 || index > total)
		throw new Error(
			'MUTATION_SHARD must be "index/total" with 1 <= index <= total',
		);
	return { index, total };
}

const lineCount = (ranges: readonly LineRange[]) =>
	ranges.reduce((n, r) => n + r.end - r.start + 1, 0);

/** The changed ranges a shard owns, so every range lands in exactly one shard. A file with more than its share of lines is cut between ranges, never inside one, because Stryker drops a mutant that does not fit inside a single range. */
export function shardRanges(
	files: ReadonlyMap<string, LineRange[]>,
	shard: { index: number; total: number } | undefined,
): Map<string, LineRange[]> {
	if (!shard) return new Map(files);
	const total = [...files.values()].reduce((n, r) => n + lineCount(r), 0);
	const share = Math.max(Math.ceil(total / shard.total), MIN_SPLIT_LINES);
	const pieces: { file: string; ranges: LineRange[] }[] = [];
	for (const [file, ranges] of files) {
		let piece: LineRange[] = [];
		for (const range of ranges) {
			if (piece.length && lineCount([...piece, range]) > share) {
				pieces.push({ file, ranges: piece });
				piece = [];
			}
			piece.push(range);
		}
		if (piece.length) pieces.push({ file, ranges: piece });
	}
	pieces.sort(
		(a, b) =>
			lineCount(b.ranges) - lineCount(a.ranges) ||
			a.file.localeCompare(b.file) ||
			a.ranges[0].start - b.ranges[0].start,
	);
	const loads = new Array<number>(shard.total).fill(0);
	const dealt = loads.map(() => new Map<string, LineRange[]>());
	for (const { file, ranges } of pieces) {
		const costs = loads.map(
			(load, i) => load + (dealt[i].has(file) ? 0 : FILE_SETUP_LINES),
		);
		const cheapest = costs.indexOf(Math.min(...costs));
		loads[cheapest] = costs[cheapest] + lineCount(ranges);
		dealt[cheapest].set(file, [
			...(dealt[cheapest].get(file) ?? []),
			...ranges,
		]);
	}
	const owned = dealt[shard.index - 1];
	return new Map(
		[...files.keys()].flatMap((file) => {
			const ranges = owned.get(file);
			return ranges
				? [[file, ranges.sort((a, b) => a.start - b.start)] as const]
				: [];
		}),
	);
}

/** MUTATION_JOBS, the number of local shard processes; unset means as many as fit the cores at this concurrency. */
export function mutationJobs(
	value: string | undefined,
	concurrency: number,
	cores: number,
): number {
	if (value === undefined)
		return Math.max(1, Math.min(MAX_JOBS, Math.floor(cores / concurrency)));
	const jobs = Number(value);
	if (!Number.isSafeInteger(jobs) || jobs < 1)
		throw new Error("MUTATION_JOBS must be a positive safe integer");
	return jobs;
}

/** Where a run writes its reports and sandboxes. Both are deleted first, so a local shard's are built from its validated index and never from a path in the environment. */
export function runDirs(
	localShard: boolean,
	shard: { index: number } | undefined,
): { outDir: string; tempDirName: string } {
	const name = localShard && shard ? `shard-${shard.index}` : "";
	return {
		outDir: join(OUT_DIR, name),
		tempDirName: join(".stryker-tmp", name),
	};
}

/** A shard's summary, or undefined when it left none that parses, which mergeShards reports as a runner failure. */
export function readShardSummary(path: string): ShardResult["summary"] {
	if (!existsSync(path)) return undefined;
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		console.error(`${path}: ${(error as Error).message}`);
		return undefined;
	}
}

interface ShardResult {
	index: number;
	status: number | null;
	summary?: { checked: MutationRecord[]; failures: string[] };
}

/** The local shards as one run. A shard that ended without a summary, or red with no failure named, is a runner failure of its own. */
export function mergeShards(results: readonly ShardResult[]) {
	const checked = results.flatMap((r) => r.summary?.checked ?? []);
	const failures = results.flatMap(({ index, status, summary }) => {
		const named = summary?.failures ?? [];
		return !summary || (status !== 0 && !named.length)
			? [...named, `shard ${index}: runner failed (exit ${status})`]
			: named;
	});
	let code = failures.length ? 1 : 0;
	if (results.some((r) => r.status === 2)) code = 2;
	return { checked, failures, code };
}

/** MUTATION_BUDGET_MINUTES in milliseconds; unset means the run has no budget of its own. */
export function mutationBudget(value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const minutes = Number(value);
	if (!Number.isSafeInteger(minutes) || minutes < 1)
		throw new Error(
			"MUTATION_BUDGET_MINUTES must be a positive whole number of minutes",
		);
	return minutes * 60_000;
}

/** Runs a command in its own process group and kills the whole group once the deadline (epoch ms) passes. */
export function runWithin(
	command: string,
	args: string[],
	deadline: number,
	stdio: "inherit" | "ignore" = "inherit",
): { status: number | null; timedOut: boolean; error?: string } {
	const options: SpawnSyncOptions & { detached: boolean } = {
		stdio,
		detached: true,
		timeout: Number.isFinite(deadline)
			? Math.max(1, Math.ceil(deadline - Date.now()))
			: undefined,
	};
	const run = spawnSync(command, args, options);
	const timedOut =
		(run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
	if (timedOut && run.pid)
		try {
			process.kill(-run.pid, "SIGKILL");
		} catch {}
	return {
		status: run.status,
		timedOut,
		...(run.error && !timedOut
			? {
					error: [(run.error as NodeJS.ErrnoException).code, run.error.message]
						.filter(Boolean)
						.join(": "),
				}
			: {}),
	};
}

/** Mutates files in order inside the budget; a file cut short or never started fails by name, so partial coverage cannot pass. */
export function mutateWithin<
	R extends { failures: string[]; timedOut?: boolean },
>(
	files: string[],
	budgetMs: number | undefined,
	now: () => number,
	mutateOne: (file: string, remainingMs: number) => R,
): (R | { failures: string[] })[] {
	const deadline = now() + (budgetMs ?? Number.POSITIVE_INFINITY);
	const results: (R | { failures: string[] })[] = [];
	for (const file of files) {
		const remainingMs = deadline - now();
		if (remainingMs <= 0) {
			results.push({
				failures: [
					`${file}: not covered, the mutation budget ran out before this file`,
				],
			});
			continue;
		}
		const result = mutateOne(file, remainingMs);
		if (result.timedOut)
			result.failures.push(
				`${file}: not covered, the mutation budget ran out during this file`,
			);
		results.push(result);
	}
	return results;
}

/** Stryker's 1.5 timeout factor scaled by how much slower the tests ran with every worker busy than alone; never below 1.5. Stryker times its dry run alone, so an unscaled timeout turns a slow survivor under load into a detected Timeout. */
export function contendedTimeoutFactor(
	soloMs: number,
	contendedMs: number,
	base = 1.5,
): number {
	const slowdown = contendedMs / soloMs;
	return soloMs > 0 && Number.isFinite(slowdown)
		? base * Math.max(1, slowdown)
		: base;
}

/** Wall time of the command run alone, then of `copies` copies started together, each bounded by the deadline (epoch ms). */
export function measureContention(
	command: string,
	copies: number,
	deadline: number,
): { soloMs: number; contendedMs: number } {
	const timed = (script: string) => {
		const started = performance.now();
		runWithin("sh", ["-c", script], deadline, "ignore");
		return performance.now() - started;
	};
	const soloMs = timed(command);
	if (copies <= 1) return { soloMs, contendedMs: soloMs };
	const together = `${Array.from({ length: copies }, () => `(${command}) &`).join(" ")} wait`;
	return { soloMs, contendedMs: timed(together) };
}

const CODE = /\.(?:[cm]?[jt]s|tsx)$/;

/** Every spike file or directory the tests reach in their relative-import closure, by import or by a string literal naming a `spikes/` path (a `new URL`, a fixture read), so the sandbox keeps those and leaves out the rest of spikes/. A literal naming spikes/ itself is dropped: the whole tree is never copied. */
export function spikePaths(
	tests: string[],
	{
		read,
		isFile,
		isDir,
	}: {
		read: (path: string) => string | undefined;
		isFile: (path: string) => boolean;
		isDir: (path: string) => boolean;
	},
): string[] {
	const seen = new Set<string>();
	const found = new Set<string>();
	const queue = [...tests];
	while (queue.length) {
		const file = queue.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		const text = CODE.test(file) ? read(file) : undefined;
		if (text === undefined) continue;
		const literals: string[] = [];
		const visit = (node: ts.Node) => {
			if (ts.isStringLiteralLike(node)) literals.push(node.text);
			ts.forEachChild(node, visit);
		};
		visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
		for (const literal of literals) {
			const rooted = /^\/?spikes\//.test(literal);
			if (!literal.startsWith(".") && !rooted) continue;
			const path = posix
				.normalize(
					rooted
						? literal.replace(/^\//, "")
						: resolveImport(file, literal, isFile),
				)
				.replace(/\/+$/, "");
			const spike = /^spikes\/./.test(path);
			if (isFile(path)) {
				queue.push(path);
				if (spike) found.add(path);
			} else if (spike && isDir(path)) found.add(path);
		}
	}
	const paths = [...found].sort();
	return paths.filter(
		(path, i) => !paths.slice(0, i).some((kept) => path.startsWith(`${kept}/`)),
	);
}

/** Stryker ignore rules that leave out spikes/ except the given paths; each ancestor is re-included and its other children ignored again, since a negation cannot reach inside an ignored directory. */
export function spikeIgnorePatterns(paths: string[]): string[] {
	const patterns = ["spikes/*"];
	for (const path of paths) {
		const parts = path.split("/");
		for (let i = 2; i <= parts.length; i++) {
			const prefix = parts.slice(0, i).join("/");
			for (const pattern of i < parts.length
				? [`!${prefix}`, `${prefix}/*`]
				: [`!${prefix}`])
				if (!patterns.includes(pattern)) patterns.push(pattern);
		}
	}
	return patterns;
}

/** Stryker command runner has no Bun coverage integration: selected tests run once per mutant, the first file alone and then the others together, stopping at the first failure. */
export function strykerConfig(
	file: string,
	ranges: LineRange[],
	tests: string[],
	reportStem: string,
	{
		concurrency = 1,
		spikes = [],
		tempDirName = ".stryker-tmp",
	}: { concurrency?: number; spikes?: string[]; tempDirName?: string } = {},
) {
	return {
		testRunner: "command",
		commandRunner: {
			command: [tests.slice(0, 1), tests.slice(1)]
				.filter((files) => files.length > 0)
				.map(
					(files) =>
						`bun test --bail --timeout=60000 ${files.map(shellQuote).join(" ")}`,
				)
				.join(" && "),
		},
		coverageAnalysis: "off",
		mutate: ranges.map(({ start, end }) => `${file}:${start}-${end}`),
		reporters: ["clear-text", "json", "html"],
		jsonReporter: { fileName: `${reportStem}.json` },
		htmlReporter: { fileName: `${reportStem}.html` },
		concurrency,
		thresholds: { high: 100, low: 100, break: null },
		timeoutMS: 10000,
		timeoutFactor: 1.5,
		ignorePatterns: [
			"reports",
			".git",
			".stryker-tmp",
			".worktrees",
			"public/music-samples",
			"public/voice-model",
			...spikeIgnorePatterns(spikes),
			"dist",
		],
		tempDirName,
		cleanTempDir: "always",
	};
}

/** The working tree as spikePaths reads it. */
export const diskTree = {
	read: (path: string) => {
		try {
			return readFileSync(path, "utf8");
		} catch {
			return undefined;
		}
	},
	isFile: (path: string) =>
		statSync(path, { throwIfNoEntry: false })?.isFile() ?? false,
	isDir: (path: string) =>
		statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false,
};

function git(args: string[]): string {
	const run = spawnSync("git", args, { encoding: "utf8" });
	if (run.status !== 0)
		throw new Error(`git ${args[0]} failed: ${run.stderr || run.error}`);
	return run.stdout;
}

interface MutationRecord {
	file: string;
	ranges: LineRange[];
	tests: string[];
	mutants: number;
	survivors: string[];
	statuses: Record<string, number>;
	wallSeconds: number;
	contention: { soloMs: number; contendedMs: number; timeoutFactor: number };
	html: string;
}

function mutateFile(
	file: string,
	ranges: LineRange[],
	index: ModuleIndex,
	{
		outDir,
		concurrency,
		remainingMs,
		changedTests,
		tempDirName,
		timings,
	}: {
		tempDirName: string;
		outDir: string;
		concurrency: number;
		remainingMs: number;
		changedTests: ReadonlySet<string>;
		timings: Readonly<Record<string, number>>;
	},
): { record?: MutationRecord; failures: string[]; timedOut?: boolean } {
	const failures: string[] = [];
	const tests = quickestFirst(testsFor(file, index, { changedTests }), timings);
	const reportStem = join(outDir, file.replace(/[^a-zA-Z0-9_-]/g, "_"));
	const configPath = `${reportStem}.config.json`;
	const fileStarted = performance.now();
	const spikes = spikePaths(tests, diskTree);
	const config = strykerConfig(file, ranges, tests, reportStem, {
		concurrency,
		spikes,
		tempDirName,
	});
	const contention = measureContention(
		config.commandRunner.command,
		concurrency,
		Date.now() + remainingMs,
	);
	const timeoutFactor = contendedTimeoutFactor(
		contention.soloMs,
		contention.contendedMs,
		config.timeoutFactor,
	);
	writeFileSync(
		configPath,
		JSON.stringify({ ...config, timeoutFactor }, null, 2),
	);
	if (spikes.length)
		console.log(`Sandbox keeps ${spikes.join(", ")} for ${file}'s tests`);
	console.log(
		`Mutate ${file}:${ranges.map((r) => `${r.start}-${r.end}`).join(",")} against ${tests.join(", ")}; tests take ${(contention.soloMs / 1000).toFixed(1)} s alone and ${(contention.contendedMs / 1000).toFixed(1)} s with ${concurrency} at once, so timeoutFactor ${timeoutFactor.toFixed(2)}`,
	);
	const run = runWithin(
		"node",
		[
			resolve("node_modules/@stryker-mutator/core/bin/stryker.js"),
			"run",
			configPath,
		],
		Date.now() + remainingMs,
	);
	if (run.timedOut) return { failures, timedOut: true };
	if (run.status !== 0 || !existsSync(`${reportStem}.json`)) {
		failures.push(
			`${file}: Stryker failed (exit ${run.status}, ${run.error ?? "see dry-run output"})`,
		);
		return { failures };
	}
	const report = JSON.parse(
		readFileSync(`${reportStem}.json`, "utf8"),
	) as MutationReport;
	const left = survivors(report);
	const mutants = Object.values(report.files).flatMap((f) => f.mutants);
	const errors = mutants.filter((m) =>
		["RuntimeError", "Pending"].includes(m.status),
	);
	if (errors.length)
		failures.push(`${file}: ${errors.length} incomplete/error mutants`);
	failures.push(...left);
	return {
		failures,
		record: {
			file,
			ranges,
			tests,
			mutants: mutants.length,
			survivors: left,
			statuses: mutants.reduce<Record<string, number>>((counts, m) => {
				counts[m.status] = (counts[m.status] ?? 0) + 1;
				return counts;
			}, {}),
			wallSeconds: (performance.now() - fileStarted) / 1000,
			contention: { ...contention, timeoutFactor },
			html: `${reportStem}.html`,
		},
	};
}

function writeReports(
	outDir: string,
	summary: {
		checked: MutationRecord[];
		failures: string[];
		wallSeconds: number;
		[key: string]: unknown;
	},
): void {
	const { checked, failures, wallSeconds } = summary;
	writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
	writeFileSync(
		join(outDir, "index.html"),
		`<!doctype html><meta charset="utf-8"><title>Changed-line mutation reports</title><h1>Changed-line mutation reports</h1><p>${checked.length} file run(s) checked; ${failures.length} survivor/error outcome(s).</p><ul>${checked.map((r) => `<li><a href="${relative(outDir, r.html)}">${r.file}</a>: ${r.mutants} mutants, ${r.survivors.length} survivors</li>`).join("")}</ul><p>See summary.json for skipped files, revisions and timings.</p>`,
	);
	const timeouts = checked.reduce((n, r) => n + (r.statuses.Timeout ?? 0), 0);
	console.log(
		`mutation-changed: ${new Set(checked.map((r) => r.file)).size} file(s), ${checked.reduce((n, r) => n + r.mutants, 0)} mutants, ${checked.reduce((n, r) => n + r.survivors.length, 0)} survivors, ${timeouts} timeouts; ${wallSeconds.toFixed(2)} s. Reports: ${outDir}/index.html`,
	);
	if (failures.length)
		console.error(
			failures.join("\n") +
				"\nAdd assertions, or annotate a verified equivalent with // Stryker disable next-line <Mutator>: <why>.",
		);
}

function runShard(
	index: number,
	total: number,
	env: Record<string, string>,
): Promise<ShardResult> {
	const { outDir } = runDirs(true, { index });
	const child = spawn(process.execPath, [import.meta.path], {
		env: {
			...process.env,
			...env,
			MUTATION_SHARD: `${index}/${total}`,
			MUTATION_LOCAL_SHARD: "1",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	const output: Buffer[] = [];
	child.stdout.on("data", (chunk) => output.push(chunk));
	child.stderr.on("data", (chunk) => output.push(chunk));
	return new Promise((done) => {
		const finish = (status: number | null) => {
			process.stdout.write(
				`\n--- shard ${index}/${total} (exit ${status}) ---\n${Buffer.concat(output)}`,
			);
			done({
				index,
				status,
				summary: readShardSummary(join(outDir, "summary.json")),
			});
		};
		child.on("error", (error) => {
			output.push(Buffer.from(`${error.message}\n`));
			finish(null);
		});
		child.on("close", finish);
	});
}

async function main(): Promise<number> {
	const started = performance.now();
	const base = process.env.MUTATION_BASE_REF ?? "origin/main";
	const head = process.env.MUTATION_HEAD_REF ?? "HEAD";
	let baseSha: string;
	try {
		baseSha = git(["rev-parse", "--verify", `${base}^{commit}`]).trim();
	} catch (error) {
		throw new Error(
			`Cannot resolve mutation base ${base}: ${(error as Error).message}. ${base === "origin/main" ? "Fetch origin/main before running." : "Fetch or select an existing base ref."}`,
		);
	}
	const headSha = git(["rev-parse", "--verify", `${head}^{commit}`]).trim();
	const concurrency = mutationConcurrency(process.env.MUTATION_CONCURRENCY);
	const budgetMs = mutationBudget(process.env.MUTATION_BUDGET_MINUTES);
	const shard = mutationShard(process.env.MUTATION_SHARD);
	const jobs = mutationJobs(
		process.env.MUTATION_JOBS,
		concurrency,
		availableParallelism(),
	);
	if (
		git(["rev-parse", "HEAD"]).trim() !== headSha ||
		git(["status", "--porcelain", "--untracked-files=normal"]).trim()
	)
		throw new Error(
			"mutation-changed needs a clean checkout at MUTATION_HEAD_REF; commit changes first or use a disposable snapshot",
		);
	const mergeBase = git(["merge-base", baseSha, headSha]).trim();
	const diff = git([
		"diff",
		"--unified=0",
		"--no-color",
		"--no-ext-diff",
		"--no-renames",
		"--diff-filter=AM",
		mergeBase,
		headSha,
		"--",
		"src",
	]);
	const timings: Record<string, number> = existsSync(UNIT_TIMINGS)
		? JSON.parse(readFileSync(UNIT_TIMINGS, "utf8")).files
		: {};
	const changedTests = quickTests(
		git([
			"diff",
			"--name-only",
			"-z",
			"--no-renames",
			"--diff-filter=AM",
			mergeBase,
			headSha,
			"--",
			"tests",
		]).split("\0"),
		timings,
	);
	const { outDir, tempDirName } = runDirs(
		process.env.MUTATION_LOCAL_SHARD === "1",
		shard,
	);
	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(outDir, { recursive: true });
	const paths = git(["ls-files", "-z", "--", "src", "tests"])
		.split("\0")
		.filter((p) => p.endsWith(".ts"));
	const index = moduleIndex(
		new Map(paths.map((p) => [p, readFileSync(p, "utf8")])),
	);
	const skipped = [];
	const mutable = new Map<string, LineRange[]>();
	for (const [file, ranges] of changedRanges(diff)) {
		const reason = mutableReason(file, index);
		if (reason) {
			skipped.push({ file, reason });
			console.log(`Skip ${file}: ${reason}`);
		} else mutable.set(file, ranges);
	}
	const revisions = { base: baseSha, head: headSha, mergeBase };
	const local = shard
		? 0
		: Array.from({ length: jobs }, (_, i) =>
				shardRanges(mutable, { index: i + 1, total: jobs }),
			).filter((owned) => owned.size).length;
	if (local > 1) {
		console.log(
			`${local} local shards, ${concurrency} mutants at once in each; each shard's output prints when it ends`,
		);
		const { checked, failures, code } = mergeShards(
			await Promise.all(
				Array.from({ length: local }, (_, i) =>
					runShard(i + 1, local, {
						MUTATION_BASE_REF: baseSha,
						MUTATION_HEAD_REF: headSha,
					}),
				),
			),
		);
		writeReports(outDir, {
			...revisions,
			jobs: local,
			checked,
			skipped,
			failures,
			wallSeconds: (performance.now() - started) / 1000,
		});
		return code;
	}
	const owned = shardRanges(mutable, shard);
	if (shard)
		console.log(
			`Shard ${shard.index}/${shard.total}: ${[...owned].map(([f, r]) => `${f} (${lineCount(r)} of ${lineCount(mutable.get(f) ?? [])} lines)`).join(", ") || "nothing to mutate"}`,
		);
	const checked: MutationRecord[] = [];
	const failures: string[] = [];
	for (const result of mutateWithin(
		[...owned.keys()],
		budgetMs,
		() => performance.now(),
		(file, remainingMs) =>
			mutateFile(file, owned.get(file) ?? [], index, {
				outDir,
				concurrency,
				remainingMs,
				changedTests,
				tempDirName,
				timings,
			}),
	)) {
		failures.push(...result.failures);
		if ("record" in result && result.record) checked.push(result.record);
	}
	writeReports(outDir, {
		...revisions,
		shard,
		checked,
		skipped,
		failures,
		wallSeconds: (performance.now() - started) / 1000,
	});
	return failures.length ? 1 : 0;
}

if (import.meta.main) {
	main()
		.then((code) => {
			process.exitCode = code;
		})
		.catch((error) => {
			console.error(`mutation-changed: ${error.message}`);
			process.exitCode = 2;
		});
}
