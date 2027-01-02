import * as THREE from "three";

/** Decode off the main thread, and leave the pixels exactly as stored. */
export const RAW_BITMAP: ImageBitmapOptions = {
	imageOrientation: "none",
	premultiplyAlpha: "none",
	colorSpaceConversion: "none",
};

/** Read an image of the bundle, or one held encoded, into an `ImageBitmap`. */
export function decodeBitmap(from: string | Blob): Promise<ImageBitmap> {
	if (typeof from !== "string") return createImageBitmap(from, RAW_BITMAP);
	return new THREE.ImageBitmapLoader()
		.setOptions({ ...RAW_BITMAP })
		.loadAsync(from) as Promise<ImageBitmap>;
}

type Entry =
	| { kind: "image"; decode: () => Promise<ImageBitmap>; lost: boolean }
	| { kind: "drawn"; redraw: () => void }
	| { kind: "stream"; refill: () => Promise<unknown> };

/** How a picture is told from a blank one, and what stands in for one that
 *  could not be read again. Replaced in tests, which have no canvas. */
export interface PictureTools {
	blank: (data: unknown) => boolean;
	standIn: () => unknown;
}

let sampler: CanvasRenderingContext2D | null = null;

const browserTools: PictureTools = {
	blank(data) {
		if (typeof ImageBitmap === "undefined" || !(data instanceof ImageBitmap))
			return false;
		sampler ??= Object.assign(document.createElement("canvas"), {
			width: 1,
			height: 1,
		}).getContext("2d", { willReadFrequently: true });
		if (!sampler || data.width === 0) return true;
		sampler.clearRect(0, 0, 1, 1);
		sampler.drawImage(
			data,
			data.width >> 1,
			data.height >> 1,
			1,
			1,
			0,
			0,
			1,
			1,
		);
		return sampler.getImageData(0, 0, 1, 1).data[3] === 0;
	},
	standIn: () => new ImageData(new Uint8ClampedArray([128, 128, 128, 255]), 1),
};

/**
 * Every picture whose pixels live only on the graphics side, and how to make
 * it again (node #1793).
 *
 * A browser that draws in a separate graphics process can lose it. The page
 * lives on and gets a new WebGL context, and three uploads every texture once
 * more, but a decoded `ImageBitmap` or a painted canvas belonged to the dead
 * process and is blank from then on. An ordinary context loss keeps those and
 * empties only what was drawn or streamed into the context itself.
 *
 * So each such picture is kept here with its way back: an image with its
 * encoded bytes or its URL, never a second decoded copy; a canvas or a baked
 * target with the call that draws it; a streamed texture with its refill.
 * `restore` runs once per restored context. Images come first, one after
 * another, each old bitmap freed before the next decode, because a machine
 * short of memory is a likely reason for the loss.
 *
 * `restore` resolves once every image is readable, `false` when one could not
 * be read; the streamed textures follow behind it. Called again before it is
 * done, it starts over.
 */
export class GpuSources {
	private readonly entries = new WeakMap<object, Entry>();
	private readonly owners = new Set<WeakRef<object>>();
	private losses = 0;
	private images: Promise<boolean> | null = null;
	private streams: Promise<void> = Promise.resolve();

	constructor(private readonly tools: PictureTools = browserTools) {}

	keepImage(source: THREE.Source, decode: () => Promise<ImageBitmap>): void {
		this.keep(source, { kind: "image", decode, lost: false });
		if (this.losses > 0 && this.tools.blank(source.data)) void this.refill();
	}

	keepDrawn(owner: object, redraw: () => void): void {
		this.keep(owner, { kind: "drawn", redraw });
	}

	keepStream(owner: object, refill: () => Promise<unknown>): void {
		this.keep(owner, { kind: "stream", refill });
	}

	forget(owner: object): void {
		this.entries.delete(owner);
	}

	async decodeWhole(decode: () => Promise<ImageBitmap>): Promise<ImageBitmap> {
		for (;;) {
			const loss = this.losses;
			try {
				const bitmap = await decode();
				if (loss === this.losses) return bitmap;
				bitmap.close();
			} catch (error) {
				if (loss === this.losses) throw error;
			}
		}
	}

	restore(): Promise<boolean> {
		this.losses++;
		sampler = null;
		for (const [, entry] of this.kept("drawn")) {
			try {
				entry.redraw();
			} catch (error) {
				console.warn("gpu-sources: a picture was not drawn again", error);
			}
		}
		const images = this.refill();
		const loss = this.losses;
		this.streams = images.then(() => this.refillStreams(loss));
		return images;
	}

	async settled(): Promise<void> {
		await this.images;
		await this.streams;
	}

	private keep(owner: object, entry: Entry): void {
		for (const ref of this.owners) if (!ref.deref()) this.owners.delete(ref);
		if (!this.entries.has(owner)) this.owners.add(new WeakRef(owner));
		this.entries.set(owner, entry);
	}

	private *kept<K extends Entry["kind"]>(
		kind: K,
	): Generator<[object, Extract<Entry, { kind: K }>]> {
		for (const ref of this.owners) {
			const owner = ref.deref();
			const entry = owner && this.entries.get(owner);
			if (entry?.kind === kind)
				yield [owner as object, entry as Extract<Entry, { kind: K }>];
		}
	}

	private refill(): Promise<boolean> {
		this.images ??= this.refillImages().finally(() => {
			this.images = null;
		});
		return this.images;
	}

	private async refillImages(): Promise<boolean> {
		for (;;) {
			const loss = this.losses;
			let whole = true;
			for (const [source, entry] of this.kept("image")) {
				whole =
					(await this.refillImage(source as THREE.Source, entry)) && whole;
				if (loss !== this.losses) break;
			}
			if (loss === this.losses) return whole;
		}
	}

	private async refillImage(
		source: THREE.Source,
		entry: Extract<Entry, { kind: "image" }>,
	): Promise<boolean> {
		if (!entry.lost && !this.tools.blank(source.data)) return true;
		entry.lost = true;
		(source.data as { close?: () => void } | null)?.close?.();
		source.data = null;
		try {
			source.data = await entry.decode();
			entry.lost = false;
		} catch (error) {
			console.warn("gpu-sources: an image could not be read again", error);
			source.data = this.tools.standIn();
		}
		return !entry.lost;
	}

	private async refillStreams(loss: number): Promise<void> {
		for (const [, entry] of this.kept("stream")) {
			if (loss !== this.losses) return;
			try {
				await entry.refill();
			} catch (error) {
				console.warn("gpu-sources: a texture was not filled again", error);
			}
		}
	}
}

/** The game's pictures. */
export const gpuSources = new GpuSources();

/** The one way the game makes a canvas texture: `redraw` paints it again, or
 *  marks it unpainted for its own update to do so. */
export function canvasTexture(
	canvas: HTMLCanvasElement,
	redraw: () => void,
	sources: GpuSources = gpuSources,
): THREE.CanvasTexture {
	const texture = new THREE.CanvasTexture(canvas);
	const held = new WeakRef(texture);
	sources.keepDrawn(texture, () => {
		redraw();
		const kept = held.deref();
		if (kept) kept.needsUpdate = true;
	});
	return texture;
}
