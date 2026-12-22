import { canopyFinish, strutClamps } from "./finish";
import {
	BufferGeometry,
	Float32BufferAttribute,
	Group,
	Mesh,
	type Object3D,
} from "three";

function frameGeometry(source: BufferGeometry) {
	const position = source.getAttribute("position");
	const index = source.getIndex();
	if (!index) return;
	const parent = new Uint32Array(position.count);
	const welded = new Map<string, number>();
	for (let i = 0; i < position.count; i++) {
		const key = [position.getX(i), position.getY(i), position.getZ(i)].join();
		const existing = welded.get(key);
		parent[i] = existing ?? i;
		if (existing === undefined) welded.set(key, i);
	}
	function component(i: number) {
		while (i !== parent[i]) {
			parent[i] = parent[parent[i]];
			i = parent[i];
		}
		return i;
	}
	for (let i = 0; i < index.count; i += 3) {
		const a = component(index.getX(i));
		parent[component(index.getX(i + 1))] = a;
		parent[component(index.getX(i + 2))] = a;
	}
	const supports = new Set<number>();
	for (let i = 0; i < position.count; i++) {
		const side = Math.abs(position.getX(i));
		const aboveConsole =
			side > 1.5 &&
			position.getY(i) > -1.16 &&
			(side < 2.55 || position.getZ(i) > -1);
		const frontSill = position.getZ(i) < -4;
		const footLight =
			side > 2.3 && position.getY(i) > -1.36 && position.getZ(i) < -3.1;
		if (aboveConsole || frontSill || footLight) supports.add(component(i));
	}
	if (!supports.size) return;
	const vertices = new Map<number, number>();
	const indices: number[] = [];
	for (let i = 0; i < index.count; i++) {
		const v = index.getX(i);
		if (!supports.has(component(v))) continue;
		if (!vertices.has(v)) vertices.set(v, vertices.size);
		indices.push(vertices.get(v)!);
	}
	const geometry = new BufferGeometry();
	geometry.setIndex(indices);
	for (const [name, attribute] of Object.entries(source.attributes)) {
		const data = new Float32BufferAttribute(
			new Float32Array(vertices.size * attribute.itemSize),
			attribute.itemSize,
		);
		for (const [v, dest] of vertices)
			for (let j = 0; j < attribute.itemSize; j++)
				data.setComponent(dest, j, attribute.getComponent(v, j));
		geometry.setAttribute(name, data);
	}
	return geometry;
}
export function buildCanopy(model: Object3D) {
	const frame = new Group();
	const finish = canopyFinish();
	frame.name = "courier-canopy";
	model.traverse((o) => {
		if (!(o instanceof Mesh) || /^(screen|key|label)-/.test(o.name)) return;
		const geometry = frameGeometry(o.geometry);
		if (!geometry) return;
		const part = o.clone(false);
		part.geometry = geometry;
		part.material = finish(o.material);
		frame.add(part);
	});
	strutClamps(frame);
	return frame;
}
export function canopyMount(space: Group, instruments: Group) {
	const original = space.getObjectByName("authored-cockpit")!;
	let frame: Group | undefined;
	return (active: boolean) => {
		if (!frame) {
			if (!active) return;
			frame = buildCanopy(original);
			space.add(frame);
		}
		frame.visible = active;
		original.visible = !active;
		instruments.visible = !active;
	};
}
