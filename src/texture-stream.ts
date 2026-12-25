import * as THREE from "three";

/** 32 rows of a 4096-wide RGBA image: 512 KB per upload call. */
export const STREAM_ROWS = 32;

/** Decode off the main thread, and leave the pixels exactly as stored. */
export const RAW_BITMAP: ImageBitmapOptions = {
	imageOrientation: "none",
	premultiplyAlpha: "none",
	colorSpaceConversion: "none",
};

/** Fetch and decode an image of the bundle into an `ImageBitmap`. */
export function decodeBitmap(url: string): Promise<ImageBitmap> {
	return new THREE.ImageBitmapLoader()
		.setOptions(RAW_BITMAP)
		.loadAsync(url) as Promise<ImageBitmap>;
}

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
	bitmap: ImageBitmap;
	close: boolean;
	texture: THREE.DataTexture;
	bands: { y: number; rows: number }[];
	next: number;
	resolve: (texture: THREE.Texture) => void;
	reject: (error: unknown) => void;
}

function streamTarget(bitmap: ImageBitmap): THREE.DataTexture {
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

	stream(bitmap: ImageBitmap, close = true): Promise<THREE.Texture> {
		return new Promise((resolve, reject) => {
			this.jobs.push({
				bitmap,
				close,
				texture: streamTarget(bitmap),
				bands: stripBands(bitmap.height),
				next: 0,
				resolve,
				reject,
			});
			this.schedule();
		});
	}

	step(): boolean {
		const renderer = this.renderer;
		const job = this.jobs[0];
		if (!renderer || !job) return this.jobs.length > 0;
		try {
			this.upload(renderer, job);
		} catch (error) {
			this.jobs.shift();
			if (job.close) job.bitmap.close();
			job.texture.dispose();
			job.reject(error);
			return this.jobs.length > 0;
		}
		if (job.next === job.bands.length) {
			this.jobs.shift();
			if (job.close) job.bitmap.close();
			job.resolve(job.texture);
		}
		return this.jobs.length > 0;
	}

	private upload(renderer: THREE.WebGLRenderer, job: Job): void {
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
		gl.pixelStorei(gl.UNPACK_ROW_LENGTH, job.bitmap.width);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, band.y);
		try {
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				band.y,
				job.bitmap.width,
				band.rows,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				job.bitmap,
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

/**
 * `bitmap` as a texture the GPU already holds when the promise resolves.
 *
 * Before a renderer is attached (a boot-time install) nothing can stream, so
 * the bitmap is handed over whole, and `replace` is called with a streamed
 * copy once one exists, if nothing has drawn the whole one by then. A whole
 * texture that was drawn first has paid its upload; the copy is dropped.
 */
export function gpuTexture(
	bitmap: ImageBitmap,
	replace: (from: THREE.Texture, to: THREE.Texture) => void,
	streamer: TextureStreamer = textureStreamer,
): Promise<THREE.Texture> {
	if (streamer.attached) return streamer.stream(bitmap);
	const whole = new THREE.Texture(bitmap);
	whole.flipY = false;
	whole.colorSpace = THREE.SRGBColorSpace;
	whole.needsUpdate = true;
	let uploaded = false;
	whole.onUpdate = () => {
		uploaded = true;
	};
	void streamer
		.whenAttached()
		.then(() => (uploaded ? null : streamer.stream(bitmap, false)))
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
