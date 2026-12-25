import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { AudioFX, cueLengthS } from "../src/audio";
import {
	CUE_BUS,
	type Cue,
	type FlightMix,
	VOICE_CAPS,
	type VoicedCueKind,
} from "../src/audio-cue";
import { FULL_CUE_GAIN, fullLayers, keyed } from "../src/full-sound";
import {
	type FakeGain,
	type FakeNode,
	reaches,
	unlocked,
	withFakeWindow,
} from "./lib/fake-audio";

withFakeWindow(beforeEach, afterEach);

const POOLED: Cue[] = [
	{ kind: "laser", voice: "crack" },
	{ kind: "gunLocked" },
	{ kind: "explosion" },
	{ kind: "shieldHit", pool: "fore", share: 1, sided: true },
	{ kind: "hullHit", voice: "clang" },
	{ kind: "hitLanded", on: "shield" },
	{ kind: "hitLanded", on: "hull" },
	{ kind: "dock" },
	{ kind: "scoop" },
	{ kind: "alert" },
	{ kind: "ui" },
	{ kind: "notify", tone: "message" },
	{ kind: "notify", tone: "good" },
	{ kind: "notify", tone: "bad" },
	{ kind: "press" },
	{ kind: "refuse" },
	{ kind: "focus" },
];
const named = (cues: Cue[]) =>
	cues.map((c) => [Object.values(c).join(" "), c] as const);

const QUIET: FlightMix = {
	hum: 1,
	drive: 0,
	rcs: 0,
	spool: 0,
	cruise: 0,
	cruiseSpeed: 0,
	cruiseVoice: "shimmer",
	clickRate: 0,
	faintClickRate: 0,
};
const BURN: FlightMix = { ...QUIET, drive: 1, rcs: 1 };

describe("the full one-shots", () => {
	test.each(named(POOLED))(
		"%s: louder than heavy, with added layers",
		(_n, cue) => {
			const full = unlocked("full");
			full.audio.play(cue);
			const heavy = unlocked("heavy");
			heavy.audio.play(cue);
			expect(FULL_CUE_GAIN[cue.kind]).toBeGreaterThan(1);
			expect(full.ctx.sources.length).toBeGreaterThan(heavy.ctx.sources.length);
		},
	);

	test.each(named(POOLED))("%s: plays through its own bus only", (_n, cue) => {
		const { audio, ctx, buses } = unlocked("full");
		audio.play(cue);
		const own = buses[CUE_BUS[cue.kind]];
		for (const source of ctx.sources) {
			expect(reaches(source, own)).toBe(true);
			for (const other of Object.values(buses))
				if (other !== own) expect(reaches(source, other)).toBe(false);
		}
	});

	test.each(named(POOLED))(
		"%s: has stopped when its pool says so",
		(_n, cue) => {
			const { audio, ctx } = unlocked("full");
			audio.play(cue);
			const length = cueLengthS(cue.kind as VoicedCueKind, "full");
			for (const s of ctx.sources as (FakeNode & { stoppedAt: number[] })[])
				for (const at of s.stoppedAt)
					expect(at - ctx.currentTime).toBeLessThanOrEqual(length + 1e-9);
		},
	);

	test("the laser and the shield keep their rulings: no falling pitch, no tone", () => {
		for (const l of fullLayers({ kind: "laser", voice: "crack" }))
			if (l.part === "body") expect(l.from).toBe(l.to);
		for (const l of fullLayers(POOLED[3])) expect(l.part).toBe("noise");
	});

	test("a burst still holds at the class cap", () => {
		const { audio, ctx, buses } = unlocked("full");
		for (let i = 0; i < 30; i++) audio.play({ kind: "laser", voice: "crack" });
		const trim = ctx.gains.find(
			(g) => g.gain.value === FULL_CUE_GAIN.laser && reaches(g, buses.combat),
		) as FakeGain;
		const voices = ctx.gains.filter((g) => g.outputs.includes(trim));
		expect(voices).toHaveLength(30);
		expect(voices.filter((g) => g.gain.target > 0)).toHaveLength(
			VOICE_CAPS.weapons,
		);
	});
});

describe("the full loops", () => {
	test("the hum alone builds no drive layers, and a burn builds them once", () => {
		const { audio, ctx } = unlocked("full");
		audio.flight(QUIET);
		const idle = ctx.sources.length;
		audio.flight(BURN);
		const burning = ctx.sources.length;
		expect(burning).toBeGreaterThan(idle);
		for (let i = 0; i < 60; i++) audio.flight(BURN);
		expect(ctx.sources.length).toBe(burning);
	});

	test("a held level is written once, and a cut drive goes to exactly zero", () => {
		const { audio, ctx } = unlocked("full");
		audio.flight(BURN);
		const writes = () =>
			ctx.gains.reduce((n, g) => n + g.gain.events.length, 0);
		const before = writes();
		for (let i = 0; i < 60; i++) audio.flight(BURN);
		expect(writes()).toBe(before);
		const moved = ctx.gains.filter((g) => g.gain.target > 0);
		audio.flight({ ...QUIET, hum: 0 });
		const cut = moved.filter((g) => g.gain.events.at(-1)?.[1] === 0);
		expect(cut.length).toBeGreaterThanOrEqual(6);
	});

	test("the combat layers stop and let go with the beam's graph, and come back", () => {
		const { audio, ctx } = unlocked("full");
		const mix = { beam: 1, heat: 0.5, sizzleFore: 0, sizzleAft: 0 };
		audio.weapons(mix);
		const first = ctx.sources.length;
		audio.setLevel("combat", 0);
		audio.weapons(mix);
		const running = (
			ctx.sources as (FakeNode & { stoppedAt: number[]; loop?: boolean })[]
		).filter((s) => s.loop !== false && s.stoppedAt.length === 0);
		expect(running).toHaveLength(0);
		audio.setLevel("combat", 1);
		audio.weapons(mix);
		expect(ctx.sources.length).toBe(first * 2);
	});
});

describe("the radio's relay", () => {
	test("is heard at both ends, leaves the words alone and the cached line untouched", () => {
		const line = new Float32Array(16000);
		const out = keyed(line, 16000);
		const peak = (a: number, b: number) =>
			Math.max(...out.slice(a, b).map(Math.abs));
		expect(out).toHaveLength(line.length);
		expect(peak(0, 1400)).toBeGreaterThan(0.2);
		expect(peak(14080, 16000)).toBeGreaterThan(0.15);
		expect(peak(2000, 14000)).toBe(0);
		expect(line.every((v) => v === 0)).toBe(true);
	});

	test("a voice in the music is not keyed", () => {
		const { audio, ctx } = unlocked("full");
		audio.speak(new Float32Array(800), 8000, "music");
		const src = ctx.sources.at(-1) as unknown as {
			buffer: { getChannelData(c: number): Float32Array };
		};
		expect(src.buffer.getChannelData(0).every((v) => v === 0)).toBe(true);
	});
});

test("full is what a new engine plays", () => {
	expect(new AudioFX().punch).toBe("full");
});
