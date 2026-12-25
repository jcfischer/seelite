import type * as THREE from "three";

/** The two renderer members `compileWhenReady` reads. */
export interface CompilingRenderer {
	compile(
		object: THREE.Object3D,
		camera: THREE.Camera,
		scene?: THREE.Object3D | null,
	): Set<THREE.Material>;
	properties: { get(material: THREE.Material): unknown };
}

const POLL_MS = 10;
const FIRST_USE_BUDGET_MS = 4;

/**
 * `WebGLRenderer.compileAsync`, minus its throw on a material disposed mid-wait.
 *
 * Three r170's poll calls `currentProgram.isReady()` on every material it
 * compiled. A jump that disposes a station while the poll waits leaves that
 * material with no program, and the poll throws an uncaught page error from a
 * timer. A disposed material has nothing left to wait for, so it counts as ready.
 *
 * The wait is on every program `compile` produced, a two-pass transparent
 * material's back-face program included, not on each material's current one:
 * a frame drawn meanwhile under the old lights or environment switches the
 * material back to a linked program, and that must not end the wait.
 *
 * It also runs each program's first use, which Three defers to the first draw:
 * the shader log check there blocks for 5-25 ms per program on ANGLE's Metal
 * backend even after the link reports complete. A few run per timer tick, never
 * in the caller's own frame, so no draw pays for them.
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
	const compiledOf = (material: THREE.Material) =>
		renderer.properties.get(material) as Compiled;
	const pending = new Map<Program, THREE.Material>();
	for (const material of renderer.compile(object, camera, scene)) {
		const { currentProgram, programs } = compiledOf(material);
		// Stryker disable next-line ConditionalExpression: a material with no program is dropped by the caller's own poll, which runs before anything can draw it
		if (currentProgram) pending.set(currentProgram, material);
		for (const program of programs?.values() ?? [])
			pending.set(program, material);
	}
	return new Promise((resolve) => {
		const poll = (inCaller: boolean) => {
			const started = performance.now();
			for (const [program, material] of pending) {
				if (
					compiledOf(material).currentProgram === undefined ||
					program.usedTimes === 0
				) {
					pending.delete(program);
					continue;
				}
				if (!program.isReady()) continue;
				if (!program.getUniforms) {
					pending.delete(program);
					continue;
				}
				if (inCaller || performance.now() - started > FIRST_USE_BUDGET_MS)
					continue;
				program.getUniforms();
				pending.delete(program);
			}
			if (pending.size === 0) resolve();
			else setTimeout(() => poll(false), POLL_MS);
		};
		poll(true);
	});
}
