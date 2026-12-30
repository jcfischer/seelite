import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { AudioFX } from "../src/audio";
import { PACER_BUDGET_MS, PACER_GAP_MS, Pacer } from "../src/audio-pacer";
import { PACED_HORIZON_S, playRide, playShock } from "../src/drive-voices";
import { SoundKit } from "../src/sound-kit";
import {
	FakeContext,
	type FakeNode,
	unlocked,
	withFakeWindow,
} from "./lib/fake-audio";

withFakeWindow(beforeEach, afterEach);

type Source = FakeNode & { stoppedAt: number[]; onended?: () => void };

function held(): { pacer: Pacer; woken: (() => void)[] } {
	const woken: (() => void)[] = [];
	return { pacer: new Pacer((run) => woken.push(run)), woken };
}

function drain(woken: (() => void)[]) {
	for (let run = woken.shift(); run; run = woken.shift()) run();
}

function kitOn(ctx: FakeContext): SoundKit {
	return new SoundKit(
		ctx as unknown as BaseAudioContext,
		() => ctx.createBuffer(1, 8000) as unknown as AudioBuffer,
	);
}

function steadyRandom<T>(body: () => T): T {
	const random = Math.random;
	Math.random = () => 0.5;
	try {
		return body();
	} finally {
		Math.random = random;
	}
}

const stops = (ctx: FakeContext) =>
	(ctx.sources as Source[]).flatMap((s) => s.stoppedAt).sort((a, b) => a - b);

const gainTimes = (ctx: FakeContext) =>
	ctx.gains
		.flatMap((g) => g.gain.events.map(([, , t]) => t))
		.sort((a, b) => a - b);

function shockOn(pacer?: Pacer, lateS = 0) {
	const ctx = new FakeContext();
	const out = ctx.createGain() as unknown as AudioNode;
	const played = steadyRandom(() => playShock(kitOn(ctx), out, pacer));
	ctx.currentTime += lateS;
	return { ctx, played };
}

describe("the pacer", () => {
	test("wakes once for work queued before it runs, and stops when done", () => {
		const { pacer, woken } = held();
		let left = 3;
		pacer.add({ step: () => --left > 0 });
		pacer.add({ step: () => false });
		expect(woken).toHaveLength(1);
		expect(pacer.idle).toBe(false);
		drain(woken);
		expect(pacer.idle).toBe(true);
		expect(left).toBe(0);
		expect(woken).toHaveLength(0);
	});

	test("yields to a later task once a task has spent its budget", () => {
		let clock = 1000;
		const woken: (() => void)[] = [];
		const pacer = new Pacer(
			(run) => woken.push(run),
			() => clock,
		);
		let steps = 0;
		pacer.add({
			step: () => {
				steps++;
				clock += PACER_BUDGET_MS / 2;
				return steps < 5;
			},
		});
		woken.shift()?.();
		expect(steps).toBe(2);
		expect(woken).toHaveLength(1);
		pacer.add({ step: () => false });
		expect(woken).toHaveLength(1);
		drain(woken);
		expect(steps).toBe(5);
	});
});

describe("the pacer on its own clock and timer", () => {
	test("stops a task once the wall clock has passed its budget", () => {
		const pacer = new Pacer(() => {});
		let steps = 0;
		pacer.add({
			step: () => {
				const until = performance.now() + PACER_BUDGET_MS / 2 + 0.1;
				while (performance.now() < until);
				return ++steps < 40;
			},
		});
		pacer.run();
		expect(steps).toBeGreaterThan(0);
		expect(steps).toBeLessThan(40);
	});

	test("waits about a frame before it runs, then finishes", async () => {
		const pacer = new Pacer();
		let steps = 0;
		pacer.add({ step: () => ++steps < 3 });
		await new Promise((done) => setTimeout(done, PACER_GAP_MS / 2));
		expect(steps).toBe(0);
		for (let i = 0; i < 100 && steps < 3; i++)
			await new Promise((done) => setTimeout(done, PACER_GAP_MS));
		expect(steps).toBe(3);
	});
});

describe("paced strikes (#1663)", () => {
	test("a shock builds only its first strikes in the frame it starts", () => {
		const { ctx: whole } = shockOn();
		const { ctx: paced } = shockOn(held().pacer);
		expect(paced.sources.length).toBeGreaterThan(0);
		expect(paced.sources.length).toBeLessThan(whole.sources.length);
		const strikesAt = (ctx: FakeContext) =>
			ctx.gains.flatMap((g) =>
				g.gain.events
					.filter(([kind]) => kind === "set")
					.map(([, , t]) => t - ctx.currentTime),
			);
		expect(strikesAt(paced).length).toBeGreaterThan(0);
		for (const at of strikesAt(paced))
			expect(at).toBeLessThanOrEqual(PACED_HORIZON_S);
		expect(Math.max(...strikesAt(whole))).toBeGreaterThan(PACED_HORIZON_S);
	});

	test("a later strike sounds at the time it would have, built late", () => {
		const { ctx: whole } = shockOn();
		const { pacer, woken } = held();
		const { ctx: paced } = shockOn(pacer, 0.05);
		drain(woken);
		const want = stops(whole);
		const got = stops(paced);
		expect(got).toHaveLength(want.length);
		got.forEach((t, i) => expect(t).toBeCloseTo(want[i], 9));
		const wantGains = gainTimes(whole);
		const gotGains = gainTimes(paced);
		expect(gotGains).toHaveLength(wantGains.length);
		gotGains.forEach((t, i) => expect(t).toBeCloseTo(wantGains[i], 9));
	});

	test("a strike whose time has passed before it is built is dropped", () => {
		const { pacer, woken } = held();
		const { ctx } = shockOn(pacer, 5);
		const before = ctx.sources.length;
		drain(woken);
		expect(ctx.sources.length).toBe(before);
	});

	test("its end is the last strike's, once every strike is built", () => {
		const { pacer, woken } = held();
		const { ctx, played } = shockOn(pacer);
		let ended = 0;
		played.whenEnded(() => ended++);
		const listening = () => (ctx.sources as Source[]).filter((s) => s.onended);
		expect(listening()).toHaveLength(0);
		drain(woken);
		const [last] = listening();
		expect(listening()).toHaveLength(1);
		expect(Math.min(...last.stoppedAt)).toBe(stops(ctx).at(-1) as number);
		last.onended?.();
		expect(ended).toBe(1);
	});

	test("it ends at once when its sources are over before its strikes are built", () => {
		const { pacer, woken } = held();
		const { played } = shockOn(pacer, 5);
		let ended = 0;
		played.whenEnded(() => ended++);
		drain(woken);
		expect(ended).toBe(1);
	});

	test("a cancelled one-shot builds nothing more and ends on what it built", () => {
		const { pacer, woken } = held();
		const { ctx, played } = shockOn(pacer);
		let ended = 0;
		played.whenEnded(() => ended++);
		const built = ctx.sources.length;
		played.cancel();
		drain(woken);
		expect(ctx.sources.length).toBe(built);
		const listening = (ctx.sources as Source[]).filter((s) => s.onended);
		expect(listening).toHaveLength(1);
		listening[0].onended?.();
		expect(ended).toBe(1);
	});

	test("a ride's rattles all wait, and its sources grow as they are built", () => {
		const ctx = new FakeContext();
		const { pacer, woken } = held();
		const out = ctx.createGain() as unknown as AudioNode;
		const played = steadyRandom(() => playRide(kitOn(ctx), out, 4, 0.5, pacer));
		const early = played.sources.length;
		drain(woken);
		expect(played.sources.length).toBeGreaterThan(early);
		expect(played.sources.length).toBe(ctx.sources.length);
	});
});

describe("the engine paces only the realtime context", () => {
	const pacing = (audio: AudioFX) =>
		(audio as unknown as { pacing: Pacer }).pacing;
	const drainEngine = (audio: AudioFX) => {
		const pacer = pacing(audio);
		while (!pacer.idle) pacer.run();
	};

	test("an offline render gets every strike before it starts", () => {
		const live = unlocked("full");
		steadyRandom(() =>
			live.audio.play({ kind: "witchspaceFlash", voice: "boom" }),
		);
		const offline = new AudioFX("full");
		const ctx = new FakeContext();
		offline.attach(ctx as unknown as BaseAudioContext);
		steadyRandom(() =>
			offline.play({ kind: "witchspaceFlash", voice: "boom" }),
		);
		expect(ctx.sources.length).toBeGreaterThan(live.ctx.sources.length);
		steadyRandom(() => drainEngine(live.audio));
		expect(live.ctx.sources.length).toBe(ctx.sources.length);
	});

	test.each([
		["a stop", { kind: "witchspaceStop" }],
		["the ride's close", { kind: "witchspaceRideClose", seconds: 0.7 }],
	] as const)("%s drops the ride's unbuilt rattles", (_n, cue) => {
		const { audio, ctx } = unlocked("full");
		audio.play({
			kind: "witchspaceRide",
			voice: "bed",
			seconds: 4,
			openS: 0.5,
			ringHz: 3,
		});
		const built = ctx.sources.length;
		audio.play(cue);
		drainEngine(audio);
		expect(ctx.sources.length).toBe(built);
	});

	test("a new flash drops the old one's unbuilt strikes", () => {
		const { audio, ctx } = unlocked("full");
		const flash = { kind: "witchspaceFlash", voice: "boom" } as const;
		audio.play(flash);
		const one = ctx.sources.length;
		audio.play(flash);
		const two = ctx.sources.length;
		drainEngine(audio);
		const offline = new FakeContext();
		const engine = new AudioFX("full");
		engine.attach(offline as unknown as BaseAudioContext);
		engine.play(flash);
		expect(ctx.sources.length - two).toBe(offline.sources.length - one);
	});
});
