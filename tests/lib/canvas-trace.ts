const rounded = (value: unknown): unknown =>
	typeof value === "number" ? Math.round(value * 1e6) / 1e6 + 0 : value;

/**
 * A stand-in 2D context that writes down every call and state change in order.
 * `paint` is what reaches the canvas; `measured` is each text it was asked the
 * width of, with the font in force, kept apart because measuring paints nothing.
 */
export function canvasTrace() {
	const paint: string[] = [];
	const measured: string[] = [];
	const state: Record<string, unknown> = { font: "10px sans-serif" };
	const saved: Record<string, unknown>[] = [];
	const call = (name: string, args: unknown[]) =>
		paint.push(`${name}(${args.map(rounded).join(", ")})`);
	const measureText = (text: string) => {
		measured.push(`${state.font} | ${text}`);
		const px = Number.parseFloat(String(state.font));
		return {
			width: text.length * px * 0.6,
			actualBoundingBoxAscent: px * 0.75,
			actualBoundingBoxDescent: px * 0.25,
		};
	};
	const gradient = {
		addColorStop: (...args: unknown[]) => call("addColorStop", args),
	};
	const context = new Proxy(state, {
		get(target, key: string) {
			if (key in target) return target[key];
			if (key === "measureText") return measureText;
			return (...args: unknown[]) => {
				call(key, args);
				if (key === "save") saved.push({ ...target });
				if (key === "restore") Object.assign(target, saved.pop());
				if (key.endsWith("Gradient")) return gradient;
			};
		},
		set(target, key: string, value) {
			target[key] = value;
			paint.push(`${key} = ${rounded(value)}`);
			return true;
		},
	}) as unknown as CanvasRenderingContext2D;
	return { context, paint, measured };
}
