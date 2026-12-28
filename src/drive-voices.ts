import type { FlightMix, SweepSwallow } from "./audio-cue";
import type { Pacer } from "./audio-pacer";
import { type NoiseKind, ParamAimer, type SoundKit } from "./sound-kit";

const SILENT = 0.0001;

const PLATE = [173, 291, 463, 787, 1327, 2210] as const;
const SIDES = [0, -0.4, 0.4, -0.7, 0.7, 0.15] as const;

/** The wind-up's shares at which a contactor is thrown. */
export const CONTACTORS = [0.1, 0.36, 0.62, 0.86] as const;

/** How fast the one shaft turns, `0`..`1`: the wind-up takes it to
 *  `SHAFT_ENGAGED`, where cruise picks it up. */
export const SHAFT_ENGAGED = 0.45;
export const shaftSpeed = (
	spool: number,
	cruising: boolean,
	cruiseSpeed: number,
): number =>
	cruising
		? SHAFT_ENGAGED + (1 - SHAFT_ENGAGED) * cruiseSpeed
		: SHAFT_ENGAGED * spool ** 1.3;

function rough(kit: SoundKit, hz: number, to: AudioNode, shake: number) {
	const o = kit.osc("sawtooth", hz, to);
	const depth = kit.ctx.createGain();
	depth.gain.value = hz * shake;
	depth.connect(o.frequency);
	const noise = kit.loop(
		"white",
		kit.filter("lowpass", 90, 0.7, depth),
		hz / 97,
	);
	return { o, noise };
}

function blades(kit: SoundKit, hz: number, to: AudioNode) {
	const cut = kit.gain(to, 0.5);
	const depth = kit.ctx.createGain();
	depth.gain.value = 0.5;
	depth.connect(cut.gain);
	return { cut, rate: kit.osc("sawtooth", hz, depth) };
}

/** How far ahead a paced one-shot builds a strike in the frame it starts;
 *  a later strike is built on a later task, at the same time on the clock. */
export const PACED_HORIZON_S = 0.1;

/** A one-shot's running sources, which a paced one grows as its later strikes
 *  are built; `whenEnded` fires once the source that ends last has ended, and
 *  `cancel` drops the strikes not yet built. */
export interface Played {
	readonly root: GainNode;
	readonly sources: readonly AudioScheduledSourceNode[];
	whenEnded(done: () => void): void;
	cancel(): void;
}

type Strike = readonly [at: number, size: number, level: number, side: number];

class OneShot {
	readonly root: GainNode;
	private readonly sources: AudioScheduledSourceNode[] = [];
	private last: AudioScheduledSourceNode | null = null;
	private endAt = Number.NEGATIVE_INFINITY;
	private readonly startedAt: number;
	private held: Strike[] = [];
	private ended: (() => void) | null = null;

	constructor(
		readonly kit: SoundKit,
		out: AudioNode,
		private readonly pacer?: Pacer,
	) {
		this.root = kit.gain(out, 1);
		this.startedAt = kit.ctx.currentTime;
	}

	until<T extends AudioScheduledSourceNode>(src: T, seconds: number): T {
		const at = this.kit.ctx.currentTime + seconds;
		src.stop(at);
		this.sources.push(src);
		if (at > this.endAt) {
			this.endAt = at;
			this.last = src;
		}
		return src;
	}

	envelope(to: AudioNode, points: readonly (readonly [number, number])[]) {
		const g = this.kit.gain(to);
		this.kit.path(g.gain, points);
		return g;
	}

	thud(at: number, from: number, to: number, dur: number, level: number) {
		const { kit } = this;
		const env = this.envelope(kit.driven(kit.gain(this.root, level), 2.5), [
			[at, SILENT],
			[at + 0.006, 1],
			[at + dur, SILENT],
		]);
		const o = this.until(kit.osc("sine", from, env), at + dur + 0.02);
		kit.path(o.frequency, [
			[at, from],
			[at + dur * 0.6, to],
		]);
	}

	noise(kind: NoiseKind, to: AudioNode, seconds: number) {
		for (const src of this.kit.wide(kind, to, Math.random()))
			this.until(src, seconds);
	}

	growl(
		hz: readonly (readonly [number, number])[],
		to: AudioNode,
		end: number,
	) {
		const { o, noise } = rough(this.kit, hz[0][1], to, 1.1);
		this.kit.path(o.frequency, hz);
		this.until(o, end);
		this.until(noise, end);
	}

	private readonly steels = new Map<number, AudioNode>();
	private steel(side: number): AudioNode {
		let into = this.steels.get(side);
		if (!into) {
			const { kit } = this;
			into = kit.driven(kit.gain(kit.pan(this.root, side), 0.42), 2.6);
			this.steels.set(side, into);
		}
		return into;
	}

	teeth(
		at: number,
		count: number,
		[fromS, toS]: readonly [number, number],
		{ size, level, side }: { size: number; level: number; side: number },
	): number {
		let next = at;
		for (let i = 0; i < count; i++) {
			this.clank(next, size, level * (0.8 + 0.4 * Math.random()), side);
			next += fromS * (toS / fromS) ** (i / Math.max(1, count - 1));
		}
		return next;
	}

	clank(at: number, size: number, level: number, side = 0) {
		if (this.pacer && at > PACED_HORIZON_S) {
			this.held.push([at, size, level, side]);
			return;
		}
		this.strike(at, size, level, side);
	}

	private strike(at: number, size: number, level: number, side: number) {
		const { kit } = this;
		const strike = this.envelope(this.steel(side), [
			[at, SILENT],
			[at + 0.0015, level],
			[at + 0.05 + 0.16 * size, SILENT],
		]);
		const struck = kit.ctx.createGain();
		const src = kit.loop("white", struck, at);
		PLATE.forEach((hz, i) => {
			const off = 0.93 + Math.random() * 0.14;
			struck.connect(
				kit.filter(
					"bandpass",
					(hz * off) / size,
					14,
					kit.gain(strike, 2.6 / (1 + i * 0.35)),
				),
			);
		});
		this.until(src, at + 0.07 + 0.16 * size);
	}

	valve(at: number, dur: number, level: number, side = 0) {
		const { kit } = this;
		const env = this.envelope(kit.pan(this.root, side), [
			[at, SILENT],
			[at + 0.012, level],
			[at + dur * 0.35, level * 0.35],
			[at + dur, SILENT],
		]);
		const jet = kit.filter("bandpass", 4200, 0.7, env);
		kit.path(jet.frequency, [
			[at, 5200],
			[at + dur, 1500],
		]);
		this.until(kit.loop("white", jet, at + 0.4), at + dur + 0.02);
	}

	scrape(
		to: AudioNode,
		side: number,
		[hz, q]: readonly [number, number],
		seconds: number,
		grip: { floor: number; swing: number; gapS: number; jitterS: number },
	): BiquadFilterNode {
		const { kit } = this;
		const drag = kit.gain(kit.pan(to, side), grip.floor);
		for (
			let at = 0;
			at < seconds;
			at += grip.gapS + Math.random() * grip.jitterS
		)
			drag.gain.setTargetAtTime(
				grip.floor + grip.swing * Math.random() ** 3,
				kit.ctx.currentTime + at,
				0.032,
			);
		const plate = kit.filter("bandpass", hz, q, drag);
		this.noise("white", plate, seconds + 0.03);
		return plate;
	}

	private step(): boolean {
		const next = this.held.shift();
		if (next) {
			const [at, size, level, side] = next;
			const due = at - (this.kit.ctx.currentTime - this.startedAt);
			if (due > 0) this.strike(due, size, level, side);
		}
		if (this.held.length > 0) return true;
		this.settle();
		return false;
	}

	private settle() {
		const ended = this.ended;
		if (!ended) return;
		this.ended = null;
		if (this.last && this.kit.ctx.currentTime < this.endAt)
			this.last.onended = ended;
		else ended();
	}

	done(): Played {
		this.held.sort((a, b) => a[0] - b[0]);
		const paced = this.held.length > 0;
		if (paced) this.pacer?.add({ step: () => this.step() });
		return {
			root: this.root,
			sources: this.sources,
			whenEnded: (done) => {
				this.ended = done;
				if (this.held.length === 0) this.settle();
			},
			cancel: () => {
				if (this.held.length === 0) return;
				this.held = [];
				this.settle();
			},
		};
	}
}

/** The jump drive's presses: strokes of a ram that quicken and grow, each a
 *  blow, a plate and a breath of its valve, over a labouring motor. */
export function playCharge(kit: SoundKit, out: AudioNode, seconds: number) {
	const shot = new OneShot(kit, out);
	const lastS = seconds - 0.34;
	let stroke = 0;
	for (
		let at = 0.02, gap = 0.42;
		at < lastS;
		at += gap, gap = Math.max(0.09, gap * 0.85)
	) {
		const share = at / seconds;
		const side = stroke++ % 2 ? 0.45 : -0.45;
		shot.thud(at, 104, 42, 0.17, 0.24 + 0.24 * share);
		shot.clank(at + 0.012, 2.1, 0.6 + 0.6 * share, side);
		if (gap > 0.24)
			shot.teeth(at + 0.12, 3, [0.05, 0.035], {
				size: 0.7,
				level: 0.16,
				side: -side,
			});
		if (gap > 0.2) shot.valve(at + 0.07, Math.min(0.2, gap * 0.7), 0.1, -side);
	}
	const load = shot.envelope(shot.root, [
		[0, SILENT],
		[seconds * 0.8, 0.17],
		[seconds, SILENT],
	]);
	const lid = kit.filter("lowpass", 180, 1, load);
	kit.path(lid.frequency, [
		[0, 180],
		[seconds, 900],
	]);
	for (const hz of [43, 61])
		shot.growl(
			[
				[0, hz],
				[seconds, hz * 1.7],
			],
			lid,
			seconds + 0.02,
		);
	return shot.done();
}

/** The rotor run past its limit: growl, blade chop and a shriek of bearings
 *  climbing to the cut. A swallow stalls it to silence before that. */
export function playRise(
	kit: SoundKit,
	out: AudioNode,
	seconds: number,
	swallow?: SweepSwallow,
) {
	const shot = new OneShot(kit, out);
	const len = Math.max(0.05, seconds);
	const end = len + 0.03;
	let into: AudioNode = shot.root;
	if (swallow) {
		const stallS = swallow.fromS + 0.72 * (swallow.toS - swallow.fromS);
		const closing = shot.envelope(into, [
			[swallow.fromS, 1],
			[stallS, 0.8],
			[swallow.toS, SILENT],
		]);
		closing.gain.value = 1;
		into = closing;
	}
	const env = shot.envelope(into, [
		[0, 0.03],
		[len * 0.3, 0.55],
		[len - 0.02, 1],
		[len, SILENT],
	]);
	const lid = kit.filter(
		"lowpass",
		500,
		1,
		kit.driven(kit.gain(env, 0.17), 3.5),
	);
	kit.path(lid.frequency, [
		[0, 500],
		[len, 4200],
	]);
	for (const hz of [52, 71])
		shot.growl(
			[
				[0, hz],
				[len, hz * 4.2],
			],
			lid,
			end,
		);
	const { cut, rate } = blades(kit, 24, kit.gain(env, 0.8));
	kit.path(rate.frequency, [
		[0, 24],
		[len, 170],
	]);
	shot.until(rate, end);
	const wash = kit.filter("bandpass", 500, 1, cut);
	kit.path(wash.frequency, [
		[0, 500],
		[len, 3800],
	]);
	shot.noise("white", wash, end);
	for (const [i, ratio] of [1, 1.43, 2.17].entries()) {
		const bearing = kit.filter(
			"bandpass",
			620 * ratio,
			22,
			kit.gain(kit.pan(env, SIDES[i]), 1.1),
		);
		kit.path(bearing.frequency, [
			[0, 420 * ratio],
			[len, 2100 * ratio],
		]);
		shot.noise("white", bearing, end);
	}
	const gears = blades(kit, 9, kit.gain(env, 1.3));
	kit.path(gears.rate.frequency, [
		[0, 9],
		[len, 46],
	]);
	shot.until(gears.rate, end);
	const mesh = kit.filter("bandpass", 900, 7, gears.cut);
	kit.path(mesh.frequency, [
		[0, 700],
		[len, 1500],
	]);
	shot.noise("white", mesh, end);
	return shot.done();
}

/** The hull struck by the jump: plates ringing dead, and loose metal after. */
export function playShock(kit: SoundKit, out: AudioNode, pacer?: Pacer) {
	const shot = new OneShot(kit, out, pacer);
	shot.clank(0, 3.6, 2.2, -0.3);
	shot.clank(0.035, 2.5, 1.6, 0.4);
	shot.clank(0.16, 3, 1, 0);
	for (let i = 0; i < 12; i++)
		shot.clank(
			0.12 + 0.9 * Math.random() ** 1.4,
			0.8 + Math.random(),
			0.4 * (1 - i / 14),
			Math.random() * 1.6 - 0.8,
		);
	return shot.done();
}

/** Inside the tunnel: a hull under full load. A roar held level, metal
 *  grinding in it, and plates that rattle at no steady rate. */
export function playRide(
	kit: SoundKit,
	out: AudioNode,
	seconds: number,
	openS: number,
	pacer?: Pacer,
) {
	const shot = new OneShot(kit, out, pacer);
	const env = shot.envelope(shot.root, [
		[0, SILENT],
		[openS, 1],
		[Math.max(openS + 0.01, seconds - 0.3), 1],
		[seconds, SILENT],
	]);
	const end = seconds + 0.03;
	shot.noise(
		"brown",
		kit.filter("lowpass", 520, 0.7, kit.gain(env, 0.33)),
		end,
	);
	const lid = kit.filter("lowpass", 760, 1.2, kit.gain(env, 0.15));
	const torque = kit.driven(lid, 3);
	for (const hz of [47, 66, 101])
		shot.growl([[0, hz]], kit.gain(torque, 0.6), end);
	for (let at = openS; at < seconds - 1.2; at += 0.16 + Math.random() * 0.4)
		shot.clank(
			at,
			1.2 + Math.random() * 2,
			0.25 + 0.55 * Math.random() ** 2,
			Math.random() * 1.6 - 0.8,
		);
	const { cut, rate } = blades(kit, 74, kit.gain(env, 0.32));
	shot.until(rate, end);
	shot.noise("white", kit.filter("bandpass", 1350, 0.7, cut), end);
	for (const [i, hz] of [388, 913, 1720].entries())
		shot.scrape(env, SIDES[i + 1], [hz, 16], seconds, {
			floor: 0.15,
			swing: 1.7,
			gapS: 0.05,
			jitterS: 0.18,
		});
	return shot.done();
}

/** The drive let down: a long vent, the rotor running out, and contactors
 *  dropping back one by one. */
export function playUnfold(kit: SoundKit, out: AudioNode, seconds: number) {
	const shot = new OneShot(kit, out);
	shot.valve(0, seconds * 0.95, 0.85, -0.35);
	shot.valve(0.09, seconds * 0.7, 0.65, 0.45);
	const env = shot.envelope(shot.root, [
		[0, SILENT],
		[0.15, 1.5],
		[seconds * 0.6, 0.8],
		[seconds, SILENT],
	]);
	const { cut, rate } = blades(kit, 120, env);
	kit.path(rate.frequency, [
		[0, 120],
		[seconds, 9],
	]);
	shot.until(rate, seconds + 0.02);
	const wash = kit.filter("bandpass", 2400, 1.1, cut);
	kit.path(wash.frequency, [
		[0, 2400],
		[seconds, 170],
	]);
	shot.noise("white", wash, seconds + 0.02);
	for (const [share, side] of [
		[0.22, -0.6],
		[0.41, 0.5],
		[0.66, -0.2],
	]) {
		shot.clank(seconds * share, 1.7, 0.75, side);
		shot.thud(seconds * share, 110, 55, 0.1, 0.14);
	}
	return shot.done();
}

/** The rift left behind the ship: metal dragged over metal, slower and duller
 *  until it is gone. */
export function playRift(kit: SoundKit, out: AudioNode, seconds: number) {
	const shot = new OneShot(kit, out);
	const env = shot.envelope(shot.root, [
		[0, SILENT],
		[0.5, 1],
		[seconds * 0.55, 0.45],
		[seconds, SILENT],
	]);
	const lid = kit.filter("lowpass", 620, 1.2, kit.gain(env, 0.17));
	kit.path(lid.frequency, [
		[0, 620],
		[seconds, 110],
	]);
	for (const hz of [49, 69])
		shot.growl(
			[
				[0, hz],
				[seconds, hz * 0.62],
			],
			lid,
			seconds + 0.02,
		);
	for (let at = 0.45; at < seconds * 0.7; at += 0.13 + Math.random() * 0.34)
		shot.clank(
			at,
			1.3 + Math.random() * 1.4,
			0.3 * (1 - at / (seconds * 0.8)),
			Math.random() * 1.2 - 0.6,
		);
	for (const [i, hz] of [340, 610, 1090].entries()) {
		const plate = shot.scrape(env, SIDES[i + 1], [hz, 13], seconds, {
			floor: 0.08,
			swing: 1.3,
			gapS: 0.06,
			jitterS: 0.24,
		});
		kit.path(plate.frequency, [
			[0, hz],
			[seconds, hz * 0.55],
		]);
	}
	return shot.done();
}

/** Cruise taking hold: a contactor, then the clutch closing on the shaft. */
export function playEngage(kit: SoundKit, out: AudioNode) {
	const shot = new OneShot(kit, out);
	shot.clank(0, 1.2, 0.8, -0.4);
	shot.valve(0.03, 0.3, 0.32, 0.4);
	const hit =
		shot.teeth(0.06, 6, [0.055, 0.026], { size: 1.1, level: 0.45, side: 0.3 }) +
		0.03;
	shot.thud(hit, 175, 42, 0.42, 0.62);
	shot.clank(hit, 3.4, 2.2, -0.15);
	shot.clank(hit + 0.045, 2.1, 1.3, 0.35);
	shot.teeth(hit + 0.17, 4, [0.07, 0.13], {
		size: 1.6,
		level: 0.3,
		side: -0.3,
	});
	const grab = shot.envelope(shot.root, [
		[hit, SILENT],
		[hit + 0.02, 0.27],
		[hit + 1.1, SILENT],
	]);
	const lid = kit.filter("lowpass", 2600, 1, grab);
	kit.path(lid.frequency, [
		[hit, 2600],
		[hit + 1, 200],
	]);
	for (const hz of [46, 63])
		shot.growl(
			[
				[hit, hz * 1.9],
				[hit + 0.8, hz],
			],
			lid,
			hit + 1.12,
		);
	const blast = shot.envelope(shot.root, [
		[hit, SILENT],
		[hit + 0.008, 0.38],
		[hit + 1.2, SILENT],
	]);
	const wash = kit.filter("lowpass", 6000, 0.7, blast);
	kit.path(wash.frequency, [
		[hit, 6000],
		[hit + 1, 140],
	]);
	shot.noise("white", wash, hit + 1.22);
	return shot.done();
}

/** Cruise letting go: the clutch thrown, a brake dragging the rotor down, and
 *  the pressure let out. */
export function playDrop(kit: SoundKit, out: AudioNode) {
	const shot = new OneShot(kit, out);
	const stopS = 1.05;
	shot.thud(0, 170, 48, 0.22, 0.42);
	shot.clank(0, 3, 2, 0.2);
	shot.teeth(0.09, 9, [0.045, 0.16], { size: 1.2, level: 0.42, side: -0.3 });
	const brake = shot.envelope(shot.root, [
		[0, SILENT],
		[0.04, 1],
		[stopS * 0.7, 0.6],
		[stopS, SILENT],
	]);
	const { cut, rate } = blades(kit, 130, kit.gain(brake, 1));
	kit.path(rate.frequency, [
		[0, 130],
		[stopS, 11],
	]);
	shot.until(rate, stopS + 0.02);
	for (const [i, hz] of [1900, 2730, 640].entries()) {
		const shoe = kit.filter(
			"bandpass",
			hz,
			i < 2 ? 12 : 1.5,
			kit.gain(cut, i < 2 ? 0.9 : 0.5),
		);
		kit.path(shoe.frequency, [
			[0, hz],
			[stopS, hz * 0.2],
		]);
		shot.noise("white", shoe, stopS + 0.02);
	}
	const lid = kit.filter("lowpass", 900, 1, kit.gain(brake, 0.17));
	shot.growl(
		[
			[0, 118],
			[stopS, 40],
		],
		lid,
		stopS + 0.02,
	);
	shot.clank(0.98, 2.4, 0.9, -0.35);
	shot.thud(0.98, 115, 48, 0.16, 0.24);
	shot.valve(0.9, 0.55, 0.2, 0.4);
	return shot.done();
}

interface Graph {
	readonly growl: GainNode;
	readonly growlLid: BiquadFilterNode;
	readonly shafts: readonly (readonly [OscillatorNode, number])[];
	readonly chop: GainNode;
	readonly chopBand: BiquadFilterNode;
	readonly chopRate: OscillatorNode;
	readonly bearing: GainNode;
	readonly bearings: readonly (readonly [BiquadFilterNode, number])[];
	readonly room: GainNode;
	readonly roomLid: BiquadFilterNode;
	readonly draught: GainNode;
	readonly draughtBand: BiquadFilterNode;
}

/** The wind-up and cruise as one machine on one shaft (`shaftSpeed`): it runs
 *  up, is clutched in, and runs down on its own when let go. */
export class DriveLoops {
	private graph: Graph | null = null;
	private readonly params: ParamAimer;
	private at = -1;
	private spooled = 0;
	private lurch = 0;

	constructor(
		private readonly kit: SoundKit,
		private readonly out: AudioNode,
	) {
		this.params = new ParamAimer(kit.ctx);
	}

	set(mix: FlightMix) {
		const t = this.kit.ctx.currentTime;
		const span = this.at < 0 ? 0 : Math.min(0.25, t - this.at);
		this.at = t;
		const s = mix.spool;
		const on = mix.cruise;
		const c = mix.cruiseSpeed;
		if (!this.graph) {
			if (!(s + on > 0)) return;
			this.graph = this.make();
		}
		const g = this.graph;
		const running = s > 0 || on > 0;
		const turn = shaftSpeed(s, on > 0, c);
		const swing = running ? 0.09 : 0.7;
		const fade = running ? 0.14 : 0.3;
		for (const [i, share] of CONTACTORS.entries())
			if (this.spooled < share && s >= share) {
				this.lurch = 1;
				this.clunk(2.5 - 0.2 * i, 0.95 + 0.15 * i, i % 2 ? 0.45 : -0.45);
			}
		this.spooled = s;
		this.lurch *= Math.exp(-span / 0.16);
		const load =
			on > 0 ? 0.55 + 0.45 * on : 2.1 * s ** 0.6 * (1 + 0.7 * this.lurch);
		const calm = on > 0;
		this.params.aim(g.growl.gain, (calm ? 0.042 : 0.1) * load, fade);
		this.params.aim(g.growlLid.frequency, 200 * 2 ** (2.6 * turn), swing);
		for (const [o, hz] of g.shafts)
			this.params.aim(
				o.frequency,
				hz * (1 + 1.5 * turn) * (1 - 0.22 * this.lurch),
				swing,
			);
		this.params.aim(
			g.chop.gain,
			(calm ? 0.135 : 0.29) * load * (0.5 + 0.5 * turn),
			fade,
		);
		this.params.aim(g.chopRate.frequency, 13 * 2 ** (3.5 * turn), swing);
		this.params.aim(g.chopBand.frequency, 330 * 2 ** (3.1 * turn), swing);
		this.params.aim(g.bearing.gain, (calm ? 0.12 : 0.5) * load * turn, fade);
		for (const [f, ratio] of g.bearings)
			this.params.aim(f.frequency, 360 * ratio * 2 ** (2.8 * turn), swing);
		this.params.aim(g.room.gain, 0.2 * on, 0.3);
		this.params.aim(g.roomLid.frequency, 170 + 330 * c, 0.3);
		this.params.aim(g.draught.gain, 0.08 * on * c, 0.25);
		this.params.aim(g.draughtBand.frequency, 700 * 2 ** (2.9 * c), 0.25);

		if (on > 0 && Math.random() < 1 - Math.exp(-(0.06 + 0.12 * c) * span))
			this.rattle(c);
	}

	private play(build: (shot: OneShot) => void) {
		const shot = new OneShot(this.kit, this.out);
		build(shot);
		const { whenEnded, root } = shot.done();
		whenEnded(() => root.disconnect());
	}

	private clunk(size: number, level: number, side: number) {
		this.play((shot) => {
			shot.clank(0, size, level, side);
			shot.thud(0, 125, 50, 0.14, 0.26);
			shot.teeth(0.08, 3, [0.045, 0.07], { size: 1, level: 0.22, side: -side });
		});
	}

	private rattle(speed: number) {
		const side = Math.random() * 1.6 - 0.8;
		const size = 0.9 + Math.random() * 1.8;
		const hits = 2 + Math.floor(Math.random() * 4);
		this.play((shot) => {
			let at = 0;
			for (let i = 0; i < hits; i++) {
				shot.clank(at, size, (0.13 + 0.05 * speed) * (1 - i / 7), side);
				at += 0.035 + Math.random() * 0.07;
			}
		});
	}

	private make(): Graph {
		const { kit, out } = this;
		const growl = kit.gain(out);
		const growlLid = kit.filter("lowpass", 200, 1.1, growl);
		const strained = kit.driven(growlLid, 3.2);
		const shafts = [41, 58.3].map(
			(hz) => [rough(kit, hz, kit.gain(strained, 0.5), 0.9).o, hz] as const,
		);
		const chop = kit.gain(out);
		const { cut, rate } = blades(kit, 13, chop);
		const chopBand = kit.filter("bandpass", 330, 1, cut);
		kit.wide("white", chopBand, 0.397);
		const bearing = kit.gain(out);
		const bearings = [1, 1.47, 2.23].map((ratio, i) => {
			const f = kit.filter(
				"bandpass",
				360 * ratio,
				20,
				kit.pan(bearing, SIDES[i]),
			);
			kit.loop("white", f, 0.29 * (i + 1));
			return [f, ratio] as const;
		});
		const room = kit.gain(out);
		const roomLid = kit.filter("lowpass", 170, 0.7, room);
		kit.wide("brown", roomLid, 0.613);
		const draught = kit.gain(out);
		const draughtBand = kit.filter("bandpass", 700, 0.6, draught);
		kit.wide("white", draughtBand, 0.811);
		return {
			growl,
			growlLid,
			shafts,
			chop,
			chopBand,
			chopRate: rate,
			bearing,
			bearings,
			room,
			roomLid,
			draught,
			draughtBand,
		};
	}
}
