import {
	BoxGeometry,
	Group,
	Matrix4,
	Mesh,
	type MeshStandardMaterial,
	Vector3 as V,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { shared } from "./gpu-teardown";

const finishes = [
	"ceramic-steel-1",
	"structural-graphite",
	"ochre-safety-paint",
	"worn-alloy",
];
type Beam = { normal: V; from: V; to: V; width: number; metal: number };
function coriolisBraces() {
	const parts: Beam[] = [];
	const add = (from: V, to: V, width: number, metal: number, normal: V) =>
		parts.push({ from, to, width, metal, normal });
	for (const x of [-1, 1])
		for (const y of [-1, 1])
			for (const z of [-1, 1]) {
				const n = new V(x, y, z).normalize(),
					u = new V(-x, 0, z).normalize(),
					v = new V(-x, 2 * y, -z).normalize();
				const p = (a: number, b: number, h: number) =>
					new V(269 * x, 269 * y, 269 * z)
						.addScaledVector(u, a)
						.addScaledVector(v, b)
						.addScaledVector(n, h);
				function run(a: V, b: V, count: number, sharedEnds = false, base = 0) {
					const point = (i: number, h: number) =>
						a
							.clone()
							.lerp(b, i / count)
							.addScaledVector(n, h);
					for (const h of [0, 19])
						add(point(0, h), point(count, h), 0.95, 0, n);
					for (let i = 0; i <= count; i++) {
						const q = point(i, 0);

						if (i < count)
							add(
								point(i, 19 * (i % 2)),
								point(i + 1, 19 * (1 - (i % 2))),
								0.35,
								3,
								n,
							);
						if (sharedEnds && (i === 0 || i === count)) continue;
						add(q, point(i, 19), 0.5, 1, u);
						if (i % 2 === 0) {
							add(point(i, -17.1 - base), q, 0.75, 1, u);
							add(point(i, 19.42), point(i, 19.64), 1.4, 2, u);
						}
					}
				}
				for (const s of [-1, 1]) {
					run(p(s * 143, -45, 0), p(s * 143, 126, 0), 6);
					add(p(s * 143, 126, 0), p(s * 106, 108, 10), 0.8, 1, n);
				}
				run(p(-143, 126, 0), p(143, 126, 0), 10, true);
				run(p(-125, -60, 10), p(125, -60, 10), 10, false, 10);
				add(p(-125, -66, 9), p(125, -66, 9), 0.16, 3, n);
				for (let a = -125; a <= 125; a += 25) {
					add(p(a, -60, 10), p(a, -66, 10), 0.24, 1, n);
					add(p(a, -66, 9), p(a, -66, 12), 0.16, 3, u);
				}
				add(p(-125, -66, 12), p(125, -66, 12), 0.16, 3, n);
				for (const s of [-1, 1])
					add(p(s * 125, -99, 15), p(s * 83, -60, 10), 0.85, 0, n);
			}
	return parts;
}

function beam({ from, to, width, normal: reference }: Beam) {
	const axis = to.clone().sub(from);
	const length = axis.length();
	const g = new BoxGeometry(width, length, width);
	const { uv, normal } = g.attributes;
	for (let i = 0; i < uv.count; i++) {
		const height = normal.getY(i) ? width : length;
		uv.setXY(i, (uv.getX(i) * width) / 22, (uv.getY(i) * height) / 22);
	}
	const mid = from.clone().lerp(to, 0.5);
	axis.normalize();
	const side = reference.clone().cross(axis).normalize();
	g.applyMatrix4(new Matrix4().makeBasis(side, axis, side.clone().cross(axis)));
	return g.translate(mid.x, mid.y, mid.z);
}

export function buildCoriolisBraces(
	palette: ReadonlyMap<string, MeshStandardMaterial>,
) {
	if (!finishes.every((name) => palette.has(name))) return;
	const members = coriolisBraces();
	const group = new Group();
	group.name = "coriolis-braces";
	group.userData.minDetail = "full";
	for (const [index, name] of finishes.entries()) {
		const geometry = mergeGeometries(
			members.filter((m) => m.metal === index).map(beam),
		);
		const batch = new Mesh(shared(geometry), palette.get(name)!);
		batch.name = name + "-braces";
		batch.castShadow = true;
		batch.receiveShadow = true;
		group.add(batch);
	}
	return group;
}
