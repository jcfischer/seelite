export type NoiseKind = "brown" | "white";

/** The node builders the full arm's voices share, on one context. Built nodes
 *  start at once; a one-shot's caller stops them. */
export class SoundKit {
	private readonly noise = new Map<NoiseKind, AudioBuffer>();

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
		const curve = new Float32Array(1025);
		for (let i = 0; i < curve.length; i++)
			curve[i] = Math.tanh(drive * ((i / 1024) * 2 - 1)) / Math.tanh(drive);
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
