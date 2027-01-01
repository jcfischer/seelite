import type * as THREE from "three";

/** The two renderer members `compileWhenReady` reads. */
export interface CompilingRenderer {
	compile(
		object: THREE.Object3D,
		camera: THREE.Camera,
		scene?: THREE.Object3D | null,
	): Set<THREE.Material>;
	properties: { get(material: THREE.Material): unknown };
	getContext(): { isContextLost(): boolean };
}

const POLL_MS = 10;
const FIRST_USE_BUDGET_MS = 4;

const firstUsed = new WeakSet<object>();

let windowStarted = Number.NEGATIVE_INFINITY;
let lastPollEnded = Number.NEGATIVE_INFINITY;

function firstUseWindow(now: number): number {
	// Stryker disable next-line EqualityOperator: a poll starting exactly half a poll interval after the last one ended is a float tie no timer batch produces, and either window is a valid budget
	if (now - lastPollEnded > POLL_MS / 2) windowStarted = now;
	return windowStarted;
}

/**
 * `WebGLRenderer.compileAsync`, minus its throw on a material disposed mid-wait.
 *
 * Three r170's poll calls `currentProgram.isReady()` on every material it
 * compiled. A jump that disposes a station while the poll waits leaves that
 * material with no program, and the poll throws an uncaught page error from a
 * timer. A program whose every material was disposed has nothing left to wait
 * for, so it counts as ready.
 *
 * The wait is on every program `compile` produced, a two-pass transparent
 * material's back-face program included, not on each material's current one:
 * a frame drawn meanwhile under the old lights or environment switches the
 * material back to a linked program, and that must not end the wait.
 *
 * It also runs each program's first use, which Three defers to the first draw:
 * the `getProgramInfoLog` check there blocks for 5-25 ms per program on ANGLE's
 * Metal backend even after the link reports complete. First uses run in timer
 * ticks, never in the caller's own frame. Every wait polling in the same batch
 * of timers shares one 4 ms budget, checked before each call, so a tick runs
 * first uses until the budget is spent: one slow program can still take a tick
 * past it. A frame that draws one of these programs before its tick still pays
 * the check, so a caller that must not stutter holds the draw until the wait
 * resolves, as the traffic warm-up, the held arrival layers and the nebula
 * swap do.
 *
 * A lost context ends the wait. Its programs report ready but answer the check
 * with `null`, which threw out of the timer, and a restored context, for which
 * Three makes a new `properties`, never reports them ready at all. Either way
 * the wait never ended, and whatever was held on it was never drawn.
 *
 * A program whose first use has run here is not waited on again: a kit warmed
 * mesh by mesh shares a handful of programs among all its meshes, and a tick
 * for each mesh held a station's interior back for seconds.
 */
export function compileWhenReady(
	renderer: CompilingRenderer,
	object: THREE.Object3D,
	camera: THREE.Camera,
	scene?: THREE.Object3D | null,
): Promise<void> {
	interface Program {
		isReady(): boolean;
		usedTimes?: number;
		getUniforms?(): unknown;
	}
	interface Compiled {
		currentProgram?: Program;
		programs?: Map<string, Program>;
	}
	const { properties } = renderer;
	const contextGone = () =>
		renderer.properties !== properties || renderer.getContext().isContextLost();
	const compiledOf = (material: THREE.Material) =>
		renderer.properties.get(material) as Compiled;
	const pending = new Map<Program, Set<THREE.Material>>();
	const wait = (program: Program, material: THREE.Material) => {
		const materials = pending.get(program) ?? new Set();
		materials.add(material);
		pending.set(program, materials);
	};
	for (const material of renderer.compile(object, camera, scene)) {
		const { currentProgram, programs } = compiledOf(material);
		// Stryker disable next-line ConditionalExpression: a material with no program is dropped by the caller's own poll, which runs before anything can draw it
		if (currentProgram) wait(currentProgram, material);
		for (const program of programs?.values() ?? []) wait(program, material);
	}
	const released = (program: Program, materials: Set<THREE.Material>) =>
		program.usedTimes === 0 ||
		[...materials].every((m) => compiledOf(m).currentProgram === undefined);
	return new Promise((resolve) => {
		const poll = (inCaller: boolean) => {
			if (contextGone()) return resolve();
			const started = inCaller
				? performance.now()
				: firstUseWindow(performance.now());
			for (const [program, materials] of pending) {
				if (released(program, materials)) {
					pending.delete(program);
					continue;
				}
				if (!program.isReady()) continue;
				if (!program.getUniforms || firstUsed.has(program)) {
					pending.delete(program);
					continue;
				}
				if (inCaller || performance.now() - started > FIRST_USE_BUDGET_MS)
					continue;
				program.getUniforms();
				firstUsed.add(program);
				pending.delete(program);
			}
			if (!inCaller) lastPollEnded = performance.now();
			if (pending.size === 0) resolve();
			else setTimeout(() => poll(false), POLL_MS);
		};
		poll(true);
	});
}

/**
 * The largest subtrees under `object` that hold no light.
 *
 * Three's `compile(object, camera, scene)` gathers lights from `scene` and
 * again from `object` when the two differ, so a subtree compiled against the
 * scene that holds it must hold no light, or its programs are keyed for too
 * many lights and compile again on their first draw. A light-holding node is
 * split into its children; a renderable on such a node is left to its draw.
 */
export function lightFreeRoots(object: THREE.Object3D): THREE.Object3D[] {
	let lit = false;
	object.traverse((node) => {
		if ((node as Partial<THREE.Light>).isLight) lit = true;
	});
	if (!lit) return [object];
	return object.children.flatMap(lightFreeRoots);
}
