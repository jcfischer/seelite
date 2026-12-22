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
	for (const [p, d, tex = p] of triangles.flat()) {
		pos.push((p.x / 836 - 1) * d, (1 - p.y / 470.5) * d, -d);
		uv.push(tex.x / 1672, tex.y / 941);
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
// Continue the console past the normal lens crop. Atlas coordinates stay
// inside the original metal, gasket and stitched trim, away from the screens.
function plate(points, tex, lift = 0) {
	const corners = points.map(([x, y], i) => {
		const p = v(x, y);
		const d =
			(y >= 941 ? 0.74 : depth(v(Math.max(0, Math.min(1672, x)), y))) - lift;
		return [p, d, v(...tex[i])];
	});
	body.push(
		[corners[0], corners[1], corners[2]],
		[corners[2], corners[3], corners[0]],
	);
}
const rect = (l, t, r, b) => [
	[l, t],
	[r, t],
	[r, b],
	[l, b],
];
const shadow = rect(740, 919, 960, 939);
const rail = rect(695, 888, 970, 912);
const stud = rect(597, 556, 623, 581);
const hide = rect(690, 501, 990, 540);
for (const left of [true, false]) {
	const side = (points, tex, lift) =>
		plate(
			points.map(([x, y]) => [left ? -x : 1672 + x, y]),
			tex,
			lift,
		);
	side(
		[
			[0, 565],
			[134, 594],
			[134, 975],
			[0, 941],
		],
		rect(784, 542, 958, 568),
	);
	side(
		[
			[0, 565],
			[128, 590],
			[128, 639],
			[0, 644],
		],
		rect(8, 579, 115, 647),
		0.012,
	);
	side(rect(0, 634, 22, 940), rect(595, 610, 616, 842), 0.024);
	side(rect(71, 645, 104, 961), rect(595, 613, 615, 845), 0.021);
	for (const y of [664, 914]) side(rect(1, y, 22, y + 21), stud, 0.037);
	side(
		[
			[110, 589],
			[500, 613],
			[500, 1390],
			[110, 1390],
		],
		shadow,
	);
	side(
		[
			[105, 589],
			[500, 611],
			[500, 662],
			[105, 639],
		],
		hide,
		0.018,
	);
	side(
		[
			[110, 639],
			[500, 662],
			[500, 679],
			[110, 656],
		],
		rail,
		0.014,
	);
	side(
		[
			[136, 646],
			[470, 665],
			[480, 969],
			[144, 928],
		],
		rect(784, 542, 958, 568),
		0.028,
	);
	for (const x of [146, 330]) {
		side(
			[
				[x, 647],
				[x + 21, 649],
				[x + 36, 1150],
				[x + 12, 1150],
			],
			rect(598, 624, 611, 817),
			0.04,
		);
		for (const y of [667, 905, 1012])
			side(rect(x + 1, y, x + 22, y + 21), stud, 0.055);
	}
	for (let j = 0; j < 6; j++) {
		const y = 690 + j * 36;
		side(
			[
				[190, y],
				[307, y + 7],
				[309, y + 25],
				[191, y + 18],
			],
			[
				[7, 772],
				[59, 755],
				[59, 770],
				[7, 787],
			],
			0.041,
		);
	}
}
plate(rect(-129, 941, 1801, 1400), shadow, -0.06);
plate(rect(-128, 941, 1800, 969), rect(206, 903, 1466, 929), 0.016);
for (const x of [-108, 378, 864, 1350]) {
	const end = Math.min(1778, x + 466);
	plate(rect(x, 984, end, 1290), rect(700, 546, 925, 562), 0.012);
	plate(rect(x, 982, end, 1000), rect(730, 890, 915, 900), 0.022);
	for (const sx of [x + 6, end - 32]) {
		plate(rect(sx, 988, sx + 26, 1285), rect(595, 611, 616, 835), 0.03);
		plate(rect(sx + 3, 1006, sx + 23, 1026), stud, 0.036);
	}
	for (let j = 0; j < 4; j++)
		plate(
			rect(x + 63, 1034 + j * 28, end - 63, 1043 + j * 28),
			rect(769, 551, 978, 566),
			0.035,
		);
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
