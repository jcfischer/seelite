import {
	BoxGeometry,
	CylinderGeometry,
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
	Vector3,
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
import type { ActivityKind } from "./station-activity";
import { plate as worn } from "./ship-surface";
import { utilityShuttle } from "./utility-shuttle";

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

function service(parent: Group) {
	const steel = paint(0x405461),
		white = paint(0xd6d1b9),
		yellow = paint(0xd68629);
	const cyan = lamp(0x29eaff);
	const materials = { steel, white, yellow, cyan };
	buildGantry(parent, materials);
	return buildWeldBay(parent, materials);
}

type WorkshopMaterials = {
	steel: Material;
	white: Material;
	yellow: Material;
	cyan: Material;
};

function buildGantry(parent: Group, { steel, yellow }: WorkshopMaterials) {
	const beams: [Triple, Triple][] = [];
	const stripes: [Triple, Triple][] = [];
	for (const s of [-1, 1]) {
		for (const z of [-105, 105])
			beams.push([
				[470, 5, 5],
				[0, s * 108, z],
			]);
		for (let x = -222; x <= 222; x += 74) {
			beams.push(
				[
					[4, 216, 5],
					[x, 0, s * 105],
				],
				[
					[4, 6, 210],
					[x, s * 108, 0],
				],
			);
			stripes.push([
				[7, 8, 9],
				[x, s * 108, 105],
			]);
		}
	}
	batch(parent, steel, beams);
	batch(parent, yellow, stripes);
}

function buildDrone(
	shop: Group,
	{ steel, white, yellow, cyan }: WorkshopMaterials,
	name: string,
	span: number,
) {
	const g = new Group();
	g.name = name;
	shop.add(g);
	const unit = new Group();
	g.add(unit);
	unit.scale.setScalar(span);
	const dark = paint(0x182634);
	block(unit, steel, [0.56, 0.42, 0.22], [0, 0, 0]);
	block(unit, white, [0.59, 0.41, 0.11], [0, 0, 0.12]);
	block(
		unit,
		name === "Mite 03" ? paint(0x207575) : yellow,
		[0.17, 0.415, 0.115],
		[0, 0, 0.12],
	);
	block(unit, dark, [0.32, 0.09, 0.075], [0, -0.215, 0.045]);
	block(unit, cyan, [0.08, 0.026, 0.04], [0, -0.26, 0.045]);
	const pods: BufferGeometry[] = [],
		lights: BufferGeometry[] = [],
		sleeves: BufferGeometry[] = [];
	const braces: [Triple, Triple][] = [];
	for (const side of [-1, 1])
		for (const end of [-1, 1]) {
			const x = 0.39 * side,
				y = 0.22 * end;
			braces.push([
				[0.2, 0.09, 0.08],
				[side * 0.29, end * 0.17, 0],
			]);
			pods.push(
				new CylinderGeometry(0.1, 0.11, 0.24, 12)
					.rotateX(Math.PI / 2)
					.translate(x, y, 0),
			);
			sleeves.push(
				new CylinderGeometry(0.11, 0.11, 0.07, 12)
					.rotateX(Math.PI / 2)
					.translate(x, y, 0.061),
			);
			lights.push(
				new CylinderGeometry(0.052, 0.052, 0.012, 12)
					.rotateX(Math.PI / 2)
					.translate(x, y, 0.122),
			);
		}
	batch(unit, steel, braces);
	unit.add(
		new Mesh(mergeGeometries(pods), dark),
		new Mesh(mergeGeometries(sleeves), white),
		new Mesh(mergeGeometries(lights), cyan),
	);
	return g;
}

const WELD = { period: 10, startS: 2.42, endS: 7.9 } as const;
const SEAM_Y = 1.305;

function buildWeldBay(parent: Group, materials: WorkshopMaterials) {
	const { steel, white, yellow, cyan } = materials;
	const shop = new Group();
	shop.name = "Plating";
	parent.add(shop);
	shop.position.set(37, 0, 109);
	for (const side of [-1, 1])
		block(parent, steel, [40, 2, 2], [37 + side * 19, 0, 106]);
	block(shop, steel, [37, 12, 2], [0, 0, -1]);
	const mite = buildDrone(shop, materials, "Mite 03", 3.36);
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
	const builder = buildDrone(shop, materials, "Builder 12", 6.72);
	builder.position.set(0, 0, 3.3);
	const plate = block(shop, white, [4.3, 2.61, 0.18], [0, 0, 0]);
	const heat = lamp(0xff7023);
	const bead = block(shop, heat, [1, 0.09, 0.07], [0, SEAM_Y, 0.2]);
	const arc = block(shop, lamp(0xbbeeff), [0.28, 0.28, 0.28], [0, 0, 0]);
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
	const up = new Vector3(0, 0, 1);
	function arm(x: number, y: number) {
		const base = new Vector3(x, y, 3);
		const shaft = block(shop, steel, [0.17, 0.17, 1], [0, 0, 0]);
		const grip = block(shop, yellow, [0.35, 0.32, 0.24], [0, 0, 0]);
		return (tx: number, ty: number, tz: number) => {
			const tip = grip.position.set(tx, ty, tz);
			shaft.position.lerpVectors(base, tip, 0.5);
			shaft.scale.z = base.distanceTo(tip);
			shaft.quaternion.setFromUnitVectors(
				up,
				tip.clone().sub(base).normalize(),
			);
		};
	}
	const left = arm(-1.55, -0.5),
		right = arm(1.55, -0.5),
		torch = arm(0, 0.8);
	return (time: number, distance: number) => {
		shop.visible = distance < 3;
		if (!shop.visible) return;
		const t = time % WELD.period;
		mite.position.set(
			-9 + Math.sin(time * 0.74) * 4,
			Math.sin(time * 1.3) * 2,
			2.33,
		);
		line.rotation.z = fan.rotation.z = 0.6 * Math.sin(time * 2);
		const lift = 1 - smooth(t, 0.25, 2.22) + smooth(t, 8.4, WELD.period);
		plate.position.z = 0.093 + 0.93 * lift;
		left(-1.75, 0, plate.position.z + 0.21);
		right(1.75, 0, plate.position.z + 0.21);
		const travel = smooth(t, WELD.startS, WELD.endS),
			x = 4.3 * travel - 2.15;
		const contact = t >= WELD.startS && t < WELD.endS;
		torch(
			x,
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
	if (kind === "yard") effect = service(fittings);
	if (kind === "tow") effect = rack(fittings, hull);
	return {
		root,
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
