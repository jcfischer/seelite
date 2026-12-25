import { describe, expect, test } from "bun:test";
import { Finish } from "../src/music-finish";
import type { PartSpec, VoiceKind } from "../src/music-score";
import { Space } from "../src/music-space";
import { resolvePart, VoiceBank } from "../src/music-voices";
import { seededRand } from "../src/rng";
import { bandEnergy, rms } from "./lib/audio-measure";
import { expectApproved } from "./lib/audio-trace";

const SR = 48000;
const BLOCK = 128;

const finish = (
	n: number,
	left: (f: number) => number,
	right: (f: number) => number = left,
) => {
	const stage = new Finish(SR);
	const L = Float32Array.from({ length: n }, (_, f) => left(f));
	const R = Float32Array.from({ length: n }, (_, f) => right(f));
	for (let f = 0; f < n; f += BLOCK)
		stage.process(L.subarray(f, f + BLOCK), R.subarray(f, f + BLOCK));
	return { L, R };
};
const sine =
	(hz: number, level = 0.05) =>
	(f: number) =>
		level * Math.sin((2 * Math.PI * hz * f) / SR);

const correlation = (a: Float32Array, b: Float32Array) => {
	let ab = 0;
	let aa = 0;
	let bb = 0;
	for (let i = 0; i < a.length; i++) {
		ab += a[i] * b[i];
		aa += a[i] * a[i];
		bb += b[i] * b[i];
	}
	return ab / Math.sqrt(aa * bb);
};

describe("the finish", () => {
	test("a part on one side stays there, and a centred one is the same on both", () => {
		const one = finish(SR / 4, sine(200), () => 0);
		expect(rms(one.L)).toBeGreaterThan(0.01);
		expect(rms(one.R)).toBe(0);
		const both = finish(SR / 4, sine(200));
		expect(both.L).toEqual(both.R);
	});

	test("the lows and the air come up against the middle", () => {
		const gain = (hz: number) =>
			rms(finish(SR / 2, sine(hz)).L, SR / 4) / (0.05 / Math.SQRT2);
		expect(gain(60)).toBeGreaterThan(1.15 * gain(1200));
		expect(gain(12000)).toBeGreaterThan(1.1 * gain(1200));
	});

	test("the glue turns a loud passage down more than a quiet one", () => {
		const gain = (level: number) =>
			rms(finish(SR, sine(800, level)).L, SR / 2) / level;
		expect(gain(0.3)).toBeLessThan(0.85 * gain(0.03));
	});

	test("a runaway voice still leaves full scale: it does not limit", () => {
		const { L } = finish(SR, sine(800, 50));
		expect(Math.max(...L)).toBeGreaterThan(1);
	});

	test("silence in is exact silence out", () => {
		const { L } = finish(SR / 2, (f) => (f < 12800 ? sine(60)(f) : 0));
		expect(rms(L, 0, 12800)).toBeGreaterThan(0.01);
		expect(rms(L, 12800)).toBe(0);
	});
});

const note = (voice: VoiceKind, over: Partial<PartSpec>, pitch = 57) => {
	const bank = new VoiceBank(4, SR);
	const part = resolvePart({ voice, level: 0.5, ...over }, SR);
	bank.noteOn(0, part, 0, 0, pitch, 1, SR);
	const L = new Float32Array(SR);
	const R = new Float32Array(SR);
	for (let f = 0; f < SR; f += BLOCK)
		bank.render(
			L.subarray(f, f + BLOCK),
			f,
			{ gain: () => 1 },
			{ right: R.subarray(f, f + BLOCK), sends: [] },
		);
	return { L, R };
};

describe("the fuller voices", () => {
	test.each([
		["pad", {}],
		["pluck", {}],
		["moog", {}],
		["fm", { detune: 0.1 }],
	] as const)("%s is two signals, not one", (voice, over) => {
		const { L, R } = note(voice, over);
		expect(correlation(L, R)).toBeLessThan(0.98);
		expect(rms(L) / rms(R)).toBeGreaterThan(0.6);
		expect(rms(L) / rms(R)).toBeLessThan(1.6);
	});

	test("fm without a detune, and a moog without a spread, stay centred", () => {
		for (const { L, R } of [note("fm", {}), note("moog", { spread: 0 })])
			expect(L).toEqual(R);
	});

	test.each(["analog", "acid"] as const)(
		"%s: a sub sounds an octave down, and on the note where that is too low",
		(voice) => {
			const at = (pitch: number, sub: number, hz: number) =>
				bandEnergy(
					note(voice, { sub, sustain: 1 }, pitch).L,
					SR,
					hz,
					hz + 1,
					0,
					SR / 2,
				);
			expect(at(57, 0.5, 110)).toBeGreaterThan(20 * at(57, 0, 110));
			expect(at(33, 0.5, 27.5)).toBeLessThan(0.1 * at(33, 0.5, 55));
		},
	);

	test("drive thickens an analog note: its quiet part comes up against its peak", () => {
		const crest = (drive: number) => {
			const { L } = note("analog", { drive, unison: 7, drift: 0 });
			let peak = 0;
			for (const v of L) peak = Math.max(peak, Math.abs(v));
			return peak / rms(L);
		};
		expect(crest(0.5)).toBeLessThan(0.9 * crest(0));
	});
});

describe("the fuller room", () => {
	const respond = (feed: (f: number) => number, seconds: number) => {
		const space = new Space(SR, { reverbS: 3, echoS: 0.3, echoFeedback: 0 });
		const n = seconds * SR;
		const L = new Float32Array(n);
		const R = new Float32Array(n);
		const send = new Float32Array(BLOCK);
		const none = new Float32Array(BLOCK);
		for (let f = 0; f < n; f += BLOCK) {
			for (let k = 0; k < BLOCK; k++) send[k] = feed(f + k);
			space.process(
				send,
				send,
				none,
				L.subarray(f, f + BLOCK),
				R.subarray(f, f + BLOCK),
			);
		}
		return { L, R };
	};

	test("a click blooms: no early repeat holds most of its energy", () => {
		const { L } = respond((f) => (f === 0 ? 1 : 0), 1);
		const total = rms(L, 0, 0.12 * SR) ** 2 * 0.12 * SR;
		let most = 0;
		for (let f = 0; f < 0.12 * SR; f++) most = Math.max(most, L[f] ** 2);
		expect(most / total).toBeLessThan(0.1);
	});

	test("the lows are kept out of the tail", () => {
		const tail = (hz: number) => {
			let e = 0;
			for (let d = -15; d <= 15; d += 2)
				e += rms(respond(sine(hz + d, 0.2), 2).L, SR) ** 2;
			return e;
		};
		expect(tail(40)).toBeLessThan(0.4 * tail(400));
	});

	test("a held low note does not collapse to the middle", () => {
		const { L, R } = respond(sine(130, 0.2), 2);
		expect(correlation(L, R)).toBeLessThan(0.9);
	});
});

describe("the approved finish", () => {
	const RATE = 8000;
	const passage = () => {
		const rand = seededRand(5);
		const loud = (k: number) => [0.5, 0.02, 0.25][Math.floor(k / 2000)];
		const side = (pan: number) =>
			Float32Array.from(
				{ length: 6000 },
				(_, k) => pan * loud(k) * (2 * rand() - 1),
			);
		return { L: side(1), R: side(0.4) };
	};
	const through = (f: Finish, { L, R }: ReturnType<typeof passage>) => {
		for (let k = 0; k < L.length; k += 120)
			f.process(L.subarray(k, k + 120), R.subarray(k, k + 120));
		return { L, R };
	};

	test("a loud, a quiet and a middling passage come out as approved", () => {
		const { L, R } = through(new Finish(RATE), passage());
		expectApproved("finish left", L);
		expectApproved("finish right", R);
	});

	test("silence forgets what came before it", () => {
		const f = new Finish(RATE);
		through(f, passage());
		f.process(new Float32Array(120), new Float32Array(120));
		const again = through(f, passage());
		const fresh = through(new Finish(RATE), passage());
		expect(again.L).toEqual(fresh.L);
		expect(again.R).toEqual(fresh.R);
	});

	test("sound on one side alone is heard", () => {
		for (const one of [0, 1]) {
			const sides = [new Float32Array(120), new Float32Array(120)];
			sides[one][119] = 0.1;
			new Finish(RATE).process(sides[0], sides[1]);
			expect(sides[one][119]).not.toBe(Math.fround(0.1));
		}
	});
});
