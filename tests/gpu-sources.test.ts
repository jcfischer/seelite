import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GpuSources } from "../src/gpu-sources";
import { TextureStreamer } from "../src/texture-stream";

interface Fake {
	lit: boolean;
	open: boolean;
	close(): void;
}

function graphics() {
	const made: Fake[] = [];
	const bitmap = () => {
		const one: Fake = {
			lit: true,
			open: true,
			close() {
				one.open = false;
			},
		};
		made.push(one);
		return one as unknown as ImageBitmap;
	};
	return {
		bitmap,
		made,
		open: () => made.filter((b) => b.open).length,
		die: () => {
			for (const b of made) b.lit = false;
		},
		sources: () =>
			new GpuSources({
				blank: (data) => (data as Fake).lit === false,
				standIn: () => "stand-in",
			}),
	};
}

const lit = (texture: THREE.Texture) => {
	const data = texture.source.data as Fake | null;
	return data?.lit === true && data.open;
};

describe("a graphics process that died", () => {
	test("every image is decoded again, one at a time, the old one freed first", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const textures = [0, 1, 2].map(() => new THREE.Texture(gpu.bitmap()));
		const openAtDecode: number[] = [];
		for (const t of textures)
			sources.keepImage(t.source, async () => {
				openAtDecode.push(gpu.open());
				return gpu.bitmap();
			});
		const copy = textures[0].clone();
		gpu.die();
		expect(await sources.restore()).toBe(true);
		expect(textures.map(lit)).toEqual([true, true, true]);
		expect(lit(copy)).toBe(true);
		expect(openAtDecode).toEqual([2, 2, 2]);
	});

	test("an image that waits for its turn is not uploaded blank", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const texture = new THREE.Texture(gpu.bitmap());
		let during: unknown = "not read";
		sources.keepImage(texture.source, async () => {
			during = texture.image;
			return gpu.bitmap();
		});
		gpu.die();
		await sources.restore();
		expect(during).toBeNull();
	});

	test("a second death while restoring also ends lit", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const textures = [0, 1, 2].map(() => new THREE.Texture(gpu.bitmap()));
		let again: Promise<boolean> | undefined;
		let decodes = 0;
		for (const t of textures)
			sources.keepImage(t.source, async () => {
				const fresh = gpu.bitmap();
				if (++decodes === 2) {
					gpu.die();
					again = sources.restore();
				}
				return fresh;
			});
		gpu.die();
		await sources.restore();
		expect(await again).toBe(true);
		expect(textures.map(lit)).toEqual([true, true, true]);
		expect(gpu.open()).toBe(3);
	});

	test("an image that cannot be read again is reported, and the rest come back", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const bad = new THREE.Texture(gpu.bitmap());
		const good = new THREE.Texture(gpu.bitmap());
		let offline = true;
		sources.keepImage(bad.source, async () => {
			if (offline) throw new Error("offline");
			return gpu.bitmap();
		});
		sources.keepImage(good.source, async () => gpu.bitmap());
		gpu.die();
		expect(await sources.restore()).toBe(false);
		expect(bad.image).toBe("stand-in" as unknown as HTMLImageElement);
		expect(lit(good)).toBe(true);
		offline = false;
		expect(await sources.restore()).toBe(true);
		expect(lit(bad)).toBe(true);
	});

	test("an image decoded before the death and handed over after it comes back", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const texture = new THREE.Texture(gpu.bitmap());
		gpu.die();
		await sources.restore();
		sources.keepImage(texture.source, async () => gpu.bitmap());
		await sources.settled();
		expect(lit(texture)).toBe(true);
	});
});

describe("an ordinary context loss", () => {
	test("keeps every live image and redraws what the context held", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const texture = new THREE.Texture(gpu.bitmap());
		let decodes = 0;
		sources.keepImage(texture.source, async () => {
			decodes++;
			return gpu.bitmap();
		});
		const owner = {};
		let drawn = 0;
		sources.keepDrawn(owner, () => drawn++);
		expect(await sources.restore()).toBe(true);
		expect(decodes).toBe(0);
		expect(drawn).toBe(1);
		expect(lit(texture)).toBe(true);
	});

	test("one failed redraw does not stop the others", async () => {
		const sources = graphics().sources();
		const owners = [{}, {}];
		let drawn = 0;
		sources.keepDrawn(owners[0], () => {
			throw new Error("no context");
		});
		sources.keepDrawn(owners[1], () => drawn++);
		await sources.restore();
		expect(drawn).toBe(1);
	});

	test("streamed textures are refilled one after another, after the images", async () => {
		const gpu = graphics();
		const sources = gpu.sources();
		const order: string[] = [];
		const owners = [{}, {}];
		owners.forEach((owner, i) => {
			sources.keepStream(owner, async () => {
				order.push(`start ${i}`);
				await Promise.resolve();
				order.push(`end ${i}`);
			});
		});
		const texture = new THREE.Texture(gpu.bitmap());
		sources.keepImage(texture.source, async () => {
			order.push("image");
			return gpu.bitmap();
		});
		gpu.die();
		await sources.restore();
		await sources.settled();
		expect(order).toEqual(["image", "start 0", "end 0", "start 1", "end 1"]);
	});
});

const renderer = () => {
	const rows: number[] = [];
	let lost = false;
	const gl = new Proxy(
		{ texSubImage2D: (...a: unknown[]) => rows.push(a[3] as number) },
		{
			get: (target, key) => {
				if (key === "isContextLost") return () => lost;
				return target[key as keyof typeof target] ?? (() => {});
			},
		},
	);
	return {
		rows,
		lose: (now: boolean) => {
			lost = now;
		},
		three: {
			getContext: () => gl,
			initTexture() {},
			properties: { get: () => ({ __webglTexture: {} }) },
			state: { activeTexture() {}, bindTexture() {} },
		} as unknown as THREE.WebGLRenderer,
	};
};
const picture = () => {
	const one = {
		width: 4,
		height: 64,
		open: true,
		close() {
			one.open = false;
		},
	};
	return one;
};
const bitmap = (p: ReturnType<typeof picture>) => p as unknown as ImageBitmap;

describe("the streamer after a context loss", () => {
	const streamer = () => {
		globalThis.requestAnimationFrame ??= () => 0;
		return new TextureStreamer();
	};

	test("a finished texture is filled again in place from its first row", async () => {
		const s = streamer();
		const r = renderer();
		s.attach(r.three);
		const first = s.stream(bitmap(picture()));
		s.step();
		s.step();
		const texture = await first;
		const fresh = picture();
		const again = s.refill(texture as THREE.DataTexture, async () =>
			bitmap(fresh),
		);
		await Promise.resolve();
		await Promise.resolve();
		s.step();
		s.step();
		expect(await again).toBe(texture);
		expect(r.rows).toEqual([0, 32, 0, 32]);
		expect(fresh.open).toBe(false);
	});

	test("a half-filled texture starts over, and its first promise still resolves", async () => {
		const s = streamer();
		const r = renderer();
		s.attach(r.three);
		const old = picture();
		const texture = s.allocate(bitmap(old));
		const first = s.stream(bitmap(old), true, texture);
		s.step();
		r.lose(true);
		s.step();
		expect(r.rows).toEqual([0]);
		r.lose(false);
		s.interrupt();
		s.step();
		expect(r.rows).toEqual([0]);
		const again = s.refill(texture, async () => bitmap(picture()));
		await Promise.resolve();
		await Promise.resolve();
		s.step();
		s.step();
		expect(await first).toBe(texture);
		expect(await again).toBe(texture);
		expect(r.rows).toEqual([0, 0, 32]);
		expect(old.open).toBe(false);
	});
});

describe("streamed textures through the owner and the streamer together", () => {
	const setup = () => {
		globalThis.requestAnimationFrame ??= () => 0;
		const s = new TextureStreamer();
		const r = renderer();
		s.attach(r.three);
		const sources = graphics().sources();
		sources.keepDrawn(s, () => s.interrupt());
		const keep = () => {
			const texture = s.allocate(bitmap(picture()));
			sources.keepStream(texture, () =>
				s.refill(texture, async () => bitmap(picture())),
			);
			return texture;
		};
		const drain = async (rounds: number) => {
			for (let i = 0; i < rounds; i++) {
				await new Promise((r) => setTimeout(r));
				s.step();
			}
		};
		return { s, sources, keep, drain };
	};

	test("one finished and one half-filled both come back", async () => {
		const { s, sources, keep, drain } = setup();
		const [a, b] = [keep(), keep()];
		const first = s.stream(bitmap(picture()), true, a);
		s.step();
		s.step();
		await first;
		const second = s.stream(bitmap(picture()), true, b);
		s.step();
		await sources.restore();
		await drain(12);
		expect(s.pendingStrips).toBe(0);
		expect(await second).toBe(b);
		await sources.settled();
	});

	test("a second loss in the middle of a refill still ends filled", async () => {
		const { s, sources, keep, drain } = setup();
		const texture = keep();
		const first = s.stream(bitmap(picture()), true, texture);
		s.step();
		await sources.restore();
		await drain(1);
		await sources.restore();
		await drain(12);
		expect(s.pendingStrips).toBe(0);
		expect(await first).toBe(texture);
		await sources.settled();
	});

	test("a decode that fails after its job is done removes nothing else", async () => {
		const { s, drain } = setup();
		const [a, b] = [picture(), picture()];
		const done = s.allocate(bitmap(a));
		const first = s.stream(bitmap(a), true, done);
		let fail!: (e: Error) => void;
		void s.refill(done, () => new Promise((_, no) => (fail = no)));
		s.step();
		s.step();
		await first;
		const other = s.stream(bitmap(b));
		fail(new Error("offline"));
		await drain(4);
		expect(s.pendingStrips).toBe(0);
		await other;
	});
});

describe("every source whose pixels live only in the graphics process", () => {
	const WORKBENCH = new Set([
		"courier-cockpit-viewer.ts",
		"coriolis-spike-viewer.ts",
		"model-viewer.ts",
	]);
	const root = join(import.meta.dir, "../src");
	const files = readdirSync(root, { recursive: true, encoding: "utf8" })
		.filter((f) => f.endsWith(".ts") && !WORKBENCH.has(f))
		.map((f) => ({ name: f, text: readFileSync(join(root, f), "utf8") }));
	const holding = (pattern: RegExp) =>
		files.filter((f) => pattern.test(f.text));

	test("a model is loaded only by the loader that keeps its images", () => {
		expect(holding(/new GLTFLoader\(/).map((f) => f.name)).toEqual([
			"gltf-loader.ts",
		]);
	});

	test("a canvas texture is made only by the helper that keeps its redraw", () => {
		expect(holding(/new THREE\.CanvasTexture\(/).map((f) => f.name)).toEqual([
			"gpu-sources.ts",
		]);
	});

	test("a bitmap is decoded only where it is kept", () => {
		expect(
			holding(/new THREE\.ImageBitmapLoader\(|createImageBitmap\(/)
				.map((f) => f.name)
				.sort(),
		).toEqual(["gpu-sources.ts"]);
	});
});
