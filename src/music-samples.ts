/**
 * The sample sets' loader (map #1's ruling on open-licensed music samples,
 * 2026-10-06; O27, 2026-10-07): it fetches a set's recordings from this
 * site, decodes them and sends them to the worklet — **only the recordings a
 * loaded song plays**.
 *
 * Why only those: `piano-grand-rich` decodes to 742 MiB of Float32 at
 * 48 kHz (180 recordings, 2026 s, stereo), and a song plays a few dozen of
 * them. So when a song is loaded its notes are run through the voice's own
 * pick rule (`music-sample-pick.ts`) against the set's manifest, and the
 * (layer, root) pairs they land on are what is fetched. A later song that
 * plays the same set adds the pairs it lacks and nothing it already has.
 *
 * And **only as much of each as is heard**: a recording runs up to 16 s and a
 * bed's longest note a few, so each is cut where the longest note that plays
 * it has died away (`secondsPlayed`). A later song that holds one longer has
 * it decoded again. A recording is held while a song slot plays it: a song
 * loaded into a slot lets go of what only the slot's last song played.
 *
 * What reaches the worklet (`samples`, `music-score.ts`): first the set's
 * skeleton — every layer, every root, no recordings — then one merge per
 * recording as it is decoded. Every recording is held as 16-bit integers
 * with its own peak as the scale, half of Float32. A note whose recording
 * has not arrived plays its part's `fallback`, and so does every note of a
 * set that failed; the reason is in `errors`, naming the set.
 *
 * **Decoding is bounded**: at most `DECODE_AT_ONCE` recordings are fetched
 * and decoded at a time across every set, and each decoded `AudioBuffer` is
 * dropped as soon as its channels are copied out, so the main thread never
 * holds a set's worth of Float32.
 *
 * Headless: the fetch and the decoder are passed in (`Music` passes
 * `fetchBundled` and its context), so bun runs all of it.
 */
import { pickLayer, pickZone } from "./music-sample-pick";
import type {
	MusicCommand,
	SampleBank,
	SampleLayer,
	SampleZone,
	Song,
} from "./music-score";

/** Recordings fetched and decoded at once, across every set. */
export const DECODE_AT_ONCE = 4;

/** A set's name is a folder of this site's `music-samples/`: nothing that
 *  could leave it. */
const SET_NAME = /^[a-z0-9][a-z0-9-]*$/;
/** A recording's file name, inside its set's folder. */
const FILE_NAME = /^[\w.-]+$/;

/** What `scripts/fetch-music-samples.mjs` writes beside a set. */
export interface SampleManifest {
	readonly gainDb: number;
	readonly layers: readonly {
		readonly name: string;
		readonly maxVelocity: number;
	}[];
	readonly samples: readonly {
		readonly root: number;
		readonly layer: string;
		readonly file: string;
		readonly durationS?: number;
	}[];
}

/** The set's layers as the voice orders them: soft to loud, as the manifest
 *  lists them, each with its recordings low to high. */
export function manifestLayers(m: SampleManifest) {
	return m.layers.map((l) => ({
		name: l.name,
		maxVelocity: l.maxVelocity,
		zones: m.samples
			.filter((s) => s.layer === l.name)
			.slice()
			.sort((a, b) => a.root - b.root),
	}));
}

/** One recording's key: its layer's name and its root. */
const keyOf = (layer: string, root: number) => `${layer}:${root}`;

const DEFAULT_RELEASE_S = 0.25;
const TO_SILENCE = 1.5;
const MARGIN_S = 0.1;
const STEP_S = 0.5;

/**
 * How many seconds of each recording of `set` are heard in `song`, by
 * `layer:root`, in the order they are first played: the longest any note
 * reads, at the song's slowest tempo, up to the next half second so that songs
 * near in length share a recording. A `tempo` command only ever quickens a
 * song, so it needs no more.
 */
export function secondsPlayed(
	song: Song,
	set: string,
	m: SampleManifest,
): Map<string, number> {
	const layers = manifestLayers(m);
	const beatS = 60 / Math.min(...song.tempo.map((t) => t.bpm));
	const out = new Map<string, number>();
	for (const section of song.sections)
		for (const e of section.events) {
			const p = song.parts[e.part];
			if (p.voice !== "sampler" || p.samples !== set) continue;
			const layer = pickLayer(layers, e.vel);
			const zone = layer && pickZone(layer.zones, e.pitch);
			if (!layer || !zone) continue;
			const held =
				e.dur * beatS + (p.releaseS ?? DEFAULT_RELEASE_S) * TO_SILENCE;
			const heard =
				p.sustain === 0
					? Math.min(held, (p.attackS ?? 0) + (p.decayS ?? 1) * TO_SILENCE)
					: held;
			const read = (heard + MARGIN_S) * 2 ** ((e.pitch - zone.root) / 12);
			const key = keyOf(layer.name, zone.root);
			const seconds = Math.ceil(read / STEP_S) * STEP_S;
			out.set(key, Math.max(out.get(key) ?? 0, seconds));
		}
	return out;
}

/** The sets a song's sampler parts play. */
export const setsOf = (song: Song): string[] => [
	...new Set(
		Object.values(song.parts).flatMap((p) =>
			p.voice === "sampler" && p.samples ? [p.samples] : [],
		),
	),
];

/** Float32 into 16-bit steps at `scale`, which is the peak over 32767. */
const toInt16 = (x: Float32Array, scale: number): Int16Array => {
	const out = new Int16Array(x.length);
	if (scale > 0)
		for (let i = 0; i < x.length; i++) out[i] = Math.round(x[i] / scale);
	return out;
};

/** The peak of one or two channels. */
const peakOf = (a: Float32Array, b?: Float32Array): number => {
	let p = 0;
	for (let i = 0; i < a.length; i++) p = Math.max(p, Math.abs(a[i]));
	if (b) for (let i = 0; i < b.length; i++) p = Math.max(p, Math.abs(b[i]));
	return p;
};

/** What the loader needs of a `Response`. */
export interface Fetched {
	readonly ok: boolean;
	readonly status: number;
	json(): Promise<unknown>;
	arrayBuffer(): Promise<ArrayBuffer>;
}

/** What the loader needs of an `AudioContext`. */
export interface Decoder {
	readonly sampleRate: number;
	decodeAudioData(data: ArrayBuffer): Promise<{
		readonly numberOfChannels: number;
		getChannelData(channel: number): Float32Array;
	}>;
}

interface SetState {
	/** The manifest, or `null` where it could not be had. */
	readonly manifest: Promise<SampleManifest | null>;
	/** Recordings sent, or on their way, and the seconds asked of each. */
	readonly asked: Map<string, number>;
	readonly held: Map<string, number>;
}

const PRELOAD = Symbol("preload");

export class SampleLoader {
	private ctx: Decoder | null = null;
	private readonly sets = new Map<string, SetState>();
	private readonly seconds = new WeakMap<
		Song,
		Map<string, Map<string, number>>
	>();
	private readonly songs = new Map<string | typeof PRELOAD, Song>();
	/** The loads still running; each leaves as it settles. */
	private readonly jobs = new Set<Promise<void>>();
	private running = 0;
	private readonly queue: (() => void)[] = [];

	constructor(
		private readonly o: {
			/** The sets' folder on this site, ending in `/`. */
			readonly base: string;
			/** A file of this site: `Music` passes `fetchBundled`, the one way
			 *  `src/` reaches the network for the bundle. */
			readonly fetchFile: (path: string) => Promise<Fetched>;
			readonly send: (cmd: MusicCommand, transfer: Transferable[]) => void;
			/** Where a failure is named: `Music.errors`. */
			readonly errors: string[];
			readonly warn?: (message: string) => void;
			readonly atOnce?: number;
		},
	) {}

	/** The context to decode on; songs loaded before it start now. */
	attach(ctx: Decoder) {
		if (this.ctx) return;
		this.ctx = ctx;
		this.update();
	}

	/** Hold what `song` plays while slot `id` has it, in place of the slot's
	 *  last song. The preloaded song's samples are the preload's to release,
	 *  whichever slot it is then played from. */
	load(song: Song, id: string = song.name) {
		if (this.songs.get(PRELOAD) === song) this.songs.delete(id);
		else this.songs.set(id, song);
		this.update();
	}

	replaceWith(song: Song) {
		this.songs.set(PRELOAD, song);
		this.update();
	}

	releaseAll() {
		this.songs.delete(PRELOAD);
		this.update();
	}

	private update() {
		if (!this.ctx) return;
		const wanted = new Set([...this.songs.values()].flatMap(setsOf));
		for (const set of [...this.sets.keys()])
			if (!wanted.has(set)) {
				this.sets.delete(set);
				this.o.send({ type: "release", set }, []);
			}
		for (const set of wanted) {
			const job = this.loadSet(set);
			this.jobs.add(job);
			// Stryker disable next-line ArrowFunction,CallExpression: a settled job left in the set only costs memory
			job.finally(() => this.jobs.delete(job));
		}
	}

	private secondsOf(song: Song, set: string, m: SampleManifest) {
		const bySet = this.seconds.get(song) ?? new Map();
		this.seconds.set(song, bySet);
		const known = bySet.get(set) ?? secondsPlayed(song, set, m);
		bySet.set(set, known);
		return known;
	}

	private secondsWanted(set: string, m: SampleManifest): Map<string, number> {
		const out = new Map<string, number>();
		for (const song of this.songs.values())
			for (const [k, s] of this.secondsOf(song, set, m))
				out.set(k, Math.max(out.get(k) ?? 0, s));
		return out;
	}

	get heldCount(): number {
		let n = 0;
		for (const s of this.sets.values()) n += s.held.size;
		return n;
	}

	get heldSets(): string[] {
		return [...this.sets].filter(([, s]) => s.held.size > 0).map(([k]) => k);
	}

	get heldBytes(): number {
		let n = 0;
		for (const s of this.sets.values())
			for (const bytes of s.held.values()) n += bytes;
		return n;
	}

	/**
	 * Resolves once every recording asked for so far has been sent or has
	 * failed. It never rejects: a failure plays the fallback, and its reason
	 * is in `errors`.
	 */
	ready(): Promise<void> {
		return Promise.all([...this.jobs]).then(() => undefined);
	}

	/** A set that did not load, or one `file` of it that did not: the other
	 *  recordings of the set still play. */
	private fail(set: string, err: unknown, file?: string) {
		const why = err instanceof Error ? err.message : String(err);
		const message = file
			? `sample set ${set}: ${file} did not load: ${why}`
			: `sample set ${set} did not load: ${why}`;
		this.o.errors.push(message);
		this.o.warn?.(message);
	}

	private stateOf(set: string): SetState {
		const held = this.sets.get(set);
		if (held) return held;
		const ctx = this.ctx as Decoder;
		const dir = `${this.o.base}${set}/`;
		const manifest = (async () => {
			if (!SET_NAME.test(set)) throw new Error(`"${set}" is not a set name`);
			const res = await this.o.fetchFile(`${dir}manifest.json`);
			if (!res.ok) throw new Error(`manifest: HTTP ${res.status}`);
			const m = (await res.json()) as SampleManifest;
			if (!Array.isArray(m?.layers) || !Array.isArray(m?.samples))
				throw new Error("manifest: no layers or samples");
			// The skeleton: every layer and root, no recording yet.
			const skeleton: SampleBank = {
				rate: ctx.sampleRate,
				gain: 10 ** (m.gainDb / 20),
				layers: manifestLayers(m).map((l) => ({
					maxVelocity: l.maxVelocity,
					zones: l.zones.map((z) => ({ root: z.root, scale: 0, data: null })),
				})),
			};
			this.o.send({ type: "samples", set, bank: skeleton }, []);
			return m;
		})().catch((err: unknown) => {
			this.fail(set, err);
			return null;
		});
		const state = {
			manifest,
			asked: new Map<string, number>(),
			held: new Map<string, number>(),
		};
		this.sets.set(set, state);
		return state;
	}

	private letGo(
		set: string,
		state: SetState,
		seconds: ReadonlyMap<string, number>,
		byKey: ReadonlyMap<string, { li: number; s: { root: number } }>,
	) {
		const dropped = [...state.asked.keys()].filter((k) => !seconds.has(k));
		for (const k of dropped) state.asked.delete(k);
		const zones = dropped.flatMap((k) => {
			const found = state.held.delete(k) && byKey.get(k);
			return found ? [{ layer: found.li, root: found.s.root }] : [];
		});
		if (zones.length > 0) this.o.send({ type: "release", set, zones }, []);
	}

	private async loadSet(set: string): Promise<void> {
		const state = this.stateOf(set);
		const m = await state.manifest;
		if (!m || this.sets.get(set) !== state) return;
		const layers = manifestLayers(m);
		const seconds = this.secondsWanted(set, m);
		const wanted = [...seconds].filter(
			([k, s]) => (state.asked.get(k) ?? 0) < s,
		);
		for (const [k, s] of wanted) state.asked.set(k, s);
		const rate = (this.ctx as Decoder).sampleRate;
		const gain = 10 ** (m.gainDb / 20);
		// Each played key's layer and recording, found once rather than by a
		// search per key.
		const byKey = new Map(
			layers.flatMap((l, li) =>
				l.zones.map((z) => [keyOf(l.name, z.root), { li, s: z }] as const),
			),
		);
		this.letGo(set, state, seconds, byKey);
		await Promise.all(
			wanted.map(([k, asked]) =>
				this.bounded(async () => {
					const live = () =>
						this.sets.get(set) === state && state.asked.get(k) === asked;
					if (!live()) return;
					const found = byKey.get(k);
					if (!found) throw new Error(`${set}: no recording for ${k}`);
					const { li, s } = found;
					const zone = await this.decode(
						`${this.o.base}${set}/`,
						s.file,
						s.root,
						asked,
					).catch((err: unknown) => {
						this.fail(set, err, s.file);
						return null;
					});
					if (!zone || !live()) return;
					const channels = [zone.data, zone.right].flatMap((c) =>
						c ? [c] : [],
					);
					state.held.set(
						k,
						channels.reduce((n, c) => n + c.byteLength, 0),
					);
					// One zone, in its layer's place; the other layers empty.
					const bank: SampleBank = {
						rate,
						gain,
						layers: layers.map(
							(l, i): SampleLayer => ({
								maxVelocity: l.maxVelocity,
								zones: i === li ? [zone] : [],
							}),
						),
					};
					this.o.send(
						{ type: "samples", set, bank },
						channels.map((c) => c.buffer as ArrayBuffer),
					);
				}),
			),
		).catch((err: unknown) => this.fail(set, err));
	}

	/** Fetch and decode one recording into 16-bit steps; its `AudioBuffer`
	 *  goes out of scope here, as soon as its channels are copied. */
	private async decode(
		dir: string,
		file: string,
		root: number,
		seconds: number,
	): Promise<SampleZone> {
		if (!FILE_NAME.test(file))
			throw new Error(`manifest: "${file}" is not a file name`);
		const res = await this.o.fetchFile(`${dir}${file}`);
		if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
		const audio = await (this.ctx as Decoder).decodeAudioData(
			await res.arrayBuffer(),
		);
		// A task of its own: a load in flight then costs a frame a recording's
		// conversion at most, rather than a batch's.
		await new Promise<void>((go) => setTimeout(go, 0));
		const frames = Math.ceil(seconds * (this.ctx as Decoder).sampleRate) + 4;
		const left = audio.getChannelData(0).subarray(0, frames);
		const right =
			audio.numberOfChannels > 1
				? audio.getChannelData(1).subarray(0, frames)
				: undefined;
		const scale = peakOf(left, right) / 32767;
		return {
			root,
			scale,
			data: toInt16(left, scale),
			right: right ? toInt16(right, scale) : undefined,
		};
	}

	/** Run `job` once fewer than `atOnce` are running. */
	private async bounded<T>(job: () => Promise<T>): Promise<T> {
		const limit = this.o.atOnce ?? DECODE_AT_ONCE;
		// A finished job hands its place straight to the next in the queue, so
		// a caller arriving between the two cannot take it as well.
		if (this.running >= limit)
			await new Promise<void>((go) => this.queue.push(go));
		else this.running++;
		try {
			return await job();
		} finally {
			const next = this.queue.shift();
			if (next) next();
			else this.running--;
		}
	}
}
