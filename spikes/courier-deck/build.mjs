import { NodeIO } from "@gltf-transform/core";
import {
	ALL_EXTENSIONS,
	EXTMeshoptCompression,
} from "@gltf-transform/extensions";
import { MeshoptEncoder } from "meshoptimizer";
await MeshoptEncoder.ready;
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const doc = await io.read("/tmp/courier-flight.glb");
const finishes = {
	petrol: [0.072, 0.126, 0.155],
	armoured: [0.063, 0.073, 0.079],
	charcoal: [0.026, 0.034, 0.042],
	abraded: [0.36, 0.314, 0.25],
	warning: [0.55, 0.205, 0.036],
	safety: [0.33, 0.037, 0.013],
	woven: [0.035, 0.049, 0.054],
	harness: [0.25, 0.105, 0.034],
	leather: [0.057, 0.045, 0.038],
};
for (const m of doc.getRoot().listMaterials()) {
	const c = finishes[m.getName().split(" ")[1]];
	if (c) m.setBaseColorFactor([...c, 1]);
}
doc
	.createExtension(EXTMeshoptCompression)
	.setRequired(true)
	.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write("src/models/courier-deck.glb", doc);
