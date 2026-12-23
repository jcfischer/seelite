import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { type Part, finishes, gantryMembers } from "./gantry-members";
const METRES_PER_TILE = 14.5;
function member({ size, angle, at }: Part) {
	const g = new T.BoxGeometry(...size);
	const uv = g.getAttribute("uv"),
		normal = g.getAttribute("normal");
	for (let i = 0; i < uv.count; i++) {
		const width = normal.getX(i) ? size[2] : size[0];
		const height = normal.getY(i) ? size[2] : size[1];
		uv.setXY(
			i,
			(uv.getX(i) * width) / METRES_PER_TILE,
			(uv.getY(i) * height) / METRES_PER_TILE,
		);
	}
	return g.rotateX(angle).translate(...at);
}

export function addGantryTruss(template: T.Object3D) {
	if (template.getObjectByName("gantry-truss")) return;
	const materials = new Map<string, T.MeshStandardMaterial>();
	template.traverse((o) => {
		if (o instanceof T.Mesh)
			for (const m of [o.material].flat())
				if (m instanceof T.MeshStandardMaterial) materials.set(m.name, m);
	});
	const parts = gantryMembers();
	const group = new T.Group();
	group.name = "gantry-truss";
	for (const name of finishes) {
		const material = materials.get(name)?.clone();
		if (!material) throw Error("Missing Gantry finish " + name);
		material.lightMap = null;
		if (name === "service-ochre") material.name = "gantry-rail-ochre";
		const geometry = mergeGeometries(
			parts.filter((p) => p.finish === name).map(member),
		);
		group.add(new T.Mesh(geometry, material));
	}
	template.add(group);
}
