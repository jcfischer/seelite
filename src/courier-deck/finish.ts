import {
	CatmullRomCurve3,
	LatheGeometry,
	Mesh,
	Vector2,
	Vector3,
	type Group,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	MeshStandardMaterial,
	RepeatWrapping,
	SRGBColorSpace,
} from "three";

const width = 256;
function tile(data: Uint8Array<ArrayBuffer>) {
	const map = new DataTexture(data, width, width);
	map.wrapS = map.wrapT = RepeatWrapping;
	map.magFilter = LinearFilter;
	map.minFilter = LinearMipmapLinearFilter;
	map.generateMipmaps = true;
	map.anisotropy = 4;
	map.needsUpdate = true;
	return map;
}

function steelWear() {
	let seed = 1547;
	const random = () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed / 4294967296;
	};
	const grain = Float32Array.from({ length: width * width }, random);
	const field = new Float32Array(grain.length);
	for (const step of [32, 16, 8, 4, 2, 1]) {
		const weight = step ** 0.32;
		for (let y = 0; y < width; y++) {
			const a = y - (y % step),
				b = (a + step) % width,
				t = (y - a) / step;
			for (let x = 0; x < width; x++) {
				const l = x - (x % step),
					r = (l + step) % width,
					u = (x - l) / step;
				const top = grain[a * width + l] * (1 - u) + grain[a * width + r] * u;
				const bottom =
					grain[b * width + l] * (1 - u) + grain[b * width + r] * u;
				field[y * width + x] += (top * (1 - t) + bottom * t - 0.5) * weight;
			}
		}
	}
	const colour = new Uint8Array(width * width * 4);
	const finish = new Uint8Array(colour.length);
	const scratches = new Uint8Array(grain.length);
	for (let n = 0; n < 58; n++) {
		const x = random() * width,
			y = random() * width;
		const slope = random() - 0.5;
		const length = 3 + random() ** 3 * 24;
		for (let i = 0; i < length; i++) {
			if (random() < 0.18) continue;
			scratches[((y + i) & 255) * width + ((x + slope * i) & 255)] = 1;
		}
	}
	for (let i = 0; i < grain.length; i++) {
		const grainValue = grain[i];
		const tone = field[i] + (grainValue - 0.5) * 1.7;
		const chip = scratches[i] || tone > 3.3;
		const oxide = tone > 2.8;
		const value = Math.max(0.21, 1 + tone * 0.135);
		let r = 48 * value,
			g = 57 * value,
			b = 64 * value;
		if (oxide) {
			r = 86;
			g = 60;
			b = 44;
		}
		if (chip) {
			r = 150;
			g = 131;
			b = 109;
		}
		const p = i * 4;
		colour[p] = r;
		colour[p + 1] = g;
		colour[p + 2] = b;
		colour[p + 3] = 255;
		finish[p] = Math.max(
			0,
			Math.min(255, 135 + field[i] * 20 + grainValue * 42 - (chip ? 74 : 0)),
		);
		finish[p + 1] = chip ? 108 : 141 + grainValue * 45;
		finish[p + 2] = chip ? 214 : 147 + grainValue * 43;
		finish[p + 3] = 255;
	}
	const paint = tile(colour);
	paint.colorSpace = SRGBColorSpace;
	return { paint, wear: tile(finish) };
}

export function canopyFinish() {
	let maps: ReturnType<typeof steelWear> | undefined;
	return (source: MeshStandardMaterial) => {
		if (
			!(source instanceof MeshStandardMaterial) ||
			![
				"weathered-blue-steel",
				"graphite-housings",
				"exposed-machined-edges",
			].includes(source.name)
		)
			return source;
		maps ??= steelWear();
		const material = source.clone();
		material.onBeforeCompile = source.onBeforeCompile;
		material.customProgramCacheKey = source.customProgramCacheKey.bind(source);
		material.map = material.emissiveMap = maps.paint;
		material.bumpMap =
			material.roughnessMap =
			material.metalnessMap =
				maps.wear;
		material.bumpScale = 0.00031;
		material.roughness = material.metalness = 1;
		let tint = 0xe1e6ed;
		if (source.name === "graphite-housings") tint = 0x92918d;
		if (source.name === "exposed-machined-edges") tint = 0xffddae;
		material.color.setHex(tint);
		material.emissive.copy(material.color);
		material.emissiveIntensity = 0.155;
		return material;
	};
}

export function strutClamps(frame: Group) {
	const gasket = frame.getObjectByName("graphite-housings");
	if (
		!(gasket instanceof Mesh) ||
		!frame.getObjectByName("weathered-blue-steel")
	)
		return;
	const profile = [
		[0.157, -0.075],
		[0.183, -0.075],
		[0.193, -0.06],
		[0.193, -0.045],
		[0.187, -0.039],
		[0.187, 0.039],
		[0.193, 0.045],
		[0.193, 0.06],
		[0.183, 0.075],
		[0.157, 0.075],
	];
	const geometry = new LatheGeometry(
		profile.map(([r, y]) => new Vector2(r, y)),
		32,
	);
	const up = new Vector3(0, 1, 0);
	for (const sign of [-1, 1]) {
		const path = new CatmullRomCurve3(
			[
				[1.95, -1.68, -3.78],
				[2.5, -1.4, -3.4],
				[2.5, -1.02, -3.02],
				[2.4, 0.18, -1.8],
				[1.7, 0.72, -0.3],
				[0.95, 0.82, 0.7],
			].map(([x, y, z]) => new Vector3(x * sign, y, z)),
			false,
			"catmullrom",
		);
		for (const t of [0.395, 0.54]) {
			const clamp = new Mesh(geometry, gasket.material);
			clamp.name = "canopy-clamp";
			clamp.quaternion.setFromUnitVectors(up, path.getTangent(t));
			clamp.position.copy(path.getPoint(t));
			clamp.castShadow = clamp.receiveShadow = true;
			frame.add(clamp);
		}
	}
}
