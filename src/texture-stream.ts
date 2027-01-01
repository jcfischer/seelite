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
	close: boolean;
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

	whenAttached(): Promise<void> {
		if (this.renderer) return Promise.resolve();
		return new Promise((resolve) => this.waiting.push(resolve));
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
		close = true,
		texture = this.allocate(bitmap),
	): Promise<THREE.Texture> {
		return this.queue(texture, bitmap, close).done;
	}

	interrupt(): void {
		for (const job of this.jobs) {
			if (job.close) job.bitmap?.close();
			job.bitmap = null;
			job.next = 0;
		}
	}

	async refill(
		texture: THREE.DataTexture,
		decode: () => Promise<ImageBitmap>,
	): Promise<THREE.Texture> {
		const job =
			this.jobs.find((j) => j.texture === texture) ??
			this.queue(texture, null, true);
		const turn = ++job.turn;
		const current = () => turn === job.turn && this.jobs.includes(job);
		try {
			const bitmap = await decode();
			if (!current()) {
				bitmap.close();
				return job.done;
			}
			if (job.close) job.bitmap?.close();
			job.bitmap = bitmap;
			job.close = true;
			job.next = 0;
		} catch (error) {
			if (current()) {
				this.remove(job);
				job.reject(error);
			}
		}
		return job.done;
	}

	private remove(job: Job): void {
		this.jobs.splice(this.jobs.indexOf(job), 1);
	}

	private queue(
		texture: THREE.DataTexture,
		bitmap: ImageBitmap | null,
		close: boolean,
	): Job {
		let resolve!: Job["resolve"];
		let reject!: Job["reject"];
		const done = new Promise<THREE.Texture>((yes, no) => {
			resolve = yes;
			reject = no;
		});
		const { height } = texture.image;
		const job: Job = {
			bitmap,
			close,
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
			if (job.close) bitmap.close();
			job.texture.dispose();
			job.reject(error);
			return this.jobs.length > 0;
		}
		if (job.next === job.bands.length) {
			this.remove(job);
			if (job.close) bitmap.close();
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
 * `bitmap` as a texture the GPU already holds when the promise resolves.
 *
 * Before a renderer is attached (a boot-time install) nothing can stream, so
 * the bitmap is handed over whole, and `replace` is called with a streamed
 * copy once one exists, if nothing has drawn the whole one by then. A whole
 * texture that was drawn first has paid its upload; the copy is dropped.
 *
 * `decode` reads the same image again after a lost context, for either form.
 */
export function gpuTexture(
	bitmap: ImageBitmap,
	replace: (from: THREE.Texture, to: THREE.Texture) => void,
	decode: () => Promise<ImageBitmap>,
	streamer: TextureStreamer = textureStreamer,
	sources: GpuSources = gpuSources,
): Promise<THREE.Texture> {
	const stream = (from: ImageBitmap, close: boolean) => {
		const texture = streamer.allocate(from);
		const held = new WeakRef(texture);
		sources.keepStream(texture, async () => {
			const kept = held.deref();
			if (kept) await streamer.refill(kept, decode);
		});
		return streamer.stream(from, close, texture);
	};
	if (streamer.attached) return stream(bitmap, true);
	const whole = new THREE.Texture(bitmap);
	whole.flipY = false;
	whole.colorSpace = THREE.SRGBColorSpace;
	whole.needsUpdate = true;
	sources.keepImage(whole.source, decode);
	let uploaded = false;
	whole.onUpdate = () => {
		uploaded = true;
	};
	void streamer
		.whenAttached()
		.then(() => (uploaded ? null : stream(bitmap, false)))
		.then((copy) => {
			if (!copy) return;
			if (uploaded) {
				copy.dispose();
				return;
			}
			replace(whole, copy);
			whole.dispose();
			bitmap.close();
		})
		.catch((error) => console.warn("texture-stream: no streamed copy", error));
	return Promise.resolve(whole);
}
