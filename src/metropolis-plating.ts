import * as T from "three";
import { shared } from "./gpu-teardown";
import { stationPlating } from "./station-visuals";
import { plateLayout } from "./surface";

const finishes = new WeakMap<T.DataTexture, T.DataTexture>();

export function metropolisPlating(base: T.DataTexture) {
	const cached = finishes.get(base);
	if (cached) return cached;
	const { width, data } = base.image;
	const size = width * 2;
	const paint = new Uint8Array(size * size * 4);
	const profile = stationPlating("trade");
	const layout = plateLayout(profile, width);
	const pitch = layout.width * 2;
	const height = size / layout.rows;
	for (let y = 0; y < size; y++) {
		const row = layout.rowOf(y >> 1);
		const v = y % height;
		for (let x = 0; x < size; x++) {
			const col = layout.colOf(x >> 1, row);
			const u = (x + size - (row % 2) * profile.stagger * pitch) % pitch;
			const panel = (col * 17 + row * 31 + col * row * 3) % 23;
			const metal = data[4 * ((y >> 1) * width + (x >> 1))];
			const rivet =
				(u === 4 || u === pitch - 4) && (v === 4 || v === height - 4);
			const vent =
				panel < 3 && u >= 7 && u < pitch - 6 && v >= 9 && v < height / 2;
			const stripe =
				panel === 5 && u >= 5 && u < 10 && v >= 5 && v < height - 4;
			let shade = metal;
			if (rivet) shade = 96;
			if (vent) shade = v % 4 === 0 ? metal : metal * 0.33;
			const i = 4 * (y * size + x);
			paint[i] = shade;
			paint[i + 1] = stripe ? shade * 0.61 : shade;
			paint[i + 2] = stripe ? shade * 0.24 : shade;
			paint[i + 3] = 255;
		}
	}
	const map = shared(new T.DataTexture(paint, size, size));
	map.name = "metropolis-plating";
	map.colorSpace = base.colorSpace;
	map.wrapS = map.wrapT = T.RepeatWrapping;
	map.magFilter = T.LinearFilter;
	map.minFilter = T.LinearMipmapLinearFilter;
	map.generateMipmaps = true;
	map.needsUpdate = true;
	finishes.set(base, map);
	return map;
}

let industrial: T.Texture | null = null;
export function installMetropolisSurface(map: T.Texture | null) {
	industrial = map;
}
export function metropolisArmour(base: T.DataTexture) {
	return industrial ?? metropolisPlating(base);
}
