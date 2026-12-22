// Run from repo root. Source is the approved 1672 x 941 Courier A study.
// With no source argument, reuse the embedded atlas for reproducible rebuilds.
import { Document, NodeIO } from "@gltf-transform/core";
import { readFile } from "node:fs/promises";
import { ShapeUtils, Vector2 } from "three";
const io = new NodeIO();
const path = "src/models/courier-deck.glb";
const image = process.argv[2]
	? await readFile(process.argv[2])
	: (await io.read(path)).getRoot().listTextures()[0].getImage();
const doc = new Document(),
	scene = doc.createScene(),
	buffer = doc.createBuffer();
const atlas = doc
	.createTexture("Courier A")
	.setImage(image)
	.setMimeType("image/png");
const steel = doc
	.createMaterial("weathered-alloy")
	.setBaseColorTexture(atlas)
	.setMetallicFactor(0.18)
	.setRoughnessFactor(0.67)
	.setDoubleSided(true);
const glass = doc
	.createMaterial("rubber-seal")
	.setBaseColorFactor([0.006, 0.009, 0.008, 1])
	.setRoughnessFactor(0.92)
	.setDoubleSided(true);
const v = (x, y) => new Vector2(x, y);
const wells = [368, 836, 1304].map((cx, i) =>
	Array.from({ length: 32 }, (_, j) => {
		const a = (j * Math.PI) / 16;
		const x = 202 * Math.sign(Math.cos(a)) + 25 * Math.cos(a);
		const y = 111 * Math.sign(Math.sin(a)) + 25 * Math.sin(a);
		return v(
			cx + x + (1 - i) * y * 0.05,
			(i === 1 ? 726 : 737) + y - (1 - i) * x * 0.035,
		);
	}),
);
// Depth in pilot metres. Follow the curved brow and slope the panel toward the lap.
const depth = (p) =>
	1.08 - 0.18 * ((p.x - 836) / 836) ** 2 - 0.00041 * (p.y - 550);
function emit(name, triangles, material) {
	const pos = [],
		uv = [];
	for (const [p, d] of triangles.flat()) {
		pos.push((p.x / 836 - 1) * d, (1 - p.y / 470.5) * d, -d);
		uv.push(p.x / 1672, p.y / 941);
	}
	const attr = (type, array) =>
		doc
			.createAccessor()
			.setBuffer(buffer)
			.setType(type)
			.setArray(new Float32Array(array));
	const prim = doc
		.createPrimitive()
		.setAttribute("POSITION", attr("VEC3", pos))
		.setAttribute("TEXCOORD_0", attr("VEC2", uv))
		.setMaterial(material);
	scene.addChild(
		doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)),
	);
}
const top = [565, 547, 528, 516, 505, 499, 505, 516, 528, 547, 565];
const xs = [0, 117, 251, 435, 669, 836, 1003, 1237, 1421, 1555, 1672];
const lip = xs.map((x, i) => v(x, top[i] + 34));
const outline = [...lip, v(1672, 941), v(0, 941)];
const faces = ShapeUtils.triangulateShape(outline, wells);
const vertices = [...outline, ...wells.flat()];
const body = faces.map((face) =>
	face.map((n) => [vertices[n], depth(vertices[n])]),
);
function band(out, a, b, closed) {
	for (let i = 0; i < a.length - (closed ? 0 : 1); i++) {
		const j = (i + 1) % a.length;
		out.push([a[i], b[i], a[j]], [b[i], b[j], a[j]]);
	}
}
let row = lip.map((p) => [p, depth(p)]);
for (let i = 1; i <= 7; i++) {
	const t = i / 7;
	const next = lip.map((p) => [
		v(p.x, p.y - 34 * t),
		depth(p) - 0.028 * Math.sin(t * Math.PI),
	]);
	band(body, row, next, false);
	row = next;
}
emit("glare-shield", body, steel);
for (const [i, hole] of wells.entries()) {
	const front = hole.map((p) => [p, depth(p)]);
	const inner = hole.map((p) => [p, depth(p) + 0.018]);
	const tris = [];
	band(tris, front, inner, true);
	const center = v([368, 836, 1304][i], i === 1 ? 726 : 737);
	for (const [j, vertex] of inner.entries())
		tris.push([
			vertex,
			inner[(j + 1) % inner.length],
			[center, depth(center) + 0.018],
		]);
	emit(["port", "scope", "starboard"][i], tris, glass);
}
await io.write(path, doc);
