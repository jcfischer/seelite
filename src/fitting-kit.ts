import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { shared } from "./gpu-teardown";
import { seededRand } from "./rng";
import { LEVEL_STAND_IN } from "./ship-detail";

/** A point or direction in study metres: Y up, +Z forward. */
export type Triple = readonly [number, number, number];

/** The distance tiers of hull fittings: what stays at every level, what stays
 *  on an approach, and what only a close pass can resolve. */
export type FittingTier = "plate" | "fitting" | "fine";

type Surface = "metal" | "glow" | "text";

/** The dark, weathered paints of the capital hulls' service fittings. */
export const FITTING_PAINT = {
	carbon: 0x282c2e,
	slate: 0x545556,
	iron: 0x414549,
	gun: 0x303237,
	steel: 0x566372,
	alloy: 0xb2b1a9,
	edge: 0xb9b7a8,
	seal: 0x15191c,
	brass: 0xb78b49,
	copper: 0x986342,
	rust: 0x8f3f35,
	suit: 0xe2e0d7,
	trim: 0x797c79,
	visor: 0x332613,
	lens: 0x192630,
} as const;

/** The unlit lamp colours; every channel stays at or under white. */
export const FITTING_LAMP = {
	warm: 0xffcd82,
	white: 0xffeacc,
	trench: 0x3a2008,
	ice: 0x7297a2,
} as const;

const GLYPHS: Record<string, string> = {
	B: "0006 0636 3645 4544 4433 3303 3342 4241 4130 3000",
	X: "0046 0640",
	A: "0004 0426 2644 4440 0242",
	C: "4536 3616 1605 0501 0110 1030 3041",
	D: "0006 0626 2644 4442 4220 2000",
	E: "4606 0600 0040 0333",
	I: "1636 2620 1030",
	L: "0600 0040",
	M: "0006 0623 2346 4640",
	N: "0006 0640 4046",
	O: "1030 3041 4145 4536 3616 1605 0501 0110",
	P: "0006 0636 3645 4544 4433 3303",
	R: "0006 0636 3645 4544 4433 3303 2340",
	S: "4536 3616 1605 0514 1433 3342 4241 4130 3010 1001",
	T: "0646 2620",
	U: "0601 0110 1030 3041 4146",
	V: "0620 2046",
	G: "4536 3616 1605 0501 0110 1030 3041 4143 4323",
	K: "0006 0246 1340",
	W: "0610 1023 2330 3046",
	"0": "1030 3041 4145 4536 3616 1605 0501 0110 0145",
	"1": "1526 2620 1030",
	"2": "0516 1636 3645 4544 4400 0040",
	"3": "0646 4623 2333 3342 4241 4130 3010 1001",
	"4": "3036 3602 0242",
	"5": "4606 0603 0333 3342 4241 4130 3010 1001",
	"6": "4536 3616 1605 0501 0110 1030 3041 4142 4233 3303",
	"7": "0646 4610",
	"8": "1636 3645 4544 4433 3313 1304 0405 0516 1302 0201 0110 1030 3041 4142 4233",
	"9": "4313 1304 0405 0516 1636 3645 4541 4130 3010 1001",
	"/": "0046",
};

const ATLAS_COLUMNS = 8;
const CELL_W = 48;
const CELL_H = 64;
const STROKE_PX = 3.4;
const GLYPH_ASPECT = CELL_W / CELL_H;
const ADVANCE = 0.66;

const glyphNames = Object.keys(GLYPHS);
const atlasRows = Math.ceil(glyphNames.length / ATLAS_COLUMNS);

function segmentDistance(
	x: number,
	y: number,
	[ax, ay, bx, by]: readonly number[],
): number {
	const dx = bx - ax;
	const dy = by - ay;
	const t = THREE.MathUtils.clamp(
		((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy),
		0,
		1,
	);
	return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function mipped<T extends THREE.DataTexture>(texture: T): T {
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.generateMipmaps = true;
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.anisotropy = 8;
	texture.needsUpdate = true;
	return shared(texture);
}

function glyphAtlas(): THREE.DataTexture {
	const width = ATLAS_COLUMNS * CELL_W;
	const height = atlasRows * CELL_H;
	const data = new Uint8Array(width * height * 4).fill(255);
	for (let i = 3; i < data.length; i += 4) data[i] = 0;
	glyphNames.forEach((name, index) => {
		const strokes = GLYPHS[name]
			.split(" ")
			.map((s) => [
				8 + Number(s[0]) * 8,
				8 + Number(s[1]) * 8,
				8 + Number(s[2]) * 8,
				8 + Number(s[3]) * 8,
			]);
		const left = (index % ATLAS_COLUMNS) * CELL_W;
		const bottom = Math.floor(index / ATLAS_COLUMNS) * CELL_H;
		for (let y = 0; y < CELL_H; y++)
			for (let x = 0; x < CELL_W; x++) {
				let d = Number.POSITIVE_INFINITY;
				for (const s of strokes) d = Math.min(d, segmentDistance(x, y, s));
				data[4 * ((bottom + y) * width + left + x) + 3] =
					255 * THREE.MathUtils.clamp(STROKE_PX + 0.5 - d, 0, 1);
			}
	});
	return mipped(new THREE.DataTexture(data, width, height));
}

const WEAR_SIZE = 256;

function wearMap(): THREE.DataTexture {
	const random = seededRand(531);
	const tone = new Float32Array(WEAR_SIZE * WEAR_SIZE).fill(232);
	const stamp = (x: number, y: number, w: number, h: number, by: number) => {
		for (let j = 0; j < h; j++)
			for (let i = 0; i < w; i++)
				tone[
					((Math.floor(y) + j) % WEAR_SIZE) * WEAR_SIZE +
						((Math.floor(x) + i) % WEAR_SIZE)
				] += by;
	};
	for (let i = 0; i < 90; i++) {
		const radius = 4 + random() * 44;
		const cx = random() * WEAR_SIZE;
		const cy = random() * WEAR_SIZE;
		const by = random() < 0.55 ? -12 : 9;
		for (let y = -radius; y < radius; y++)
			for (let x = -radius; x < radius; x++) {
				const fade = 1 - Math.hypot(x, y) / radius;
				if (fade > 0)
					stamp(cx + x + WEAR_SIZE, cy + y + WEAR_SIZE, 1, 1, by * fade);
			}
	}
	for (let i = 0; i < 160; i++)
		stamp(
			random() * WEAR_SIZE,
			random() * WEAR_SIZE,
			1 + random() * 2,
			8 + random() * 60,
			-14 - random() * 20,
		);
	for (let i = 0; i < 700; i++) {
		const x = random() * WEAR_SIZE;
		const y = random() * WEAR_SIZE;
		const w = 1 + random() * 8;
		stamp(x, y, w, 1, -20 - random() * 70);
		stamp(x, y + 1, w, 1, 22);
	}
	const data = new Uint8Array(WEAR_SIZE * WEAR_SIZE * 4);
	for (let y = 0; y < WEAR_SIZE; y++)
		for (let x = 0; x < WEAR_SIZE; x++) {
			const rim = Math.min(x, y, WEAR_SIZE - 1 - x, WEAR_SIZE - 1 - y);
			const value = tone[y * WEAR_SIZE + x] + (rim < 4 ? 23 - rim * 2 : 0);
			const at = 4 * (y * WEAR_SIZE + x);
			data[at] = data[at + 1] = data[at + 2] = value > 255 ? 255 : value;
			data[at + 3] = 255;
		}
	const texture = mipped(new THREE.DataTexture(data, WEAR_SIZE, WEAR_SIZE));
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	return texture;
}

let materials: Record<Surface, THREE.Material> | undefined;

function fittingMaterials(): Record<Surface, THREE.Material> {
	materials ??= {
		metal: shared(
			new THREE.MeshStandardMaterial({
				name: "fitting-metal",
				vertexColors: true,
				map: wearMap(),
				roughness: 0.64,
				metalness: 0.43,
			}),
		),
		glow: shared(
			new THREE.MeshBasicMaterial({
				name: "fitting-lamp",
				vertexColors: true,
			}),
		),
		text: shared(
			new THREE.MeshStandardMaterial({
				name: "fitting-stencil",
				vertexColors: true,
				map: glyphAtlas(),
				transparent: true,
				depthWrite: false,
				polygonOffset: true,
				polygonOffsetFactor: -2,
				polygonOffsetUnits: -2,
				roughness: 0.8,
				metalness: 0,
			}),
		),
	};
	return materials;
}

/** A fitting's mesh: drawn, and never measured by a ray or a surface walk. */
export class FittingMesh extends THREE.Mesh {
	override raycast(): void {}
}

function chamferBox(
	w: number,
	h: number,
	d: number,
	r: number,
): THREE.BufferGeometry {
	const half = [w / 2, h / 2, d / 2];
	const positions: number[] = [];
	const uvs: number[] = [];
	const corner = (axis: number, signs: readonly number[]) =>
		[0, 1, 2].map((k) => signs[k] * (half[k] - (k === axis ? 0 : r)));
	const push = (points: number[][], uv: number[][]) => {
		const [a, b, c] = points.map((p) => new THREE.Vector3(...p));
		const outward = b.clone().sub(a).cross(c.clone().sub(a)).dot(a) > 0;
		const winding = outward ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
		const order = winding.slice(0, points.length === 3 ? 3 : 6);
		for (const i of order) {
			positions.push(...points[i]);
			uvs.push(...uv[i]);
		}
	};
	const square = [
		[0, 0],
		[1, 0],
		[1, 1],
		[0, 1],
	];
	const strip = [
		[0, 0],
		[0.02, 0],
		[0.02, 1],
		[0, 1],
	];
	const ring = [
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1],
	];
	for (let axis = 0; axis < 3; axis++) {
		const u = (axis + 1) % 3;
		const v = (axis + 2) % 3;
		for (const s of [-1, 1])
			push(
				ring.map(([i, j]) => {
					const signs = [0, 0, 0];
					signs[axis] = s;
					signs[u] = i;
					signs[v] = j;
					return corner(axis, signs);
				}),
				square,
			);
		for (const i of [-1, 1])
			for (const j of [-1, 1]) {
				const at = (face: number, end: number) => {
					const signs = [0, 0, 0];
					signs[u] = i;
					signs[v] = j;
					signs[axis] = end;
					return corner(face, signs);
				};
				push([at(u, -1), at(v, -1), at(v, 1), at(u, 1)], strip);
			}
	}
	for (const x of [-1, 1])
		for (const y of [-1, 1])
			for (const z of [-1, 1])
				push(
					[0, 1, 2].map((axis) => corner(axis, [x, y, z])),
					strip,
				);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.Float32BufferAttribute(positions, 3),
	);
	geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
	geometry.computeVertexNormals();
	return geometry;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Collects a hull's fittings as boxes, rods, rings and stencils, then merges
 * them into one mesh per tier and surface.
 */
export class FittingKit {
	tier: FittingTier = "plate";
	private readonly bins = new Map<string, THREE.BufferGeometry[]>();
	private transform = new THREE.Matrix4();

	within(transform: THREE.Matrix4, build: () => void): void {
		const outer = this.transform;
		this.transform = outer.clone().multiply(transform);
		build();
		this.transform = outer;
	}

	at(tier: FittingTier, build: () => void): void {
		const outer = this.tier;
		this.tier = tier;
		build();
		this.tier = outer;
	}

	add(
		geometry: THREE.BufferGeometry,
		colour: number,
		surface: Surface = "metal",
		transform: THREE.Matrix4 = this.transform,
	): void {
		const solid = geometry.index ? geometry.toNonIndexed() : geometry;
		solid.applyMatrix4(transform);
		if (transform.determinant() < 0)
			for (const attribute of Object.values(solid.attributes))
				for (let i = 0; i < attribute.count; i += 3)
					for (let k = 0; k < attribute.itemSize; k++) {
						const b = attribute.getComponent(i + 1, k);
						attribute.setComponent(i + 1, k, attribute.getComponent(i + 2, k));
						attribute.setComponent(i + 2, k, b);
					}
		const count = solid.getAttribute("position").count;
		const tint = new THREE.Color(colour);
		const colors = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
		solid.setAttribute("color", new THREE.BufferAttribute(colors, 3));
		const key = `${this.tier} ${surface}`;
		const bin = this.bins.get(key);
		if (bin) bin.push(solid);
		else this.bins.set(key, [solid]);
	}

	box(
		colour: number,
		at: Triple,
		size: Triple,
		turn: Triple = [0, 0, 0],
		chamfer = 0,
	): void {
		const geometry =
			chamfer > 0 && Math.min(...size) > 2 * chamfer
				? chamferBox(...size, chamfer)
				: new THREE.BoxGeometry(...size);
		geometry.applyMatrix4(
			new THREE.Matrix4()
				.makeRotationFromEuler(new THREE.Euler(...turn))
				.setPosition(...at),
		);
		this.add(geometry, colour);
	}

	lamp(colour: number, at: Triple, size: Triple): void {
		this.add(new THREE.BoxGeometry(...size).translate(...at), colour, "glow");
	}

	rod(
		colour: number,
		radius: number,
		from: Triple,
		to: Triple,
		sides = 8,
	): void {
		const a = new THREE.Vector3(...from);
		const b = new THREE.Vector3(...to);
		const along = b.clone().sub(a);
		const geometry = new THREE.CylinderGeometry(
			radius,
			radius,
			along.length(),
			sides,
		);
		geometry.applyQuaternion(
			new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()),
		);
		geometry.translate(...a.add(b).multiplyScalar(0.5).toArray());
		this.add(geometry, colour);
	}

	ring(
		colour: number,
		at: Triple,
		normal: Triple,
		radius: number,
		tube: number,
	): void {
		const geometry = new THREE.TorusGeometry(radius, tube, 6, 40);
		geometry.applyQuaternion(
			new THREE.Quaternion().setFromUnitVectors(
				new THREE.Vector3(0, 0, 1),
				new THREE.Vector3(...normal).normalize(),
			),
		);
		geometry.translate(...at);
		this.add(geometry, colour);
	}

	ball(colour: number, at: Triple, radii: Triple, pitch = 0): void {
		const geometry = new THREE.SphereGeometry(1, 16, 10);
		geometry.scale(...radii);
		geometry.rotateX(pitch);
		geometry.translate(...at);
		this.add(geometry, colour);
	}

	cable(colour: number, radius: number, points: readonly Triple[]): void {
		const curve = new THREE.CatmullRomCurve3(
			points.map((p) => new THREE.Vector3(...p)),
		);
		this.add(new THREE.TubeGeometry(curve, 24, radius, 6, false), colour);
	}

	stencil(
		text: string,
		at: Triple,
		face: { readonly normal: Triple; readonly up: Triple },
		height: number,
		colour = 0xc4bfb0,
	): void {
		const rotation = new THREE.Matrix3().setFromMatrix4(this.transform);
		const n = new THREE.Vector3(...face.normal)
			.applyMatrix3(rotation)
			.normalize();
		const v = new THREE.Vector3(...face.up).applyMatrix3(rotation).normalize();
		const u = v.clone().cross(n);
		const centre = new THREE.Vector3(...at).applyMatrix4(this.transform);
		const cell = height / 0.75;
		const step = cell * ADVANCE;
		const place = new THREE.Matrix4().makeBasis(u, v, n);
		[...text].forEach((char, i) => {
			if (char === " ") return;
			const index = glyphNames.indexOf(char);
			if (index < 0) throw new Error(`no stencil glyph for "${char}"`);
			const geometry = new THREE.PlaneGeometry(cell * GLYPH_ASPECT, cell);
			const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
			for (let k = 0; k < uv.count; k++)
				uv.setXY(
					k,
					((index % ATLAS_COLUMNS) + uv.getX(k)) / ATLAS_COLUMNS,
					(Math.floor(index / ATLAS_COLUMNS) + uv.getY(k)) / atlasRows,
				);
			geometry.translate((i - (text.length - 1) / 2) * step, 0, 0);
			place.setPosition(centre);
			this.add(geometry, colour, "text", place);
		});
	}

	meshes(tier: FittingTier): FittingMesh[] {
		const out: FittingMesh[] = [];
		for (const [surface, material] of Object.entries(fittingMaterials())) {
			const parts = this.bins.get(`${tier} ${surface}`);
			if (!parts) continue;
			const merged = mergeGeometries(parts);
			if (!merged) throw new Error(`cannot merge ${tier} ${surface} fittings`);
			const mesh = new FittingMesh(shared(merged), material);
			mesh.name = `fitting-${tier}-${surface}`;
			mesh.userData[LEVEL_STAND_IN] = true;
			mesh.castShadow = tier === "plate" && surface === "metal";
			mesh.receiveShadow = surface === "metal";
			out.push(mesh);
		}
		return out;
	}
}

function tierLod(
	name: string,
	rangeKm: number,
	meshes: THREE.Mesh[],
): THREE.LOD {
	const lod = new THREE.LOD();
	lod.name = name;
	const drawn = new THREE.Group();
	drawn.add(...meshes);
	lod.addLevel(drawn, 0);
	lod.addLevel(new THREE.Group(), rangeKm, 0.08);
	return lod;
}

/** Merge the three tiers in slices, sharing plates across the hull levels. */
export function* fittingLevels(
	kit: FittingKit,
	name: string,
	range: { fine: number; fitting: number },
) {
	yield;
	const plates = kit.meshes("plate");
	yield;
	const fittings = kit.meshes("fitting");
	yield;
	const fine = kit.meshes("fine");
	for (const mesh of fine)
		if (!mesh.name.endsWith("-glow")) mesh.userData.greeble = true;
	const near = new THREE.Group();
	const far = new THREE.Group();
	near.name = far.name = name;
	near.add(
		...plates,
		tierLod("fitting-range", range.fitting, fittings),
		tierLod("fine-range", range.fine, fine),
	);
	far.add(...plates.map((mesh) => mesh.clone()));
	return { near, far };
}
