import { expect, test } from "bun:test";
import * as THREE from "three";
import { nebulaBakeStrips, startNebulaBake } from "../src/nebula-bake";

test("arrival strips cover each row once and bound each draw to 16384 pixels", () => {
	for (const width of [512, 1024, 2048, 4096]) {
		let next = 0;
		for (const strip of nebulaBakeStrips(width, width / 2)) {
			expect(strip.y).toBe(next);
			expect(strip.height * width).toBeLessThanOrEqual(16384);
			expect(strip.height).toBeGreaterThan(0);
			next += strip.height;
		}
		expect(next).toBe(width / 2);
	}
});

const FRAMEBUFFER = 0x8d40;
const FRAMEBUFFER_COMPLETE = 0x8cd5;

function stubRenderer(status: number) {
	const calls = { status: [] as number[], renders: 0 };
	const gl = {
		FRAMEBUFFER,
		FRAMEBUFFER_COMPLETE,
		isContextLost: () => false,
		checkFramebufferStatus: () => {
			calls.status.push(calls.renders);
			return status;
		},
	};
	const renderer = {
		extensions: { has: () => true },
		xr: { enabled: false },
		autoClear: true,
		getContext: () => gl,
		getRenderTarget: () => null,
		getActiveCubeFace: () => 0,
		getActiveMipmapLevel: () => 0,
		getViewport: (v: THREE.Vector4) => v,
		getScissor: (v: THREE.Vector4) => v,
		getScissorTest: () => false,
		setRenderTarget() {},
		setViewport() {},
		setScissor() {},
		setScissorTest() {},
		render() {
			calls.renders++;
		},
	} as unknown as THREE.WebGLRenderer;
	return { renderer, calls };
}

async function bake(status: number) {
	const frames: FrameRequestCallback[] = [];
	const raf = globalThis.requestAnimationFrame;
	const caf = globalThis.cancelAnimationFrame;
	globalThis.requestAnimationFrame = (step) => frames.push(step);
	globalThis.cancelAnimationFrame = () => {};
	try {
		const { renderer, calls } = stubRenderer(status);
		const job = startNebulaBake(
			renderer,
			new THREE.Texture(),
			{
				worldSeed: 1,
				galaxy: 0,
				record: { seed: 7, pos: { x: 0, y: 0, z: 0 } },
			},
			{ width: 512, gain: 1 },
		);
		while (frames.length) frames.shift()!(0);
		return { target: await job.ready, calls, strips: job.stats.strips };
	} finally {
		globalThis.requestAnimationFrame = raf;
		globalThis.cancelAnimationFrame = caf;
	}
}

test("the bake asks the GPU for framebuffer completeness once, after its last strip, not on every frame (#1663)", async () => {
	const { target, calls, strips } = await bake(FRAMEBUFFER_COMPLETE);
	expect(strips).toBe(nebulaBakeStrips(512, 256).length);
	expect(calls.status).toEqual([strips]);
	expect(target).not.toBeNull();
	target?.dispose();
});

test("an incomplete target still yields no sky", async () => {
	const { target, calls } = await bake(0);
	expect(calls.status).toHaveLength(1);
	expect(target).toBeNull();
});
