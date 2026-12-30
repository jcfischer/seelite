import {
	BoxGeometry,
	Color,
	Group,
	type Material,
	MathUtils,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HULL_SPECS } from "./hull";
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

import { utilityShuttle } from "./utility-shuttle";
import { buildDeck } from "./yard-deck";
import { markOcclusion } from "./occlusion-mesh";
import type { StagedHull } from "./staged-hulls";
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

export function activityModel(kind: ActivityKind) {
	if (kind === "utility" || kind === "orbital") {
		const { root, pulse } = utilityShuttle(kind === "orbital");
		return {
			root,
			solidHull: () => null,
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
	let effect:
		| ((time: number, distance: number, seed: number) => void)
		| undefined;
	let laden = false;
	if (kind === "yard") {
		const deck = buildDeck();
		deck.rotation.x = -Math.PI / 2;
		deck.position.set(99.5, 49, 0);
		markOcclusion(deck);
		fittings.add(deck);
		const service = yardService(hull);
		effect = (time, distance, seed) => {
			deck.visible = distance < 3;
			service(time, distance, seed);
		};
		root.userData.workLightGain = WORK_LIGHT_GAIN;
	}
	if (kind === "carrier") {
		const service = yardService(hull, "carrier");
		effect = (time, distance) => {
			laden = service(time, distance) === true;
		};
	}
	if (kind === "tow") effect = rack(fittings, hull);
	return {
		root,
		solidHull: (): StagedHull | null => {
			if (hull.userData.authored !== true) return null;
			if (kind === "carrier") return laden ? "carrierWithLance" : kind;
			return kind === "yard" ? kind : null;
		},
		animate(time: number, distance: number, quality: ShipQuality, seed = 0) {
			rebuildAuthoredStandIn(hull);
			updateShipVisuals(hull, distance, quality);
			if (kind === "carrier" || kind === "yard") {
				if (distance > 8) setShipDetail(hull, "outline");
				else if (distance > 1) setShipDetail(hull, "reduced");
			}
			advanceAuthoredHabitat(hull, time);
			effect?.(time, distance, seed);
		},
	};
}
