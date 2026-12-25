/**
 * The last stage of the music synth, on the whole mix after every voice and
 * room: a warm low shelf, a little air, a slow glue compressor and a soft
 * saturation. A score's parts are balanced before it, so it changes how full
 * the mix is and not what is in it.
 *
 * `glueFrom` is the mean level the glue starts at, and `glueAmount` the share
 * of the excess, in decibels, it takes away. `process` works in place.
 *
 * **The two sides share one gain and exchange no signal**: a part panned hard
 * to one side stays there, and a centred part stays identical on both.
 *
 * **It is not a limiter.** `asinh` bends peaks and never bounds them, so a
 * voice whose filter runs away still leaves full scale, where
 * `tests/music-low-rate.test.ts` finds it.
 *
 * **Silence in is exact silence out**, from the first silent block.
 */
export const FINISH = {
	lowHz: 180,
	lowGain: 0.3,
	airHz: 5500,
	airGain: 0.35,
	glueFrom: 0.07,
	glueAmount: 0.35,
	glueS: 0.12,
	makeup: 0.95,
	drive: 1.5,
} as const;

const GLUE_EVERY = 16;

/** The mix's finishing stage: one per engine, allocating nothing after its
 *  constructor. */
export class Finish {
	private readonly lowCoef: number;
	private readonly airCoef: number;
	private readonly glueCoef: number;
	private readonly gainCoef: number;
	private lowL = 0;
	private lowR = 0;
	private airL = 0;
	private airR = 0;
	private power = 0;
	private gain = 1;
	private gainTo = 1;
	private tick = 0;

	constructor(sampleRate: number) {
		const onePole = (hz: number) =>
			1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
		this.lowCoef = onePole(FINISH.lowHz);
		this.airCoef = onePole(FINISH.airHz);
		this.glueCoef = 1 - Math.exp(-1 / (FINISH.glueS * sampleRate));
		this.gainCoef = 1 - Math.exp(-1 / (0.01 * sampleRate));
	}

	process(L: Float32Array, R: Float32Array) {
		const n = L.length;
		let heard = false;
		for (let k = 0; k < n && !heard; k++) heard = L[k] !== 0 || R[k] !== 0;
		if (!heard) {
			this.clear();
			return;
		}
		const { lowCoef, airCoef, glueCoef, gainCoef } = this;
		const { lowGain, airGain, glueFrom, glueAmount, makeup, drive } = FINISH;
		for (let k = 0; k < n; k++) {
			const l = L[k];
			const r = R[k];
			this.lowL += lowCoef * (l - this.lowL);
			this.lowR += lowCoef * (r - this.lowR);
			this.airL += airCoef * (l - this.airL);
			this.airR += airCoef * (r - this.airR);
			this.power += glueCoef * (0.5 * (l * l + r * r) - this.power);
			// Stryker disable next-line UpdateOperator: counting down meets the same multiples
			if (this.tick++ % GLUE_EVERY === 0) {
				const level = Math.sqrt(this.power);
				// Stryker disable next-line EqualityOperator: at glueFrom itself the gain is 1 either way
				this.gainTo = level > glueFrom ? (glueFrom / level) ** glueAmount : 1;
			}
			this.gain += gainCoef * (this.gainTo - this.gain);
			const g = drive * makeup * this.gain;
			L[k] =
				Math.asinh(g * (l + lowGain * this.lowL + airGain * (l - this.airL))) /
				drive;
			R[k] =
				Math.asinh(g * (r + lowGain * this.lowR + airGain * (r - this.airR))) /
				drive;
		}
	}

	private clear() {
		this.lowL = this.lowR = this.airL = this.airR = 0;
		this.power = 0;
		this.gain = this.gainTo = 1;
		this.tick = 0;
	}
}
