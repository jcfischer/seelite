import type { PartSpec } from "./music-score";

const grand = (o: Partial<PartSpec>): PartSpec => ({
	voice: "sampler",
	samples: "piano-grand-rich",
	fallback: "keys",
	level: 1,
	releaseS: 0.35,
	reverb: 0.25,
	...o,
});

const upright = (o: Partial<PartSpec>): PartSpec =>
	grand({ samples: "piano-upright", releaseS: 0.4, reverb: 0.3, ...o });

const damped = (o: Partial<PartSpec>): PartSpec =>
	grand({ decayS: 0.16, sustain: 0, releaseS: 0.06, reverb: 0.12, ...o });

const hush: PartSpec = {
	voice: "noise",
	level: 0.1,
	attackS: 0.001,
	decayS: 0.05,
	sustain: 0,
	releaseS: 0.03,
	reverb: 0.1,
};

const bow: PartSpec = {
	voice: "strings",
	level: 0.1,
	attackS: 0.9,
	releaseS: 1.4,
	vibrato: 0.08,
	index: 0.12,
	lowCutHz: 150,
	reverb: 0.6,
};

/** Every part the piano beds play. The keys: `right`, `left`, `star` and
 *  `melody` ring; `muted` and `thud` are strings damped by hand; `ghostL` and
 *  `ghostR` are the two pianos that answer; `weaveL`, `weaveR` and
 *  `weaveLow` an upright under two crossing hands; `arp` is the line cruise brings
 *  in. */
export const PIANO_PARTS = {
	right: grand({ level: 1.5, pan: 0.12 }),
	left: grand({ level: 1.4, pan: -0.15 }),
	melody: grand({ level: 1.1, pan: 0.05, reverb: 0.35 }),
	star: grand({ level: 0.9, pan: 0.35, reverb: 0.55, echo: 0.35 }),
	felt: grand({ level: 2.2, pan: 0.08, releaseS: 0.6, reverb: 0.3 }),
	feltLow: grand({ level: 2, pan: -0.12, releaseS: 0.6, reverb: 0.25 }),
	ghostL: grand({ level: 1.7, pan: -0.75, reverb: 0.45, echo: 0.2 }),
	ghostR: grand({ level: 1.7, pan: 0.75, reverb: 0.45, echo: 0.2 }),
	arp: grand({ level: 1.4, pan: -0.4, reverb: 0.4, echo: 0.4 }),
	muted: damped({ level: 2, pan: -0.45 }),
	weaveL: upright({ level: 1.1, pan: -0.3 }),
	weaveR: upright({ level: 1.1, pan: 0.3 }),
	weaveLow: upright({ level: 1.3, releaseS: 0.6 }),
	breath: {
		voice: "flute",
		level: 0.13,
		attackS: 0.35,
		releaseS: 0.9,
		glideS: 0.07,
		vibrato: 0.12,
		index: 0.5,
		cutoffHz: 1800,
		pan: -0.1,
		reverb: 0.8,
		echo: 0.3,
	},
	thud: damped({ level: 1.5, decayS: 0.24, pan: -0.1 }),
	bass: {
		voice: "sampler",
		samples: "bass-pizz",
		fallback: "pluck",
		level: 1.9,
		releaseS: 0.12,
		reverb: 0.06,
	},
	sub: {
		voice: "moog",
		level: 0.24,
		cutoffHz: 170,
		attackS: 0.04,
		releaseS: 0.5,
		decayS: 2,
		sustain: 0.6,
		envAmount: 0.6,
		reverb: 0.05,
	},
	juno: {
		voice: "analog",
		level: 0.13,
		unison: 3,
		detune: 0.08,
		spread: 0.9,
		attackS: 0.006,
		decayS: 0.4,
		sustain: 0.15,
		releaseS: 0.25,
		cutoffHz: 320,
		open: 3,
		envAmount: 1.2,
		envDecayS: 0.2,
		sweepS: 53,
		sweepOct: 1.2,
		lowCutHz: 140,
		reverb: 0.4,
		echo: 0.4,
	},
	haze: {
		voice: "analog",
		level: 0.05,
		unison: 6,
		detune: 0.14,
		drift: 2,
		spread: 1,
		attackS: 2.5,
		releaseS: 3,
		cutoffHz: 700,
		open: 1.2,
		lowCutHz: 200,
		reverb: 0.7,
	},
	violins: { ...bow, pan: 0.3 },
	cello: { ...bow, level: 0.13, pan: -0.3, lowCutHz: 60 },
	solo: { ...bow, level: 0.14, attackS: 0.4, glideS: 0.06, vibrato: 0.16 },
	kick: { voice: "kick", level: 0.62, reverb: 0.05 },
	rim: { ...hush, level: 0.95, decayS: 0.035, resonance: 0.75, pan: 0.3 },
	hat: { ...hush, level: 0.5, pan: -0.25 },
	brush: { ...hush, level: 0.3, attackS: 0.02, decayS: 0.16, pan: 0.2 },
	ride: { ...hush, level: 0.2, decayS: 0.5, pan: 0.4, reverb: 0.25 },
	tom: {
		voice: "tone",
		level: 0.4,
		ratio: 1.8,
		decayS: 0.35,
		sustain: 0,
		releaseS: 0.1,
		reverb: 0.2,
	},
} satisfies Readonly<Record<string, PartSpec>>;

const RINGING: readonly (keyof typeof PIANO_PARTS)[] = [
	"right",
	"left",
	"melody",
	"star",
	"felt",
	"feltLow",
	"ghostL",
	"ghostR",
	"arp",
	"weaveL",
	"weaveR",
	"weaveLow",
];

/** The parts the sustain pedal holds. */
export const PEDALLED: ReadonlySet<string> = new Set(RINGING);
