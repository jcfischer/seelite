import {
	AdditiveBlending,
	BoxGeometry,
	BufferAttribute,
	type BufferGeometry,
	CatmullRomCurve3,
	CircleGeometry,
	Color,
	CylinderGeometry,
	Euler,
	Group,
	LatheGeometry,
	type Material,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	Quaternion,
	TorusGeometry,
	TubeGeometry,
	Vector2,
	Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { boxProjectUVs } from "./loft";
import { plate } from "./ship-surface";

type Triple = readonly [number, number, number];

const PAINT = {
	yellow: 0xb8791d,
	ivory: 0xb3afa0,
	teal: 0x2c6d6a,
	frame: 0x4b5054,
	dark: 0x24282b,
	black: 0x111315,
	steel: 0x9a9fa0,
	rubber: 0x191b1d,
	cable: 0xb4531d,
	copper: 0x8d5434,
	red: 0x8c2f22,
};
const LAMP = {
	work: 0xfff0d2,
	amber: 0xff8a1c,
	thrust: 0x2a6f8c,
	lens: 0x29eaff,
};
const BARE_METAL = new Color(0x8f918d);
const PLATE_TILE_M = 7.5;
const SEGMENTS: Record<string, readonly number[]> = {
	0: [0, 1, 2, 3, 4, 5],
	1: [1, 2],
	2: [0, 1, 6, 4, 3],
	3: [0, 1, 6, 2, 3],
};
const UP = new Vector3(0, 0, 1);

const vec = (at: Triple) => new Vector3(...at);

function grime({ x, y, z }: Vector3) {
	const blotch =
		Math.sin(x * 5.1 + y * 2.3) +
		Math.sin(y * 6.7 - z * 3.9) +
		Math.sin(z * 7.3 + x * 3.1);
	return 0.76 + 0.15 * blotch;
}

function slab(size: Triple, at: Triple, turn: Triple = [0, 0, 0]) {
	return new BoxGeometry(...size)
		.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(...turn)))
		.translate(...at);
}

class Assembly {
	private readonly metal: BufferGeometry[] = [];
	private readonly lamps: BufferGeometry[] = [];

	private add(shape: BufferGeometry, paint: number, lit: boolean) {
		const solid = shape.index ? shape.toNonIndexed() : shape;
		const at = solid.getAttribute("position");
		const colors = new Float32Array(at.count * 3);
		const crease = new Float32Array(at.count);
		const worn = solid.userData.worn as Set<number> | undefined;
		const p = new Vector3();
		const tint = new Color();
		for (let i = 0; i < at.count; i++) {
			tint.setHex(paint);
			if (!lit) {
				if (worn?.has(i)) {
					tint.lerp(BARE_METAL, 0.78);
					crease[i] = 1;
				}
				tint.multiplyScalar(grime(p.fromBufferAttribute(at, i)));
			}
			tint.toArray(colors, i * 3);
		}
		solid.setAttribute("color", new BufferAttribute(colors, 3));
		solid.setAttribute("crease", new BufferAttribute(crease, 1));
		boxProjectUVs(solid, PLATE_TILE_M);
		solid.userData = {};
		(lit ? this.lamps : this.metal).push(solid);
	}

	box(size: Triple, at: Triple, paint: number, turn?: Triple) {
		this.add(slab(size, at, turn), paint, false);
	}

	lamp(size: Triple, at: Triple, paint: number, turn?: Triple) {
		this.add(slab(size, at, turn), paint, true);
	}

	casting(size: Triple, at: Triple, paint: number, bevel = 0.05) {
		const shape = new BoxGeometry(1, 1, 1, 3, 3, 3).toNonIndexed();
		const p = shape.getAttribute("position");
		const worn = new Set<number>();
		const half = size.map((s) => s / 2);
		for (let i = 0; i < p.count; i++) {
			const unit = [p.getX(i), p.getY(i), p.getZ(i)];
			const outer = unit.map((u) => Math.abs(u) > 0.4);
			const rim = outer.filter(Boolean).length;
			if (rim > 1) worn.add(i);
			const out = unit.map((u, k) => {
				const flat = half[k] - bevel;
				if (!outer[k]) return Math.sign(u) * flat;
				return Math.sign(u) * (rim > 1 ? flat + bevel * 0.42 : half[k]);
			});
			p.setXYZ(i, out[0], out[1], out[2]);
		}
		shape.computeVertexNormals();
		shape.userData = { worn };
		this.add(shape.translate(...at), paint, false);
	}

	rod(
		from: Triple,
		to: Triple,
		radius: number,
		paint: number,
		{ sides = 8, tip = radius, lit = false } = {},
	) {
		const a = vec(from);
		const b = vec(to);
		const along = b.clone().sub(a);
		const length = along.length();
		const shape = new CylinderGeometry(tip, radius, length, sides).rotateX(
			Math.PI / 2,
		);
		shape.applyQuaternion(
			new Quaternion().setFromUnitVectors(UP, along.divideScalar(length)),
		);
		const middle = a.add(b).multiplyScalar(0.5);
		this.add(shape.translate(middle.x, middle.y, middle.z), paint, lit);
	}

	ring(at: Triple, radius: number, tube: number, paint: number, sides = 16) {
		this.add(
			new TorusGeometry(radius, tube, 5, sides).translate(...at),
			paint,
			false,
		);
	}

	sleeve(
		at: Triple,
		[outer, inner]: readonly [number, number],
		height: number,
		paint: number,
		sides: number,
	) {
		const h = height / 2;
		const wall = [
			[inner, -h],
			[outer, -h],
			[outer, h],
			[inner, h],
			[inner, -h],
		].map(([radius, along]) => new Vector2(radius, along));
		const shape = new LatheGeometry(wall, sides).toNonIndexed();
		shape.computeVertexNormals();
		this.add(shape.rotateX(Math.PI / 2).translate(...at), paint, false);
	}

	hose(
		points: readonly Triple[],
		radius: number,
		paint: number = PAINT.rubber,
	) {
		this.add(
			new TubeGeometry(
				new CatmullRomCurve3(points.map(vec)),
				points.length * 3,
				radius,
				5,
			),
			paint,
			false,
		);
	}

	hazard(size: Triple, at: Triple, count: number) {
		const [length, width, depth] = size;
		const pitch = length / count;
		for (let i = 0; i < count; i++) {
			const shape = new BoxGeometry(pitch * 0.5, width, depth);
			const p = shape.getAttribute("position");
			for (let k = 0; k < p.count; k++)
				p.setX(k, p.getX(k) + (p.getY(k) / width) * pitch * 0.5);
			this.add(
				shape.translate(at[0] - length / 2 + (i + 0.5) * pitch, at[1], at[2]),
				PAINT.black,
				false,
			);
		}
	}

	numerals(
		digits: string,
		[x, y, z]: Triple,
		height: number,
		paint: number,
		facing: -1 | 1,
	) {
		const wide = height * 0.5;
		const line = height * 0.15;
		const segments: Triple[] = [
			[0, 0.5, 0],
			[0.5, 0.25, 1],
			[0.5, -0.25, 1],
			[0, -0.5, 0],
			[-0.5, -0.25, 1],
			[-0.5, 0.25, 1],
			[0, 0, 0],
		];
		[...digits].forEach((digit, i) => {
			const middle = (i - (digits.length - 1) / 2) * wide * 1.6;
			segments.forEach(([across, up, tall], k) => {
				if (!SEGMENTS[digit].includes(k)) return;
				this.box(
					tall
						? [line, 0.02, height * 0.5 + line * 0.5]
						: [wide + line * 0.5, 0.02, line],
					[x - facing * (middle + across * wide), y, z + up * height],
					paint,
				);
			});
		});
	}

	build(name: string, { metal, glow }: Materials) {
		const group = new Group();
		group.name = name;
		group.add(new Mesh(mergeGeometries(this.metal), metal));
		if (this.lamps.length)
			group.add(new Mesh(mergeGeometries(this.lamps), glow));
		return group;
	}
}

type Materials = { metal: Material; glow: Material };

export function droneMaterials(): Materials {
	const glow = new MeshBasicMaterial({ vertexColors: true });
	glow.color.multiplyScalar(3.2);
	return {
		metal: plate(
			new MeshStandardMaterial({
				vertexColors: true,
				metalness: 0.4,
				roughness: 0.62,
			}),
		),
		glow,
	};
}

function guardedFan(
	kit: Assembly,
	[x, y, z]: Triple,
	{
		radius,
		height,
		band,
		bars,
	}: { radius: number; height: number; band: number; bars: number },
) {
	const rim = radius * 0.06;
	const wall = radius - rim;
	const sides = 16;
	const low = z - height / 2;
	const high = z + height / 2;
	kit.sleeve([x, y, z], [wall, wall * 0.88], height, PAINT.dark, sides);
	kit.sleeve([x, y, z], [wall * 1.03, wall * 0.98], height * 0.42, band, sides);
	kit.rod([x, y, z - 0.02], [x, y, z + 0.02], wall * 0.88, PAINT.black, {
		sides,
	});
	kit.rod(
		[x, y, z - height * 0.3],
		[x, y, z + height * 0.3],
		wall * 0.24,
		PAINT.steel,
		{ sides: 10 },
	);
	for (let i = 0; i < 5; i++) {
		const angle = (i * 2 * Math.PI) / 5;
		kit.box(
			[wall * 0.64, wall * 0.26, height * 0.05],
			[
				x + wall * 0.54 * Math.cos(angle),
				y + wall * 0.54 * Math.sin(angle),
				z + height * 0.16,
			],
			PAINT.frame,
			[0.5, 0, angle],
		);
	}
	for (const end of [low, high]) {
		const out = end === high ? 1 : -1;
		const guard = end + out * height * 0.09;
		kit.ring([x, y, end], wall, rim, PAINT.frame, sides);
		kit.ring([x, y, guard], wall * 0.5, rim * 0.6, PAINT.steel, 12);
		for (let i = 0; i < bars; i++) {
			const angle = (i * Math.PI) / bars + 0.3;
			const dx = wall * Math.cos(angle);
			const dy = wall * Math.sin(angle);
			kit.rod(
				[x - dx, y - dy, guard],
				[x + dx, y + dy, guard],
				rim * 0.6,
				PAINT.steel,
				{ sides: 4 },
			);
		}
	}
	kit.rod(
		[x, y, z - height * 0.34],
		[x, y, z - height * 0.3],
		wall * 0.4,
		LAMP.thrust,
		{
			sides,
			lit: true,
		},
	);
}

function floodlight(kit: Assembly, at: Triple, size: number, tilt: number) {
	const [x, y, z] = at;
	const turn: Triple = [tilt, 0, 0];
	const facing = new Vector3(0, 0, -1).applyEuler(new Euler(...turn));
	const front = vec(at).addScaledVector(facing, size * 0.32);
	kit.box([size, size * 0.8, size * 0.6], at, PAINT.dark, turn);
	kit.lamp(
		[size * 0.8, size * 0.6, size * 0.06],
		[front.x, front.y, front.z],
		LAMP.work,
		turn,
	);
	for (const side of [-1, 1])
		kit.box(
			[size * 0.08, size * 0.9, size * 0.9],
			[x + side * size * 0.56, y, z],
			PAINT.frame,
			turn,
		);
}

function miteTruss(kit: Assembly) {
	for (const side of [-1, 1]) {
		const y = side * 0.36;
		kit.box([2.3, 0.07, 0.09], [0, y, 0.5], PAINT.ivory);
		kit.box([2.3, 0.07, 0.09], [0, y, 0.12], PAINT.ivory);
		for (let i = 0; i < 6; i++) {
			const x = -1.1 + i * 0.44;
			kit.box([0.05, 0.05, 0.36], [x, y, 0.31], PAINT.ivory);
			if (i < 5)
				kit.rod(
					[x, y, i % 2 ? 0.48 : 0.14],
					[x + 0.44, y, i % 2 ? 0.14 : 0.48],
					0.022,
					PAINT.steel,
					{ sides: 5 },
				);
		}
	}
	for (const x of [-1.12, -0.42, 0.42, 1.12]) {
		kit.box([0.07, 0.72, 0.07], [x, 0, 0.12], PAINT.frame);
		kit.box([0.07, 0.72, 0.07], [x, 0, 0.5], PAINT.frame);
	}
}

function miteCore(kit: Assembly) {
	kit.casting([0.78, 0.56, 0.44], [0.02, 0, 0.42], PAINT.ivory, 0.045);
	kit.box([0.16, 0.565, 0.445], [0.16, 0, 0.42], PAINT.teal);
	for (let i = 0; i < 6; i++)
		kit.box([0.03, 0.44, 0.1], [-0.28 + i * 0.065, 0, 0.67], PAINT.dark);
	kit.box([0.2, 0.3, 0.06], [0.26, 0, 0.66], PAINT.frame);
	for (const side of [-1, 1] as const)
		kit.numerals("03", [-0.16, side * 0.284, 0.44], 0.19, PAINT.black, side);
	for (const side of [-1, 1])
		kit.rod(
			[-0.3, side * 0.31, 0.3],
			[0.34, side * 0.31, 0.3],
			0.05,
			PAINT.red,
		);
}

function cableReel(kit: Assembly) {
	const reelX = -0.86;
	const reelZ = 0.72;
	for (const side of [-1, 1]) {
		const y = side * 0.27;
		kit.rod(
			[reelX, y - 0.02, reelZ],
			[reelX, y + 0.02, reelZ],
			0.5,
			PAINT.steel,
			{ sides: 20 },
		);
		kit.rod(
			[reelX, side * 0.29, reelZ],
			[reelX, side * 0.36, reelZ],
			0.09,
			PAINT.steel,
		);
		for (let i = 0; i < 5; i++) {
			const angle = (i * 2 * Math.PI) / 5;
			kit.rod(
				[
					reelX + 0.29 * Math.cos(angle),
					side * 0.292,
					reelZ + 0.29 * Math.sin(angle),
				],
				[
					reelX + 0.29 * Math.cos(angle),
					side * 0.3,
					reelZ + 0.29 * Math.sin(angle),
				],
				0.1,
				PAINT.black,
			);
		}
		kit.rod(
			[reelX - 0.24, side * 0.36, 0.5],
			[reelX, side * 0.34, reelZ],
			0.035,
			PAINT.frame,
		);
		kit.rod(
			[reelX + 0.24, side * 0.36, 0.5],
			[reelX, side * 0.34, reelZ],
			0.035,
			PAINT.frame,
		);
	}
	for (let i = 0; i < 6; i++) {
		const y = -0.2 + i * 0.08;
		kit.rod(
			[reelX, y - 0.034, reelZ],
			[reelX, y + 0.034, reelZ],
			i % 2 ? 0.4 : 0.385,
			PAINT.cable,
			{ sides: 14 },
		);
	}
	kit.hose(
		[
			[reelX + 0.1, 0.05, reelZ + 0.4],
			[-0.42, 0.05, 1.02],
			[-0.02, 0.16, 0.86],
			[0.46, 0.2, 0.66],
			[0.5, 0.12, 0.2],
			[0.16, 0.04, 0.06],
		],
		0.028,
		PAINT.cable,
	);
}

function sensorMast(kit: Assembly) {
	const mastX = 0.86;
	kit.casting([0.34, 0.4, 0.2], [mastX, 0, 0.62], PAINT.yellow, 0.03);
	kit.hazard([0.32, 0.18, 0.012], [mastX, 0.11, 0.722], 3);
	kit.hazard([0.32, 0.18, 0.012], [mastX, -0.11, 0.722], 3);
	kit.rod([mastX, 0, 0.7], [mastX, 0, 1.2], 0.085, PAINT.frame, { sides: 10 });
	kit.rod([mastX, 0, 1.2], [mastX, 0, 1.62], 0.06, PAINT.steel, { sides: 10 });
	kit.ring([mastX, 0, 1.2], 0.085, 0.022, PAINT.yellow, 10);
	for (const side of [-1, 1])
		kit.rod(
			[mastX - 0.42, side * 0.32, 0.5],
			[mastX, 0, 1.17],
			0.02,
			PAINT.steel,
			{
				sides: 5,
			},
		);
	kit.hose(
		[
			[mastX - 0.1, 0.06, 0.74],
			[mastX - 0.17, 0.09, 1],
			[mastX - 0.11, 0.07, 1.28],
			[mastX - 0.08, 0.05, 1.6],
		],
		0.018,
	);
	kit.casting([0.3, 0.62, 0.2], [mastX + 0.05, 0, 1.7], PAINT.ivory, 0.03);
	for (const side of [-1, 1]) {
		kit.rod(
			[mastX + 0.18, side * 0.2, 1.7],
			[mastX + 0.3, side * 0.2, 1.68],
			0.075,
			PAINT.black,
			{ sides: 12 },
		);
		kit.rod(
			[mastX + 0.3, side * 0.2, 1.68],
			[mastX + 0.306, side * 0.2, 1.68],
			0.045,
			LAMP.lens,
			{ sides: 10, lit: true },
		);
	}
	kit.rod([mastX, 0, 1.8], [mastX, 0, 1.94], 0.13, PAINT.dark, { sides: 14 });
	kit.ring([mastX, 0, 1.87], 0.13, 0.014, PAINT.steel, 14);
	kit.rod(
		[mastX - 0.08, -0.24, 1.8],
		[mastX - 0.2, -0.3, 2.14],
		0.012,
		PAINT.steel,
		{
			sides: 4,
		},
	);
	kit.lamp([0.07, 0.07, 0.07], [mastX - 0.06, 0.24, 1.84], LAMP.amber);
	floodlight(kit, [mastX + 0.26, 0, 0.56], 0.2, 0);
}

function miteLeg(kit: Assembly, end: number, side: number) {
	const hip: Triple = [end * 0.62, side * 0.4, 0.1];
	const knee: Triple = [end * 0.84, side * 0.86, -0.12];
	const foot: Triple = [end * 0.74, side * 0.98, -0.72];
	kit.rod(hip, knee, 0.045, PAINT.ivory);
	kit.rod(knee, foot, 0.04, PAINT.steel);
	kit.rod(
		[knee[0], knee[1] - side * 0.07, knee[2]],
		[knee[0], knee[1] + side * 0.07, knee[2]],
		0.075,
		PAINT.dark,
		{ sides: 10 },
	);
	kit.rod(
		[end * 0.66, side * 0.52, -0.06],
		[end * 0.79, side * 0.9, -0.42],
		0.022,
		PAINT.steel,
		{ sides: 6 },
	);
	kit.rod(
		[foot[0], foot[1], foot[2]],
		[foot[0], foot[1], foot[2] - 0.08],
		0.14,
		PAINT.dark,
		{ sides: 12, tip: 0.16 },
	);
}

function miteOutriggers(kit: Assembly) {
	for (const end of [-1, 1])
		for (const side of [-1, 1]) {
			const x = end * 1.4;
			const y = side * 0.86;
			const inner = end * 1.12;
			kit.rod([inner, side * 0.36, 0.5], [x, y, 0.42], 0.045, PAINT.steel);
			kit.rod([inner, side * 0.36, 0.12], [x, y, 0.24], 0.045, PAINT.steel);
			kit.rod(
				[end * 0.68, side * 0.36, 0.5],
				[x, y, 0.36],
				0.026,
				PAINT.steel,
				{
					sides: 5,
				},
			);
			guardedFan(kit, [x, y, 0.33], {
				radius: 0.28,
				height: 0.26,
				band: PAINT.ivory,
				bars: 3,
			});

			miteLeg(kit, end, side);
		}
	for (const end of [-1, 1])
		kit.lamp([0.08, 0.08, 0.05], [end * 1.12, 0, 0.56], LAMP.work);
}

function buildMiteBody(materials: Materials) {
	const kit = new Assembly();
	miteTruss(kit);
	miteCore(kit);
	cableReel(kit);
	sensorMast(kit);
	miteOutriggers(kit);
	return kit.build("Mite 03", materials);
}

function buildScanHead(materials: Materials) {
	const kit = new Assembly();
	kit.rod([0, 0, 0.08], [0, 0, 0.16], 0.2, PAINT.steel, { sides: 16 });
	kit.casting([1.24, 0.13, 0.12], [0, 0, 0.05], PAINT.yellow, 0.02);
	kit.hazard([0.42, 0.13, 0.124], [-0.4, 0, 0.05], 4);
	kit.hazard([0.42, 0.13, 0.124], [0.4, 0, 0.05], 4);
	for (const side of [-1, 1]) {
		kit.box([0.12, 0.2, 0.2], [side * 0.62, 0, 0], PAINT.dark);
		kit.rod(
			[side * 0.62, 0, -0.1],
			[side * 0.62, 0, -0.17],
			0.06,
			PAINT.black,
			{ sides: 10 },
		);
	}
	kit.rod([0, 0, 0.04], [0, 0, 0], 0.13, PAINT.dark, { sides: 14, tip: 0.07 });
	return kit.build("Scan head", materials);
}

export function buildMite(materials: Materials) {
	const drone = buildMiteBody(materials);
	const head = buildScanHead(materials);
	drone.add(head);
	return { drone, head };
}

function girderChassis(kit: Assembly) {
	for (const side of [-1, 1]) {
		const y = side * 0.72;
		kit.box([4.1, 0.34, 0.07], [0, y, 0.04], PAINT.yellow);
		kit.box([4.1, 0.34, 0.07], [0, y, -0.44], PAINT.yellow);
		kit.box([4.1, 0.08, 0.44], [0, y, -0.2], PAINT.yellow);
		for (let i = 0; i < 7; i++)
			kit.box([0.05, 0.3, 0.42], [-1.8 + i * 0.6, y, -0.2], PAINT.frame);
		kit.hose(
			[
				[-1.9, side * 0.94, -0.06],
				[-0.8, side * 0.95, -0.14],
				[0.4, side * 0.95, -0.05],
				[1.9, side * 0.94, -0.12],
			],
			0.04,
		);
	}
	for (const x of [-1.95, -1.15, 1.15, 1.95])
		kit.box([0.16, 1.5, 0.3], [x, 0, -0.2], PAINT.frame);
}

function powerPack(kit: Assembly) {
	kit.casting([2.1, 1.16, 0.84], [0, -0.18, 0.5], PAINT.yellow, 0.07);
	kit.casting([1.5, 0.8, 0.16], [0, -0.2, 0.98], PAINT.dark, 0.03);
	for (let i = 0; i < 11; i++)
		kit.box([0.045, 0.7, 0.1], [-0.65 + i * 0.13, -0.2, 1.09], PAINT.steel);
	for (const side of [-1, 1]) {
		kit.box([0.03, 0.72, 0.5], [side * 1.06, -0.2, 0.5], PAINT.dark);
		for (let i = 0; i < 5; i++)
			kit.box(
				[0.05, 0.68, 0.035],
				[side * 1.08, -0.2, 0.32 + i * 0.09],
				PAINT.steel,
				[0, side * 0.5, 0],
			);
		kit.box([0.08, 0.3, 0.2], [side * 0.92, -0.2, 0.98], PAINT.steel);
		kit.rod(
			[side * 0.86, -0.2, 1.06],
			[side * 0.98, -0.2, 1.06],
			0.13,
			PAINT.steel,
			{ sides: 10 },
		);
	}
}

function counterweight(kit: Assembly) {
	kit.casting([2.9, 0.62, 0.92], [0, -1.42, 0.16], PAINT.frame, 0.09);
	for (const side of [-1, 1]) {
		kit.box([0.82, 0.03, 0.62], [side * 0.88, -1.735, 0.16], PAINT.yellow);
		for (let i = 0; i < 3; i++)
			kit.box(
				[0.13, 0.03, 0.66],
				[side * (0.62 + i * 0.27), -1.742, 0.16],
				PAINT.black,
				[0, side * 0.5, 0],
			);
	}
	kit.numerals("12", [0, -1.74, 0.16], 0.46, PAINT.ivory, -1);
	kit.box([2.6, 0.32, 0.03], [0, -1.42, 0.63], PAINT.yellow);
	kit.hazard([2.5, 0.32, 0.034], [0, -1.42, 0.632], 9);
	for (const x of [-1.25, 1.25])
		kit.rod([x, -1.42, 0.62], [x, -1.42, 0.8], 0.09, PAINT.steel);
}

function accumulators(kit: Assembly) {
	for (const [x, paint] of [
		[-1.36, PAINT.red],
		[1.36, PAINT.ivory],
	] as const) {
		kit.rod([x, -0.72, 0.36], [x, 0.36, 0.36], 0.23, paint, { sides: 14 });
		for (const y of [-0.52, 0.16])
			kit.rod([x, y - 0.04, 0.36], [x, y + 0.04, 0.36], 0.245, PAINT.steel, {
				sides: 14,
			});
		kit.hose(
			[
				[x, 0.36, 0.36],
				[x * 0.94, 0.66, 0.4],
				[x * 0.6, 0.72, 0.5],
				[x * 0.28, 0.66, 0.62],
			],
			0.045,
		);
	}
}

function liftFans(kit: Assembly) {
	for (const side of [-1, 1]) {
		const x = side * 2.62;
		guardedFan(kit, [x, 0, 0.16], {
			radius: 0.74,
			height: 1.16,
			band: PAINT.yellow,
			bars: 5,
		});
		for (const y of [-0.62, 0.62]) {
			kit.rod(
				[side * 1.9, y, -0.2],
				[side * 2.4, y * 1.02, -0.2],
				0.09,
				PAINT.steel,
			);
			kit.rod(
				[side * 1.9, y, 0.04],
				[side * 2.4, y * 1.02, 0.44],
				0.07,
				PAINT.steel,
			);
		}
		for (let i = 0; i < 4; i++) {
			const angle = (i * Math.PI) / 2 + Math.PI / 4;
			const dx = 0.725 * Math.cos(angle);
			const dy = 0.725 * Math.sin(angle);
			kit.rod([x + dx, dy, -0.5], [x + dx, dy, 0.82], 0.03, PAINT.frame, {
				sides: 5,
			});
		}
		kit.rod([x, 0, 0.8], [x, 0, 0.92], 0.09, PAINT.dark);
		kit.lamp([0.13, 0.13, 0.1], [x, 0, 0.96], LAMP.amber);
		kit.casting([0.44, 0.5, 0.5], [side * 1.5, 0, -0.5], PAINT.frame, 0.04);
		floodlight(kit, [side * 0.98, 0.98, -0.16], 0.32, 0.18);
	}
}

function boomTurret(kit: Assembly) {
	kit.casting([0.86, 0.72, 0.62], [0, 0.72, 0.36], PAINT.frame, 0.05);
	kit.rod([0, 0.95, 0.6], [0, 0.95, 0.72], 0.42, PAINT.steel, { sides: 18 });
	kit.rod([0, 0.95, 0.72], [0, 0.95, 0.78], 0.36, PAINT.dark, { sides: 18 });
	for (const side of [-1, 1])
		kit.casting(
			[0.1, 0.44, 0.42],
			[side * 0.26, 0.95, 0.9],
			PAINT.yellow,
			0.025,
		);
	kit.rod([-0.38, 0.95, 0.9], [0.38, 0.95, 0.9], 0.11, PAINT.steel, {
		sides: 12,
	});
	kit.rod([-0.7, -0.5, 0.92], [-0.7, -0.5, 1.3], 0.03, PAINT.frame);
	kit.lamp([0.14, 0.14, 0.12], [-0.7, -0.5, 1.34], LAMP.amber);
}

function buildBuilderBody(materials: Materials) {
	const kit = new Assembly();
	girderChassis(kit);
	powerPack(kit);
	counterweight(kit);
	accumulators(kit);
	liftFans(kit);
	boomTurret(kit);
	return kit.build("Builder 12", materials);
}

type LinkSpec = {
	length: number;
	width: number;
	depth: number;
	paint: number;
};

function linkGeometry(
	kit: Assembly,
	{ length, width, depth, paint }: LinkSpec,
	inner: 1 | -1,
) {
	const taper = 0.7;
	for (const side of [-1, 1]) {
		const shape: Triple = [width * 0.16, depth, length - width];
		kit.casting(
			shape,
			[side * width * 0.42, 0, length / 2],
			paint,
			width * 0.05,
		);
		for (const z of [0, length])
			kit.rod(
				[side * width * 0.34, 0, z],
				[side * width * 0.62, 0, z],
				depth * 0.62,
				PAINT.frame,
				{ sides: 12 },
			);
	}
	kit.rod([-width * 0.7, 0, 0], [width * 0.7, 0, 0], depth * 0.26, PAINT.steel);
	kit.rod(
		[-width * 0.7, 0, length],
		[width * 0.7, 0, length],
		depth * 0.26,
		PAINT.steel,
	);
	const ribs = Math.max(3, Math.round(length / (width * 1.3)));
	for (let i = 0; i < ribs; i++) {
		const z = width + ((length - 2 * width) * i) / (ribs - 1);
		kit.box(
			[width * 0.76, depth * taper, width * 0.12],
			[0, 0, z],
			PAINT.frame,
		);
	}
	for (const side of [-1, 1])
		kit.hose(
			[
				[side * width * 0.22, -inner * depth * 0.2, width * 0.2],
				[side * width * 0.24, -inner * depth * 0.72, length * 0.25],
				[side * width * 0.2, -inner * depth * 0.62, length * 0.7],
				[side * width * 0.24, -inner * depth * 0.95, length],
			],
			width * 0.09,
		);
}

type ArmSpec = {
	name: string;
	shoulder: Vector3;
	pole: Vector3;
	upper: LinkSpec;
	fore: LinkSpec;
	anchor: { upperM: number; foreM: number };
	ram: { radius: number; barrelM: number; rodM: number };
	wristM: number;
	tool: (kit: Assembly) => void;
};

const dir = new Vector3();
const side = new Vector3();
const bend = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const from = new Vector3();
const to = new Vector3();
const basis = new Matrix4();
const turnZ = new Vector3();

function aim(link: Group, start: Vector3, end: Vector3, across: Vector3) {
	turnZ.subVectors(end, start).normalize();
	bend.crossVectors(turnZ, across);
	basis.makeBasis(across, bend, turnZ);
	link.position.copy(start);
	link.quaternion.setFromRotationMatrix(basis);
	link.updateMatrix();
}

function buildArm(spec: ArmSpec, materials: Materials) {
	const { shoulder, pole, anchor, ram, wristM } = spec;
	const arm = new Group();
	arm.name = spec.name;
	function piece(name: string, shape: (kit: Assembly) => void) {
		const kit = new Assembly();
		shape(kit);
		const part = kit.build(name, materials);
		arm.add(part);
		return part;
	}
	const linkPiece = (
		name: string,
		link: LinkSpec,
		pinM: number,
		inner: 1 | -1,
	) =>
		piece(name, (kit) => {
			linkGeometry(kit, link, inner);
			kit.rod(
				[-link.width * 0.5, 0, pinM],
				[link.width * 0.5, 0, pinM],
				ram.radius * 0.8,
				PAINT.steel,
			);
		});
	const upper = linkPiece("Upper link", spec.upper, anchor.upperM, -1);
	const fore = linkPiece("Forearm", spec.fore, anchor.foreM, 1);
	const tool = piece("Tool", spec.tool);
	const barrel = piece("Barrel", (kit) => {
		kit.rod([0, 0, 0], [0, 0, ram.barrelM], ram.radius, PAINT.dark, {
			sides: 12,
		});
		for (const z of [0.04, ram.barrelM - 0.04])
			kit.rod(
				[0, 0, z - 0.035],
				[0, 0, z + 0.035],
				ram.radius * 1.2,
				PAINT.red,
				{
					sides: 12,
				},
			);
	});
	const rod = piece("Rod", (kit) => {
		kit.rod([0, 0, 0], [0, 0, ram.rodM], ram.radius * 0.5, PAINT.steel, {
			sides: 10,
		});
		kit.rod([0, 0, -0.05], [0, 0, 0.09], ram.radius * 0.8, PAINT.frame);
	});
	upper.userData.lengthM = spec.upper.length;
	fore.userData.lengthM = spec.fore.length;
	tool.userData.wristM = wristM;
	barrel.userData.lengthM = ram.barrelM;
	rod.userData.lengthM = ram.rodM;

	function reach(x: number, y: number, z: number) {
		tool.position.set(x, y, z);
		wrist.set(x, y, z + wristM);
		dir.subVectors(wrist, shoulder);
		const distance = dir.length();
		dir.divideScalar(distance);
		const a = spec.upper.length;
		const b = spec.fore.length;
		const along = (a * a - b * b + distance * distance) / (2 * distance);
		const out = Math.sqrt(Math.max(0, a * a - along * along));
		side.crossVectors(dir, pole).normalize();
		bend.crossVectors(side, dir);
		elbow.copy(shoulder).addScaledVector(dir, along).addScaledVector(bend, out);
		aim(upper, shoulder, elbow, side);
		aim(fore, elbow, wrist, side);
		from.set(0, 0, anchor.upperM).applyMatrix4(upper.matrix);
		to.set(0, 0, anchor.foreM).applyMatrix4(fore.matrix);
		aim(barrel, from, to, side);
		aim(rod, to, from, side);
	}
	return { arm, reach };
}

const BUILDER_STAND = new Vector3(0, 0, 3.3);
const onBuilder = (x: number, y: number, z: number) =>
	new Vector3(x, y, z).add(BUILDER_STAND);
const CLAMP_LINK_M = 1.25;

function clampArm(end: -1 | 1): ArmSpec {
	const link = { width: 0.3, depth: 0.24, paint: PAINT.yellow };
	return {
		name: end < 0 ? "Port clamp arm" : "Starboard clamp arm",
		shoulder: onBuilder(end * 1.5, 0, -0.55),
		pole: new Vector3(end, 0, 0),
		upper: { ...link, length: CLAMP_LINK_M },
		fore: { ...link, length: CLAMP_LINK_M, width: 0.22, depth: 0.2 },
		anchor: { upperM: 0.5, foreM: 0.42 },
		ram: { radius: 0.075, barrelM: 0.42, rodM: 0.62 },
		wristM: 0.6,
		tool(kit) {
			kit.casting([0.26, 0.26, 0.3], [0, 0, 0.42], PAINT.frame, 0.03);
			kit.rod([-0.2, 0, 0.6], [0.2, 0, 0.6], 0.1, PAINT.steel, { sides: 12 });
			kit.casting([0.3, 1.5, 0.16], [0, 0, 0.2], PAINT.yellow, 0.03);
			for (const y of [-0.56, 0.56]) {
				kit.rod([0, y, 0.12], [0, y, -0.03], 0.09, PAINT.steel, { sides: 10 });
				kit.rod([0, y, -0.03], [0, y, -0.12], 0.21, PAINT.dark, {
					sides: 16,
					tip: 0.24,
				});
				kit.hose(
					[
						[0, y * 0.2, 0.5],
						[-end * 0.2, y * 0.6, 0.42],
						[-end * 0.12, y, 0.08],
					],
					0.026,
				);
				kit.box([0.44, 0.12, 0.09], [end * 0.26, y * 0.6, 0.18], PAINT.frame);
				kit.casting(
					[0.1, 0.18, 0.4],
					[end * 0.48, y * 0.6, 0],
					PAINT.steel,
					0.02,
				);
			}
		},
	};
}

const BOOM: ArmSpec = {
	name: "Welding boom",
	shoulder: onBuilder(0, 0.95, 0.9),
	pole: new Vector3(0, 1, 0.25),
	upper: { length: 2, width: 0.42, depth: 0.36, paint: PAINT.yellow },
	fore: { length: 3.2, width: 0.32, depth: 0.27, paint: PAINT.yellow },
	anchor: { upperM: 0.75, foreM: 0.85 },
	ram: { radius: 0.1, barrelM: 0.74, rodM: 1.1 },
	wristM: 0.7,
	tool(kit) {
		kit.rod([-0.24, 0, 0.7], [0.24, 0, 0.7], 0.13, PAINT.steel, { sides: 12 });
		kit.casting([0.3, 0.3, 0.26], [0, 0, 0.52], PAINT.frame, 0.03);
		kit.rod([0, 0, 0.4], [0, 0, 0.2], 0.12, PAINT.dark, { sides: 12 });
		kit.rod([0, 0, 0.2], [0, 0, 0.04], 0.1, PAINT.copper, {
			sides: 12,
			tip: 0.05,
		});
		kit.rod([0, 0, 0.04], [0, 0, -0.04], 0.022, PAINT.steel);
		kit.rod([-0.14, 0.3, 0.52], [0.14, 0.3, 0.52], 0.19, PAINT.copper, {
			sides: 14,
		});
		for (const x of [-0.16, 0.16])
			kit.rod([x - 0.02, 0.3, 0.52], [x + 0.02, 0.3, 0.52], 0.23, PAINT.dark, {
				sides: 14,
			});
		kit.hose(
			[
				[0, 0.46, 0.44],
				[0, 0.36, 0.2],
				[0, 0.12, 0.16],
			],
			0.022,
			PAINT.copper,
		);
		floodlight(kit, [0, -0.24, 0.42], 0.2, 0.35);
	},
};

export function buildBuilder(materials: Materials) {
	const drone = buildBuilderBody(materials);
	drone.position.copy(BUILDER_STAND);
	const rigging = new Group();
	rigging.position.copy(BUILDER_STAND).negate();
	drone.add(rigging);
	const arms = [clampArm(-1), clampArm(1), BOOM].map((spec) => {
		const built = buildArm(spec, materials);
		rigging.add(built.arm);
		return built.reach;
	});
	return { drone, clamps: [arms[0], arms[1]] as const, torch: arms[2] };
}

export function floodPool([x, y]: readonly [number, number], radius: number) {
	const shape = new CircleGeometry(radius, 28).scale(1, 0.72, 1);
	const colors = new Float32Array(shape.attributes.position.count * 3);
	new Color(LAMP.work).multiplyScalar(0.42).toArray(colors);
	shape.setAttribute("color", new BufferAttribute(colors, 3));
	const pool = new Mesh(
		shape,
		new MeshBasicMaterial({
			vertexColors: true,
			transparent: true,
			blending: AdditiveBlending,
			depthWrite: false,
		}),
	);
	pool.name = "Flood pool";
	pool.position.set(x, y, 0.03);
	return pool;
}
