import { expect, test } from "bun:test";
import { pairedBodySignatures } from "../scripts/lib/paired-body-signatures.mjs";

const capture = (left: number, value: (x: number) => number) => {
	const width = 12;
	const shown = new Uint8Array(width * 4 * 4);
	for (let y = 0; y < 4; y++)
		for (let x = 0; x < width; x++)
			for (let channel = 0; channel < 3; channel++)
				shown[(y * width + x) * 4 + channel] = value(x);
	return {
		W: width,
		H: 4,
		x0: left,
		y0: 0,
		x1: width - 1,
		y1: 3,
		changed: (width - left) * 4,
		shown,
		moved: (i: number) => (i / 4) % width >= left,
	};
};

test("a threshold crossing does not move a comparison across a cabin edge", () => {
	const edge = (x: number) => (x < 6 ? 120 : 10);
	const first = capture(0, edge);
	const second = capture(2, edge);
	const [a, b] = pairedBodySignatures(first, second, 2);
	expect(a.patches).toEqual([
		[120, 120, 120],
		[10, 10, 10],
		[120, 120, 120],
		[10, 10, 10],
	]);
	expect(b.patches).toEqual(a.patches);
	expect(b.pixels).toBe(a.pixels);
	expect(a.pixels).toBe(40);
	expect(pairedBodySignatures(second, first, 2)).toEqual([b, a]);
});

test("different surface colours remain different on the shared support", () => {
	const [a, b] = pairedBodySignatures(
		capture(0, () => 40),
		capture(1, () => 80),
		2,
	);
	expect(a.patches).toEqual(new Array(4).fill([40, 40, 40]));
	expect(b.patches).toEqual(new Array(4).fill([80, 80, 80]));
	expect(a.pixels).toBe(b.pixels);
});

test("a missing body or too little shared surface cannot supply patches", () => {
	const first = capture(0, () => 40);
	const second = capture(9, () => 40);
	const signatures = pairedBodySignatures(first, second, 2);
	for (const signature of signatures) {
		expect(signature.patches).toEqual([null, null, null, null]);
		expect(signature.pixels).toBe(12);
	}
	second.changed = 0;
	expect(pairedBodySignatures(first, second, 2)).toEqual([
		{ pixels: 0, supportLoss: 1, patches: [] },
		{ pixels: 0, supportLoss: 1, patches: [] },
	]);
});

const surfaceCapture = (missing: (x: number, y: number) => boolean) => {
	const W = 120;
	const H = 120;
	const moved = (i: number) => !missing((i / 4) % W, Math.floor(i / 4 / W));
	let changed = 0;
	for (let i = 0; i < W * H * 4; i += 4) if (moved(i)) changed++;
	return {
		W,
		H,
		x0: 0,
		y0: 0,
		x1: W - 1,
		y1: H - 1,
		changed,
		shown: new Uint8Array(W * H * 4).fill(60),
		moved,
	};
};

test("a missing interior region is reported even when the surviving colours agree", () => {
	const full = surfaceCapture(() => false);
	const holed = surfaceCapture(
		(x, y) => x >= 50 && x < 80 && y >= 50 && y < 80,
	);
	const [a, b] = pairedBodySignatures(full, holed, 6);
	expect(a.patches).toEqual(b.patches);
	expect(a.patches.filter(Boolean).length).toBeGreaterThanOrEqual(8);
	expect(a.supportLoss).toBe(0.0625);
	expect(b.supportLoss).toBe(0);
	expect(pairedBodySignatures(holed, full, 6)).toEqual([b, a]);
});

test("a missing face is reported even with enough surviving patches", () => {
	const [a, b] = pairedBodySignatures(
		surfaceCapture(() => false),
		surfaceCapture((x) => x < 60),
		6,
	);
	expect(a.patches.filter(Boolean).length).toBe(18);
	expect(a.patches).toEqual(b.patches);
	expect(a.supportLoss).toBe(0.5);
	expect(b.supportLoss).toBe(0);
});

test("a small threshold fringe reports its loss separately from the colours", () => {
	const [a, b] = pairedBodySignatures(
		surfaceCapture(() => false),
		surfaceCapture((x, y) => x === 0 && y < 24),
		6,
	);
	expect(a.patches).toEqual(b.patches);
	expect(a.supportLoss).toBeCloseTo(24 / 14400, 10);
	expect(b.supportLoss).toBe(0);
});

for (const grid of [5, 6])
	test(`a single capture retains all detected pixels on a non-divisible grid of ${grid}`, () => {
		const box = surfaceCapture((x, y) => x === 0 || y === 0);
		box.x0 = 1;
		box.y0 = 1;
		const [first, second] = pairedBodySignatures(box, box, grid);
		expect(first.pixels).toBe(119 * 119);
		expect(first.supportLoss).toBe(0);
		expect(first.patches).toEqual(new Array(grid * grid).fill([60, 60, 60]));
		expect(second).toEqual(first);
	});
