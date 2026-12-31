import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
	type RefineryMember,
	type RefineryStructureForm,
	refineryMemberPose,
	refineryStructureFinishes,
	refineryStructureMembers,
} from "./refinery-structure-members";

export const REFINERY_STRUCTURE_TILE_M = 22;

function memberGeometry(part: RefineryMember) {
	const pose = refineryMemberPose(part);
	const size = [part.width, pose.length, part.width] as const;
	const g = part.pipe
		? new T.CylinderGeometry(part.width / 2, part.width / 2, pose.length, 12)
		: new T.BoxGeometry(...size);
	const uv = g.getAttribute("uv"),
		normal = g.getAttribute("normal");
	for (let i = 0; i < uv.count; i++) {
		let width = normal.getX(i) ? size[2] : size[0];
		if (part.pipe && Math.abs(normal.getY(i)) < 0.5)
			width = part.width * Math.PI;
		const height = normal.getY(i) ? size[2] : size[1];
		uv.setXY(
			i,
			(uv.getX(i) * width) / REFINERY_STRUCTURE_TILE_M,
			(uv.getY(i) * height) / REFINERY_STRUCTURE_TILE_M,
		);
	}
	g.applyQuaternion(new T.Quaternion(...pose.rotation));
	return g.translate(pose.centre.x, pose.centre.y, pose.centre.z);
}

/** Add the approved static structure before the builder shares and clones the template. */
export function addRefineryStructure(
	form: RefineryStructureForm,
	template: T.Object3D,
) {
	if (template.getObjectByName("refinery-structure")) return;
	const palette = new Map<string, T.MeshStandardMaterial>();
	template.traverse((o) => {
		if (o instanceof T.Mesh)
			for (const m of [o.material].flat())
				if (m instanceof T.MeshStandardMaterial) palette.set(m.name, m);
	});
	const group = new T.Group();
	group.name = "refinery-structure";
	const parts = refineryStructureMembers(form);
	for (const finish of refineryStructureFinishes) {
		const material = palette.get(finish)?.clone();
		if (!material) throw Error("Missing refinery finish " + finish);
		material.lightMap = null;
		if (finish === "service-ochre") material.name = "refinery-structure-ochre";
		if (material.map) {
			material.map = material.map.clone();
			material.map.wrapS = material.map.wrapT = T.RepeatWrapping;
			material.map.needsUpdate = true;
		}
		const blocks = parts.filter((p) => p.finish === finish).map(memberGeometry);
		const geometry = mergeGeometries(blocks);
		for (const block of blocks) block.dispose();
		const mesh = new T.Mesh(geometry, material);
		mesh.name = finish;
		group.add(mesh);
	}
	template.add(group);
}
