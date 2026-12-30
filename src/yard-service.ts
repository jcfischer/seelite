import { Group, Matrix4, type Object3D } from "three";
import { tetheredTechnician } from "./eva-fittings";
import { FittingKit } from "./fitting-kit";
import { FLANK_OFFSET_M, RAMPART_LOCK } from "./rampart-armour";
import { refitBay } from "./refit-bay";
import { openRefit } from "./refit-opening";
import { sevenShipFrameName } from "./seven-ships-hulls";
import { buildMite, droneMaterials } from "./yard-drones";

const SERVICE_RANGE_KM = 3;
const MITE_OUT_M = 55.6;

/**
 * The people and craft at the citadel lock of the Rampart under service: a
 * tethered technician and a passing Mite. They exist only on the berthed ship,
 * in the study metres of its hull frame, and are never a contact or a target.
 */
export function yardService(hull: Object3D) {
	let refit: ReturnType<typeof refitBay> | undefined;
	const crew = new Group();
	crew.name = "yard-service";

	const technician = new Group();
	technician.name = "yard-technician";
	const kit = new FittingKit();
	kit.within(new Matrix4().makeTranslation(-FLANK_OFFSET_M, 0, 0), () =>
		tetheredTechnician(kit, RAMPART_LOCK.y, RAMPART_LOCK.z),
	);
	technician.add(...kit.meshes("plate"));

	const inspection = new Group();
	inspection.name = "yard-inspection";
	const { drone, head } = buildMite(droneMaterials());
	drone.rotation.y = Math.PI / 2;
	inspection.add(drone);
	crew.add(technician, inspection);

	return (time: number, distanceKm: number) => {
		const frame = hull.getObjectByName(sevenShipFrameName("dreadnought"));
		if (!frame) return;
		if (crew.parent !== frame) {
			openRefit(frame);
			refit ??= refitBay();
			crew.add(refit.crew);
			frame.add(refit.bay, crew);
		}
		crew.visible = distanceKm < SERVICE_RANGE_KM;
		if (!crew.visible) return;
		inspection.position.set(
			MITE_OUT_M + 0.3 * Math.sin(time * 0.9),
			16.5 + Math.sin(time * 0.53),
			RAMPART_LOCK.z + 14 * Math.sin(time * 0.21),
		);
		head.rotation.z = 0.6 * Math.sin(time * 2);
	};
}
