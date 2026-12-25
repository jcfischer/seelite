import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { EMISSIVE_CEILING } from "./light-rig";

import { metropolisArmour, metropolisPlating } from "./metropolis-plating";
import { hullLoft, scaleUVs } from "./loft";
import {
	towerRadius,
	annexOffset,
	createGrowthPlan,
	type GrowthModule,
	DISTRICT_PITCH_M,
	SPINE_OFFSET_M,
	WHEEL_Z_M,
	wheels,
} from "./metropolis-plan";
import { Pools, truss } from "./station-fixtures";
import { wheelRimGeometry } from "./station-rim";

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const box = new T.BoxGeometry(1, 1, 1);
type Materials = Record<string, T.MeshStandardMaterial>;

function wrapPlating(g: T.BufferGeometry, radius: number, rows: number) {
	const segments = g.userData.ringSize;
	const stride = segments + 1;
	const uv = g.getAttribute("uv"),
		pos = g.getAttribute("position");
	scaleUVs(g, 1 / 200, 1 / 200);
	const turns = Math.max(1, Math.round((2 * Math.PI * radius) / 200));
	let distance = 0;
	for (let row = 0; row < rows; row++) {
		const start = row * stride;
		if (row > 0)
			distance += v()
				.fromBufferAttribute(pos, start)
				.distanceTo(v().fromBufferAttribute(pos, start - stride));
		for (let j = 0; j <= segments; j++)
			uv.setXY(start + j, (turns * j) / segments, distance / 200);
	}
}

class Parts {
	panes: T.Matrix4[] = [];
	pieces = new Map<string, T.BufferGeometry[]>();
	constructor(public mats: Materials) {}
	add(
		g: T.BufferGeometry,
		mat: string,
		p: T.Vector3 = v(),
		s: T.Vector3 = v(1, 1, 1),
		q = new T.Quaternion(),
	) {
		const geo = g.clone();
		if (g === box && this.mats[mat].map) {
			const uv = geo.getAttribute("uv"),
				normal = geo.getAttribute("normal");
			for (let i = 0; i < uv.count; i++) {
				const width = normal.getX(i) ? s.z : s.x;
				const height = normal.getY(i) ? s.z : s.y;
				uv.setXY(i, (uv.getX(i) * width) / 200, (uv.getY(i) * height) / 200);
			}
		}
		geo.applyMatrix4(new T.Matrix4().compose(p, q, s));

		for (const name of Object.keys(geo.attributes))
			if (!["position", "normal", "uv"].includes(name))
				geo.deleteAttribute(name);
		const list = this.pieces.get(mat) ?? [];
		list.push(geo);
		this.pieces.set(mat, list);
	}
	box(mat: string, center: T.Vector3, size: T.Vector3, q?: T.Quaternion) {
		this.add(box, mat, center, size, q);
	}
	bar(mat: string, a: T.Vector3, b: T.Vector3, w: number, d = w) {
		this.add(
			box,
			mat,
			a.clone().add(b).multiplyScalar(0.5),
			v(w, d, a.distanceTo(b)),
			new T.Quaternion().setFromUnitVectors(
				v(0, 0, 1),
				b.clone().sub(a).normalize(),
			),
		);
	}
	ring(mat: string, r: number, width: number, depth: number, z = 0) {
		const g = wheelRimGeometry(r - width, r, z, depth);
		wrapPlating(g, r, 5);
		this.add(g, mat);
		g.dispose();
	}
	finish(group: T.Group) {
		if (this.panes.length) group.userData.metropolisPanes = this.panes;
		for (const [mat, gs] of this.pieces) {
			const merged = mergeGeometries(gs);
			if (!merged)
				throw Error(
					`Cannot merge ${mat}: ${JSON.stringify(gs.slice(0, 6).map((g) => Object.keys(g.attributes)))}`,
				);
			const mesh = new T.Mesh(merged, this.mats[mat]);

			mesh.receiveShadow = true;
			group.add(mesh);
			gs.forEach((g) => g.dispose());
		}
	}
}

function drum(
	parts: Parts,
	mat: string,
	r: number,
	h: number,
	...[x = 0, y = 0, z = 0]: [number?, number?, number?]
) {
	const g = hullLoft(
		[
			{ z: -h / 2, w: r * 0.87, h: r * 0.87, e: 2, hard: true },
			{ z: -h / 2 + Math.min(h * 0.12, 18), w: r, h: r, e: 2, hard: true },
			{ z: h / 2 - Math.min(h * 0.12, 18), w: r, h: r, e: 2, hard: true },
			{ z: h / 2, w: r * 0.87, h: r * 0.87, e: 2, hard: true },
		],
		{ segments: 24, subdivisions: 1 },
	);
	wrapPlating(g, r, 4);
	parts.add(
		g,
		mat,
		v(x, y, z),
		v(1, 1, 1),
		new T.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI / 2),
	);
	g.dispose();
}
function windows(
	parts: Parts,
	r: number,
	y: number,
	n = 70,
	...[x = 0, z = 0]: [number?, number?]
) {
	for (let i = 0; i < n; i++) {
		const a = (i / n) * Math.PI * 2;
		const q = new T.Quaternion().setFromAxisAngle(v(0, 1, 0), Math.PI / 2 - a);

		const occupancy = (i + Math.abs(Math.round(y / 17 + x / 31 + z / 23))) % 13;
		if (occupancy < 3)
			parts.panes.push(
				new T.Matrix4()
					.makeRotationFromQuaternion(q)
					.setPosition(x + Math.cos(a) * r, y, z + Math.sin(a) * r),
			);
	}
}
function tower(m: GrowthModule, mats: Materials) {
	const group = new T.Group();
	group.name = m.id;
	group.position.set(m.x, m.y, m.z);
	group.rotation.x = m.angle;
	const p = new Parts(mats),
		r = towerRadius(m),
		h = m.height;
	drum(p, m.tier % 3 === 0 ? "skin" : "alloy", r, h - 6);

	drum(p, "alloy", 48, h + 18);
	for (let yy = -82; yy <= 82; yy += 82) {
		drum(p, "dark", r + 1.5, 10, 0, yy);
		windows(p, r + 2.3, yy, 52);
		drum(p, "bronze", r + 4, 2, 0, yy + 7);
	}
	for (let i = 0; i < 8; i++) {
		const a = (i * Math.PI) / 4;
		const facade = new T.Quaternion().setFromAxisAngle(
			v(0, 1, 0),
			Math.PI / 2 - a,
		);

		for (const yy of [-42, 40]) {
			const pattern =
				(i * 13 +
					m.tier * 7 +
					Math.abs(m.x / DISTRICT_PITCH_M) * 3 +
					(yy > 0 ? 5 : 0)) %
				11;
			if (pattern < 3) continue;
			const panelWidth = r * (pattern % 2 === 0 ? 0.39 : 0.52);
			p.box(
				pattern % 3 === 0 ? "skin" : "facade",
				v(Math.cos(a) * (r + 1), yy, Math.sin(a) * (r + 1)),
				v(panelWidth, pattern % 2 === 0 ? 43 : 61, 3),
				facade,
			);
			for (const offset of pattern % 3 === 0 ? [-13, 0, 13] : [16]) {
				const center = v(
					Math.cos(a) * (r + 3),
					yy + offset,
					Math.sin(a) * (r + 3),
				);
				p.box("dark", center, v(panelWidth * 0.65, 3, 2), facade);
			}
		}
		p.box(
			"bronze",
			v(Math.cos(a) * (r + 2), 0, Math.sin(a) * (r + 2)),
			v(2, h - 18, 3),
			new T.Quaternion().setFromAxisAngle(v(0, 1, 0), -a),
		);
	}
	if (m.kind === "terrace") {
		for (const yy of [-88, 88]) {
			drum(p, "skin", r + 6, 27, 0, yy);
			drum(p, "dark", r + 7, 9, 0, yy - 2);
			windows(p, r + 8, yy, 120);
		}
	} else if (m.kind === "utilities") {
		for (const side of [-1, 1]) {
			p.box("dark", v(side * (r + 32), 0, 0), v(48, 230, 75));
			for (let k = 0; k < 12; k++)
				p.box("bronze", v(side * (r + 57), -104 + k * 18, 0), v(2, 5, 78));
		}
	} else if (m.kind === "exchange") {
		drum(p, "skin", r + 25, 35, 0, -h * 0.27);
		windows(p, r + 26, -h * 0.27, 100);
	}
	if (m.kind === "habitat" || m.kind === "exchange") {
		const flank = m.tier % 2 === 0 ? 1 : -1;
		p.box("skin", v(flank * r * 0.64, 12, r * 0.7), v(r * 0.7, 130, 78));
		for (const yy of [-36, -12, 12, 36, 60])
			for (let k = -2; k <= 2; k++)
				p.box(
					"light",
					v(flank * r * 0.64 + k * 12, yy, r * 0.7 + 40),
					v(5, 4, 2),
				);
	}
	if (m.terminal) {
		p.bar(
			"dark",
			v(0, m.side * (h / 2 - 5), 0),
			v(0, m.side * (h / 2 + 120), 0),
			4,
		);
		for (const x of [-25, 25])
			p.bar(
				"bronze",
				v(x, m.side * (h / 2 - 5), 0),
				v(x, m.side * (h / 2 + 75), 0),
				2,
			);
	}
	p.finish(group);

	const ax = annexOffset(m);
	if (ax !== null) {
		const annex = new T.Group(),
			a = new Parts(mats);

		drum(a, "skin", 78, 25, ax, 0, 45);
		drum(a, "dark", 80, 8, ax, -8, 45);
		windows(a, 81, 0, 44, ax, 45);
		drum(a, "alloy", 43, 160, ax, 85, 45);
		for (const yy of [35, 70, 105, 140]) windows(a, 44, yy, 28, ax, 45);
		drum(a, "skin", 52, 16, ax, 160, 45);
		a.bar("bronze", v(ax, 160, 45), v(ax, 225, 45), 3);
		a.finish(annex);
		annex.rotation.x = -m.angle;
		group.add(annex);
	}
	return group;
}
function lattice(into: T.Group, a: T.Vector3, b: T.Vector3, width: number) {
	const pools = new Pools();
	truss(pools, a, b, width, v(0, 1, 0));
	pools.emit(into, "lattice");
}

function corridor(p: Parts, a: T.Vector3, b: T.Vector3, width = 44) {
	const delta = b.clone().sub(a),
		length = delta.length();
	const q = new T.Quaternion().setFromUnitVectors(
		v(0, 0, 1),
		delta.clone().normalize(),
	);
	p.bar("skin", a, b, width, width);
	for (let d = 0; d <= length; d += Math.min(100, length)) {
		const center = a.clone().addScaledVector(delta, d / length);
		p.box("alloy", center, v(width + 9, width + 9, 10), q);
		const lamp = center.clone().add(v(width / 2 + 5, 0, 0).applyQuaternion(q));
		p.box("light", lamp, v(2, 8, 16), q);
	}
}

function wheel(mats: Materials, r: number) {
	const root = new T.Group(),
		rotor = new T.Group(),
		p = new Parts(mats);
	rotor.name = "rotor";
	root.add(rotor);

	p.ring("skin", r, 195, 350);
	p.ring("dark", r - 60, 45, 353);
	for (const z of [-180, 180]) {
		p.ring("skin", r + 2, 14, 20, z);
		p.ring("bronze", r - 186, 11, 20, z);
	}
	for (let i = 0; i < 96; i++) {
		const a = (i / 96) * Math.PI * 2,
			ca = Math.cos(a),
			sa = Math.sin(a),
			q = new T.Quaternion().setFromAxisAngle(v(0, 0, 1), a);
		p.box("skin", v(ca * (r - 96), sa * (r - 96), 0), v(205, 9, 390), q);

		if (i % 4 === 0)
			p.box("skin", v(ca * (r - 96), sa * (r - 96), 192), v(160, 62, 24), q);
		if (i % 8 === 0) {
			p.box("alloy", v(ca * (r - 92), sa * (r - 92), 224), v(115, 85, 70), q);
			p.box("skin", v(ca * (r - 92), sa * (r - 92), 264), v(90, 60, 12), q);
		}

		const pitch = (Math.PI * r) / 48;
		const depth = i % 2 === 0 ? r + 1 : r - 1;
		for (let bay = 0; bay < 5; bay++) {
			const z = (bay - 2) * 64;
			const pattern = (i * 7 + bay * 11) % 13;
			if (pattern === 0) continue;
			const finish = pattern < 4 ? "alloy" : "skin";
			p.box(finish, v(ca * depth, sa * depth, z), v(6, pitch - 10, 61), q);
			if (pattern === 5 || pattern === 9) {
				p.box(
					"dark",
					v(ca * (depth + 3), sa * (depth + 3), z),
					v(2, pitch * 0.59, 29),
					q,
				);
				for (const dz of [-9, -3, 3, 9])
					p.box(
						"alloy",
						v(ca * (depth + 4), sa * (depth + 4), z + dz),
						v(2, pitch * 0.55, 2),
						q,
					);
			}
			if (pattern === 7)
				p.box(
					"bronze",
					v(ca * (depth + 3), sa * (depth + 3), z + 21),
					v(2, pitch - 14, 6),
					q,
				);
		}
		const next = ((i + 1) / 96) * Math.PI * 2;
		p.bar(
			"bronze",
			v(ca * (r - 197), sa * (r - 197), -165),
			v(Math.cos(next) * (r - 197), Math.sin(next) * (r - 197), 165),
			9,
		);
		for (const z of [-198, 198]) {
			const a0 = v(ca * (r - 175), sa * (r - 175), z),
				a1 = v(ca * (r - 10), sa * (r - 10), z);
			const b = v(Math.cos(next) * (r - 10), Math.sin(next) * (r - 10), z);
			p.bar("bronze", a0, b, 6);
			p.bar("alloy", a1, b, 7);
		}
		for (let k = 0; k < 6; k++) {
			const aa = a + (k / 96 / 6) * Math.PI * 2;
			for (const rr of [r - 45, r - 138])
				p.box(
					"light",
					v(Math.cos(aa) * rr, Math.sin(aa) * rr, 193),
					v(3, 5, 1.5),
					q,
				);
		}
	}
	for (let i = 0; i < 8; i++) {
		const a = (i * Math.PI) / 4,
			dir = v(Math.cos(a), Math.sin(a), 0),
			perp = v(-Math.sin(a), Math.cos(a), 0);
		for (const side of [-1, 1]) {
			const aa = dir
				.clone()
				.multiplyScalar(210)
				.addScaledVector(perp, side * 24);
			const bb = dir
				.clone()
				.multiplyScalar(r - 185)
				.addScaledVector(perp, side * 26);
			p.bar("skin", aa, bb, 42, 70);
			p.bar(
				"bronze",
				aa.clone().add(v(0, 0, 40)),
				bb.clone().add(v(0, 0, 40)),
				4,
			);
			for (let k = 0; k < 8; k++) {
				const mid = aa.clone().lerp(bb, (k + 0.5) / 8);
				p.box(
					"dark",
					mid,
					v(20, 8, 2),
					new T.Quaternion().setFromAxisAngle(v(0, 0, 1), a),
				);
			}
		}
	}
	p.ring("skin", 250, 60, 230);
	p.ring("dark", 225, 30, 251);
	p.ring("bronze", 238, 9, 264);
	const cap = hullLoft(
		[
			{ z: 100, w: 190, h: 190, e: 2, hard: true },
			{ z: 165, w: 160, h: 160, e: 2, hard: true },
		],
		{ segments: 48, subdivisions: 1 },
	);
	wrapPlating(cap, 190, 2);
	p.add(cap, "skin");
	cap.dispose();
	p.ring("dark", 105, 55, 14, 172);
	p.ring("bronze", 135, 10, 15, 175);
	p.finish(rotor);

	const bearing = new Parts(mats);
	bearing.ring("dark", 175, 90, 420, -155);
	bearing.ring("skin", 200, 22, 55, -190);
	bearing.finish(root);
	return { root, rotor };
}

export function buildMetropolis(
	seed: number,
	maps: {
		albedo: T.DataTexture;
		wear: T.Texture | null;
		seams: T.Texture | null;
	},
) {
	const { albedo, wear: roughness, seams: normal } = maps;
	const texture = metropolisArmour(albedo);
	const mats: Materials = {
		skin: new T.MeshStandardMaterial({
			color: 0x979da2,
			map: texture,
			metalnessMap: roughness,
			normalMap: normal,
			normalScale: new T.Vector2(0.7, 0.7),
			roughnessMap: roughness,
			roughness: 0.96,
			metalness: 0.49,
		}),
		alloy: new T.MeshStandardMaterial({
			color: 0x546271,
			map: metropolisPlating(albedo),
			metalnessMap: roughness,
			normalMap: normal,
			normalScale: new T.Vector2(0.7, 0.7),
			roughnessMap: roughness,
			roughness: 0.94,
			metalness: 0.61,
		}),
		facade: new T.MeshStandardMaterial({
			color: 0x868f97,
			map: metropolisPlating(albedo),
			metalnessMap: roughness,
			normalMap: normal,
			normalScale: new T.Vector2(0.7, 0.7),
			roughnessMap: roughness,
			roughness: 0.72,
			metalness: 0.32,
		}),

		dark: new T.MeshStandardMaterial({
			color: 0x25292e,
			roughness: 0.58,
			metalness: 0.68,
		}),
		bronze: new T.MeshStandardMaterial({
			color: 0xc48747,
			roughness: 0.5,
			metalness: 0.46,
		}),
		light: new T.MeshStandardMaterial({
			color: 0xffdb99,
			emissive: 0xffc470,
			emissiveIntensity: EMISSIVE_CEILING,
			roughness: 0.4,
		}),
	};
	const root = new T.Group(),
		fixed = new T.Group();

	root.add(fixed);

	lattice(fixed, v(-2370, 0, -260), v(2220, 0, -260), 200);
	lattice(fixed, v(-2370, 0, -260), v(-1250, 0, -260), 340);
	lattice(fixed, v(1250, 0, -260), v(2220, 0, -260), 340);
	lattice(fixed, v(0, -500, -170), v(0, 550, -170), 95);

	const rotors = wheels.map(({ x, radius, rate, side }) => {
		const { root: mount, rotor } = wheel(mats, radius);
		mount.position.set(x, 0, WHEEL_Z_M);
		mount.rotation.y = (Math.sign(x) * Math.PI) / 2;
		mount.name = "outward-wheel-" + side;
		root.add(mount);
		return { rotor, rate };
	});
	const fixedParts = new Parts(mats);

	corridor(fixedParts, v(-2610, 0, -260), v(2460, 0, -260), 64);

	for (const x of [-2000, -1550, 1600, 2020]) {
		const g = new T.Group(),
			p = new Parts(mats);
		drum(p, "skin", 155, 240);
		for (const y of [-100, 100]) drum(p, "dark", 162, 18, 0, y);
		p.finish(g);
		g.rotation.z = Math.PI / 2;
		g.position.set(x, 0, -260);
		fixed.add(g);
	}
	for (let col = -3; col <= 3; col++) {
		const socket = new T.Group(),
			p = new Parts(mats);
		drum(p, "alloy", 145, 570);
		for (const y of [-265, 265]) {
			drum(p, "skin", 158, 38, 0, y);
			windows(p, 159, y, 80);
		}
		p.finish(socket);
		socket.position.set(col * DISTRICT_PITCH_M, 0, -170);
		socket.rotation.x = col % 2 === 0 ? 0 : Math.PI / 2;
		fixed.add(socket);
	}
	const barrel = new T.Group(),
		bp = new Parts(mats);
	drum(bp, "alloy", 120, 2720);
	for (const y of [-1000, -500, 0, 500, 1000]) {
		drum(bp, "alloy", 245, 290, 0, y);
		drum(bp, "dark", 251, 30, 0, y + 110);
		drum(bp, "bronze", 257, 6, 0, y + 130);
	}
	bp.finish(barrel);
	barrel.rotation.z = Math.PI / 2;
	barrel.position.z = -170;
	fixed.add(barrel);

	buildDecks(fixed, fixedParts);
	for (const x of [-1520, 1500])
		for (const side of [-1, 1]) {
			const y = side * 640;
			fixedParts.bar("bronze", v(x, 0, -260), v(x, side * 1190, -260), 16);
			for (const dx of [-105, 105]) {
				fixedParts.box("dark", v(x + dx, y, -265), v(166, 700, 14));
				for (let k = 0; k < 30; k++)
					fixedParts.box(
						"bronze",
						v(x + dx, y - 340 + k * 23, -254),
						v(161, 3, 3),
					);
				for (const dd of [-82, 82])
					fixedParts.box("skin", v(x + dx + dd, y, -254), v(5, 706, 8));
			}
		}
	fixedParts.finish(fixed);

	for (const district of createGrowthPlan(seed).modules)
		fixed.add(tower(district, mats));

	const result = new T.Group();
	root.scale.setScalar(0.001);
	root.position.z = SPINE_OFFSET_M * 0.001;
	result.add(root);
	const spine = new T.Group();
	spine.name = "fixed-spine";
	result.add(spine);
	const panes = batchDistricts(fixed, spine, mats);
	fixed.removeFromParent();
	return {
		root: result,
		panes,
		animate: (time: number) => {
			for (const { rotor, rate } of rotors) rotor.rotation.z = time * rate;
		},
	};
}

function batchDistricts(fixed: T.Group, result: T.Group, mats: Materials) {
	fixed.updateWorldMatrix(true, true);
	const panes: T.Matrix4[] = [];
	const batches = new Map<T.Material, T.BufferGeometry[]>();
	const sources: T.Mesh[] = [];
	fixed.traverse((o) => {
		for (const local of o.userData.metropolisPanes ?? []) {
			const matrix = local.premultiply(o.matrixWorld);
			if (v().setFromMatrixPosition(matrix).length() > 0.25) panes.push(matrix);
		}
		if (!(o instanceof T.Mesh)) return;
		sources.push(o);
		const material = o.material as T.Material;
		if (o instanceof T.InstancedMesh) {
			const beams = batches.get(mats.alloy) ?? [];
			for (let i = 0; i < o.count; i++) {
				const matrix = new T.Matrix4();
				o.getMatrixAt(i, matrix);
				matrix.premultiply(o.matrixWorld);
				beams.push(box.clone().applyMatrix4(matrix));
			}
			batches.set(mats.alloy, beams);
			o.dispose();
			return;
		}
		const entries = batches.get(material) ?? [];
		entries.push(o.geometry.applyMatrix4(o.matrixWorld));
		batches.set(material, entries);
	});
	for (const source of sources) source.removeFromParent();
	for (const [material, entries] of batches) {
		const mesh = new T.Mesh(mergeGeometries(entries), material);
		mesh.receiveShadow = true;
		result.add(mesh);
		for (const g of entries) g.dispose();
	}
	return panes;
}

function buildDecks(fixed: T.Group, fixedParts: Parts) {
	const mats = fixedParts.mats;
	for (const side of [-1, 1])
		for (const x of [-620, 0, 620]) {
			const sideRadius = x * side > 0 ? 305 : 230;
			const yy = side * (x === 0 ? 360 : 610),
				rr = x === 0 ? 380 : sideRadius;
			const deck = new T.Group(),
				deckParts = new Parts(mats);
			drum(deckParts, "alloy", rr, 42, 0, yy);
			drum(deckParts, "dark", rr + 2, 14, 0, yy - 8);
			windows(deckParts, rr + 3, yy - 7, 180);
			for (let k = 0; k < 24; k++) {
				const a = (k / 24) * Math.PI * 2;
				deckParts.box(
					"skin",
					v(Math.cos(a) * (rr - 10), yy + 25, Math.sin(a) * (rr - 10)),
					v(14, 13, 18),
				);
			}
			if (x !== 0) lattice(deck, v(0, 0, 0), v(0, yy, 0), 70);
			corridor(deckParts, v(0, 0, 0), v(0, yy, 0));
			if (x !== 0) {
				for (const [dx, dz, height, radius] of [
					[-95, 25, 330, 72],
					[65, -80, 210, 92],
					[95, 100, 140, 58],
				]) {
					const center = yy + side * (height / 2 + 24);
					drum(deckParts, "alloy", radius, height, dx, center, dz);
					for (const fraction of [0.12, 0.85]) {
						const band = yy + side * (24 + height * fraction);
						drum(deckParts, "skin", radius + 2, 12, dx, band, dz);
						drum(deckParts, "bronze", radius + 3, 2, dx, band + side * 7, dz);
					}
					for (let h = 35; h < height; h += 35)
						windows(deckParts, radius + 2, yy + side * (h + 24), 48, dx, dz);
					drum(
						deckParts,
						"skin",
						radius + 18,
						18,
						dx,
						yy + side * (height + 24),
						dz,
					);
				}
			}
			deckParts.finish(deck);
			const depth = x === 0 ? -170 : -170 + (x < 0 ? 650 : -650);
			deck.position.set(x, 0, depth);
			if (x !== 0 && side === 1)
				lattice(fixed, v(x, 0, -170), v(x, 0, depth), 85);
			if (x !== 0 && side === 1)
				corridor(fixedParts, v(x, 0, -170), v(x, 0, depth));
			fixed.add(deck);
		}
}
