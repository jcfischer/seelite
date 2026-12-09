/**
 * A line of `comms.ts`, said and put through the radio (#600): rendered once
 * per line and kept, because the same few lines are said again and again and
 * a render is tens of milliseconds. The music's numbers are rendered each
 * time, since each is new.
 *
 * **The neural voice speaks when it is ready (#604)** — Kokoro, in the
 * browser, on the player's consent (`neural-voice.ts`) — and the formant
 * voice in every other state, so there is always a voice. A neural line comes
 * from the browser's line cache when an earlier session said it.
 */
import type { AudioFX, SpeechSpace } from "./audio";
import { COMMS_LINES, type CommsLineId } from "./comms";
import type { NumbersRoom } from "./music-director";
import {
	NEURAL_ROLE,
	type NeuralVoice,
	type NeuralVoiceId,
	SPEAKER_VOICES,
	type Speaker,
	speakerVoice,
} from "./neural-voice";
import { RADIO, RADIO_NEURAL, radio } from "./radio";
import { SPEECH_RATE, speak, VOICES } from "./speech";
import { textToTokens } from "./speech-lexicon";

export { SPEECH_RATE };

interface SpeechSink {
	speak(samples: Float32Array, sampleRate: number): unknown;
}

const rendered = new Map<CommsLineId, Float32Array>();

/** A comms line through the radio, squelch and roger beep included. */
export function renderLine(id: CommsLineId): Float32Array {
	const hit = rendered.get(id);
	if (hit) return hit;
	const line = COMMS_LINES[id];
	const out = radio(speak(textToTokens(line.text).tokens, VOICES[line.voice]));
	rendered.set(id, out);
	return out;
}

/** A numbers phrase in the machine's voice, through the radio with no beep:
 *  a transmission overheard, not addressed to the pilot. */
export function renderNumbers(text: string): Float32Array {
	return radio(speak(textToTokens(text).tokens, VOICES.machine), {
		...RADIO,
		beepHz: 0,
	});
}

/** The numbers station's room in the music: quiet, and mostly its own echo.
 *  By ear, and a placeholder until it is heard. */
export const MUSIC_VOICE_SPACE: SpeechSpace = {
	level: 0.22,
	echoS: 0.42,
	feedback: 0.5,
};

/** The numbers station's room over the techno bed (the principal,
 *  2026-10-25: "maybe without the long delays that wash them"): one short
 *  slap, which the kick and the dub echo do not blur. By ear, and a
 *  placeholder until it is heard. */
export const TECHNO_VOICE_SPACE: SpeechSpace = {
	level: 0.24,
	echoS: 0.11,
	feedback: 0.18,
};

/** The numbers station's room, by the director's `numbersRoom`. */
export const numbersSpace = (room: NumbersRoom): SpeechSpace =>
	room === "techno" ? TECHNO_VOICE_SPACE : MUSIC_VOICE_SPACE;

/** Run `fn` when the page is idle: never inside a frame. Headless, a timer. */
const whenIdle = (fn: () => void) => {
	const idle = (
		globalThis as {
			requestIdleCallback?: (f: () => void) => void;
		}
	).requestIdleCallback;
	// No deadline: forced after one, the render ran as an ordinary long task
	// and dropped frames on a page that is rarely idle (sage round 3). A
	// phrase not ready when it is asked is rendered then (`takeNumbers`).
	if (idle) idle(fn);
	else setTimeout(fn, 0);
};

/** Numbers phrases rendered ahead of being asked for, by text, and the ones
 *  waiting for an idle moment. A few at most: a system's next phrase. */
const ahead = new Map<string, Float32Array>();
const pending = new Set<string>();
const AHEAD_KEEP = 4;
/** The same phrases in the neural voice, once generated. */
const aheadNeural = new Map<string, Float32Array>();

/**
 * Render `text` when the page is idle, so the phrase the director asks for
 * next is ready (sage round 1 on #600: a render inside the frame step was a
 * ~40 ms stall every phrase). The host knows the next phrase: it is
 * `numbersPhrase(seed, state.voiceN)`.
 */
export function renderNumbersAhead(text: string) {
	// In the neural voice too, behind anything urgent — held here and not
	// in the line cache: each phrase is said once, and kept it would age the
	// comms lines out of the store (sage round 6 on #606).
	const voice = readyVoice();
	if (voice && !aheadNeural.has(text))
		void voice
			.line(text, NEURAL_ROLE.machine, 1, false, false)
			.then((n) => {
				if (!n) return;
				if (aheadNeural.size >= AHEAD_KEEP)
					aheadNeural.delete(aheadNeural.keys().next().value as string);
				aheadNeural.set(text, n);
			})
			.catch(() => null);
	if (ahead.has(text) || pending.has(text)) return;
	pending.add(text);
	whenIdle(() => {
		pending.delete(text);
		if (ahead.has(text)) return;
		// The oldest goes first: a system left before its phrase was heard.
		if (ahead.size >= AHEAD_KEEP)
			ahead.delete(ahead.keys().next().value as string);
		ahead.set(text, renderNumbers(text));
	});
}

/** Whether `text` has been rendered ahead and not yet taken. */
export const aheadReady = (text: string) => ahead.has(text);

/** The phrase for `text`: the one rendered ahead, or rendered now. */
export function takeNumbers(text: string): Float32Array {
	const hit = ahead.get(text);
	if (!hit) return renderNumbers(text);
	ahead.delete(text);
	return hit;
}

/** Render every comms line when the page is idle, one per callback, so the
 *  first time a line is said it is not rendered mid-event. */
export function prewarmComms() {
	const ids = Object.keys(COMMS_LINES) as CommsLineId[];
	const next = () => {
		const id = ids.shift();
		if (!id) return;
		renderLine(id);
		whenIdle(next);
	};
	whenIdle(next);
}

/** The neural voice the game speaks with when it is ready; `null` keeps
 *  every line on the formant voice. */
let neural: NeuralVoice | null = null;
export function useNeuralVoice(nv: NeuralVoice | null) {
	neural = nv;
}
/** The voice, while it is ready; `null` otherwise. */
const readyVoice = () =>
	neural !== null && neural.state.kind === "ready" ? neural : null;

/**
 * A comms line on the console bus: the neural voice's when the line cache
 * has it, else the formant voice's **at once** — an answer is not held for a
 * generation, which runs about three times slower than speech on WASM (sage
 * round 1 on #606). A miss is generated, urgent, for the next time.
 */
export async function sayLine(
	fx: SpeechSink,
	id: CommsLineId,
	speaker?: Speaker,
) {
	const line = COMMS_LINES[id];
	const voice = readyVoice();
	const who = speakerVoice(line.voice, speaker);
	const n = voice ? await voice.kept(line.text, who).catch(() => null) : null;
	fx.speak(n ? radio(n, RADIO_NEURAL) : renderLine(id), SPEECH_RATE);
	if (voice && !n) void voice.line(line.text, who, 1, true).catch(() => null);
}

const LINE_GAP_S = 0.25;

/** Several comms lines, one after another, as one buffer: the speech bus
 *  keeps a single waiting line, so lines asked for one by one would drop all
 *  but the first and last. */
export async function sayLines(fx: SpeechSink, ids: readonly CommsLineId[]) {
	if (ids.length === 0) return;
	const parts: Float32Array[] = [];
	const collect: SpeechSink = {
		speak: (samples) => {
			parts.push(samples);
		},
	};
	for (const id of ids) await sayLine(collect, id);
	const gap = Math.round(LINE_GAP_S * SPEECH_RATE);
	const out = new Float32Array(
		parts.reduce((n, p) => n + p.length, gap * (parts.length - 1)),
	);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length + gap;
	}
	fx.speak(out, SPEECH_RATE);
}

/** Generate machine lines ahead of the moment that says them. */
export async function prepareMachineLines(ids: readonly CommsLineId[]) {
	for (const id of ids)
		await readyVoice()
			?.prepare(COMMS_LINES[id].text, NEURAL_ROLE.machine)
			.catch(() => {});
}

/** The voices a system's stations answer in: what `sayLine` draws for an
 *  approach line from each, so the preparation and the speaking share one
 *  derivation of who a station is (sage round 1 on #616). They agree while
 *  their callers pass the same system and id: `sayComms` passes the seed of
 *  the system the ship is in and the station's id, and so does the
 *  preparation's callback in `main.ts`. */
export const stationVoices = (
	system: number,
	stationIds: readonly string[],
): NeuralVoiceId[] =>
	stationIds.map((id) => speakerVoice("approach", { system, id }));

/** The voices to prepare first: the current system's stations' (O1,
 *  2026-10-02). Asked again before every line, so a jump reorders a
 *  preparation already running. */
let firstVoices: () => readonly NeuralVoiceId[] = () => [];
export function prewarmFirst(voices: () => readonly NeuralVoiceId[]) {
	firstVoices = voices;
}

/**
 * Every comms line in every voice its speakers may have, into the line
 * cache, one after another behind anything urgent: run when the voice
 * becomes ready. Voices rotate by speaker (#604), so a line is prepared once
 * per voice rather than once — a few dozen lines, a few megabytes kept. On
 * WASM that is minutes, and a line not yet kept is said by the formant
 * voice, so the voices of the system the ship is in go first.
 */
export async function prewarmNeural() {
	const all = Object.keys(COMMS_LINES) as CommsLineId[];
	const ids = all.filter((id) => COMMS_LINES[id].voice !== "machine");
	const machine = all.filter(
		(id) => COMMS_LINES[id].voice === "machine" && !id.startsWith("rating_"),
	);
	const done = new Set<string>();
	for (;;) {
		const voice = readyVoice();
		if (!voice) return;
		const firsts = firstVoices().filter((v) => SPEAKER_VOICES.includes(v));
		let next: { who: NeuralVoiceId; id: CommsLineId } | null = null;
		const pick = (who: NeuralVoiceId, lines: readonly CommsLineId[]) => {
			const id = lines.find((i) => !done.has(`${who}|${i}`));
			if (id) next ??= { who, id };
		};
		for (const who of firsts) pick(who, ids);
		pick(NEURAL_ROLE.machine, machine);
		for (const who of SPEAKER_VOICES) pick(who, ids);
		const chosen = next as { who: NeuralVoiceId; id: CommsLineId } | null;
		if (!chosen) return;
		done.add(`${chosen.who}|${chosen.id}`);
		await voice
			.prepare(COMMS_LINES[chosen.id].text, chosen.who)
			.catch(() => {});
	}
}

/** The numbers station, far off in the music: the game's and the lab's one
 *  way of saying it. In the neural voice from the line cache when it was
 *  rendered ahead, else the formant voice's. */
export async function sayNumbers(
	fx: AudioFX,
	text: string,
	space: SpeechSpace = MUSIC_VOICE_SPACE,
) {
	// Rendered ahead only: a phrase still generating is said by the formant
	// voice now rather than seconds after its step (sage round 1 on #606).
	const n = readyVoice() ? (aheadNeural.get(text) ?? null) : null;
	aheadNeural.delete(text);
	const out = n ? radio(n, { ...RADIO_NEURAL, beepHz: 0 }) : takeNumbers(text);
	fx.speak(out, SPEECH_RATE, "music", space);
}
