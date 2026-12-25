import type {
	Cue,
	CueBus,
	CueKind,
	FlightMix,
	VoicedCueKind,
	WeaponMix,
} from "./audio-cue";
import { DriveLoops } from "./drive-voices";
import { SoundKit } from "./sound-kit";

/** One added part of a full voice: a driven low body, a band of noise whose
 *  filter moves, or a sine partial. */
export type FullLayer =
	| {
			readonly part: "body";
			readonly from: number;
			readonly to: number;
			readonly dur: number;
			readonly level: number;
			readonly drive: number;
			readonly delayS?: number;
	  }
	| {
			readonly part: "noise";
			readonly type: BiquadFilterType;
			readonly fromHz: number;
			readonly toHz: number;
			readonly dur: number;
			readonly vol: number;
			readonly q?: number;
			readonly delayS?: number;
	  }
	| {
			readonly part: "ring";
			readonly hz: number;
			readonly dur: number;
			readonly vol: number;
			readonly delayS?: number;
	  };

/** Each cue's level on the full arm, over what `heavy` plays. */
export const FULL_CUE_GAIN: Readonly<Partial<Record<CueKind, number>>> = {
	laser: 1.3,
	gunLocked: 1.8,
	explosion: 1.3,
	shieldHit: 1.9,
	hullHit: 1.35,
	hitLanded: 1.7,
	dock: 1.6,
	scoop: 1.4,
	alert: 1.6,
	ui: 1.8,
	notify: 2.2,
	press: 2,
	refuse: 2.4,
	focus: 2.2,
	cruiseEngage: 1.3,
	cruiseDrop: 1.4,
	witchspaceHum: 1.6,
	witchspaceSweep: 1.6,
	witchspaceFlash: 1.35,
	witchspaceRide: 1.5,
	witchspaceUnfold: 1.8,
	witchspaceRift: 1.4,
};

/** The loops' level on the full arm, over what `heavy` plays. */
export const FULL_LOOP_GAIN = {
	flight: 1.5,
	clicks: 1.6,
	weapons: 1.6,
	drill: 1.6,
} as const;

const LAYERS: Readonly<Record<string, readonly FullLayer[]>> = {
	"laser:crack": [
		{ part: "body", from: 58, to: 58, dur: 0.16, level: 0.3, drive: 3 },
		{
			part: "noise",
			type: "lowpass",
			fromHz: 5200,
			toHz: 500,
			dur: 0.24,
			vol: 0.2,
		},
	],
	gunLocked: [
		{ part: "body", from: 170, to: 95, dur: 0.05, level: 0.16, drive: 2 },
	],
	shieldHit: [
		{
			part: "noise",
			type: "bandpass",
			fromHz: 210,
			toHz: 120,
			dur: 0.26,
			vol: 0.75,
			q: 0.8,
		},
		{
			part: "noise",
			type: "bandpass",
			fromHz: 900,
			toHz: 3600,
			dur: 0.42,
			vol: 0.12,
			q: 1.6,
		},
	],
	"hullHit:clang": [
		{ part: "body", from: 88, to: 42, dur: 0.6, level: 0.36, drive: 2.5 },
		{ part: "ring", hz: 98, dur: 0.9, vol: 0.07 },
		{ part: "ring", hz: 143, dur: 0.75, vol: 0.05 },
		{
			part: "noise",
			type: "bandpass",
			fromHz: 1900,
			toHz: 700,
			dur: 0.35,
			vol: 0.12,
			q: 2.5,
			delayS: 0.09,
		},
	],
	"hitLanded:shield": [
		{
			part: "noise",
			type: "bandpass",
			fromHz: 420,
			toHz: 240,
			dur: 0.12,
			vol: 0.12,
		},
	],
	"hitLanded:hull": [
		{ part: "body", from: 105, to: 55, dur: 0.14, level: 0.03, drive: 2 },
		{
			part: "noise",
			type: "lowpass",
			fromHz: 1800,
			toHz: 300,
			dur: 0.2,
			vol: 0.035,
		},
	],
	explosion: [
		{
			part: "body",
			from: 120,
			to: 42,
			dur: 0.45,
			level: 0.34,
			drive: 3,
			delayS: 0.13,
		},
		{
			part: "noise",
			type: "lowpass",
			fromHz: 2600,
			toHz: 110,
			dur: 2.3,
			vol: 0.26,
			delayS: 0.1,
		},
	],
	dock: [
		{
			part: "body",
			from: 95,
			to: 42,
			dur: 0.4,
			level: 0.34,
			drive: 2.5,
			delayS: 0.09,
		},
		{
			part: "noise",
			type: "bandpass",
			fromHz: 5200,
			toHz: 1700,
			dur: 0.8,
			vol: 0.07,
			delayS: 0.2,
		},
	],
	scoop: [
		{ part: "body", from: 130, to: 58, dur: 0.2, level: 0.22, drive: 2.5 },
		{
			part: "noise",
			type: "lowpass",
			fromHz: 1400,
			toHz: 200,
			dur: 0.3,
			vol: 0.1,
			delayS: 0.04,
		},
	],
	alert: [
		{ part: "body", from: 220, to: 220, dur: 0.2, level: 0.14, drive: 3 },
	],
	ui: [{ part: "body", from: 190, to: 120, dur: 0.05, level: 0.12, drive: 2 }],
	"notify:message": [
		{ part: "ring", hz: 440, dur: 0.3, vol: 0.06 },
		{ part: "ring", hz: 659.5, dur: 0.5, vol: 0.055, delayS: 0.09 },
	],
	"notify:good": [
		{ part: "ring", hz: 392, dur: 0.24, vol: 0.055 },
		{ part: "ring", hz: 494, dur: 0.24, vol: 0.055, delayS: 0.07 },
		{ part: "ring", hz: 659.5, dur: 0.5, vol: 0.06, delayS: 0.14 },
	],
	"notify:bad": [
		{ part: "body", from: 311, to: 311, dur: 0.22, level: 0.07, drive: 2.5 },
		{
			part: "body",
			from: 233,
			to: 233,
			dur: 0.42,
			level: 0.08,
			drive: 2.5,
			delayS: 0.13,
		},
	],
	press: [
		{ part: "body", from: 210, to: 120, dur: 0.05, level: 0.13, drive: 2 },
		{
			part: "noise",
			type: "bandpass",
			fromHz: 2600,
			toHz: 1800,
			dur: 0.012,
			vol: 0.16,
			q: 1.2,
		},
	],
	refuse: [
		{ part: "body", from: 98, to: 98, dur: 0.09, level: 0.12, drive: 3 },
		{
			part: "body",
			from: 92,
			to: 92,
			dur: 0.13,
			level: 0.12,
			drive: 3,
			delayS: 0.1,
		},
	],
	focus: [
		{
			part: "noise",
			type: "bandpass",
			fromHz: 1500,
			toHz: 1100,
			dur: 0.014,
			vol: 0.05,
			q: 1.2,
		},
	],
};

const layerKey = (cue: Cue): string => {
	switch (cue.kind) {
		case "laser":
		case "hullHit":
			return `${cue.kind}:${cue.voice}`;
		case "hitLanded":
			return `${cue.kind}:${cue.on}`;
		case "notify":
			return `${cue.kind}:${cue.tone}`;
		default:
			return cue.kind;
	}
};

/** What the full arm adds to `cue`, over what `heavy` plays. */
export const fullLayers = (cue: Cue): readonly FullLayer[] =>
	LAYERS[layerKey(cue)] ?? [];

const PART_TAIL_S = 0.06;

/** How long a pooled cue's added layers ring, s: the longest variant's. */
export const fullLayersLengthS = (kind: VoicedCueKind): number =>
	Math.max(
		0,
		...Object.entries(LAYERS)
			.filter(([key]) => key.split(":")[0] === kind)
			.flatMap(([, layers]) =>
				layers.map((l) => (l.delayS ?? 0) + l.dur + PART_TAIL_S),
			),
	);

/** A radio line with the transmitter's relay heard as it keys and lets go. A
 *  new buffer: the lines are cached and said again. */
export function keyed(samples: Float32Array, rate: number): Float32Array {
	const out = Float32Array.from(samples);
	const clunk = (at: number, level: number) => {
		const n = Math.round(0.09 * rate);
		for (let i = 0; i < n && at + i < out.length; i++) {
			const t = i / rate;
			out[at + i] +=
				level *
				(Math.sin(2 * Math.PI * 145 * t) * Math.exp(-t / 0.022) +
					0.5 * Math.sin(2 * Math.PI * 1900 * t) * Math.exp(-t / 0.003));
		}
	};
	clunk(0, 0.4);
	clunk(Math.max(0, out.length - Math.round(0.12 * rate)), 0.3);
	return out;
}

const CABIN = { seconds: 0.18, decayS: 0.04 } as const;
const CABIN_LEVEL: Readonly<Record<CueBus, number>> = {
	ship: 0.5,
	combat: 0.45,
	console: 0.35,
};

function cabinImpulse(ctx: BaseAudioContext): AudioBuffer {
	const len = Math.floor(ctx.sampleRate * CABIN.seconds);
	const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
	for (let c = 0; c < 2; c++) {
		const d = buffer.getChannelData(c);
		const pre = Math.floor(ctx.sampleRate * (c === 0 ? 0.003 : 0.0043));
		let low = 0;
		let energy = 0;
		for (let i = pre; i < len; i++) {
			low += (Math.random() * 2 - 1 - low) * 0.55;
			d[i] = low * Math.exp(-(i - pre) / ctx.sampleRate / CABIN.decayS);
			energy += d[i] * d[i];
		}
		const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0;
		for (let i = pre; i < len; i++) d[i] *= scale;
	}
	return buffer;
}

interface FlightLayers {
	readonly roar: GainNode;
	readonly roarFilter: BiquadFilterNode;
	readonly sub: GainNode;
	readonly subOscs: readonly (readonly [OscillatorNode, number])[];
	readonly exhaust: GainNode;
	readonly exhaustBand: BiquadFilterNode;
	readonly gas: GainNode;
}

interface WeaponLayers {
	readonly root: GainNode;
	readonly sources: AudioScheduledSourceNode[];
	readonly body: GainNode;
	readonly bodyFilter: BiquadFilterNode;
	readonly air: GainNode;
	readonly field: GainNode;
}

/** The full arm's own nodes: a small stereo cabin beside each cue bus, and the
 *  loops' added layers. Everything ends on a cue bus, so the volume rows, the
 *  mute and the ducks reach it. */
export class FullStage {
	private drive: DriveLoops | null = null;
	private readonly inputs = new Map<CueBus, GainNode>();
	private readonly trims = new Map<string, GainNode>();
	private impulse: AudioBuffer | null = null;
	private flightLayers: FlightLayers | null = null;
	private weaponLayers: WeaponLayers | null = null;
	private readonly aimed = new Map<AudioParam, number>();

	constructor(
		readonly kit: SoundKit,
		private readonly buses: Readonly<Record<CueBus, GainNode>>,
	) {}

	out(bus: CueBus, gain = 1): GainNode {
		const key = `${bus}:${gain}`;
		let trim = this.trims.get(key);
		if (!trim) {
			trim = this.kit.gain(this.input(bus), gain);
			this.trims.set(key, trim);
		}
		return trim;
	}

	flight(mix: FlightMix) {
		this.drive ??= new DriveLoops(this.kit, this.out("ship"));
		this.drive.set(mix);
		if (!this.flightLayers) {
			if (!(mix.drive + mix.rcs > 0)) return;
			this.flightLayers = this.makeFlight();
		}
		const g = this.flightLayers;
		const d = mix.drive;
		this.aim(g.roar.gain, 0.5 * d ** 1.6, 0.12);
		this.aim(g.roarFilter.frequency, 160 + 1300 * d, 0.2);
		this.aim(g.sub.gain, 0.16 * d ** 1.6, 0.14);
		for (const [osc, base] of g.subOscs)
			this.aim(osc.frequency, base * (1 + 0.25 * d), 0.3);
		this.aim(g.exhaust.gain, 0.12 * d * d, 0.1);
		this.aim(g.exhaustBand.frequency, 600 + 1100 * d, 0.2);
		this.aim(g.gas.gain, 0.42 * mix.rcs, 0.025);
	}

	weapons(mix: WeaponMix) {
		if (!this.weaponLayers) {
			if (!(mix.beam + mix.sizzleFore + mix.sizzleAft > 0)) return;
			this.weaponLayers = this.makeWeapons();
		}
		const g = this.weaponLayers;
		const release = mix.beam > 0 ? 0.012 : 0.06;
		this.aim(g.body.gain, 0.17 * mix.beam, release);
		this.aim(g.bodyFilter.frequency, 260 + 500 * mix.heat, 0.1);
		this.aim(g.air.gain, 0.1 * mix.beam, release);
		this.aim(g.field.gain, 0.4 * Math.max(mix.sizzleFore, mix.sizzleAft), 0.04);
	}

	dropWeapons() {
		const g = this.weaponLayers;
		if (!g) return;
		for (const src of g.sources) src.stop();
		g.root.disconnect();
		for (const param of [
			g.body.gain,
			g.bodyFilter.frequency,
			g.air.gain,
			g.field.gain,
		])
			this.aimed.delete(param);
		this.weaponLayers = null;
	}

	private aim(param: AudioParam, value: number, tau: number) {
		const had = this.aimed.get(param) ?? 0;
		if (value === had) return;
		if (value !== 0 && Math.abs(value - had) < 0.01 * Math.abs(had)) return;
		this.aimed.set(param, value);
		param.setTargetAtTime(value, this.kit.ctx.currentTime, tau);
	}

	private input(bus: CueBus): GainNode {
		let input = this.inputs.get(bus);
		if (input) return input;
		input = this.kit.gain(this.buses[bus], 1);
		const cabin = this.kit.ctx.createConvolver();
		cabin.normalize = false;
		this.impulse ??= cabinImpulse(this.kit.ctx);
		cabin.buffer = this.impulse;
		cabin.connect(this.kit.gain(this.buses[bus], CABIN_LEVEL[bus]));
		input.connect(cabin);
		this.inputs.set(bus, input);
		return input;
	}

	private makeFlight(): FlightLayers {
		const out = this.out("ship");

		const roar = this.kit.gain(out);
		const churn = this.kit.gain(roar, 0.75);
		const churnDepth = this.kit.ctx.createGain();
		churnDepth.gain.value = 2.2;
		churnDepth.connect(churn.gain);
		this.kit.loop("brown", this.kit.filter("lowpass", 7, 0.7, churnDepth), 0.3);
		const roarFilter = this.kit.filter("lowpass", 160, 0.6, churn);
		this.kit.wide("brown", roarFilter, 0.111);

		const sub = this.kit.gain(out);
		const subDrive = this.kit.driven(
			this.kit.filter("lowpass", 340, 0.7, sub),
			2.5,
		);
		const subOscs = [
			[this.kit.osc("triangle", 41, subDrive), 41],
			[this.kit.osc("sawtooth", 61.7, this.kit.gain(subDrive, 0.4)), 61.7],
		] as const;

		const exhaust = this.kit.gain(out);
		const exhaustBand = this.kit.filter("bandpass", 600, 0.5, exhaust);
		this.kit.wide("white", exhaustBand, 0.271);

		const gas = this.kit.gain(out);
		this.kit.wide("white", this.kit.filter("bandpass", 420, 0.8, gas), 0.533);
		this.kit.wide(
			"white",
			this.kit.filter("highpass", 3800, 0.7, this.kit.gain(gas, 0.35)),
			0.719,
		);

		return {
			roar,
			roarFilter,
			sub,
			subOscs,
			exhaust,
			exhaustBand,
			gas,
		};
	}

	private makeWeapons(): WeaponLayers {
		const root = this.kit.gain(this.out("combat"), 1);
		const body = this.kit.gain(root);
		const bodyFilter = this.kit.filter("lowpass", 260, 1.2, body);
		const drive = this.kit.driven(bodyFilter, 3);
		const air = this.kit.gain(root);
		const field = this.kit.gain(root);
		return {
			root,
			body,
			bodyFilter,
			air,
			field,
			sources: [
				this.kit.osc("sawtooth", 54.7, drive),
				this.kit.osc("sawtooth", 82.1, this.kit.gain(drive, 0.5)),
				...this.kit.wide(
					"white",
					this.kit.filter("bandpass", 1500, 0.6, air),
					0.191,
				),
				...this.kit.wide(
					"white",
					this.kit.filter("bandpass", 240, 0.9, field),
					0.457,
				),
			],
		};
	}
}
