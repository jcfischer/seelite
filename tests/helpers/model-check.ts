/**
 * What one model hands the breadth-first checker. `replay` rebuilds the state
 * a path leads to from the start; `enabled` names the events enabled there, in
 * a fixed order; states with one `fingerprint` are merged; `found` lists the
 * invariants a state broke, and a broken state is not explored further;
 * `observed` is read off the root and every state a transition reaches, and
 * summed per key: how often the paths reached the cases the invariants guard.
 */
export interface ModelSpec<
	Run,
	Found extends { readonly invariant: string },
	Observed extends { [K in keyof Observed]: number },
> {
	replay(path: readonly string[]): Run | Promise<Run>;
	enabled(run: Run): readonly string[];
	fingerprint(run: Run): string;
	found(run: Run): readonly Found[];
	observed(run: Run): Observed;
}

/** What one exploration saw: each broken invariant once, with its shortest
 *  trace, and the summed `observed` counts. */
export interface Exploration<Found, Observed> {
	readonly observed: Observed;
	readonly states: number;
	readonly transitions: number;
	readonly maxDepth: number;
	readonly violations: readonly (Found & {
		readonly trace: readonly string[];
	})[];
}

/**
 * Breadth-first over every interleaving of a model's events within its bounds.
 * Each state is rebuilt by replaying its path, so a model may drive objects that
 * cannot be cloned; states are merged on the model's fingerprint. The first
 * violation of each invariant is kept with the path that reached it, which is a
 * shortest one.
 */
export async function exploreBreadthFirst<
	Run,
	Found extends { readonly invariant: string },
	Observed extends { [K in keyof Observed]: number },
>(
	spec: ModelSpec<Run, Found, Observed>,
): Promise<Exploration<Found, Observed>> {
	const seen = new Set<string>();
	const violations = new Map<string, Found & { trace: readonly string[] }>();
	const root = await spec.replay([]);
	const observed = { ...spec.observed(root) };
	let frontier: { path: string[]; enabled: readonly string[] }[] = [
		{ path: [], enabled: spec.enabled(root) },
	];
	seen.add(spec.fingerprint(root));
	let transitions = 0;
	let depth = 0;
	while (frontier.length > 0) {
		const next: { path: string[]; enabled: readonly string[] }[] = [];
		for (const { path: trace, enabled } of frontier) {
			for (const name of enabled) {
				const path = [...trace, name];
				const run = await spec.replay(path);
				transitions += 1;
				const counts = spec.observed(run);
				for (const key of Object.keys(observed) as (keyof Observed)[])
					observed[key] = (observed[key] +
						counts[key]) as Observed[keyof Observed];
				const found = spec.found(run);
				if (found.length > 0) {
					for (const f of found)
						if (!violations.has(f.invariant))
							violations.set(f.invariant, { ...f, trace: path });
					continue;
				}
				const key = spec.fingerprint(run);
				if (seen.has(key)) continue;
				seen.add(key);
				next.push({ path, enabled: spec.enabled(run) });
			}
		}
		if (next.length > 0) depth += 1;
		frontier = next;
	}
	return {
		observed,
		states: seen.size,
		transitions,
		maxDepth: depth,
		violations: [...violations.values()],
	};
}
