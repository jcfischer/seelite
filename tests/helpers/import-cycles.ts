import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, resolve } from "node:path";

const transpiler = new Bun.Transpiler({ loader: "ts" });

function tsFiles(dir: string): string[] {
	return readdirSync(dir)
		.flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) return tsFiles(path);
			return path.endsWith(".ts") ? [path] : [];
		})
		.sort();
}

/**
 * Each `.ts` module under `dir`, mapped to the modules under `dir` it imports.
 * Edges come from Bun's own import scan, so a type-only import is not an edge;
 * static imports, re-exports and, unless `dynamic` is false, dynamic `import()` are, and a query
 * suffix such as `?worker` is dropped. The result over-approximates what runs
 * at evaluation time, which is the safe direction for a cycle search.
 */
export function importGraph(
	dir: string,
	{ dynamic = true }: { dynamic?: boolean } = {},
): Map<string, string[]> {
	const files = tsFiles(dir);
	const known = new Set(files);
	const graph = new Map<string, string[]>();
	for (const file of files) {
		const deps = transpiler
			.scanImports(readFileSync(file, "utf8"))
			.filter((i) => dynamic || i.kind !== "dynamic-import")
			.map((i) => i.path.split("?")[0])
			.filter((p) => p.startsWith("."))
			.map((p) => {
				const path = normalize(join(dirname(file), p));
				return path.endsWith(".ts") ? path : `${path}.ts`;
			})
			.filter((p) => known.has(p));
		graph.set(file, [...new Set(deps)]);
	}
	return graph;
}

/**
 * Every module that sits on an import cycle: the members of each strongly
 * connected component larger than one, and any module that imports itself.
 *
 * Only these can throw a temporal-dead-zone error on a first import. A module
 * on no cycle has every dependency fully evaluated before its own body runs,
 * so nothing it reads can be uninitialised; entering a cycle from outside it
 * enters at one member, which importing that member first reproduces.
 */
export function cycleMembers(graph: Map<string, string[]>): string[] {
	return cycleComponents(graph).flat().sort();
}

function cycleComponents(graph: Map<string, string[]>): string[][] {
	let next = 0;
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const stack: string[] = [];
	const onStack = new Set<string>();
	const components: string[][] = [];
	const visit = (v: string): void => {
		index.set(v, next);
		low.set(v, next);
		next++;
		stack.push(v);
		onStack.add(v);
		for (const w of graph.get(v) ?? []) {
			if (!index.has(w)) {
				visit(w);
				low.set(v, Math.min(low.get(v)!, low.get(w)!));
			} else if (onStack.has(w)) {
				low.set(v, Math.min(low.get(v)!, index.get(w)!));
			}
		}
		if (low.get(v) !== index.get(v)) return;
		const component: string[] = [];
		let w: string;
		do {
			w = stack.pop()!;
			onStack.delete(w);
			component.push(w);
		} while (w !== v);
		if (component.length > 1 || graph.get(v)!.includes(v)) {
			components.push(component.sort());
		}
	};
	for (const v of graph.keys()) if (!index.has(v)) visit(v);
	return components;
}

function shortestLoop(
	graph: Map<string, string[]>,
	start: string,
	within: Set<string>,
): string[] {
	const parent = new Map<string, string>();
	const queue = [start];
	for (let v = queue.shift(); v !== undefined; v = queue.shift()) {
		for (const w of graph.get(v) ?? []) {
			if (w === start) {
				const path = [v];
				while (path[0] !== start) path.unshift(parent.get(path[0])!);
				return [...path, start];
			}
			if (within.has(w) && !parent.has(w)) {
				parent.set(w, v);
				queue.push(w);
			}
		}
	}
	return [start, start];
}

/**
 * Every static import cycle among the `.ts` modules under `dir`, one shortest
 * loop per strongly connected component with paths relative to `root`, and
 * the fix; empty when there is none. Type-only imports and dynamic `import()`
 * are not edges: neither runs the imported module before the importer's body.
 * A module on a static cycle can read a binding before it is initialised
 * (node #1114, f86cff5c).
 */
export function staticCycleReport(dir: string, root: string): string {
	const graph = importGraph(dir, { dynamic: false });
	const loops = cycleComponents(graph).map((members) =>
		shortestLoop(graph, members[0], new Set(members))
			.map((m) => relative(root, m))
			.join(" -> "),
	);
	if (loops.length === 0) return "";
	return [
		`${loops.length} static import cycle(s):`,
		...loops.map((loop) => `  ${loop}`),
		"A module on a cycle can read an import before it is initialised (a TDZ ReferenceError, node #1114).",
		"Fix: move the shared value into a leaf module that imports nothing, as src/relay-signal-range.ts does, and import it from there; if only types cross the edge, make it `import type`.",
	].join("\n");
}

const TDZ = /Cannot access '[^']+' before initialization/;

/**
 * Imports each module first and alone, one fresh `bun` process per module, at
 * most `workers` at a time, and returns the ones whose first import threw a
 * temporal-dead-zone `ReferenceError`, with the message, or did not finish
 * within `timeoutMs` (reported as `timeout`, since a hung import was never
 * checked). Any other failure (a module that needs `document`, `window` or a
 * worklet global) is outside the headless tier and is not reported: this asks
 * about evaluation order and nothing else.
 */
export async function firstImportTdz(
	modules: string[],
	cwd: string,
	{ workers = 8, timeoutMs = 30_000 } = {},
): Promise<{ module: string; error: string }[]> {
	const found: { module: string; error: string }[] = [];
	const check = async (module: string): Promise<void> => {
		const proc = Bun.spawn(
			[
				process.execPath,
				"-e",
				`await import(${JSON.stringify(resolve(cwd, module))})`,
			],
			{ cwd, stdout: "ignore", stderr: "pipe" },
		);
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			proc.kill();
		}, timeoutMs);
		const stderr = await new Response(proc.stderr).text();
		await proc.exited;
		clearTimeout(timer);
		const name = relative(cwd, resolve(cwd, module));
		const error = timedOut
			? "timeout"
			: stderr.split("\n").find((line) => TDZ.test(line));
		if (error) found.push({ module: name, error });
	};
	const queue = [...modules];
	const worker = async (): Promise<void> => {
		for (let m = queue.shift(); m !== undefined; m = queue.shift()) {
			await check(m);
		}
	};
	await Promise.all(Array.from({ length: workers }, worker));
	return found.sort((a, b) => a.module.localeCompare(b.module));
}
