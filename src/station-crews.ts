import {
	BoxGeometry,
	BufferGeometry,
	Color,
	DoubleSide,
	Float32BufferAttribute,
	Group,
	type Material,
	MathUtils,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HULL_SPECS } from "./hull";
import { markOcclusion } from "./occlusion-mesh";
import { setShipDetail, type ShipQuality } from "./ship-detail";
import {
	advanceAuthoredHabitat,
	buildShipMesh,
	rebuildAuthoredStandIn,
	updateShipVisuals,
} from "./ship-mesh";
import { WORK_LIGHT_GAIN } from "./shipyard-flight";
import type { ActivityKind } from "./station-activity";
import { plate as worn } from "./ship-surface";
import { buildDeck, FLOOD_AT_M, SWEEP_X_M } from "./yard-deck";
import {
	buildBuilder,
	buildMite,
	droneMaterials,
	floodPool,
} from "./yard-drones";
import { utilityShuttle } from "./utility-shuttle";
import { yardService } from "./yard-service";

const smooth = MathUtils.smoothstep;
type Triple = [number, number, number];
function block(parent: Group, material: Material, size: Triple, pos: Triple) {
	const mesh = new Mesh(new BoxGeometry(...size), material);
	mesh.position.set(...pos);
	parent.add(mesh);
	return mesh;
}
function batch(parent: Group, material: Material, parts: [Triple, Triple][]) {
	parent.add(
		new Mesh(
			mergeGeometries(
				parts.map(([size, pos]) => new BoxGeometry(...size).translate(...pos)),
			),
			material,
		),
	);
}
function paint(color: number) {
	return worn(
		new MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.64 }),
	);
}
function lamp(color: number) {
	return new MeshBasicMaterial({ color: new Color(color).multiplyScalar(5) });
}

export const CARGO_CYCLE = { period: 102, departS: 6, arriveS: 95 } as const;

function rack(parent: Group, hull: Group) {
	const cargo = new Group();
	cargo.name = "Container rack";
	parent.add(cargo);
	const marks: MeshBasicMaterial[] = [];
	const lock = lamp(0x34ff98);
	const rails: [Triple, Triple][] = [];
	for (const side of [-1, 1]) {
		rails.push([
			[56.16, 0.6, 0.7],
			[0, side * 5, 5],
		]);
		rails.push([
			[56.16, 0.6, 0.7],
			[0, side * 5, -5],
		]);
		block(cargo, lock, [1, 1, 1], [27, side * 5, 5.5]);
		const boxes: [Triple, Triple][] = [];
		for (let i = 0; i < 4; i++)
			boxes.push([
				[13.2, 4.6, 9.8],
				[20.6 - i * 13.75, side * 2.52, 0],
			]);
		batch(cargo, paint(side === 1 ? 0xa65530 : 0x58768c), boxes);
	}
	for (let i = 0; i < 5; i++) {
		const x = 27.6 - i * 13.8;
		rails.push([
			[0.7, 10.6, 10.6],
			[x, 0, 0],
		]);
		const mark = lamp(0xffa322);
		block(cargo, mark, [0.5, 10.7, 0.36], [x, 0, 5.39]);
		marks.push(mark);
	}
	batch(cargo, paint(0xb6b4a6), rails);
	return (time: number) => {
		const t = time % CARGO_CYCLE.period;
		const f =
			smooth(t, 0, 2.75) -
			smooth(t, CARGO_CYCLE.arriveS + 1, CARGO_CYCLE.period);
		const noseM = hull.userData.authored ? 28.26 : 28.7;
		cargo.position.x = noseM - 112.76 + 28.08 - 10 * (1 - f);
		lock.color
			.setHex(0x37ffc4)
			.multiplyScalar(
				6 *
					smooth(t, 2.7, 3.6) *
					(1 - smooth(t, CARGO_CYCLE.arriveS, CARGO_CYCLE.arriveS + 1)),
			);
		marks.forEach((m, i) =>
			m.color
				.setHex(0xffa322)
				.multiplyScalar(
					5 *
						smooth(t, 3.6 + i * 0.33, 3.95 + i * 0.33) *
						(1 - smooth(t, CARGO_CYCLE.arriveS, CARGO_CYCLE.arriveS + 1)),
				),
		);
	};
}

const WELD = { period: 10, startS: 2.42, endS: 7.9 } as const;
const SEAM_Y = 1.305;
const seamX = (done: number) => 4.3 * done - 2.15;

function buildWeldBay(parent: Group) {
	const primer = paint(0x9b9d96);
	const cyan = lamp(0x29eaff);
	const materials = droneMaterials();
	const shop = new Group();
	shop.name = "Plating";
	parent.add(shop);
	shop.rotation.x = -Math.PI / 2;
	shop.position.set(99.5, 49, 0);
	shop.add(buildDeck());
	const { drone: mite, head } = buildMite(materials);
	shop.add(mite);
	const fanGeometry = new BufferGeometry();
	fanGeometry.setAttribute(
		"position",
		new Float32BufferAttribute([0, 0, 0, -1.26, 0, -2.3, 1.26, 0, -2.3], 3),
	);
	const fan = new Mesh(
		fanGeometry,
		new MeshBasicMaterial({
			color: 0x1edfff,
			opacity: 0.42,
			transparent: true,
			depthWrite: false,
			side: DoubleSide,
		}),
	);
	mite.add(fan);
	const line = block(mite, cyan, [2.52, 0.055, 0.04], [0, 0, -2.3]);
	line.name = "Inspection line";
	const builder = buildBuilder(materials);
	shop.add(builder.drone, floodPool(FLOOD_AT_M, 4.6));
	const plate = block(shop, primer, [4.3, 2.61, 0.18], [0, 0, 0]);
	plate.name = "Hull plate";
	const heat = lamp(0xff7023);
	const bead = block(shop, heat, [1, 0.09, 0.07], [0, SEAM_Y, 0.2]);
	const arc = block(shop, lamp(0xbbeeff), [0.28, 0.28, 0.28], [0, 0, 0]);
	arc.name = "Weld arc";
	const spill = block(
		shop,
		new MeshBasicMaterial({
			color: 0x40bcff,
			transparent: true,
			opacity: 0.46,
			depthWrite: false,
		}),
		[1.2, 0.52, 0.01],
		[0, 0, 0.19],
	);
	const sparks = Array.from({ length: 9 }, () =>
		block(shop, lamp(0xff9b30), [0.045, 0.045, 0.15], [0, 0, 0]),
	);
	markOcclusion(shop);
	return (time: number, distance: number) => {
		shop.visible = distance < 3;
		if (!shop.visible) return;
		const t = time % WELD.period;
		mite.position.set(
			SWEEP_X_M + Math.sin(time * 0.74) * 4,
			Math.sin(time * 1.3) * 2,
			2.33,
		);
		head.rotation.z =
			line.rotation.z =
			fan.rotation.z =
				0.6 * Math.sin(time * 2);
		const lift = 1 - smooth(t, 0.25, 2.22) + smooth(t, 8.4, WELD.period);
		plate.position.z = 0.093 + 0.93 * lift;
		builder.clamps.forEach((clamp, i) =>
			clamp(i ? 1.75 : -1.75, 0, plate.position.z + 0.21),
		);
		const travel = smooth(t, WELD.startS, WELD.endS),
			x = seamX(travel);
		const contact = t >= WELD.startS && t < WELD.endS;
		const idleS = (t - WELD.endS + WELD.period) % WELD.period;
		const back = smooth(idleS, 0.7, 3.5);
		builder.torch(
			contact ? x : seamX(1 - back),
			SEAM_Y,
			0.3 +
				1.2 * (1 - smooth(t, 0.1, WELD.startS) + smooth(t, WELD.endS, 9.68)),
		);
		arc.visible = spill.visible = contact;
		arc.position.set(x, SEAM_Y, 0.21);
		spill.position.x = x;
		spill.position.y = SEAM_Y;
		arc.scale.setScalar(0.8 + 0.3 * Math.sin(time * 77));
		bead.scale.x = 4.3 * travel;
		bead.position.x = -2.15 + 2.15 * travel;
		heat.color
			.setHex(0xff7023)
			.multiplyScalar(4 * (1 - smooth(t, WELD.endS, WELD.period)));
		sparks.forEach((spark, i) => {
			const age = (time * 3 + i * 0.37) % 1;
			spark.visible = contact && age < 0.8;
			spark.position.set(
				x + age * Math.sin(i * 8),
				SEAM_Y + age * Math.cos(i * 8),
				0.23 + age * 1.1,
			);
		});
	};
}

export function activityModel(kind: ActivityKind) {
	if (kind === "utility" || kind === "orbital") {
		const { root, pulse } = utilityShuttle(kind === "orbital");
		return {
			root,
			authored: () => false,
			animate(time: number) {
				pulse.color.setScalar(
					0.5 + 5 * Math.max(0, Math.cos(time * 3.28)) ** 20,
				);
			},
		};
	}
	let id;
	if (kind === "yard") id = "dreadnought" as const;
	else if (kind === "tow") id = "tug" as const;
	else id = kind;
	const root = new Group();
	root.name = kind;
	const hull = buildShipMesh(id, HULL_SPECS[id].variant).root;
	hull.rotation.y = -Math.PI / 2;
	root.add(hull);
	const fittings = new Group();
	fittings.scale.setScalar(0.001);
	root.add(fittings);
	let effect: ((time: number, distance: number) => void) | undefined;
	if (kind === "yard") {
		const weld = buildWeldBay(fittings);
		const service = yardService(hull);
		effect = (time, distance) => {
			weld(time, distance);
			service(time, distance);
		};
		root.userData.workLightGain = WORK_LIGHT_GAIN;
	}
	if (kind === "carrier") effect = yardService(hull, "carrier");
	if (kind === "tow") effect = rack(fittings, hull);
	return {
		root,
		authored: () => hull.userData.authored === true,
		animate(time: number, distance: number, quality: ShipQuality) {
			rebuildAuthoredStandIn(hull);
			updateShipVisuals(hull, distance, quality);
			if (kind === "carrier" || kind === "yard") {
				if (distance > 8) setShipDetail(hull, "outline");
				else if (distance > 1) setShipDetail(hull, "reduced");
			}
			advanceAuthoredHabitat(hull, time);
			effect?.(time, distance);
		},
	};
}
