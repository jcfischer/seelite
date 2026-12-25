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

/**
 * `WebGLRenderer.compileAsync`, minus its throw on a material disposed mid-wait.
 *
 * Three r170's poll calls `currentProgram.isReady()` on every material it
 * compiled. A jump that disposes a station while the poll waits leaves that
 * material with no program, and the poll throws an uncaught page error from a
 * timer. A disposed material has nothing left to wait for, so it counts as ready.
 *
 * The wait is on the programs `compile` produced, not on each material's current
 * one: a frame drawn meanwhile under the old lights or environment switches the
 * material back to a linked program, and that must not end the wait.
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
	}
	const programOf = (material: THREE.Material) =>
		(renderer.properties.get(material) as { currentProgram?: Program })
			.currentProgram;
	const pending = new Map<THREE.Material, Program | undefined>();
	for (const material of renderer.compile(object, camera, scene))
		pending.set(material, programOf(material));
	return new Promise((resolve) => {
		const poll = () => {
			for (const [material, program] of pending) {
				if (
					program === undefined ||
					programOf(material) === undefined ||
					program.usedTimes === 0 ||
					program.isReady()
				)
					pending.delete(material);
			}
			if (pending.size === 0) resolve();
			else setTimeout(poll, POLL_MS);
		};
		poll();
	});
}
