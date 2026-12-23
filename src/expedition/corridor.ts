import { mix, seededRand } from "../rng";
import { type Vec3, lengthSq, sub, v3 } from "../vec3";

export const EXPEDITION_WORLD_SEED = 1513;
export const HOME_SYSTEMS = 40;
export const CORRIDOR_LENGTH_LY = 104;
export const COLD_FROM_LY = 57;
export const COLD_TO_LY = 77;

const HOME_RADIUS_LY = 11.7;
const HALF_WIDTH_LY = 12;
const HALF_HEIGHT_LY = 8.6;
const LINK_LY = 6.9;
const SPACING_LY = 1.6;
const PASSES = 400;

const state = {
	active: false,
	pilot: "PILOT",
	names: new Map<number, string>(),
};

/** Turn the prototype's galaxy on. Nothing outside `?expedition` calls this. */
export function enableExpedition(pilot = "PILOT"): void {
	state.active = true;
	state.pilot = pilot;
	state.names.clear();
}

export function disableExpedition(): void {
	state.active = false;
	state.names.clear();
}

export const expeditionActive = (): boolean => state.active;
export const pilotName = (): string => state.pilot;

export const isWild = (index: number): boolean =>
	state.active && index >= HOME_SYSTEMS;

const coldAt = (x: number): boolean => x >= COLD_FROM_LY && x < COLD_TO_LY;

export const isCold = (record: { index: number; pos: Vec3 }): boolean =>
	isWild(record.index) && coldAt(record.pos.x);

export function nameSystem(index: number, name: string): void {
	state.names.set(index, name);
}

export const wildName = (index: number, pos: Vec3): string =>
	state.names.get(index) ??
	`${coldAt(pos.x) ? "KX" : "KV"} ${100 + ((index * 37) % 211)}`;

export const expeditionLayoutKey = (galaxy: number): string =>
	state.active && galaxy === 0 ? ":expedition" : "";

export const expeditionLayout = (galaxy: number): boolean =>
	state.active && galaxy === 0;

const drawHome = (rand: () => number): Vec3 => {
	for (;;) {
		const p = v3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
		if (lengthSq(p) <= 1)
			return v3((p.x - 1) * HOME_RADIUS_LY, p.y * 8.6, p.z * HOME_RADIUS_LY);
	}
};

const drawWild = (rand: () => number): Vec3 => {
	for (;;) {
		const y = rand() * 2 - 1;
		const z = rand() * 2 - 1;
		if (y * y + z * z <= 1)
			return v3(
				2.5 + rand() * (CORRIDOR_LENGTH_LY - 2.5),
				y * HALF_HEIGHT_LY,
				z * HALF_WIDTH_LY,
			);
	}
};

const within = (a: Vec3, b: Vec3, ly: number) => lengthSq(sub(a, b)) <= ly * ly;

const strays = (at: readonly Vec3[]): number[] => {
	const seen = new Set([0]);
	const queue = [0];
	while (queue.length) {
		const from = at[queue.pop() as number];
		for (let j = 0; j < at.length; j++)
			if (!seen.has(j) && within(from, at[j], LINK_LY)) {
				seen.add(j);
				queue.push(j);
			}
	}
	return at.map((_, i) => i).filter((i) => !seen.has(i));
};

/** The corridor: a home cluster, then wild stars along +x, redrawn until connected. */
export function corridorPositions(worldSeed: number, count: number): Vec3[] {
	const rand = seededRand(mix(worldSeed >>> 0, 0x15680a1));
	const draw = (i: number) => (i < HOME_SYSTEMS ? drawHome : drawWild)(rand);
	const at: Vec3[] = [v3()];
	const place = (i: number) => {
		let p = draw(i);
		for (
			let tries = 0;
			tries < 60 && at.some((q, j) => j !== i && within(p, q, SPACING_LY));
			tries++
		)
			p = draw(i);
		at[i] = p;
	};
	for (let i = 1; i < count; i++) place(i);
	for (let pass = 0; pass < PASSES; pass++) {
		const lost = strays(at);
		if (!lost.length) return at;
		for (const i of lost) if (i !== 0) place(i);
	}
	throw new Error(`expedition: no connected corridor for seed ${worldSeed}`);
}
