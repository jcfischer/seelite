import type * as THREE from "three";

/** One drawn object's claim on a texture. `ready` settles once the texture is
 *  shown, has failed, or is no longer wanted. */
export interface TextureLease {
	ready: Promise<void>;
	release(): void;
}

/**
 * Large textures that are on the GPU only while something draws them.
 *
 * Leases are counted, and the count is acted on once the running task is done:
 * a jump that gives up one system's leases and takes the next system's keeps
 * what both use, and frees the rest before it loads anything. Loads run one
 * after another, so at most one decoded image exists at a time. A failed load
 * is tried again once every lease on it has been given up and one is taken anew.
 *
 * `show` gets a texture to draw, and null before that texture is freed.
 */
export class HeldTextures<K> {
	show: (key: K, texture: THREE.Texture | null) => void = () => {};
	private readonly leases = new Map<K, number>();
	private readonly held = new Map<K, THREE.Texture>();
	private readonly failed = new Set<K>();
	private readonly waiting = new Set<() => void>();
	private loading: { key: K; stop: AbortController } | null = null;

	constructor(
		private readonly load: (
			key: K,
			signal: AbortSignal,
		) => Promise<THREE.Texture>,
	) {}

	hold(key: K): TextureLease {
		this.leases.set(key, (this.leases.get(key) ?? 0) + 1);
		let open = true;
		this.schedule();
		return {
			ready: this.until(
				() => !open || this.held.has(key) || this.failed.has(key),
			),
			release: () => {
				if (!open) return;
				open = false;
				const left = (this.leases.get(key) ?? 0) - 1;
				if (left > 0) this.leases.set(key, left);
				else this.leases.delete(key);
				this.schedule();
			},
		};
	}

	texture(key: K): THREE.Texture | null {
		return this.held.get(key) ?? null;
	}

	get idle(): boolean {
		return (
			!this.loading &&
			this.next() === undefined &&
			[...this.held.keys()].every((key) => this.leases.has(key))
		);
	}

	settled(): Promise<void> {
		return this.until(() => this.idle);
	}

	private until(met: () => boolean): Promise<void> {
		return new Promise((resolve) => {
			const check = () => {
				if (!met()) return;
				// Stryker disable next-line CallExpression: a promise resolved twice stays as it was; this only drops the closure.
				this.waiting.delete(check);
				resolve();
			};
			this.waiting.add(check);
			check();
		});
	}

	private next(): K | undefined {
		for (const key of this.leases.keys())
			if (!this.held.has(key) && !this.failed.has(key)) return key;
		return undefined;
	}

	private schedule(): void {
		queueMicrotask(() => this.reconcile());
	}

	private reconcile(): void {
		for (const [key, texture] of this.held) {
			if (this.leases.has(key)) continue;
			this.held.delete(key);
			this.show(key, null);
			texture.dispose();
		}
		for (const key of this.failed)
			if (!this.leases.has(key)) this.failed.delete(key);
		if (this.loading && !this.leases.has(this.loading.key))
			this.loading.stop.abort();
		const key = this.next();
		if (!this.loading && key !== undefined) void this.begin(key);
		for (const check of this.waiting) check();
	}

	private async begin(key: K): Promise<void> {
		const stop = new AbortController();
		this.loading = { key, stop };
		try {
			const texture = await this.load(key, stop.signal);
			if (stop.signal.aborted) texture.dispose();
			else {
				this.held.set(key, texture);
				this.show(key, texture);
			}
		} catch (error) {
			if (!stop.signal.aborted) {
				this.failed.add(key);
				console.warn(`held-textures: ${String(key)} was not loaded`, error);
			}
		}
		this.loading = null;
		this.reconcile();
	}
}
