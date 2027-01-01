import * as THREE from "three";
import { type GpuSources, gpuSources } from "./gpu-sources";

/** 32 rows of a 4096-wide RGBA image: 512 KB per upload call. */
export const STREAM_ROWS = 32;

/** The row bands a bitmap of `height` rows is streamed in, top to bottom. */
export function stripBands(
	height: number,
	rows = STREAM_ROWS,
): { y: number; rows: number }[] {
	const bands: { y: number; rows: number }[] = [];
	for (let y = 0; y < height; y += rows)
		bands.push({ y, rows: Math.min(rows, height - y) });
	return bands;
}

/** Whether `texture` was filled by the streamer. Its pixels live only on the
 *  GPU, so a `needsUpdate` would upload nothing and must not be set. */
export function isStreamedTexture(texture: THREE.Texture): boolean {
	return texture.userData.streamed === true;
}

interface Job {
	bitmap: ImageBitmap | null;
	texture: THREE.DataTexture;
	bands: { y: number; rows: number }[];
	next: number;
	turn: number;
	done: Promise<THREE.Texture>;
	resolve: (texture: THREE.Texture) => void;
	reject: (error: unknown) => void;
}

function streamTarget(bitmap: {
	width: number;
	height: number;
}): THREE.DataTexture {
	const texture = new THREE.DataTexture(
		null,
		bitmap.width,
		bitmap.height,
		THREE.RGBAFormat,
		THREE.UnsignedByteType,
	);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.flipY = false;
	texture.generateMipmaps = true;
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.source.dataReady = false;
	texture.userData.streamed = true;
	texture.needsUpdate = true;
	return texture;
}

/**
 * Fills textures from bitmaps, one 512 KB strip per frame, on one renderer.
 * A 4096-square image uploaded whole held the main thread for 120 ms as a
 * bitmap and up to 365 ms as an image element; strips of up to 64 rows read
 * out of the whole bitmap held it for at most 0.5 ms, while 128-row strips,
 * cropped bitmaps and pixel rows each stalled about 30 ms once per image
 * (docs/receipts/smooth-system-entry.md).
 */
export class TextureStreamer {
	private renderer: THREE.WebGLRenderer | null = null;
	private readonly jobs: Job[] = [];
	private frame: number | null = null;
	private readonly waiting: (() => void)[] = [];

	attach(renderer: THREE.WebGLRenderer): void {
		this.renderer = renderer;
		for (const resolve of this.waiting.splice(0)) resolve();
		this.schedule();
	}

	whenAttached(signal?: AbortSignal): Promise<void> {
		if (this.renderer) return Promise.resolve();
		return new Promise((resolve, reject) => {
			this.waiting.push(resolve);
			signal?.addEventListener("abort", () => reject(signal.reason), {
				once: true,
			});
		});
	}

	get attached(): boolean {
		return this.renderer !== null;
	}

	get pendingStrips(): number {
		return this.jobs.reduce((n, job) => n + job.bands.length - job.next, 0);
	}

	allocate(bitmap: ImageBitmap): THREE.DataTexture {
		return streamTarget(bitmap);
	}

	stream(
		bitmap: ImageBitmap,
		texture = this.allocate(bitmap),
	): Promise<THREE.Texture> {
		return this.queue(texture, bitmap).done;
	}

	interrupt(): void {
		for (const job of this.jobs) {
			job.bitmap?.close();
			job.bitmap = null;
			job.next = 0;
		}
	}

	async refill(
		texture: THREE.DataTexture,
		decode: () => Promise<ImageBitmap>,
	): Promise<THREE.Texture> {
		const job =
			this.jobs.find((j) => j.texture === texture) ?? this.queue(texture, null);
		const turn = ++job.turn;
		const current = () => turn === job.turn && this.jobs.includes(job);
		try {
			const bitmap = await decode();
			if (!current()) {
				bitmap.close();
				return job.done;
			}
			job.bitmap?.close();
			job.bitmap = bitmap;
			job.next = 0;
		} catch (error) {
			if (current()) {
				this.remove(job);
				job.reject(error);
			}
		}
		return job.done;
	}

	cancel(texture: THREE.Texture): void {
		const job = this.jobs.find((j) => j.texture === texture);
		if (!job) return;
		this.remove(job);
		job.bitmap?.close();
		job.resolve(job.texture);
	}

	private remove(job: Job): void {
		this.jobs.splice(this.jobs.indexOf(job), 1);
	}

	private queue(texture: THREE.DataTexture, bitmap: ImageBitmap | null): Job {
		let resolve!: Job["resolve"];
		let reject!: Job["reject"];
		const done = new Promise<THREE.Texture>((yes, no) => {
			resolve = yes;
			reject = no;
		});
		const { height } = texture.image;
		const job: Job = {
			bitmap,
			texture,
			bands: stripBands(height),
			next: 0,
			turn: 0,
			done,
			resolve,
			reject,
		};
		this.jobs.push(job);
		this.schedule();
		return job;
	}

	step(): boolean {
		const renderer = this.renderer;
		const job = this.jobs.find((j) => j.bitmap);
		if (!renderer || !job?.bitmap || renderer.getContext().isContextLost())
			return this.jobs.length > 0;
		const { bitmap } = job;
		try {
			this.upload(renderer, job, bitmap);
		} catch (error) {
			this.remove(job);
			bitmap.close();
			job.texture.dispose();
			job.reject(error);
			return this.jobs.length > 0;
		}
		if (job.next === job.bands.length) {
			this.remove(job);
			bitmap.close();
			job.resolve(job.texture);
		}
		return this.jobs.length > 0;
	}

	private upload(
		renderer: THREE.WebGLRenderer,
		job: Job,
		bitmap: ImageBitmap,
	): void {
		const gl = renderer.getContext() as WebGL2RenderingContext;
		if (job.next === 0) renderer.initTexture(job.texture);
		const handle = (
			renderer.properties.get(job.texture) as {
				__webglTexture?: WebGLTexture;
			}
		).__webglTexture;
		if (!handle) throw new Error("texture-stream: texture was not allocated");
		const band = job.bands[job.next];
		renderer.state.activeTexture(gl.TEXTURE0);
		renderer.state.bindTexture(gl.TEXTURE_2D, handle);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
		gl.pixelStorei(gl.UNPACK_ROW_LENGTH, bitmap.width);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, band.y);
		try {
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				band.y,
				bitmap.width,
				band.rows,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				bitmap,
			);
		} finally {
			gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
			gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
		}
		job.next++;
		if (job.next === job.bands.length) gl.generateMipmap(gl.TEXTURE_2D);
	}

	private schedule(): void {
		if (this.frame !== null || !this.renderer || !this.jobs.length) return;
		const tick = () => {
			this.frame = null;
			if (this.step()) this.schedule();
		};
		this.frame = requestAnimationFrame(tick);
	}
}

/** The game's streamer: the Game attaches its renderer at construction. */
export const textureStreamer = new TextureStreamer();
gpuSources.keepDrawn(textureStreamer, () => textureStreamer.interrupt());

/**
 * An image as a texture the GPU already holds when the promise resolves.
 *
 * Nothing is decoded before a renderer is attached, so no bitmap waits for
 * one. `decode` reads the same image again after a lost context. Disposing of
 * the texture, or `signal`, stops a fill that is still running, and a texture
 * that is gone does not come back with the next context. An
 * image that was decoded while a context was lost would be blank, so it is
 * decoded again.
 */
export async function streamedTexture(
	decode: () => Promise<ImageBitmap>,
	signal?: AbortSignal,
	streamer: TextureStreamer = textureStreamer,
	sources: GpuSources = gpuSources,
): Promise<THREE.Texture> {
	await streamer.whenAttached(signal);
	signal?.throwIfAborted();
	const bitmap = await sources.decodeWhole(decode);
	if (signal?.aborted) bitmap.close();
	signal?.throwIfAborted();
	const texture = streamer.allocate(bitmap);
	const held = new WeakRef(texture);
	sources.keepStream(texture, async () => {
		const kept = held.deref();
		if (kept) await streamer.refill(kept, decode);
	});
	texture.addEventListener("dispose", () => {
		sources.forget(texture);
		streamer.cancel(texture);
	});
	signal?.addEventListener("abort", () => texture.dispose(), { once: true });
	await streamer.stream(bitmap, texture);
	signal?.throwIfAborted();
	return texture;
}
