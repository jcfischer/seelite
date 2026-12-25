export type NoiseKind = "brown" | "white";

/** Steers running params, writing only a change of more than one percent of
 *  the last value sent, or any change to or from zero. */
export class ParamAimer {
	private readonly aimed = new Map<AudioParam, number>();

	constructor(private readonly ctx: BaseAudioContext) {}

	aim(param: AudioParam, value: number, tau: number) {
		const had = this.aimed.get(param) ?? 0;
		if (value === had) return;
		if (value !== 0 && Math.abs(value - had) < 0.01 * Math.abs(had)) return;
		this.aimed.set(param, value);
		param.setTargetAtTime(value, this.ctx.currentTime, tau);
	}

	forget(param: AudioParam) {
		this.aimed.delete(param);
	}
}

/** The node builders the full arm's voices share, on one context. Built nodes
 *  start at once; a one-shot's caller stops them. */
export class SoundKit {
	private readonly noise = new Map<NoiseKind, AudioBuffer>();
	private readonly curves = new Map<number, Float32Array<ArrayBuffer>>();

	constructor(
		readonly ctx: BaseAudioContext,
		private readonly makeNoise: (kind: NoiseKind) => AudioBuffer,
	) {}

	gain(to: AudioNode, value = 0): GainNode {
		const g = this.ctx.createGain();
		g.gain.value = value;
		g.connect(to);
		return g;
	}

	filter(
		type: BiquadFilterType,
		hz: number,
		q: number,
		to: AudioNode,
	): BiquadFilterNode {
		const f = this.ctx.createBiquadFilter();
		f.type = type;
		f.frequency.value = hz;
		f.Q.value = q;
		f.connect(to);
		return f;
	}

	osc(type: OscillatorType, hz: number, to: AudioNode): OscillatorNode {
		const o = this.ctx.createOscillator();
		o.type = type;
		o.frequency.value = hz;
		o.connect(to);
		o.start();
		return o;
	}

	pan(to: AudioNode, side: number): StereoPannerNode {
		const p = this.ctx.createStereoPanner();
		p.pan.value = side;
		p.connect(to);
		return p;
	}

	loop(kind: NoiseKind, to: AudioNode, offset: number): AudioBufferSourceNode {
		let buffer = this.noise.get(kind);
		if (!buffer) {
			buffer = this.makeNoise(kind);
			this.noise.set(kind, buffer);
		}
		const src = this.ctx.createBufferSource();
		src.buffer = buffer;
		src.loop = true;
		src.connect(to);
		src.start(0, offset % buffer.duration);
		return src;
	}

	wide(
		kind: NoiseKind,
		to: AudioNode,
		offset: number,
	): AudioBufferSourceNode[] {
		return [-0.8, 0.8].map((side, i) =>
			this.loop(kind, this.pan(to, side), offset + i * 0.917),
		);
	}

	driven(to: AudioNode, drive: number): WaveShaperNode {
		const shaper = this.ctx.createWaveShaper();
		let curve = this.curves.get(drive);
		if (!curve) {
			curve = new Float32Array(1025);
			for (let i = 0; i < curve.length; i++)
				curve[i] = Math.tanh(drive * ((i / 1024) * 2 - 1)) / Math.tanh(drive);
			this.curves.set(drive, curve);
		}
		shaper.curve = curve;
		shaper.oversample = "2x";
		shaper.connect(to);
		return shaper;
	}

	path(param: AudioParam, points: readonly (readonly [number, number])[]) {
		const t = this.ctx.currentTime;
		points.forEach(([at, value], i) => {
			if (i === 0) param.setValueAtTime(value, t + at);
			else param.exponentialRampToValueAtTime(value, t + at);
		});
	}
}
