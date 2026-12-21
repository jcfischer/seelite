import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import ts from "typescript";

/** The opt-in switch: a directory to write per-probe coverage into. Unset, nothing changes. */
export const COVERAGE_ENV = "SEELITE_PROBE_COVERAGE";

/** The module whose functions are recorded. */
export const COVERED_MODULE = /\/src\/main\.ts(\?|$)/;

const POLL_MS = 5000;
const VLQ = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The coverage directory named by the environment, or null when coverage is off. */
export const coverageDir = (env = process.env) => env[COVERAGE_ENV] || null;

const recorders = new Map();

/** The browser unchanged when coverage is off; otherwise every page it opens records which functions of COVERED_MODULE ran. */
export function withCoverage(
	browser,
	env = process.env,
	probe = basename(process.argv[1] ?? "unknown"),
	options = {},
) {
	const dir = coverageDir(env);
	if (!dir) return browser;
	const key = `${dir}\0${probe}`;
	if (!recorders.has(key))
		recorders.set(key, coverageRecorder(dir, probe, options));
	const recorder = recorders.get(key);
	const pages = new WeakMap();
	const attach = (page) => {
		if (!pages.has(page)) pages.set(page, recorder.attach(page));
		return pages.get(page);
	};
	const wrapContext = (context) => {
		if (context.__seeliteCoverage) return context;
		context.__seeliteCoverage = true;
		context.on("page", (page) => void attach(page));
		const newPage = context.newPage.bind(context);
		context.newPage = async (...args) => {
			const page = await newPage(...args);
			await attach(page);
			return page;
		};
		const close = context.close.bind(context);
		context.close = async (...args) => {
			await recorder.takeAll();
			return close(...args);
		};
		return context;
	};
	const newContext = browser.newContext.bind(browser);
	browser.newContext = async (...args) =>
		wrapContext(await newContext(...args));
	const newPage = browser.newPage.bind(browser);
	browser.newPage = async (...args) => {
		const page = await newPage(...args);
		wrapContext(page.context());
		await attach(page);
		return page;
	};
	const close = browser.close.bind(browser);
	browser.close = async (...args) => {
		await recorder.takeAll();
		return close(...args);
	};
	return browser;
}

/** Collects function coverage per page over CDP, polled and taken before each navigation and close, and writes it to dir. */
export function coverageRecorder(
	dir,
	probe,
	{ fetchText = defaultFetch, poll = POLL_MS } = {},
) {
	mkdirSync(join(dir, "sources"), { recursive: true });
	const out = join(dir, `${probe}.${process.pid}.json`);
	const scripts = {};
	const sessions = new Set();
	const takes = { count: 0, ms: 0, maxMs: 0 };
	const pendingSources = new Map();
	const sourceOf = (url) => {
		if (!pendingSources.has(url))
			pendingSources.set(
				url,
				fetchText(url).then(
					(text) => {
						const sha = createHash("sha256").update(text).digest("hex");
						const path = join(dir, "sources", `${sha}.js`);
						if (!existsSync(path)) writeFileSync(path, text);
						return sha;
					},
					(error) => `unfetched: ${error?.message ?? error}`,
				),
			);
		return pendingSources.get(url);
	};
	const flush = () =>
		writeFileSync(
			out,
			JSON.stringify({
				probe,
				takes,
				scripts: Object.fromEntries(
					Object.entries(scripts).map(([url, s]) => [
						url,
						{
							sha: s.sha,
							functions: [...s.functions].map((k) => k.split(":").map(Number)),
						},
					]),
				),
			}),
		);
	const take = async (session) => {
		let result;
		const started = performance.now();
		try {
			result = await session.send("Profiler.takePreciseCoverage");
		} catch {
			sessions.delete(session);
			return;
		}
		const ms = performance.now() - started;
		takes.count++;
		takes.ms += ms;
		takes.maxMs = Math.max(takes.maxMs, ms);
		for (const script of result.result) {
			if (!COVERED_MODULE.test(script.url)) continue;
			const entry = (scripts[script.url] ??= {
				sha: null,
				functions: new Set(),
			});
			for (const fn of script.functions) {
				const range = fn.ranges[0];
				if (range && range.count > 0)
					entry.functions.add(`${range.startOffset}:${range.endOffset}`);
			}
			entry.sha ??= await sourceOf(script.url);
		}
		flush();
	};
	const takeAll = () => Promise.all([...sessions].map(take));
	const timer = setInterval(() => void takeAll(), poll);
	timer.unref?.();
	process.once("exit", () => {
		clearInterval(timer);
		if (Object.keys(scripts).length) flush();
	});
	return {
		takeAll,
		out,
		async attach(page) {
			const session = await page.context().newCDPSession(page);
			await session.send("Profiler.enable");
			await session.send("Profiler.startPreciseCoverage", {
				callCount: false,
				detailed: false,
			});
			sessions.add(session);
			for (const name of ["goto", "reload", "close"]) {
				const original = page[name].bind(page);
				page[name] = async (...args) => {
					await take(session);
					return original(...args);
				};
			}
		},
	};
}

async function defaultFetch(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${response.status} ${url}`);
	return response.text();
}

/** Decodes a source map's `mappings` into per-line segments [generatedColumn, sourceIndex, originalLine, originalColumn]. */
export function decodeMappings(mappings) {
	const lines = [];
	let source = 0,
		origLine = 0,
		origCol = 0;
	for (const line of mappings.split(";")) {
		const segments = [];
		let genCol = 0;
		for (const text of line.split(",")) {
			if (!text) continue;
			const values = [];
			let value = 0,
				shift = 0;
			for (const ch of text) {
				const digit = VLQ.indexOf(ch);
				if (digit < 0) throw new Error(`bad VLQ character ${ch}`);
				value += (digit & 31) << shift;
				if (digit & 32) shift += 5;
				else {
					values.push(value & 1 ? -(value >>> 1) : value >>> 1);
					value = 0;
					shift = 0;
				}
			}
			genCol += values[0];
			if (values.length >= 4) {
				source += values[1];
				origLine += values[2];
				origCol += values[3];
				segments.push([genCol, source, origLine, origCol]);
			}
		}
		lines.push(segments);
	}
	return lines;
}

/** The source map a Vite dev module carries inline, or null. */
export function inlineSourceMap(code) {
	const match = code.match(
		/\/\/# sourceMappingURL=data:application\/json;(?:charset=utf-8;)?base64,([A-Za-z0-9+/=]+)\s*$/,
	);
	if (!match) return null;
	return JSON.parse(Buffer.from(match[1], "base64").toString("utf8"));
}

const lineStarts = (text) => {
	const starts = [0];
	for (let i = 0; i < text.length; i++)
		if (text[i] === "\n") starts.push(i + 1);
	return starts;
};

const lineOf = (starts, offset) => {
	let lo = 0,
		hi = starts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (starts[mid] <= offset) lo = mid;
		else hi = mid - 1;
	}
	return lo;
};

/** Maps generated offsets to offsets in the original source, through the nearest preceding mapping segment. */
export function offsetMapper(code, map) {
	const lines = decodeMappings(map.mappings);
	const genStarts = lineStarts(code);
	const original = map.sourcesContent?.[0];
	if (typeof original !== "string")
		throw new Error("source map carries no sourcesContent");
	const origStarts = lineStarts(original);
	return {
		original,
		toOriginal(offset) {
			let line = lineOf(genStarts, offset);
			let col = offset - genStarts[line];
			for (; line >= 0; line--, col = Infinity) {
				const segments = lines[line] ?? [];
				for (let i = segments.length - 1; i >= 0; i--)
					if (segments[i][0] <= col)
						return origStarts[segments[i][2]] + segments[i][3];
			}
			return null;
		},
	};
}

/** Game's members with their offsets: methods and get accessors by name, setters as `set name`, the constructor, and fields. */
export function gameMembers(text) {
	const ast = ts.createSourceFile(
		"main.ts",
		text,
		ts.ScriptTarget.Latest,
		true,
	);
	const game = ast.statements.find(
		(n) => ts.isClassDeclaration(n) && n.name?.text === "Game",
	);
	if (!game) return null;
	const members = [];
	for (const member of game.members) {
		const name = memberKey(member, ast);
		if (name)
			members.push({
				name,
				start: member.getStart(ast),
				end: member.end,
				field:
					ts.isPropertyDeclaration(member) &&
					!isFunctionValued(member.initializer),
			});
	}
	return { members, start: game.getStart(ast), end: game.end };
}

const isFunctionValued = (node) =>
	!!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** The key a Game member is known by in the coverage map, or null for a member with no runtime body. */
export function memberKey(member, ast) {
	if (ts.isConstructorDeclaration(member))
		return member.body ? "constructor" : null;
	if (ts.isClassStaticBlockDeclaration(member)) return "static {}";
	if (!member.name) return null;
	const name = member.name.getText(ast);
	if (ts.isSetAccessorDeclaration(member))
		return member.body ? `set ${name}` : null;
	if (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member))
		return member.body ? name : null;
	if (ts.isPropertyDeclaration(member)) return name;
	return null;
}

/** Every probe's Game members run, merged over its record files; one original main.ts across all of them or it throws. */
export function reduceCoverageRecords(records, sourceOf) {
	const probes = {};
	const problems = [];
	let original = null;
	const cache = new Map();
	for (const record of records) {
		const run = (probes[record.probe] ??= new Set());
		for (const [url, script] of Object.entries(record.scripts)) {
			if (!script.sha || script.sha.startsWith("unfetched")) {
				problems.push(`${record.probe}: no source for ${url} (${script.sha})`);
				continue;
			}
			if (!cache.has(script.sha)) {
				const code = sourceOf(script.sha);
				const map = inlineSourceMap(code);
				const text = map?.sourcesContent?.[0];
				if (original !== null && text !== original)
					throw new Error(
						`${record.probe}: ${url} maps to a different main.ts`,
					);
				original = text;
				cache.set(script.sha, code);
			}
			for (const name of membersRun(cache.get(script.sha), script.functions)
				.run)
				run.add(name);
		}
	}
	return {
		original,
		problems,
		probes: Object.fromEntries(
			Object.entries(probes)
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([probe, run]) => [probe, [...run].sort()]),
		),
	};
}

const memberLabel = (member) => {
	if (!member) return "(class)";
	return member.field ? "(fields)" : member.name;
};

const analyses = new Map();
const analysed = (code) => {
	if (!analyses.has(code)) {
		const map = inlineSourceMap(code);
		if (!map) throw new Error("module has no inline source map");
		const mapper = offsetMapper(code, map);
		const game = gameMembers(mapper.original);
		if (!game) throw new Error("source has no class Game");
		analyses.clear();
		analyses.set(code, { mapper, game });
	}
	return analyses.get(code);
};

/** The Game member keys whose bodies ran, from one module's covered function ranges. V8 reports field initializers as one synthetic function starting at the first field, so a plain field reads as `(fields)`; `(class)` is code in Game outside any member. */
export function membersRun(code, functions) {
	const { mapper, game } = analysed(code);
	const run = new Set();
	for (const [start] of functions) {
		const at = mapper.toOriginal(start);
		if (at === null || at < game.start || at >= game.end) continue;
		const member = game.members.find((m) => m.start <= at && at < m.end);
		run.add(memberLabel(member));
	}
	return { original: mapper.original, run: [...run].sort() };
}
