import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import {
	gpuTexture,
	isStreamedTexture,
	STREAM_ROWS,
	stripBands,
	TextureStreamer,
} from "../src/texture-stream";

const bitmap = (width: number, height: number) =>
	({ width, height, close() {} }) as unknown as ImageBitmap;

const noDecode = () => Promise.reject(new Error("not decoded again"));

describe("stripBands", () => {
	test("covers every row once, in order, in bands no taller than the limit", () => {
		for (const height of [1, 31, 32, 33, 4096, 4100]) {
			const bands = stripBands(height);
			let next = 0;
			for (const band of bands) {
				expect(band.y).toBe(next);
				expect(band.rows).toBeGreaterThan(0);
				expect(band.rows).toBeLessThanOrEqual(STREAM_ROWS);
				next += band.rows;
			}
			expect(next).toBe(height);
		}
	});

	test("a 4096-wide strip is 512 KB of RGBA", () => {
		expect(4096 * STREAM_ROWS * 4).toBe(512 * 1024);
	});
});

describe("gpuTexture before a renderer is attached", () => {
	test("hands the bitmap over whole, unflipped and sRGB, and replaces nothing yet", async () => {
		const streamer = new TextureStreamer();
		const replaced: unknown[] = [];
		const texture = await gpuTexture(
			bitmap(64, 64),
			(from, to) => replaced.push([from, to]),
			noDecode,
			streamer,
		);
		expect(texture.image.width).toBe(64);
		expect(texture.flipY).toBe(false);
		expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
		expect(isStreamedTexture(texture)).toBe(false);
		expect(streamer.pendingStrips).toBe(0);
		expect(replaced).toEqual([]);
	});

	test("a texture drawn whole before the renderer arrives is never replaced", async () => {
		const streamer = new TextureStreamer();
		const replaced: unknown[] = [];
		const texture = await gpuTexture(
			bitmap(64, 64),
			(from, to) => replaced.push([from, to]),
			noDecode,
			streamer,
		);
		(texture.onUpdate as (() => void) | undefined)?.();
		streamer.attach({} as THREE.WebGLRenderer);
		await Promise.resolve();
		await Promise.resolve();
		expect(streamer.pendingStrips).toBe(0);
		expect(replaced).toEqual([]);
	});
});

describe("gpuTexture once its streamed copy replaces the whole texture", () => {
	test("the bitmap is closed and the whole texture disposed after the swap", async () => {
		let closed = false;
		const source = {
			width: 64,
			height: 64,
			close: () => {
				closed = true;
			},
		} as unknown as ImageBitmap;
		const copy = new THREE.Texture();
		const streamer = {
			attached: false,
			whenAttached: () => Promise.resolve(),
			allocate: () => new THREE.DataTexture(),
			stream: () => Promise.resolve(copy),
		} as unknown as TextureStreamer;
		const swaps: THREE.Texture[] = [];
		let disposed = false;
		const whole = await gpuTexture(
			source,
			(_from, to) => {
				swaps.push(to);
				expect(closed).toBe(false);
			},
			noDecode,
			streamer,
		);
		whole.addEventListener("dispose", () => {
			disposed = true;
		});
		for (let i = 0; i < 4; i++) await Promise.resolve();
		expect(swaps).toEqual([copy]);
		expect(closed).toBe(true);
		expect(disposed).toBe(true);
	});
});
