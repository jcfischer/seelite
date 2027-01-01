import { describe, expect, test } from "bun:test";
import type * as THREE from "three";
import { Object3D, PointLight } from "three";
import {
	type CompilingRenderer,
	compileWhenReady,
	lightFreeRoots,
} from "../src/compile-when-ready";

const material = (name: string) => ({ name }) as unknown as THREE.Material;
const nothing = {} as THREE.Object3D;
const camera = {} as THREE.Camera;

const live = () => ({ isContextLost: () => false });

function fakeRenderer(materials: THREE.Material[]) {
	const programs = new Map<THREE.Material, { ready: boolean }>();
	for (const m of materials) programs.set(m, { ready: false });
	const renderer: CompilingRenderer = {
		compile: () => new Set(materials),
		getContext: live,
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
			getContext: live,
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
			getContext: live,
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
			getContext: live,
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
			getContext: live,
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

interface FakeProgram {
	isReady: () => boolean;
	usedTimes: number;
	getUniforms: () => void;
}

let clockBase = 1e9;

async function withManualTime(
	body: (clock: {
		ticks: (() => void)[];
		now: { value: number };
		tick: () => void;
	}) => Promise<void>,
) {
	const realTimeout = globalThis.setTimeout;
	const realNow = performance.now.bind(performance);
	const ticks: (() => void)[] = [];
	clockBase += 1000;
	const now = { value: clockBase };
	globalThis.setTimeout = ((fn: () => void) => {
		ticks.push(fn);
		return 0;
	}) as unknown as typeof setTimeout;
	performance.now = () => now.value;
	try {
		const tick = () => {
			now.value += 10;
			ticks.shift()?.();
		};
		await body({ ticks, now, tick });
	} finally {
		globalThis.setTimeout = realTimeout;
		performance.now = realNow;
	}
}

function oneMaterialPerProgram(programs: FakeProgram[]) {
	const byMaterial = new Map<THREE.Material, { currentProgram?: object }>();
	programs.forEach((p, i) =>
		byMaterial.set(material(`m${i}`), { currentProgram: p }),
	);
	const renderer: CompilingRenderer = {
		compile: () => new Set(byMaterial.keys()),
		getContext: live,
		properties: { get: (m) => byMaterial.get(m) ?? {} },
	};
	return { renderer, byMaterial };
}

describe("compileWhenReady's ticks", () => {
	test("a material compiled without a program is not waited on, whatever it draws with later", async () => {
		const a = material("a");
		const state: { currentProgram?: object } = {};
		const renderer: CompilingRenderer = {
			compile: () => new Set([a]),
			getContext: live,
			properties: { get: () => state },
		};
		const compiled = compileWhenReady(renderer, nothing, camera);
		state.currentProgram = { isReady: () => false, usedTimes: 1 };
		await expect(compiled).resolves.toBeUndefined();
	});

	test("a material disposed during the wait ends its wait", async () => {
		await withManualTime(async ({ tick }) => {
			const program = { isReady: () => false, usedTimes: 1, getUniforms() {} };
			const { renderer, byMaterial } = oneMaterialPerProgram([program]);
			let done = false;
			const compiled = compileWhenReady(renderer, nothing, camera).then(() => {
				done = true;
			});
			for (const entry of byMaterial.values()) delete entry.currentProgram;
			tick();
			await compiled;
			expect(done).toBe(true);
		});
	});

	test("no first use runs inside the caller's own call", async () => {
		await withManualTime(async ({ ticks, tick }) => {
			const used: number[] = [];
			const program = {
				isReady: () => true,
				usedTimes: 1,
				getUniforms: () => used.push(1),
			};
			const { renderer } = oneMaterialPerProgram([program]);
			const compiled = compileWhenReady(renderer, nothing, camera);
			expect(used).toEqual([]);
			expect(ticks).toHaveLength(1);
			tick();
			await compiled;
			expect(used).toEqual([1]);
		});
	});

	test("a program whose first use has already run is not waited on again", async () => {
		await withManualTime(async ({ ticks, tick }) => {
			const used: number[] = [];
			const program = {
				isReady: () => true,
				usedTimes: 2,
				getUniforms: () => used.push(1),
			};
			const first = oneMaterialPerProgram([program]);
			const compiled = compileWhenReady(first.renderer, nothing, camera);
			tick();
			await compiled;
			const second = oneMaterialPerProgram([program]);
			await compileWhenReady(second.renderer, nothing, camera);
			expect(ticks).toHaveLength(0);
			expect(used).toEqual([1]);
		});
	}, 2000);

	async function budgetCase(costMs: number): Promise<number[][]> {
		const perTick: number[][] = [];
		await withManualTime(async ({ now, tick }) => {
			let tickIndex = 0;
			const program = (id: number) => ({
				isReady: () => true,
				usedTimes: 1,
				getUniforms: () => {
					now.value += costMs;
					perTick[tickIndex] ??= [];
					perTick[tickIndex].push(id);
				},
			});
			const { renderer } = oneMaterialPerProgram([program(1), program(2)]);
			const compiled = compileWhenReady(renderer, nothing, camera);
			tick();
			tickIndex = 1;
			tick();
			await compiled;
		});
		return perTick;
	}

	test("first uses that overrun the 4 ms budget wait for the next tick", async () => {
		expect(await budgetCase(5)).toEqual([[1], [2]]);
	});

	test("first uses that fill the budget exactly share one tick", async () => {
		expect(await budgetCase(4)).toEqual([[1, 2]]);
	});
});

describe("compileWhenReady with shared programs and concurrent waits", () => {
	test("a program shared by two materials keeps its wait when one of them is disposed", async () => {
		await withManualTime(async ({ tick }) => {
			const program = { isReady: () => false, usedTimes: 2, getUniforms() {} };
			const a = { currentProgram: program as object | undefined };
			const b = { currentProgram: program as object | undefined };
			const [ma, mb] = [material("a"), material("b")];
			const renderer: CompilingRenderer = {
				compile: () => new Set([ma, mb]),
				getContext: live,
				properties: { get: (m) => (m === ma ? a : b) },
			};
			let done = false;
			const compiled = compileWhenReady(renderer, nothing, camera).then(() => {
				done = true;
			});
			b.currentProgram = undefined;
			tick();
			await Promise.resolve();
			expect(done).toBe(false);
			program.isReady = () => true;
			tick();
			await compiled;
			expect(done).toBe(true);
		});
	});

	test("two waits polling in one batch of timers share the 4 ms budget", async () => {
		await withManualTime(async ({ now, ticks }) => {
			const used: number[] = [];
			const program = (id: number) => ({
				isReady: () => true,
				usedTimes: 1,
				getUniforms: () => {
					now.value += 3;
					used.push(id);
				},
			});
			const first = oneMaterialPerProgram([program(1)]);
			const second = oneMaterialPerProgram([program(2), program(3)]);
			void compileWhenReady(first.renderer, nothing, camera);
			void compileWhenReady(second.renderer, nothing, camera);
			now.value += 10;
			for (const due of ticks.splice(0)) due();
			expect(used).toEqual([1, 2]);
		});
	});

	test("a slow first use in one wait spends the budget for the next wait in the batch", async () => {
		await withManualTime(async ({ now, ticks }) => {
			const used: number[] = [];
			const program = (id: number) => ({
				isReady: () => true,
				usedTimes: 1,
				getUniforms: () => {
					now.value += 10;
					used.push(id);
				},
			});
			void compileWhenReady(
				oneMaterialPerProgram([program(1)]).renderer,
				nothing,
				camera,
			);
			void compileWhenReady(
				oneMaterialPerProgram([program(2)]).renderer,
				nothing,
				camera,
			);
			now.value += 10;
			for (const due of ticks.splice(0)) due();
			expect(used).toEqual([1]);
			now.value += 10;
			for (const due of ticks.splice(0)) due();
			expect(used).toEqual([1, 2]);
		});
	});

	test("a caller's own poll just before a timer batch leaves that batch its budget", async () => {
		await withManualTime(async ({ now, ticks }) => {
			const used: number[] = [];
			const program = (id: number, ready = true) => ({
				isReady: () => ready,
				usedTimes: 1,
				getUniforms: () => used.push(id),
			});
			void compileWhenReady(
				oneMaterialPerProgram([program(1)]).renderer,
				nothing,
				camera,
			);
			now.value += 100;
			void compileWhenReady(
				oneMaterialPerProgram([program(2, false)]).renderer,
				nothing,
				camera,
			);
			now.value += 1;
			ticks.shift()?.();
			expect(used).toEqual([1]);
		});
	});
});

describe("lightFreeRoots", () => {
	const node = (name: string, ...children: THREE.Object3D[]) => {
		const o = new Object3D();
		o.name = name;
		for (const child of children) o.add(child);
		return o;
	};
	const names = (roots: THREE.Object3D[]) => roots.map((r) => r.name);

	test("a subtree with no light is its own root", () => {
		const tree = node("ship", node("hull"), node("glass"));
		expect(names(lightFreeRoots(tree))).toEqual(["ship"]);
	});

	test("a light splits its ancestors into their light-free children", () => {
		const flood = new PointLight();
		const tree = node(
			"scene",
			node("station", node("dock"), node("hall", flood, node("floor"))),
			node("planet"),
		);
		expect(names(lightFreeRoots(tree))).toEqual(["dock", "floor", "planet"]);
	});

	test("a light alone yields nothing", () => {
		expect(lightFreeRoots(new PointLight())).toEqual([]);
	});
});

describe("a context lost while the wait polls", () => {
	const waiting = (lost: () => boolean) => {
		let firstUses = 0;
		const program = {
			ready: false,
			isReady: () => program.ready,
			getUniforms: () => {
				firstUses++;
			},
		};
		const renderer = {
			compile: () => new Set([material("a")]),
			getContext: () => ({ isContextLost: lost }),
			properties: { get: () => ({ currentProgram: program }) },
		};
		return { program, renderer, firstUses: () => firstUses };
	};

	test("ends it, without asking the dead program for its log", async () => {
		let lost = false;
		const w = waiting(() => lost);
		const compiled = compileWhenReady(w.renderer, nothing, camera);
		lost = true;
		w.program.ready = true;
		await compiled;
		expect(w.firstUses()).toBe(0);
	});

	test("ends it when the context is already a new one", async () => {
		const w = waiting(() => false);
		const compiled = compileWhenReady(w.renderer, nothing, camera);
		w.renderer.properties = { get: () => ({ currentProgram: w.program }) };
		await compiled;
		expect(w.firstUses()).toBe(0);
	});
});
