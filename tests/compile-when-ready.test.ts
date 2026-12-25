import { describe, expect, test } from "bun:test";
import type * as THREE from "three";
import {
	type CompilingRenderer,
	compileWhenReady,
} from "../src/compile-when-ready";

const material = (name: string) => ({ name }) as unknown as THREE.Material;
const nothing = {} as THREE.Object3D;
const camera = {} as THREE.Camera;

function fakeRenderer(materials: THREE.Material[]) {
	const programs = new Map<THREE.Material, { ready: boolean }>();
	for (const m of materials) programs.set(m, { ready: false });
	const renderer: CompilingRenderer = {
		compile: () => new Set(materials),
		properties: {
			get: (m) => {
				const p = programs.get(m);
				return p ? { currentProgram: { isReady: () => p.ready } } : {};
			},
		},
	};
	return {
		renderer,
		ready: (m: THREE.Material) => {
			const p = programs.get(m);
			if (p) p.ready = true;
		},
		dispose: (m: THREE.Material) => programs.delete(m),
	};
}

describe("compileWhenReady", () => {
	test("waits until every compiled program is ready", async () => {
		const a = material("a");
		const fake = fakeRenderer([a]);
		let done = false;
		const compiled = compileWhenReady(fake.renderer, nothing, camera).then(
			() => {
				done = true;
			},
		);
		await new Promise((r) => setTimeout(r, 30));
		expect(done).toBe(false);
		fake.ready(a);
		await compiled;
		expect(done).toBe(true);
	});

	test("a compiled material disposed before its program is read counts as ready", async () => {
		const a = material("a");
		const b = material("b");
		const fake = fakeRenderer([a, b]);
		fake.dispose(a);
		fake.ready(b);
		const compiled = compileWhenReady(fake.renderer, nothing, camera);
		await expect(compiled).resolves.toBeUndefined();
	});
});

describe("compileWhenReady against a frame drawn during the wait", () => {
	test("a draw that switches the material back to a linked program does not end the wait", async () => {
		const a = material("a");
		const compiling = { isReady: () => false, usedTimes: 1 };
		const linked = { isReady: () => true, usedTimes: 1 };
		const state = { currentProgram: compiling as object };
		const renderer: CompilingRenderer = {
			compile: () => new Set([a]),
			properties: { get: () => state },
		};
		let done = false;
		const compiled = compileWhenReady(renderer, nothing, camera).then(() => {
			done = true;
		});
		state.currentProgram = linked;
		await new Promise((r) => setTimeout(r, 30));
		expect(done).toBe(false);
		compiling.isReady = () => true;
		await compiled;
		expect(done).toBe(true);
	});

	test("a program released during the wait counts as ready", async () => {
		const a = material("a");
		const compiling = { isReady: () => false, usedTimes: 1 };
		const state = { currentProgram: compiling as object };
		const renderer: CompilingRenderer = {
			compile: () => new Set([a]),
			properties: { get: () => state },
		};
		const compiled = compileWhenReady(renderer, nothing, camera);
		compiling.usedTimes = 0;
		await expect(compiled).resolves.toBeUndefined();
	});
});

describe("compileWhenReady's first use", () => {
	test("each compiled program has its first use run before the wait ends", async () => {
		const used: string[] = [];
		const program = (name: string) => ({
			isReady: () => true,
			usedTimes: 1,
			getUniforms: () => used.push(name),
		});
		const programs = new Map<THREE.Material, object>([
			[material("a"), program("a")],
			[material("b"), program("b")],
		]);
		const renderer: CompilingRenderer = {
			compile: () => new Set(programs.keys()),
			properties: { get: (m) => ({ currentProgram: programs.get(m) }) },
		};
		await compileWhenReady(renderer, nothing, camera);
		expect(used.sort()).toEqual(["a", "b"]);
	});
});

describe("compileWhenReady and a material with two programs", () => {
	test("the back-face program of a two-pass material has its first use run too", async () => {
		const used: string[] = [];
		const program = (name: string) => ({
			isReady: () => true,
			usedTimes: 1,
			getUniforms: () => used.push(name),
		});
		const front = program("front");
		const back = program("back");
		const glass = material("glass");
		const renderer: CompilingRenderer = {
			compile: () => new Set([glass]),
			properties: {
				get: () => ({
					currentProgram: front,
					programs: new Map([
						["back", back],
						["front", front],
					]),
				}),
			},
		};
		await compileWhenReady(renderer, nothing, camera);
		expect(used.sort()).toEqual(["back", "front"]);
	});
});
