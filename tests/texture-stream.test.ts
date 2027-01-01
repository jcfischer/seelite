import { describe, expect, test } from "bun:test";
import type * as THREE from "three";
import { GpuSources } from "../src/gpu-sources";
import {
	isStreamedTexture,
	STREAM_ROWS,
	streamedTexture,
	stripBands,
	TextureStreamer,
} from "../src/texture-stream";

const stubRenderer = () =>
	({
		getContext: () =>
			new Proxy(
				{},
				{ get: (_, key) => (key === "isContextLost" ? () => false : () => 0) },
			),
		initTexture() {},
		properties: { get: () => ({ __webglTexture: {} }) },
		state: { activeTexture() {}, bindTexture() {} },
	}) as unknown as THREE.WebGLRenderer;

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

describe("streamedTexture", () => {
	const setup = () => {
		globalThis.requestAnimationFrame ??= () => 0;
		const made: { open: boolean }[] = [];
		const decode = async () => {
			const picture = {
				width: 64,
				height: 64,
				open: true,
				close() {
					this.open = false;
				},
			};
			made.push(picture);
			return picture as unknown as ImageBitmap;
		};
		const streamer = new TextureStreamer();
		const sources = new GpuSources({ blank: () => false, standIn: () => null });
		return { made, decode, streamer, sources };
	};
	const turns = async () => {
		for (let i = 0; i < 8; i++) await Promise.resolve();
	};

	test("nothing is decoded before a renderer is attached", async () => {
		const { made, decode, streamer, sources } = setup();
		void streamedTexture(decode, undefined, streamer, sources);
		await turns();
		expect(made).toEqual([]);
		streamer.attach(stubRenderer());
		await turns();
		expect(made.length).toBe(1);
		expect(streamer.pendingStrips).toBe(2);
	});

	test("a load that waits for a renderer can be stopped", async () => {
		const { made, decode, streamer, sources } = setup();
		const stop = new AbortController();
		const ended = streamedTexture(decode, stop.signal, streamer, sources).then(
			() => "filled",
			() => "stopped",
		);
		await turns();
		stop.abort();
		expect(await ended).toBe("stopped");
		streamer.attach(stubRenderer());
		await turns();
		expect(made).toEqual([]);
	});

	test("a filled texture closes its bitmap and comes back after a loss", async () => {
		const { made, decode, streamer, sources } = setup();
		streamer.attach(stubRenderer());
		const filling = streamedTexture(decode, undefined, streamer, sources);
		await turns();
		streamer.step();
		streamer.step();
		const texture = await filling;
		expect(isStreamedTexture(texture)).toBe(true);
		expect(made[0].open).toBe(false);
		await sources.restore();
		await turns();
		expect(made.length).toBe(2);
		expect(streamer.pendingStrips).toBe(2);
	});

	test("a freed texture does not come back after a loss", async () => {
		const { made, decode, streamer, sources } = setup();
		streamer.attach(stubRenderer());
		const filling = streamedTexture(decode, undefined, streamer, sources);
		await turns();
		streamer.step();
		streamer.step();
		(await filling).dispose();
		await sources.restore();
		await sources.settled();
		expect(made.length).toBe(1);
		expect(streamer.pendingStrips).toBe(0);
	});

	test("a texture freed while it is filled again stops, and frees its bitmap", async () => {
		const { made, decode, streamer, sources } = setup();
		streamer.attach(stubRenderer());
		const filling = streamedTexture(decode, undefined, streamer, sources);
		await turns();
		streamer.step();
		streamer.step();
		const texture = await filling;
		await sources.restore();
		await turns();
		streamer.step();
		texture.dispose();
		await sources.settled();
		expect(streamer.pendingStrips).toBe(0);
		expect(made.map((m) => m.open)).toEqual([false, false]);
	});

	test("a stopped fill frees its texture and its bitmap at once", async () => {
		const { made, decode, streamer, sources } = setup();
		const freed: unknown[] = [];
		const allocate = streamer.allocate.bind(streamer);
		streamer.allocate = (bitmap) => {
			const texture = allocate(bitmap);
			texture.addEventListener("dispose", () => freed.push(texture));
			return texture;
		};
		streamer.attach(stubRenderer());
		const stop = new AbortController();
		const filling = streamedTexture(decode, stop.signal, streamer, sources);
		const ended = filling.then(
			() => "filled",
			() => "stopped",
		);
		await turns();
		streamer.step();
		stop.abort();
		expect(await ended).toBe("stopped");
		expect(freed.length).toBe(1);
		expect(made[0].open).toBe(false);
		expect(streamer.pendingStrips).toBe(0);
	});

	test("an image decoded across a loss is decoded again, not drawn blank", async () => {
		const { made, decode, streamer, sources } = setup();
		streamer.attach(stubRenderer());
		const across = async () => {
			const bitmap = await decode();
			if (made.length === 1) void sources.restore();
			return bitmap;
		};
		void streamedTexture(across, undefined, streamer, sources);
		await turns();
		await turns();
		expect(made.map((m) => m.open)).toEqual([false, true]);
		expect(streamer.pendingStrips).toBe(2);
	});
});
