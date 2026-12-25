import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Cue, FlightMix } from "../src/audio-cue";
import { CONTACTORS, shaftSpeed } from "../src/drive-voices";
import {
	type FakeNode,
	FakeParam,
	reaches,
	unlocked,
	withFakeWindow,
} from "./lib/fake-audio";

withFakeWindow(beforeEach, afterEach);

type Source = FakeNode & {
	stoppedAt: number[];
	loop?: boolean;
	onended?: () => void;
};

const onlyModulates = (n: FakeNode): boolean =>
	n.outputs.length > 0 &&
	n.outputs.every((o) => o instanceof FakeParam || onlyModulates(o));

const SWALLOW = { fromS: 0.2, toS: 1.15 };
const RIDE: Cue = {
	kind: "witchspaceRide",
	voice: "bed",
	seconds: 4,
	openS: 0.5,
	ringHz: 3,
};
const TIMED: [string, Cue, number][] = [
	["charge", { kind: "witchspaceHum", seconds: 2 }, 2],
	["long charge", { kind: "witchspaceHum", seconds: 6 }, 6],
	[
		"swallowed rise",
		{ kind: "witchspaceSweep", riseS: 1.4, swallow: SWALLOW },
		1.4,
	],
	["unfold", { kind: "witchspaceUnfold", seconds: 1.6 }, 1.6],
	["rift", { kind: "witchspaceRift", seconds: 4.5 }, 4.5],
	["ride", RIDE, 4],
];
const FLIGHT: FlightMix = {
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

describe("the wind-up", () => {
	test("cruise picks the shaft up at the speed the wind-up left it", () => {
		expect(shaftSpeed(0, false, 0)).toBe(0);
		expect(shaftSpeed(1, false, 0)).toBe(shaftSpeed(0, true, 0));
		expect(shaftSpeed(0, true, 1)).toBe(1);
	});

	test("each contactor is thrown once on the way up, and again on the next", () => {
		const { audio, ctx } = unlocked("full");
		const run = () => {
			let thrown = 0;
			for (let i = 1; i <= 100; i++) {
				const before = ctx.sources.length;
				audio.flight({ ...FLIGHT, spool: i / 100 });
				if (i > 1 && ctx.sources.length > before) thrown++;
			}
			audio.flight(FLIGHT);
			return thrown;
		};
		expect(run()).toBe(CONTACTORS.length);
		expect(run()).toBe(CONTACTORS.length);
	});
});

describe("the jump's voices", () => {
	test.each(TIMED)(
		"%s: ends in its time, on the ship bus",
		(_n, cue, seconds) => {
			const { audio, ctx, buses } = unlocked("full");
			audio.play(cue);
			const sources = ctx.sources as Source[];
			expect(sources.length).toBeGreaterThan(0);
			for (const s of sources) {
				expect(s.stoppedAt.length).toBeGreaterThan(0);
				for (const at of s.stoppedAt)
					expect(at - ctx.currentTime).toBeLessThanOrEqual(seconds + 0.06);
				if (!onlyModulates(s)) expect(reaches(s, buses.ship)).toBe(true);
			}
		},
	);

	test("a rift heard from outside lets its pan go when its last voice ends", () => {
		const { audio, ctx } = unlocked("full");
		audio.play({
			kind: "witchspaceRift",
			seconds: 4.5,
			spatial: { pan: 0.5, gain: 0.37 },
		});
		const ended = (ctx.sources as Source[]).filter((s) => s.onended);
		expect(ended).toHaveLength(1);
		const gain = ctx.gains.find((g) => g.gain.value === 0.37);
		expect(gain?.disconnected).toBe(false);
		ended[0].onended?.();
		expect(gain?.disconnected).toBe(true);
	});

	test("the ride's close stops every voice of it with the tunnel", () => {
		const { audio, ctx } = unlocked("full");
		audio.play(RIDE);
		audio.play({ kind: "witchspaceRideClose", seconds: 0.7 });
		for (const s of ctx.sources as Source[])
			expect(Math.min(...s.stoppedAt)).toBeCloseTo(ctx.currentTime + 0.75, 6);
	});
});

describe("cruise", () => {
	test("the engine's record of what plays is the frame's own levels", () => {
		const { audio } = unlocked("full");
		const written = () =>
			(audio as unknown as { flightWritten: Partial<FlightMix> }).flightWritten;
		audio.flight({ ...FLIGHT, spool: 0.7 });
		expect(written().spool).toBe(0.7);
		audio.flight({ ...FLIGHT, cruise: 0.8, cruiseSpeed: 0.5 });
		expect(written()).toMatchObject({
			spool: 0,
			cruise: 0.8,
			cruiseSpeed: 0.5,
		});
	});

	test("a cut cruise and spool go to exactly silent", () => {
		const { audio, ctx } = unlocked("full");
		audio.flight({ ...FLIGHT, hum: 0, cruise: 1, cruiseSpeed: 1 });
		const loud = ctx.gains.filter(
			(g) => g.gain.target > 0 && g.gain.events.length,
		);
		audio.flight({ ...FLIGHT, hum: 0 });
		expect(
			loud.filter((g) => g.gain.target === 0).length,
		).toBeGreaterThanOrEqual(5);
	});

	test("the graph is built once; only rattles add voices, and they stop", () => {
		const { audio, ctx } = unlocked("full");
		const random = Math.random;
		Math.random = () => 0.001;
		try {
			const mix = { ...FLIGHT, cruise: 1, cruiseSpeed: 1 };
			audio.flight(mix);
			const built = ctx.sources.length;
			audio.flight(mix);
			expect(ctx.sources.length).toBe(built);
			ctx.currentTime += 0.1;
			audio.flight(mix);
			const rattle = (ctx.sources as Source[]).slice(built);
			expect(rattle.length).toBeGreaterThan(0);
			for (const s of rattle) expect(s.stoppedAt).toHaveLength(1);
		} finally {
			Math.random = random;
		}
	});
});
