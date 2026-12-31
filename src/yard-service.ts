import {
	Group,
	LOD,
	Matrix4,
	MeshStandardMaterial,
	type Object3D,
} from "three";
import { BASTION_LOCK, BASTION_PAD } from "./bastion-fittings";
import { tetheredTechnician } from "./eva-fittings";
import { FITTING_PAINT, FittingKit } from "./fitting-kit";
import { FLANK_OFFSET_M, RAMPART_LOCK } from "./rampart-armour";
import { refitCycle } from "./refit-cycle";
import { refitBay } from "./refit-bay";
import { openRefit } from "./refit-opening";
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
	const { x, z: centre } = BASTION_PAD;
	lance.position.set(x, 56.7, centre);
	lance.addLevel(levels.full, 0);
	lance.addLevel(levels.reduced, 0.22, 0.08);
	lance.addLevel(levels.outline, 0.85, 0.08);
	crew.add(lance);
	const kit = new FittingKit();
	for (const [z, top] of [
		[centre - 18, 44.72],
		[centre + 9, 53.39],
	]) {
		kit.box(FITTING_PAINT.iron, [x, 44.2, z], [8, 0.6, 6]);
		kit.box(FITTING_PAINT.steel, [x, (top + 44.4) / 2, z], [4, top - 44.4, 3]);
		for (const s of [-1, 1]) {
			kit.box(FITTING_PAINT.brass, [x + 2.2 * s, top, z], [0.6, 1.5, 3]);
		}
	}
	const [cradles] = kit.meshes("plate");
	cradles.name = "lance-cradles";
	crew.add(cradles);
	return lance;
}

const SERVICE = {
	yard: {
		role: "dreadnought",
		lock: RAMPART_LOCK,
		offset: FLANK_OFFSET_M,
	},
	carrier: {
		role: "carrier",
		lock: BASTION_LOCK,
		offset: 0,
	},
} as const;
/** Display-only EVA fittings ride the parked capital's fixed frame, in metres. Each step answers whether a ship stands drawn on the deck. */
export function yardService(
	hull: Object3D,
	kind: keyof typeof SERVICE = "yard",
) {
	const { role, lock, offset } = SERVICE[kind];
	let cycle: ReturnType<typeof refitCycle> | undefined;
	let refit: ReturnType<typeof refitBay> | undefined;
	const crew = new Group();
	crew.name = kind + "-service";

	const technician = new Group();
	technician.name = kind + "-technician";
	const kit = new FittingKit();
	kit.within(new Matrix4().makeTranslation(-offset, 0, 0), () =>
		tetheredTechnician(kit, lock.y, lock.z),
	);
	technician.add(...kit.meshes("plate"));

	const carrier = kind === "carrier" ? carrierService(crew) : undefined;
	crew.add(technician);
	return (time: number, distanceKm: number, seed = 0) => {
		const frame = hull.getObjectByName(sevenShipFrameName(role));
		if (!frame) return;
		if (crew.parent !== frame) {
			if (kind === "yard") {
				openRefit(frame);
				refit ??= refitBay();
				cycle ??= refitCycle(refit);
				crew.add(refit.crew, cycle.gear);
				frame.add(refit.bay);
			}
			frame.add(crew);
		}
		crew.visible = distanceKm < SERVICE_RANGE_KM;
		cycle?.move(time, seed, crew.visible);
		return crew.visible && carrier?.(time) === true;
	};
}

function carrierService(crew: Group) {
	const inspection = new Group();
	inspection.name = "carrier-inspection";
	const mite = buildMite(droneMaterials());
	mite.drone.rotation.y = Math.PI / 2;
	inspection.add(mite.drone);
	crew.add(inspection);
	let lance: LOD | undefined;
	return (time: number) => {
		lance ??= parkedLance(crew);
		inspection.position.set(
			64 + 0.3 * Math.sin(time * 0.9),
			16.5 + Math.sin(time * 0.53),
			BASTION_LOCK.z + 14 * Math.sin(time * 0.21),
		);
		mite.head.rotation.z = 0.6 * Math.sin(time * 2);
		return true;
	};
}
