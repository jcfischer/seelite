import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { HeldTextures } from "../src/held-textures";

const turns = async (n = 12) => {
	for (let i = 0; i < n; i++) await Promise.resolve();
};

function bench() {
	const live = new Set<THREE.Texture>();
	const shown = new Map<string, THREE.Texture | null>();
	const started: string[] = [];
	const pending = new Map<
		string,
		{ finish: () => void; fail: () => void; signal: AbortSignal }
	>();
	const held = new HeldTextures<string>(
		(key, signal) =>
			new Promise((resolve, reject) => {
				started.push(key);
				pending.set(key, {
					signal,
					finish: () => {
						const texture = new THREE.Texture();
						live.add(texture);
						texture.addEventListener("dispose", () => live.delete(texture));
						resolve(texture);
					},
					fail: () => reject(new Error("no such file")),
				});
			}),
	);
	held.show = (key, texture) => shown.set(key, texture);
	const finish = async (key: string) => {
		const load = pending.get(key);
		pending.delete(key);
		load?.finish();
		await turns();
	};
	return { held, live, shown, started, pending, finish };
}

describe("textures held only while something draws them", () => {
	test("nothing is loaded until a yard asks", async () => {
		const { held, started } = bench();
		await turns();
		expect(started).toEqual([]);
		expect(held.idle).toBe(true);
	});

	test("two yards of one form share a texture, freed with the last of them", async () => {
		const { held, live, shown, started, finish } = bench();
		const first = held.hold("a");
		const second = held.hold("a");
		await turns();
		await finish("a");
		await Promise.all([first.ready, second.ready]);
		expect(started).toEqual(["a"]);
		expect(live.size).toBe(1);
		first.release();
		first.release();
		await turns();
		expect(live.size).toBe(1);
		second.release();
		await turns();
		expect(live.size).toBe(0);
		expect(shown.get("a")).toBeNull();
	});

	test("a form that the next system also has is neither freed nor loaded again", async () => {
		const { held, live, started, finish } = bench();
		const old = held.hold("a");
		await turns();
		await finish("a");
		const [texture] = live;
		old.release();
		held.hold("a");
		await turns();
		expect([...live]).toEqual([texture]);
		expect(started).toEqual(["a"]);
	});

	test("the old texture is freed before the next one is loaded", async () => {
		const { held, live, started, finish } = bench();
		const old = held.hold("a");
		await turns();
		await finish("a");
		const liveAtStart: number[] = [];
		const push = started.push.bind(started);
		started.push = (key) => {
			liveAtStart.push(live.size);
			return push(key);
		};
		held.hold("b");
		old.release();
		await turns();
		expect(liveAtStart).toEqual([0]);
	});

	test("two forms are loaded one after the other", async () => {
		const { held, started, finish } = bench();
		held.hold("a");
		held.hold("b");
		await turns();
		expect(started).toEqual(["a"]);
		await finish("a");
		expect(started).toEqual(["a", "b"]);
		expect(held.idle).toBe(false);
		await finish("b");
		expect(held.idle).toBe(true);
	});

	test("a load nobody wants any more is stopped, and its late texture freed", async () => {
		const { held, live, shown, pending, finish } = bench();
		const gone = held.hold("a");
		await turns();
		gone.release();
		await gone.ready;
		await turns();
		expect(pending.get("a")?.signal.aborted).toBe(true);
		await finish("a");
		expect(live.size).toBe(0);
		expect(shown.get("a") ?? null).toBeNull();
	});

	test("a form asked for again while its stopped load ends is loaded anew", async () => {
		const { held, live, started, finish } = bench();
		held.hold("a").release();
		const first = held.hold("a");
		await turns();
		first.release();
		await turns();
		held.hold("a");
		await finish("a");
		await finish("a");
		expect(started).toEqual(["a", "a"]);
		expect(live.size).toBe(1);
	});

	test("a failed load leaves the yard dark without blocking it, and the next yard tries again", async () => {
		const { held, started, pending, finish } = bench();
		const warn = console.warn;
		const said: string[] = [];
		console.warn = (text: string) => said.push(text);
		try {
			const yard = held.hold("a");
			await turns();
			pending.get("a")?.fail();
			await yard.ready;
			await turns();
			expect(started).toEqual(["a"]);
			expect(held.idle).toBe(true);
			expect(said).toEqual(["held-textures: a was not loaded"]);
			yard.release();
			await turns();
			held.hold("a");
			await turns();
			await finish("a");
			expect(started).toEqual(["a", "a"]);
			expect(held.texture("a")).toBeInstanceOf(THREE.Texture);
		} finally {
			console.warn = warn;
		}
	});

	test("a stopped load that ends in an error does not count as a failure", async () => {
		const { held, started, pending, finish } = bench();
		const gone = held.hold("a");
		await turns();
		gone.release();
		await turns();
		const back = held.hold("a");
		pending.get("a")?.fail();
		await turns();
		expect(started).toEqual(["a", "a"]);
		await finish("a");
		await back.ready;
		expect(held.texture("a")).toBeInstanceOf(THREE.Texture);
	});

	test("settled waits for a load, a free and a stopped load, and for nothing else", async () => {
		const { held, finish } = bench();
		const settles = async (act: () => Promise<void>) => {
			let done = false;
			void held.settled().then(() => {
				done = true;
			});
			await turns();
			const before = done;
			await act();
			await turns();
			return [before, done];
		};
		const nothing = async () => {};
		expect(await settles(nothing)).toEqual([true, true]);

		const yard = held.hold("a");
		expect(held.idle).toBe(false);
		await turns();
		expect(await settles(() => finish("a"))).toEqual([false, true]);

		yard.release();
		expect(held.idle).toBe(false);
		await turns();
		expect(held.idle).toBe(true);

		const gone = held.hold("b");
		await turns();
		gone.release();
		await turns();
		expect(held.idle).toBe(false);
		expect(await settles(() => finish("b"))).toEqual([false, true]);
	});

	test("repeated jumps leave no more textures than one visit", async () => {
		const { held, live, finish } = bench();
		let here = [held.hold("a")];
		await turns();
		await finish("a");
		for (const forms of [["b", "c"], [], ["a"], ["a", "b"], ["c"], ["a"]]) {
			for (const lease of here) lease.release();
			here = forms.map((form) => held.hold(form));
			await turns();
			for (const form of forms) await finish(form);
			expect(live.size).toBe(forms.length);
		}
	});
});
