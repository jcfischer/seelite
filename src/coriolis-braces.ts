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

const steel = 0,
	graphite = 1,
	ochre = 2,
	alloy = 3;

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

				const seat = (base: V, w: number) =>
					add(
						base.clone().addScaledVector(n, -0.16),
						base.clone().addScaledVector(n, 0.34),
						w,
						alloy,
						u,
					);
				function run(
					start: V,
					end: V,
					count: number,
					anchors: (i: number) => [V, V],
					skipCorner = false,
				) {
					const point = (i: number, h: number) =>
						start
							.clone()
							.lerp(end, i / count)
							.addScaledVector(n, h);
					for (const h of [0, 19])
						add(point(0, h), point(count, h), 0.95, steel, n);
					for (let i = 0; i <= count; i++) {
						if (i < count)
							add(
								point(i, 19 * (i % 2)),
								point(i + 1, 19 * (1 - (i % 2))),
								0.35,
								alloy,
								n,
							);
						if (skipCorner && (i === 0 || i === count)) continue;
						add(point(i, 0), point(i, 19), 0.5, graphite, u);
						if (i % 2) continue;
						add(point(i, 19.42), point(i, 19.64), 1.4, ochre, u);
						const [foot, lateral] = anchors(i);
						seat(foot, 1.8);
						seat(lateral, 1.5);
						add(
							point(i, 0),
							foot.clone().addScaledVector(n, 0.18),
							0.75,
							graphite,
							u,
						);
						add(
							point(i, 19),
							lateral.clone().addScaledVector(n, 0.18),
							0.48,
							alloy,
							n,
						);
					}
				}
				for (const s of [-1, 1])
					run(p(s * 143, -39, 0), p(s * 143, 126, 0), 6, (i) => [
						p(s * 143, -39 + 27.5 * i, i === 0 ? -4 : -16),
						p(s * 134, -39 + 27.5 * i, -16),
					]);
				run(
					p(-143, 126, 0),
					p(143, 126, 0),
					10,
					(i) => [p(-143 + 28.6 * i, 126, -16), p(-143 + 28.6 * i, 135, -16)],
					true,
				);
				run(p(-118, -60, 10), p(118, -60, 10), 10, (i) => [
					p(-118 + 23.6 * i, -60, -16),
					p(-118 + 23.6 * i, -50, -16),
				]);

				function inspectionRail() {
					for (const h of [9.2, 10.8])
						add(p(-118, -61.4, h), p(118, -61.4, h), 0.16, alloy, n);
					for (let i = 0; i <= 20; i++) {
						const a = -118 + 11.8 * i;
						for (const h of [9.2, 10.8])
							add(p(a, -60, 10), p(a, -61.4, h), 0.22, graphite, u);
					}
					for (const s of [-1, 1]) {
						add(
							p(s * 118, -61.4, 8.8),
							p(s * 118, -61.4, 11.2),
							0.55,
							ochre,
							u,
						);
						const a = 31.8 + s * 1.55;
						for (const h of [9.2, 10.8])
							add(p(a, -61.4, h), p(a, -62.55, h), 0.54, graphite, u);
						add(p(a, -62.45, 8.8), p(a, -62.45, 11.2), 0.78, ochre, u);
					}
					add(p(29.6, -63.6, 10), p(34, -63.6, 10), 1.85, steel, n);
					add(p(31.8, -64.45, 10), p(31.8, -75, 10), 0.65, graphite, u);
					add(p(31.8, -75, 10), p(31.8, -79.4, 8.25), 0.78, steel, u);
					add(p(31.8, -79.4, 8.6), p(31.8, -79.4, 7.25), 1.15, ochre, u);
				}
				inspectionRail();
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
