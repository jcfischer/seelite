import {
	Group,
	LOD,
	Matrix4,
	MeshStandardMaterial,
	type Object3D,
} from "three";
import { BASTION_LOCK } from "./bastion-fittings";
import { tetheredTechnician } from "./eva-fittings";
import { FITTING_PAINT, FittingKit } from "./fitting-kit";
import { FLANK_OFFSET_M, RAMPART_LOCK } from "./rampart-armour";
import { sevenShipFrameName } from "./seven-ships-hulls";
import { authoredHullBuilder } from "./ship-mesh";
import { buildMite, droneMaterials } from "./yard-drones";

const SERVICE_RANGE_KM = 3;

function parkedLance(crew: Group) {
	const build = authoredHullBuilder("interceptor");
	if (!build) return;
	const exhaust = new MeshStandardMaterial();
	const levels = build(new Group(), exhaust);
	exhaust.dispose();
	if (!levels) return;
	const lance = new LOD();
	lance.name = "parked-lance";
	lance.position.set(-17, 56.7, 83);
	lance.addLevel(levels.full, 0);
	lance.addLevel(levels.reduced, 0.22, 0.08);
	lance.addLevel(levels.outline, 0.85, 0.08);
	crew.add(lance);
	const kit = new FittingKit();
	for (const [z, top] of [
		[65, 44.72],
		[92, 53.39],
	]) {
		kit.box(FITTING_PAINT.iron, [-17, 44.2, z], [8, 0.6, 6]);
		kit.box(
			FITTING_PAINT.steel,
			[-17, (top + 44.4) / 2, z],
			[4, top - 44.4, 3],
		);
		for (const s of [-1, 1]) {
			kit.box(FITTING_PAINT.brass, [-17 + 2.2 * s, top, z], [0.6, 1.5, 3]);
		}
	}
	const [cradles] = kit.meshes("plate");
	cradles.name = "lance-cradles";
	crew.add(cradles);
	return lance;
}

/** Display-only EVA fittings ride the parked capital's fixed frame, in metres. */
export function yardService(hull: Object3D, kind: "yard" | "carrier" = "yard") {
	const carrier = kind === "carrier";
	const role = carrier ? "carrier" : "dreadnought";
	const lock = carrier ? BASTION_LOCK : RAMPART_LOCK;
	const offset = carrier ? 0 : FLANK_OFFSET_M;
	const miteOut = carrier ? 64 : 55.6;
	const crew = new Group();
	crew.name = kind + "-service";

	const technician = new Group();
	technician.name = kind + "-technician";
	const kit = new FittingKit();
	kit.within(new Matrix4().makeTranslation(-offset, 0, 0), () =>
		tetheredTechnician(kit, lock.y, lock.z),
	);
	technician.add(...kit.meshes("plate"));

	const inspection = new Group();
	inspection.name = kind + "-inspection";
	const { drone, head } = buildMite(droneMaterials());
	drone.rotation.y = Math.PI / 2;
	inspection.add(drone);
	crew.add(technician, inspection);
	let lance: LOD | undefined;
	return (time: number, distanceKm: number) => {
		const frame = hull.getObjectByName(sevenShipFrameName(role));
		if (!frame) return;
		if (crew.parent !== frame) frame.add(crew);
		crew.visible = distanceKm < SERVICE_RANGE_KM;
		if (!crew.visible) return;
		if (carrier && !lance) lance = parkedLance(crew);
		inspection.position.set(
			miteOut + 0.3 * Math.sin(time * 0.9),
			16.5 + Math.sin(time * 0.53),
			lock.z + 14 * Math.sin(time * 0.21),
		);
		head.rotation.z = 0.6 * Math.sin(time * 2);
	};
}
