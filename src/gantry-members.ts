export const GANTRY_APERTURE_M = 1175;
const cranes = [-430, -40, 340];
const POST_M = 0.32;
type Point = [number, number, number];
export const finishes = [
	"pale-steel-1",
	"dark-structure",
	"service-ochre",
	"machined-alloy",
] as const;
export type Part = {
	kind: "frame" | "brace" | "fitting" | "rail" | "envelope";
	at: Point;
	size: Point;
	finish: (typeof finishes)[number];
	angle: number;
};
function gantryParts() {
	const parts: Part[] = [];
	function add(
		kind: Part["kind"],
		at: Point,
		size: Point,
		material: number,
		angle = 0,
	) {
		parts.push({ kind, at, size, finish: finishes[material], angle });
	}
	for (const side of [-1, 1])
		for (const [a, b] of [
			[cranes[0], cranes[1]],
			[cranes[1], cranes[2]],
		]) {
			const mid = (a + b) / 2,
				span = b - a,
				x = side * 290;
			for (const y of [135, 198]) {
				for (const chordX of [x - 14, x + 14])
					add("frame", [chordX, y, mid], [6, 7, span], 0);
				add("frame", [x, y, mid], [24, 4, span], 1);
			}
			const step = span / 6;
			for (let i = 0; i < 6; i++) {
				const z = a + i * step;
				if (i > 0) {
					add("frame", [x, 166.5, z], [32, 58, 4], 1);
					for (const y of [137, 196])
						add("fitting", [x, y, z], [37, 10, 11], 2);
				}
				const center = z + step / 2;

				for (const braceX of [x - 13, x + 13]) {
					const rise = (i % 2 ? 1 : -1) * 58;
					add(
						"brace",
						[braceX, 166.5, center],
						[5, 6, Math.hypot(step, 58)],
						0,
						Math.atan2(-rise, step),
					);
				}
				for (const y of [130, 202.5])
					add("fitting", [x + side * 16, y, center], [2, 2, step], 3);
				add("fitting", [x + side * 20, 141, center], [7, 1.5, step], 1);
				for (const y of [142.4, 143.3])
					add("rail", [x + side * 23, y, center], [0.28, 0.25, step], 2);
				for (let j = 0; j < 8; j++)
					add(
						"rail",
						[x + side * 23, 142.5, z + (j * step) / 8],
						[POST_M, 2, POST_M],
						2,
					);
				add(
					"envelope",
					[x + side * 23, 142.5, center],
					[0.7, 2, step + POST_M],
					2,
				);
				if (i % 2 === 0) {
					add("fitting", [x + side * 18, 148, z + 8], [5, 13, 10], 1);
					add("fitting", [x + side * 21, 148, z + 8], [1.2, 10, 7.5], 2);
					add("fitting", [x + side * 22, 148, z + 8], [1, 7, 4.5], 3);
				}
			}
		}
	return parts;
}

/** What the yard draws: every member, the thin handrail included. */
export function gantryMembers() {
	return gantryParts().filter((p) => p.kind !== "envelope");
}

/** What a ship collides with: the handrail as one 0.7 m envelope per bay, so the sweep keeps the yard's 0.7 m thinnest extent. */
export function gantryCollisionMembers() {
	return gantryParts().filter((p) => p.kind !== "rail");
}
