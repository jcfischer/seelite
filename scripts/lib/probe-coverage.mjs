import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/** The opt-in switch: a directory to write per-probe coverage into. Unset, nothing changes. */
export const COVERAGE_ENV = "SEELITE_PROBE_COVERAGE";

/** The module whose functions are recorded. */
export const COVERED_MODULE = /\/src\/main\.ts(\?|$)/;

const POLL_MS = 5000;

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
