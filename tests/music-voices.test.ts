/**
 * The synth's voices (#560, after #543's D1 and D7): plain classes with the
 * sample rate passed in, so bun renders them without WebAudio. What they
 * *sound* like is the principal's ear; what is arithmetic is here — a note
 * starts on its frame, ends and frees its slot, sounds at its pitch, and the
 * bank never holds more than its cap.
 */
import { describe, expect, test } from "bun:test";
import type { PartSpec, VoiceKind } from "../src/music-score";
import { resolvePart, VoiceBank } from "../src/music-voices";
import { period, rms } from "./lib/audio-measure";
import { expectApproved } from "./lib/audio-trace";

const SR = 48000;
const unity = { gain: () => 1 };

const bank = (cap = 8) => new VoiceBank(cap, SR);
const part = (voice: VoiceKind, over: Partial<PartSpec> = {}) =>
	resolvePart({ voice, level: 1, ...over }, SR);

/** Render `frames` from frame 0 in 128-frame blocks. */
const render = (b: VoiceBank, frames: number) => {
	const out = new Float32Array(frames);
	for (let f = 0; f < frames; f += 128)
		b.render(out.subarray(f, Math.min(frames, f + 128)), f, unity);
	return out;
};

const KINDS: VoiceKind[] = ["pad", "pluck", "fm", "noise", "tone"];

describe("a note", () => {
	test.each(KINDS)("%s starts on its frame and not before", (kind) => {
		const b = bank();
		b.noteOn(1000, part(kind), 0, 0, 69, 1, 4800);
		const out = render(b, 6000);
		expect(rms(out, 0, 1000)).toBe(0);
		expect(rms(out, 1000, 6000)).toBeGreaterThan(0.001);
		let peak = 0;
		for (const v of out) {
			expect(Number.isFinite(v)).toBe(true);
			peak = Math.max(peak, Math.abs(v));
		}
		// A voice at full velocity and level stays under full scale.
		expect(peak).toBeLessThan(1);
	});

	test.each(KINDS)("%s ends and frees its slot", (kind) => {
		const b = bank();
		b.noteOn(0, part(kind), 0, 0, 60, 1, 2400);
		expect(b.sounding).toBe(1);
		const out = render(b, SR * 8);
		expect(b.sounding).toBe(0);
		expect(rms(out, out.length - 4800)).toBe(0);
	});

	test("velocity scales the level", () => {
		const loud = bank();
		loud.noteOn(0, part("fm"), 0, 0, 60, 1, 4800);
		const soft = bank();
		soft.noteOn(0, part("fm"), 0, 0, 60, 0.5, 4800);
		const r = rms(render(soft, 4800)) / rms(render(loud, 4800));
		expect(r).toBeCloseTo(0.5, 2);
	});

	test("the gain the engine hands in is applied per owner and part", () => {
		const b = bank();
		b.noteOn(0, part("fm"), 2, 3, 60, 1, 4800);
		const seen = new Set<string>();
		const out = new Float32Array(128);
		b.render(out, 0, {
			gain(owner, p) {
				seen.add(`${owner}/${p}`);
				return 0;
			},
		});
		expect([...seen]).toEqual(["2/3"]);
		expect(rms(out)).toBe(0);
	});
});

describe("pitch", () => {
	// A4 is 109.09 frames at 48 kHz.
	const A4 = SR / 440;
	test.each([
		["fm", { index: 0, feedback: 0 }],
		["pluck", {}],
		["pad", { cutoffHz: 8000 }],
		["tone", {}],
	] as const)("%s sounds at its pitch", (kind, over) => {
		const b = bank();
		b.noteOn(0, part(kind, over), 0, 0, 69, 1, SR);
		const out = render(b, 12000);
		// After the tone voice's glide has settled.
		const p = period(out, 6000, 2000, 90, 130);
		expect(Math.abs(p / A4 - 1)).toBeLessThan(0.005);
	});

	test("a pluck high in the range is in tune: the delay is fractional", () => {
		const b = bank();
		// C6, 1046.5 Hz: a whole-sample delay would be 34 cents sharp.
		b.noteOn(0, part("pluck"), 0, 0, 84, 1, SR);
		const out = render(b, 8000);
		const p = period(out, 2000, 2000, 40, 52);
		expect(Math.abs(p / (SR / 1046.502) - 1)).toBeLessThan(0.003);
	});
});

describe("the cap (#543 D7)", () => {
	test("no more voices sound than the cap, and the oldest gives way", () => {
		const b = bank(8);
		for (let i = 0; i < 30; i++)
			b.noteOn(i * 10, part("pad"), 0, 0, 40 + i, 1, SR);
		expect(b.sounding).toBe(8);
		expect(b.pitches().sort((x, y) => x - y)).toEqual([
			62, 63, 64, 65, 66, 67, 68, 69,
		]);
	});

	test("a slot that has ended is reused before one is taken", () => {
		const b = bank(2);
		b.noteOn(0, part("tone"), 0, 0, 50, 1, 100);
		b.noteOn(0, part("pad"), 0, 0, 60, 1, SR * 4);
		render(b, SR);
		expect(b.pitches()).toEqual([60]);
		b.noteOn(SR, part("pad"), 0, 0, 70, 1, SR);
		expect(b.pitches().sort()).toEqual([60, 70]);
	});

	test("clearOwner silences one song's voices at once, and only those", () => {
		const b = bank();
		b.noteOn(0, part("pad"), 0, 0, 60, 1, SR);
		b.noteOn(0, part("pad"), 1, 0, 67, 1, SR);
		b.clearOwner(0);
		expect(b.pitches()).toEqual([67]);
		b.clearOwner(1);
		expect(b.sounding).toBe(0);
		expect(rms(render(b, 1000))).toBe(0);
	});
});

describe("a part's defaults", () => {
	test("each voice has its own, and a spec overrides only what it names", () => {
		const pad = resolvePart({ voice: "pad", level: 0.5 }, SR);
		const quick = resolvePart({ voice: "pad", level: 0.5, attackS: 0.01 }, SR);
		expect(quick.attackFrames).toBe(480);
		expect(pad.attackFrames).toBeGreaterThan(quick.attackFrames);
		expect(quick.releaseCoef).toBe(pad.releaseCoef);
		expect(pad.level).toBe(0.5);
	});
});

describe("sample sets (node #1325)", () => {
	test("a removed set is no longer held, and the others are", () => {
		const b = bank();
		const set = { rate: SR, gain: 1, layers: [] };
		b.addSamples("s", set);
		b.addSamples("t", set);
		expect(b.hasSamples("s")).toBe(true);
		b.removeSamples("s");
		expect([b.hasSamples("s"), b.hasSamples("t")]).toEqual([false, true]);
	});
});

describe("the approved voices", () => {
	const RATE = 16000;
	const RICH: Record<string, PartSpec> = {
		pad: { voice: "pad", level: 0.8 },
		pluck: { voice: "pluck", level: 0.8, pan: -0.4 },
		"fm wide": { voice: "fm", level: 0.8, detune: 0.1 },
		"fm centred": { voice: "fm", level: 0.8, detune: 0 },
		analog: {
			voice: "analog",
			level: 0.7,
			cutoffHz: 260,
			envAmount: 1.2,
			pan: 0.5,
			unison: 5,
			detune: 0.1,
			drift: 2,
			spread: 0.8,
			sub: 0.3,
			open: 1.5,
			drive: 0.4,
			lowCutHz: 180,
			sweepS: 3,
			sweepOct: 1,
		},
		"analog plain": { voice: "analog", level: 0.7, vibrato: 0.2, index: 0.4 },
		drone: { voice: "drone", level: 0.7, unison: 5, drift: 4 },
		moog: {
			voice: "moog",
			level: 0.7,
			cutoffHz: 260,
			envAmount: 1.1,
			open: 1.2,
			index: 0.4,
			sweepS: 3,
			sweepOct: 1,
			lowCutHz: 60,
			drive: 0.5,
		},
		"moog centred": { voice: "moog", level: 0.7, spread: 0 },
		acid: { voice: "acid", level: 0.7, sub: 0.4, drive: 0.6 },
	};
	const play = (spec: PartSpec, pitch: number, vel = 0.7) => {
		const b = new VoiceBank(4, RATE);
		const p = resolvePart(spec, RATE);
		b.noteOn(0, p, 0, 0, pitch, vel, 4800);
		b.noteOn(2560, p, 0, 0, pitch + 7, 0.95, 4800);
		const L = new Float32Array(8000);
		const right = new Float32Array(8000);
		const none = () => new Float32Array(128);
		const sends = [{ revL: none(), revR: none(), echo: none() }];
		for (let f = 0; f < L.length; f += 128) {
			const end = Math.min(L.length, f + 128);
			b.render(L.subarray(f, end), f, unity, {
				right: right.subarray(f, end),
				sends,
			});
		}
		return { L, right };
	};

	for (const [name, spec] of Object.entries(RICH))
		for (const pitch of [31, 64])
			test(`${name} at ${pitch} sounds as approved`, () => {
				const { L, right } = play(spec, pitch);
				expectApproved(`${name} ${pitch} left`, L);
				expectApproved(`${name} ${pitch} right`, right);
			});

	test("a pluck lower than its line holds sounds as approved", () => {
		const { L, right } = play(RICH.pluck, 5);
		expectApproved("pluck 5 left", L);
		expectApproved("pluck 5 right", right);
	});

	test("an accented acid sounds as approved", () => {
		expectApproved("acid accented left", play(RICH.acid, 45, 1).L);
	});

	test("a slot used again keeps nothing of its last low cut", () => {
		const cut = resolvePart(
			{
				voice: "fm",
				level: 1,
				detune: 0,
				lowCutHz: 20,
				sustain: 0.8,
				releaseS: 0.01,
			},
			RATE,
		);
		const chord = (b: VoiceBank, from: number) => {
			for (const pitch of [45, 52, 59, 64])
				b.noteOn(from, cut, 0, 0, pitch, 1, 1600);
			const out = new Float32Array(32000);
			for (let f = 0; f < out.length; f += 128)
				b.render(out.subarray(f, f + 128), from + f, unity);
			return out;
		};
		const b = new VoiceBank(4, RATE);
		const first = chord(b, 0);
		expect(b.sounding).toBe(0);
		expect(chord(b, 32000)).toEqual(first);
	});

	test("slots used again under a held note keep nothing of their last low cut", () => {
		const cut = resolvePart(
			{
				voice: "fm",
				level: 1,
				detune: 0,
				lowCutHz: 20,
				sustain: 0.8,
				releaseS: 0.01,
			},
			RATE,
		);
		const later = (chordBefore: boolean) => {
			const b = new VoiceBank(4, RATE);
			b.noteOn(0, cut, 0, 0, 40, 1, 64000);
			const chord = (from: number) => {
				for (const pitch of [52, 59, 64])
					b.noteOn(from, cut, 0, 0, pitch, 1, 1600);
			};
			if (chordBefore) chord(0);
			const out = new Float32Array(4096);
			for (let f = 0; f < 3200; f += 128)
				b.render(new Float32Array(128), f, unity);
			expect(b.sounding).toBe(1);
			chord(3200);
			for (let f = 0; f < out.length; f += 128)
				b.render(out.subarray(f, f + 128), 3200 + f, unity);
			return out;
		};
		expect(later(true)).toEqual(later(false));
	});
});

describe("letting recordings go", () => {
	const layers = [0.5, 1].map((maxVelocity) => ({
		maxVelocity,
		zones: [48, 72].map((root) => ({
			root,
			scale: 1 / 32767,
			data: new Int16Array(64).fill(9000),
		})),
	}));
	const held = () => {
		const b = bank(16);
		b.addSamples("m", { rate: SR, gain: 1, layers });
		return b;
	};
	const p = part("sampler", { samples: "m" });
	const sounding = (b: VoiceBank) =>
		[0.4, 0.9].map((vel) =>
			[48, 72].map((pitch) => {
				const before = b.sounding;
				b.noteOn(0, p, 0, 0, pitch, vel, SR);
				return b.sounding > before;
			}),
		);

	test("only the recordings named fall silent", () => {
		const b = held();
		b.removeSamples("m", [{ layer: 1, root: 48 }]);
		expect(sounding(b)).toEqual([
			[true, true],
			[false, true],
		]);
	});

	test("several go at once, and one let go can be sent again", () => {
		const b = held();
		b.removeSamples("m", [
			{ layer: 0, root: 72 },
			{ layer: 1, root: 48 },
		]);
		expect(sounding(b)).toEqual([
			[true, false],
			[false, true],
		]);
		b.addSamples("m", { rate: SR, gain: 1, layers });
		expect(sounding(b)).toEqual([
			[true, true],
			[true, true],
		]);
	});

	test("without names the whole set goes, and a set never held is no error", () => {
		const b = held();
		b.removeSamples("m");
		expect(b.hasSamples("m")).toBe(false);
		b.removeSamples("other", [{ layer: 0, root: 48 }]);
		expect(b.hasSamples("other")).toBe(false);
	});
});
