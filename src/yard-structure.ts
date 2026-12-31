import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
	type YardMember,
	type YardStructureForm,
	yardMemberPose,
	yardStructureFinishes,
	yardStructureMembers,
} from "./yard-structure-members";

export const YARD_STRUCTURE_TILE_M = 22;

function memberGeometry(part: YardMember) {
	const pose = yardMemberPose(part);
	const size = [part.width, pose.length, part.width] as const;
	const g = new T.BoxGeometry(...size);
	const uv = g.getAttribute("uv"),
		normal = g.getAttribute("normal");
	for (let i = 0; i < uv.count; i++) {
		const width = normal.getX(i) ? size[2] : size[0];
		const height = normal.getY(i) ? size[2] : size[1];
		uv.setXY(
			i,
			(uv.getX(i) * width) / YARD_STRUCTURE_TILE_M,
			(uv.getY(i) * height) / YARD_STRUCTURE_TILE_M,
		);
	}
	g.applyQuaternion(new T.Quaternion(...pose.rotation));
	return g.translate(pose.centre.x, pose.centre.y, pose.centre.z);
}

/** Add the approved static structure before the builder shares and clones the template. */
export function addYardStructure(
	form: YardStructureForm,
	template: T.Object3D,
) {
	if (template.getObjectByName("yard-structure")) return;
	const palette = new Map<string, T.MeshStandardMaterial>();
	template.traverse((o) => {
		if (o instanceof T.Mesh)
			for (const m of [o.material].flat())
				if (m instanceof T.MeshStandardMaterial) palette.set(m.name, m);
	});
	const group = new T.Group();
	group.name = "yard-structure";
	const parts = yardStructureMembers(form);
	for (const finish of yardStructureFinishes) {
		const material = palette.get(finish)?.clone();
		if (!material) throw Error("Missing yard finish " + finish);
		material.lightMap = null;
		if (finish === "service-ochre") material.name = "yard-structure-ochre";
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
