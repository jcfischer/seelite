import {
	Vector3 as V,
	Quaternion,
	BoxGeometry,
	Group,
	Mesh,
	type MeshStandardMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { shared } from "./gpu-teardown";
const finishes = [
	"ceramic-steel-1",
	"structural-graphite",
	"ochre-safety-paint",
	"worn-alloy",
];
type Beam = { from: V; to: V; width: number; metal: number };
export function coriolisBraces() {
	const parts: Beam[] = [];
	const add = (from: V, to: V, width: number, metal: number) =>
		parts.push({ from, to, width, metal });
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
				function run(a: V, b: V, count: number) {
					const point = (i: number, h: number) =>
						a
							.clone()
							.lerp(b, i / count)
							.addScaledVector(n, h);
					for (const h of [0, 19]) add(point(0, h), point(count, h), 4, 0);
					for (let i = 0; i <= count; i++) {
						const q = point(i, 0);
						add(q, point(i, 19), 3, 1);
						if (i < count)
							add(
								point(i, 19 * (i % 2)),
								point(i + 1, 19 * (1 - (i % 2))),
								2.7,
								3,
							);
						if (i % 2 === 0) {
							add(point(i, -16), point(i, 0), 5, 1);
							add(point(i, 16), point(i, 22), 6, 2);
						}
					}
				}
				for (const s of [-1, 1]) {
					run(p(s * 143, -45, 0), p(s * 143, 126, 0), 6);
					add(p(s * 143, 126, 0), p(s * 106, 108, 10), 6, 1);
				}
				run(p(-143, 126, 0), p(143, 126, 0), 10);
				run(p(-125, -60, 10), p(125, -60, 10), 10);
				for (const h of [9, 12]) add(p(-125, -66, h), p(125, -66, h), 2, 3);
				for (const s of [-1, 1])
					add(p(s * 125, -99, 15), p(s * 83, -60, 12), 6, 0);
			}
	return parts;
}

function beam({ from, to, width }: Beam) {
	const axis = to.clone().sub(from);
	const length = axis.length();
	const g = new BoxGeometry(width, length, width);
	const { uv, normal } = g.attributes;
	for (let i = 0; i < uv.count; i++) {
		const height = normal.getY(i) ? width : length;
		uv.setXY(i, (uv.getX(i) * width) / 22, (uv.getY(i) * height) / 22);
	}
	const mid = from.clone().lerp(to, 0.5);
	g.applyQuaternion(
		new Quaternion().setFromUnitVectors(new V(0, 1, 0), axis.normalize()),
	);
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
