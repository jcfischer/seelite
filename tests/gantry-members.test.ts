import { expect, test } from "bun:test";
import {
	gantryCollisionMembers,
	gantryMembers,
	type Part,
} from "../src/gantry-members";

const spans = [
	[-430, -40],
	[-40, 340],
] as const;
const TRUSS_X = 290;
const members = gantryMembers();

function onSpan(side: number, [a, b]: readonly [number, number]) {
	return members.filter(
		(p) =>
			Math.sign(p.at[0]) === side &&
			Math.abs(Math.abs(p.at[0]) - TRUSS_X) < 30 &&
			p.at[2] >= a - 1e-9 &&
			p.at[2] < b,
	);
}
const outboard = (p: Part) =>
	Math.sign(p.at[0]) * (p.at[0] - Math.sign(p.at[0]) * TRUSS_X) + 0;
const zExtent = (p: Part) => {
	const half =
		p.kind === "brace"
			? (Math.abs(Math.cos(p.angle)) * p.size[2]) / 2
			: p.size[2] / 2;
	return [p.at[2] - half, p.at[2] + half];
};
const tally = (parts: Part[]) => {
	const counts: Record<string, number> = {};
	for (const p of parts) {
		const key = p.kind + "/" + p.finish;
		counts[key] = (counts[key] ?? 0) + 1;
	}
	return counts;
};

test("each of the four trusses carries the same set of members", () => {
	expect(members).toHaveLength(480);
	for (const side of [-1, 1])
		for (const span of spans)
			expect(tally(onSpan(side, span))).toEqual({
				"frame/pale-steel-1": 4,
				"frame/dark-structure": 7,
				"fitting/service-ochre": 13,
				"rail/service-ochre": 60,
				"fitting/machined-alloy": 15,
				"fitting/dark-structure": 9,
				"brace/pale-steel-1": 12,
			});
});

test("the two sides of the yard mirror each other across the bore", () => {
	const key = (p: Part, x: number) =>
		JSON.stringify([p.kind, p.finish, x, p.at[1], p.at[2], p.size, p.angle]);
	const right = members.filter((p) => p.at[0] > 0).map((p) => key(p, p.at[0]));
	const left = members.filter((p) => p.at[0] < 0).map((p) => key(p, -p.at[0]));
	expect(left.sort()).toEqual(right.sort());
});

test("every member stays within its span between two cranes", () => {
	for (const side of [-1, 1])
		for (const [a, b] of spans) {
			const parts = members.filter(
				(p) => Math.sign(p.at[0]) === side && p.at[2] > a && p.at[2] < b,
			);
			for (const p of parts) {
				const [lo, hi] = zExtent(p);
				expect(lo).toBeGreaterThanOrEqual(a - 1e-9);
				expect(hi).toBeLessThanOrEqual(b + 1e-9);
			}
		}
});

test("chords run the full span in a pair either side of the spine", () => {
	for (const side of [-1, 1])
		for (const [a, b] of spans) {
			const chords = onSpan(side, [a, b]).filter(
				(p) => p.kind === "frame" && p.size[2] === b - a,
			);
			expect(chords).toHaveLength(6);
			for (const c of chords) expect(c.at[2]).toBe((a + b) / 2);
			for (const y of [135, 198]) {
				const xs = chords
					.filter((c) => c.at[1] === y)
					.map((c) => outboard(c))
					.sort((p, q) => p - q);
				expect(xs).toEqual([-14, 0, 14]);
			}
		}
});

test("braces zig-zag between the chords, sharing a node at each end", () => {
	for (const side of [-1, 1])
		for (const [a, b] of spans) {
			const step = (b - a) / 6;
			for (const dx of [-13, 13]) {
				const braces = onSpan(side, [a, b])
					.filter((p) => p.kind === "brace" && outboard(p) === dx)
					.sort((p, q) => p.at[2] - q.at[2]);
				expect(braces).toHaveLength(6);
				let previousEnd: number | undefined;
				braces.forEach((brace, i) => {
					const half = brace.size[2] / 2;
					const dz = Math.cos(brace.angle) * half,
						dy = -Math.sin(brace.angle) * half;
					expect(brace.at[2] - dz).toBeCloseTo(a + i * step);
					expect(brace.at[2] + dz).toBeCloseTo(a + (i + 1) * step);
					const start = brace.at[1] - dy,
						end = brace.at[1] + dy;
					expect([start, end].map((y) => Math.abs(y - 166.5))).toEqual([
						29, 29,
					]);
					if (previousEnd !== undefined) expect(start).toBeCloseTo(previousEnd);
					previousEnd = end;
				});
				expect(Math.sin(braces[0].angle)).toBeGreaterThan(0);
			}
		}
});

test("verticals and their fittings stand at the five inner panel points", () => {
	for (const side of [-1, 1])
		for (const [a, b] of spans) {
			const step = (b - a) / 6;
			const nodes = [1, 2, 3, 4, 5].map((i) => a + i * step);
			const parts = onSpan(side, [a, b]);
			const verticals = parts.filter(
				(p) => p.kind === "frame" && p.size[1] === 58,
			);
			expect(verticals.map((p) => p.at[2])).toEqual(nodes);
			for (const p of verticals) expect(outboard(p)).toBe(0);
			const clamps = parts.filter(
				(p) => p.kind === "fitting" && p.size[0] === 37,
			);
			expect(clamps.map((p) => p.at[2]).sort((p, q) => p - q)).toEqual(
				nodes.flatMap((z) => [z, z]),
			);
		}
});

test("the walkway runs outboard, carrying its handrail, posts and consoles", () => {
	for (const side of [-1, 1])
		for (const [a, b] of spans) {
			const step = (b - a) / 6;
			const parts = onSpan(side, [a, b]).filter(
				(p) => p.kind === "fitting" || p.kind === "rail",
			);
			const decks = parts
				.filter((p) => p.size[1] === 1.5)
				.sort((p, q) => p.at[2] - q.at[2]);
			expect(decks).toHaveLength(6);
			decks.forEach((d, i) => {
				const [lo, hi] = zExtent(d);
				expect(lo).toBeCloseTo(a + i * step);
				expect(hi).toBeCloseTo(a + (i + 1) * step);
			});
			const deck = decks[0];
			const [inner, outer] = [
				outboard(deck) - deck.size[0] / 2,
				outboard(deck) + deck.size[0] / 2,
			];
			expect(inner).toBeGreaterThan(14);

			const rails = parts.filter((p) => p.size[0] === 0.28);
			const posts = parts.filter((p) => p.size[0] === 0.32);
			const consoles = parts.filter((p) => p.at[1] === 148);
			expect(rails).toHaveLength(12);
			expect(posts).toHaveLength(48);
			expect(consoles).toHaveLength(9);
			for (const c of consoles) {
				expect(outboard(c)).toBeGreaterThan(inner);
				expect(outboard(c)).toBeLessThan(outer);
			}
			for (const p of [...rails, ...posts]) {
				expect(outboard(p) - p.size[0] / 2).toBeGreaterThanOrEqual(inner);
				expect(outboard(p) + p.size[0] / 2).toBeLessThanOrEqual(outer);
			}
			const postZ = posts.map((p) => p.at[2]).sort((p, q) => p - q);
			postZ.forEach((z, j) => {
				expect(z).toBeCloseTo(a + (j * step) / 8);
			});
			for (const c of consoles) {
				const bay = Math.round((c.at[2] - 8 - a) / step);
				expect(c.at[2]).toBeCloseTo(a + bay * step + 8);
				expect(bay % 2).toBe(0);
			}
			expect(new Set(consoles.map((c) => outboard(c)))).toEqual(
				new Set([18, 21, 22]),
			);
		}
});

test("guide rails run along the outer chords above and below the truss", () => {
	for (const side of [-1, 1])
		for (const [a, b] of spans) {
			const guides = onSpan(side, [a, b]).filter(
				(p) => p.kind === "fitting" && p.size[0] === 2 && p.size[1] === 2,
			);
			expect(guides).toHaveLength(12);
			for (const g of guides) {
				expect(outboard(g) - 1).toBeGreaterThanOrEqual(14 - 3);
				expect(outboard(g) + 1).toBeLessThanOrEqual(14 + 3);
				expect([130, 202.5]).toContain(g.at[1]);
			}
		}
});

test("no two finishes share a face along the trusses", () => {
	const half = ({ size: [x, y, z], angle }: Part) => {
		const c = Math.abs(Math.cos(angle)),
			s = Math.abs(Math.sin(angle));
		return [x / 2, (y * c + z * s) / 2, (y * s + z * c) / 2];
	};
	const face = (p: Part, axis: number, end: number) =>
		p.at[axis] + end * half(p)[axis];
	const overlaps = (p: Part, q: Part, axis: number) =>
		Math.min(face(p, axis, 1), face(q, axis, 1)) -
			Math.max(face(p, axis, -1), face(q, axis, -1)) >
		1e-6;
	const sharesFace = (p: Part, q: Part) =>
		[0, 1].some(
			(axis) =>
				overlaps(p, q, 1 - axis) &&
				overlaps(p, q, 2) &&
				[-1, 1].some(
					(end) => Math.abs(face(p, axis, end) - face(q, axis, end)) < 1e-6,
				),
		);
	const shared = members.flatMap((p, i) =>
		members
			.slice(i + 1)
			.filter((q) => p.finish !== q.finish && sharesFace(p, q))
			.map((q) => `${p.finish} y ${p.at[1]} and ${q.finish} y ${q.at[1]}`),
	);
	expect(shared).toEqual([]);
});

test("collision swaps the thin handrail for 0.7 m envelopes, one per bay, that hold every rail and post", () => {
	const collision = gantryCollisionMembers();
	expect(collision.filter((p) => p.kind === "rail")).toHaveLength(0);
	const kept = (p: Part) => p.kind !== "rail";
	expect(
		collision
			.filter((p) => p.kind !== "envelope")
			.map((p) => JSON.stringify(p)),
	).toEqual(members.filter(kept).map((p) => JSON.stringify(p)));
	expect(Math.min(...collision.flatMap((p) => p.size))).toBeGreaterThanOrEqual(
		0.7,
	);
	const envelopes = collision.filter((p) => p.kind === "envelope");
	expect(envelopes).toHaveLength(24);
	for (const rail of members.filter((p) => p.kind === "rail")) {
		const holders = envelopes.filter((e) =>
			[0, 1, 2].every(
				(k) =>
					Math.abs(rail.at[k] - e.at[k]) + rail.size[k] / 2 <=
					e.size[k] / 2 + 1e-9,
			),
		);
		expect(holders.length).toBeGreaterThan(0);
	}
});
