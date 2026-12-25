/**
 * The synth's space (#560, after the principal's first listening on #548):
 * a stereo reverb and a ping-pong echo that the voices send into.
 *
 * The first synth was mono and dry, and the principal heard it as not sounding
 * good; the references he named — Elite Dangerous, Vangelis, No Man's Sky —
 * all put their sound in a large space. So every part has a reverb send and an
 * echo send (`PartSpec.reverb`, `PartSpec.echo`), and this module is where
 * those sends go.
 *
 * - **The reverb** takes its send without the lows, which would cloud the
 *   tail, and smears it through four allpasses a side, so an attack blooms
 *   rather than repeats. Then an eight-line feedback delay network whose
 *   lines each drift slowly in length, so no resonance stands still and rings
 *   like metal: a Hadamard mix
 *   between the lines, a one-pole damping in each loop so the highs die
 *   first, and a gain per line set from its length so the whole decays 60 dB
 *   in `reverbS`. The left send feeds the even lines and the right the odd,
 *   and each side reads its own set, so the tail is wide
 *   (`tests/music-space.test.ts` holds the decay and the width).
 * - **The echo** is a ping-pong: a repeat every `echoS`, left then right,
 *   each quieter by `echoFeedback` and darker by a lowpass, and a share of it
 *   (`echoToReverb`) sent on into the reverb.
 *
 * **Nothing allocates in `process`** (#543 D1): every line is sized once, in
 * the constructor. **And it goes exactly silent**: once nothing has come in
 * and nothing it holds is louder than -120 dB, the lines are cleared and
 * `process` adds nothing until the next send, so an idle synth writes zeros
 * rather than a decaying denormal hiss.
 */

export interface SpaceSpec {
	/** Seconds for the reverb to fall 60 dB. */
	readonly reverbS: number;
	/** Seconds between echoes. */
	readonly echoS: number;
	/** Each echo's level against the one before, `0`..`<1`. */
	readonly echoFeedback: number;
}

/** The longest echo the line holds. */
export const ECHO_MAX_S = 2;
/** Line lengths, ms: mutually prime-ish, so their echoes do not pile up. */
const LINES_MS = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.7, 73.1];
const PRE_DELAY_S = 0.02;
/** Where each loop's damping starts to eat the highs. */
const DAMP_HZ = 8000;
const LOW_CUT_HZ = 110;
const DIFFUSE_MS = [
	[4.77, 3.59, 12.73, 9.31],
	[6.83, 2.71, 15.17, 7.39],
];
const DIFFUSE = 0.6;
const DRIFT_S = 0.00035;
const DRIFT_HZ = [0.31, 0.43, 0.53, 0.37, 0.61, 0.47, 0.71, 0.59];
/** How long a new echo time takes to arrive (#587): the old tap fades out
 *  as the new one fades in, so the move has no step and no pitch bend. */
const ECHO_GLIDE_S = 0.05;
/** Where each echo's lowpass sits: every repeat is darker than the last. */
const ECHO_TONE_HZ = 4500;
/** Below this, what the space holds is silence (-120 dB). */
const QUIET = 1e-6;

const onePole = (hz: number, sr: number) =>
	1 - Math.exp((-2 * Math.PI * hz) / sr);

export class Space {
	/** The share of the echo sent on into the reverb. */
	echoToReverb = 0.35;
	private readonly lines: Float32Array[];
	private readonly len: Int32Array;
	private readonly pos: Int32Array;
	private readonly gain: Float64Array;
	private readonly damp: Float64Array;
	private readonly mix = new Float64Array(8);
	private readonly dampCoef: number;
	private readonly driftDepth: number;
	private readonly driftPh = new Float64Array(8);
	private readonly driftAt = new Float64Array(8);
	private readonly driftStep = new Float64Array(8);
	private readonly diffusers: readonly (readonly Float32Array[])[];
	private readonly diffusePos = [new Int32Array(4), new Int32Array(4)];
	private readonly lowCoef: number;
	private lowL = 0;
	private lowR = 0;
	private decayS = 0;
	private readonly ringFrames: number;
	private readonly pre: Float32Array;
	private preW = 0;
	private readonly preLen: number;
	private readonly echoL: Float32Array;
	private readonly echoR: Float32Array;
	private echoW = 0;
	private echoD = 1;
	/** The tap being faded in, in frames, and how far: -1 for none. */
	private echoNext = -1;
	private echoMix = 0;
	/** A time asked for while a glide runs: the next glide's. -1 for none. */
	private echoQueued = -1;
	private readonly echoStep: number;
	private fb = 0;
	private lpL = 0;
	private lpR = 0;
	private readonly echoCoef: number;
	private quietFrames = 0;
	private isSilent = true;

	constructor(
		private readonly sampleRate: number,
		spec: SpaceSpec,
	) {
		this.driftDepth = DRIFT_S * sampleRate;
		const room = Math.ceil(2 * this.driftDepth) + 2;
		this.len = Int32Array.from(
			LINES_MS.map((ms) => Math.round((ms / 1000) * sampleRate)),
		);
		this.lines = Array.from(this.len, (l) => new Float32Array(l + room));
		this.diffusers = DIFFUSE_MS.map((side) =>
			side.map((ms) => new Float32Array(Math.round((ms / 1000) * sampleRate))),
		);
		this.lowCoef = onePole(LOW_CUT_HZ, sampleRate);
		this.pos = new Int32Array(8);
		this.gain = new Float64Array(8);
		this.damp = new Float64Array(8);
		this.dampCoef = onePole(DAMP_HZ, sampleRate);
		this.preLen = Math.round(PRE_DELAY_S * sampleRate);
		this.ringFrames =
			this.lines[7].length +
			this.preLen +
			Math.max(
				...this.diffusers.map((side) => side.reduce((t, d) => t + d.length, 0)),
			);
		// Two interleaved channels: left at even indices, right at odd.
		this.pre = new Float32Array(2 * this.preLen);
		const echoLen = Math.ceil(ECHO_MAX_S * sampleRate) + 1;
		this.echoL = new Float32Array(echoLen);
		this.echoR = new Float32Array(echoLen);
		this.echoCoef = onePole(ECHO_TONE_HZ, sampleRate);
		this.echoStep = 1 / Math.max(1, Math.round(ECHO_GLIDE_S * sampleRate));
		this.set(spec);
	}

	/** Change the decay and the echo. The decay and feedback take effect from
	 *  the next frame; the echo time as `setEcho` moves it. */
	set(spec: SpaceSpec) {
		this.setDecay(spec.reverbS);
		this.setEcho(spec.echoS);
		this.fb = Math.min(0.95, Math.max(0, spec.echoFeedback));
	}

	setDecay(reverbS: number) {
		const rt = Math.max(0.1, reverbS);
		// Stryker disable next-line ConditionalExpression: it only saves writing the same gains again
		if (rt === this.decayS) return;
		this.decayS = rt;
		// Stryker disable next-line EqualityOperator: a typed array drops a write past its end
		for (let i = 0; i < 8; i++)
			this.gain[i] = 10 ** ((-3 * this.len[i]) / this.sampleRate / rt);
	}

	/**
	 * Move the echo to `echoS`, held to the line's length (#587: the engine
	 * retimes it to the tempo on every bar line). A silent space takes it at
	 * once; a sounding one glides, reading the old and the new tap together
	 * over `ECHO_GLIDE_S`. Asked again mid-glide, the newest time waits for
	 * the glide to end.
	 */
	setEcho(echoS: number) {
		const d = Math.max(
			1,
			Math.min(this.echoL.length - 1, Math.round(echoS * this.sampleRate)),
		);
		if (this.isSilent) {
			this.echoD = d;
			this.echoNext = this.echoQueued = -1;
			return;
		}
		if (this.echoNext >= 0) {
			this.echoQueued = d === this.echoNext ? -1 : d;
			return;
		}
		if (d === this.echoD) return;
		this.echoNext = d;
		this.echoMix = 0;
	}

	/** True while the space holds nothing and adds nothing. */
	get silent(): boolean {
		return this.isSilent;
	}

	/**
	 * Take one block of sends and add the space's output into `outL`/`outR`.
	 * The three sends are the same length as the outputs.
	 */
	process(
		revL: Float32Array,
		revR: Float32Array,
		echo: Float32Array,
		outL: Float32Array,
		outR: Float32Array,
	) {
		const n = outL.length;
		let input = 0;
		for (let k = 0; k < n; k++)
			input = Math.max(
				input,
				Math.abs(revL[k]),
				Math.abs(revR[k]),
				Math.abs(echo[k]),
			);
		if (this.isSilent && input === 0) return;
		this.isSilent = false;

		const { lines, pos, gain, damp, mix, driftAt, driftStep } = this;
		// Stryker disable next-line EqualityOperator: a typed array drops a write past its end
		for (let i = 0; i < 8; i++) {
			driftAt[i] = this.lineDelay(i);
			const ph = this.driftPh[i] + (n * DRIFT_HZ[i]) / this.sampleRate;
			this.driftPh[i] = ph - Math.floor(ph);
			driftStep[i] = (this.lineDelay(i) - driftAt[i]) / n;
		}
		const low = this.lowCoef;
		const d = this.dampCoef;
		const ec = this.echoCoef;
		const eLen = this.echoL.length;
		let held = 0;
		for (let k = 0; k < n; k++) {
			// The echo: read, darken, cross-feed, and write.
			let r = this.echoW - this.echoD;
			if (r < 0) r += eLen;
			let tapL = this.echoL[r];
			let tapR = this.echoR[r];
			if (this.echoNext >= 0) {
				let r2 = this.echoW - this.echoNext;
				if (r2 < 0) r2 += eLen;
				const x = this.echoMix;
				tapL += x * (this.echoL[r2] - tapL);
				tapR += x * (this.echoR[r2] - tapR);
				this.echoMix += this.echoStep;
				if (this.echoMix >= 1) this.endGlide(true);
			}
			this.lpL += ec * (tapL - this.lpL);
			this.lpR += ec * (tapR - this.lpR);
			const eL = this.lpL;
			const eR = this.lpR;
			this.echoL[this.echoW] = echo[k] + this.fb * eR;
			this.echoR[this.echoW] = this.fb * eL;
			this.echoW = this.echoW + 1 === eLen ? 0 : this.echoW + 1;

			// The pre-delay, then into the network.
			const pw = 2 * this.preW;
			this.lowL += low * (this.pre[pw] - this.lowL);
			this.lowR += low * (this.pre[pw + 1] - this.lowR);
			const inL = this.diffuse(0, this.pre[pw] - this.lowL);
			const inR = this.diffuse(1, this.pre[pw + 1] - this.lowR);
			this.pre[pw] = revL[k] + this.echoToReverb * eL;
			this.pre[pw + 1] = revR[k] + this.echoToReverb * eR;
			this.preW = this.preW + 1 === this.preLen ? 0 : this.preW + 1;

			for (let i = 0; i < 8; i++) {
				const line = lines[i];
				let at = pos[i] - driftAt[i];
				driftAt[i] += driftStep[i];
				// Stryker disable next-line EqualityOperator: a drifting tap never lands on 0 exactly
				if (at < 0) at += line.length;
				const j = Math.floor(at);
				const a = line[j];
				const b = line[j + 1 === line.length ? 0 : j + 1];
				damp[i] += d * (a + (b - a) * (at - j) - damp[i]);
				mix[i] = damp[i];
			}
			// Each side reads its own lines, signed apart so no low note lines up.
			const wetL = 0.5 * (mix[0] - mix[2] + mix[4] - mix[6]);
			const wetR = 0.5 * (mix[1] + mix[3] - mix[5] - mix[7]);
			// The Hadamard mix, in place, normalised so it loses nothing.
			for (let h = 1; h < 8; h *= 2)
				for (let i = 0; i < 8; i += 2 * h)
					for (let j = i; j < i + h; j++) {
						const a = mix[j];
						const b = mix[j + h];
						mix[j] = a + b;
						mix[j + h] = a - b;
					}
			for (let i = 0; i < 8; i++) {
				lines[i][pos[i]] =
					gain[i] * mix[i] * 0.35355339059327373 + (i % 2 === 0 ? inL : inR);
				pos[i] = pos[i] + 1 === lines[i].length ? 0 : pos[i] + 1;
			}
			outL[k] += wetL + eL;
			outR[k] += wetR + eR;
			held = Math.max(
				held,
				Math.abs(wetL),
				Math.abs(wetR),
				Math.abs(eL),
				Math.abs(eR),
			);
		}

		// Silence once every stored frame has been read below the floor: the
		// echo's line, the longest loop and the pre-delay all pass in that time.
		if (input === 0 && held < QUIET) {
			this.quietFrames += n;
			if (
				this.quietFrames >
				Math.max(this.echoD, this.echoNext) + this.ringFrames
			)
				this.clear();
		} else this.quietFrames = 0;
	}

	private lineDelay(i: number): number {
		return (
			this.len[i] +
			this.driftDepth * (1 + Math.sin(2 * Math.PI * this.driftPh[i]))
		);
	}

	private diffuse(side: number, x: number): number {
		const lines = this.diffusers[side];
		const pos = this.diffusePos[side];
		let y = x;
		for (let s = 0; s < 4; s++) {
			const line = lines[s];
			const p = pos[s];
			const held = line[p];
			const into = y + DIFFUSE * held;
			line[p] = into;
			y = held - DIFFUSE * into;
			pos[s] = p + 1 === line.length ? 0 : p + 1;
		}
		return y;
	}

	/**
	 * A glide has reached its tap, the one place the three glide fields move
	 * together (sage round 1). A time asked for during it starts the next
	 * glide with `chain`; without, the space takes that time at once.
	 */
	private endGlide(chain: boolean) {
		this.echoD = this.echoNext;
		const queued = this.echoQueued;
		this.echoNext = this.echoQueued = -1;
		if (queued < 0 || queued === this.echoD) return;
		if (chain) {
			this.echoNext = queued;
			this.echoMix = 0;
		} else this.echoD = queued;
	}

	/** Drop everything the space holds, at once: silence from the next frame.
	 *  The engine's, once a stop now has faded the space out (`MusicEngine`). */
	clear() {
		for (const l of this.lines) l.fill(0);
		this.damp.fill(0);
		this.driftPh.fill(0);
		for (const side of this.diffusers) for (const l of side) l.fill(0);
		this.lowL = this.lowR = 0;
		this.pre.fill(0);
		this.echoL.fill(0);
		this.echoR.fill(0);
		this.lpL = this.lpR = 0;
		// A glide in flight has nothing left to glide over: take its end.
		if (this.echoNext >= 0) this.endGlide(false);
		this.quietFrames = 0;
		this.isSilent = true;
	}
}
