import { Document, NodeIO } from "@gltf-transform/core";
import { MeshoptSimplifier as simplify } from "meshoptimizer";
import { form } from "./forms.mjs";

const output = "src/models/asteroids.glb";
const io = new NodeIO();
const source = await io.read(output);
const tile = source.getRoot().listMaterials()[0].getBaseColorTexture();
const doc = new Document();
const scene = doc.createScene();
const buffer = doc.createBuffer();
const material = doc
	.createMaterial()
	.setBaseColorTexture(
		doc
			.createTexture("albedo")
			.setImage(tile.getImage())
			.setMimeType(tile.getMimeType()),
	);
const profiles = ["rubble", "twin", "blocks", "strata", "iron", "bronze"];
const layouts = [
	[0, 0],
	[1, 0],
	[0, 1],
	[1, 1],
	[0, 2],
	[1, 2],
	[2, 0],
	[3, 0],
	[2, 1],
	[3, 1],
	[2, 2],
	[4, 0],
	[5, 0],
	[4, 1],
	[5, 1],
	[4, 2],
];
const accessor = (data, type) =>
	doc.createAccessor().setType(type).setArray(data).setBuffer(buffer);
await simplify.ready;
for (const [i, [design, variant]] of layouts.entries()) {
	const name =
		"rock_" + String(i).padStart(2, "0") + "_" + profiles[design] + variant;
	const g = form(design, 70, variant);
	const { position, normal, color } = g.attributes;
	for (const [level, target] of [8200, 1890, 450].entries()) {
		const [indices] = simplify.simplify(
			g.index.array,
			position.array,
			3,
			target * 3,
			1,
			["PreserveFolds"],
		);
		const [map, count] = simplify.compactMesh(indices);
		const copy = (attr, scale) => {
			const data = new Float32Array(count * 3);
			for (let j = 0; j < map.length; j++)
				if (map[j] < count)
					for (let k = 0; k < 3; k++)
						data[map[j] * 3 + k] = attr.array[j * 3 + k] * scale;
			return accessor(data, "VEC3");
		};
		const uv = new Float32Array(count * 2);
		for (let j = 0; j < count; j++) uv[j * 2] = design >= 4 ? 1 : 0;
		const prim = doc
			.createPrimitive()
			.setMaterial(material)
			.setIndices(accessor(new Uint16Array(indices), "SCALAR"))
			.setAttribute("POSITION", copy(position, [1, 0.981, 0.926][level]))
			.setAttribute("NORMAL", copy(normal, 1))
			.setAttribute("COLOR_0", copy(color, 1))
			.setAttribute("TEXCOORD_0", accessor(uv, "VEC2"));
		scene.addChild(
			doc
				.createNode(name + "_L" + level)
				.setMesh(doc.createMesh(name + "_L" + level).addPrimitive(prim)),
		);
	}
	console.log(name);
}
await io.write(output, doc);
