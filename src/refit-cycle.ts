import {
	AdditiveBlending,
	BoxGeometry,
	BufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Group,
	MathUtils,
	Mesh,
	MeshBasicMaterial,
	SphereGeometry,
	Vector3,
} from "three";
import { markOcclusion } from "./occlusion-mesh";
import { REFIT, type refitBay } from "./refit-bay";
import { REFIT_SECONDS as T, refitCrane, seamArm } from "./refit-tools";
import {
	arcSpill,
	buildBuilder,
	buildMite,
	droneMaterials,
} from "./yard-drones";

const smooth = MathUtils.smoothstep;
function inspection(materials: ReturnType<typeof droneMaterials>) {
	const { drone, head } = buildMite(materials);
	drone.rotation.y = Math.PI / 2;
	const fan = new Mesh(
		new BufferGeometry().setAttribute(
			"position",
			new Float32BufferAttribute([0, 0, 0, -2.6, 0, -1, 2.6, 0, -1], 3),
		),
		new MeshBasicMaterial({
			color: 0x1edfff,
			transparent: true,
			opacity: 0.32,
			depthWrite: false,
			side: DoubleSide,
			blending: AdditiveBlending,
		}),
	);
	fan.name = "Inspection fan";
	const line = new Mesh(
		new BoxGeometry(5.2, 0.077, 0.005),
		new MeshBasicMaterial({ color: 0x2bdfff }),
	);
	line.material.color.multiplyScalar(4);
	line.name = "Inspection line";
	line.position.z = -1;
	fan.add(line);

	const root = new Group();
	root.name = "yard-inspection";
	root.add(drone);
	return {
		root,
		fan,
		move(t: number, time: number) {
			const sweep = smooth(t, 0, T.scanEnd),
				clear = smooth(t, T.clearScan, T.scanClear);
			root.position.set(
				58 + 3 * clear,
				15 + 10 * sweep + 5 * clear,
				70 - 16 * sweep - 13 * clear,
			);
			head.rotation.z = 0.44 * Math.sin(time * 2);
			fan.position.copy(root.position);
			fan.quaternion.copy(drone.quaternion).multiply(head.quaternion);
			fan.visible = t < T.scanEnd;
			fan.scale.z = root.position.x - 46.42;
		},
	};
}
function welding() {
	const arm = seamArm();
	const arc = new Mesh(
		new SphereGeometry(0.13, 10, 6),
		new MeshBasicMaterial({ color: 0xc8f6ff }),
	);
	arc.name = "Weld arc";
	arm.tip.add(arc);
	arc.add(arcSpill());
	const spark = new Mesh(
		new BoxGeometry(0.13, 0.022, 0.022),
		new MeshBasicMaterial({ color: 0xffb053 }),
	);
	spark.material.color.multiplyScalar(4);
	const sparks = Array.from({ length: 9 }, () => spark.clone());
	arc.add(...sparks);
	const [start] = REFIT.seam;
	const bead = new Mesh(
		new BoxGeometry(0.078, 1, 0.084),
		new MeshBasicMaterial({ color: 0xff7023 }),
	);
	bead.name = "Cooling seam";
	arm.arm.add(bead);
	return {
		root: arm.arm,
		move(t: number) {
			arm.move(t);
			arc.visible = t >= T.weldStart && t < T.weldEnd;
			const power = 0.92 + 0.14 * Math.sin(t * 37) + 0.1 * Math.sin(t * 65);
			arc.scale.setScalar(power);
			arc.material.color.setHex(0xc8f6ff).multiplyScalar(6 * power);
			if (arc.visible)
				sparks.forEach((s, i) => {
					const age = ((t - T.weldStart) * 3 + i * 0.37) % 1;
					s.visible = age < 0.8 && age <= (t - T.weldStart) * 3;
					s.position.set(
						0.18 + age * (1.4 + i * 0.26),
						age * Math.sin(i * 8),
						age * Math.cos(i * 8),
					);
					s.rotation.set(0, -0.45 * Math.cos(i * 8), 0.45 * Math.sin(i * 8));
				});
			bead.visible = t > T.weldStart && t < T.cold;
			if (bead.visible) {
				const length =
					(REFIT.seam[1][1] - start[1]) * smooth(t, T.weldStart, T.weldEnd);
				bead.scale.y = length;
				bead.position.set(start[0], start[1] + length / 2, start[2]);
				bead.material.color
					.setHex(0xff7023)
					.multiplyScalar(3 * (1 - smooth(t, T.weldEnd, T.cold)));
			}
		},
	};
}

export function refitCycle({ bay, crew }: ReturnType<typeof refitBay>) {
	const panel = bay.getObjectByName("refit-panel")!;
	panel.visible = true;
	const materials = droneMaterials();
	const scan = inspection(materials);
	const crane = refitCrane();
	const builder = buildBuilder(materials);
	const tug = new Group();
	tug.name = "Panel tug";
	tug.rotation.y = Math.PI / 2;
	tug.position.x = 2.775;
	tug.add(builder.drone);
	crane.carriage.add(tug);
	builder.clamps.forEach((reach, i) => reach(i ? 1.75 : -1.75, 0, 0.33));
	builder.torch(0, 1.86, 1.06);
	const weld = welding();
	const workers = [-1, 1].map((s) => ({
		body: crew.getObjectByName("worker-" + s)!,
		axis: new Vector3(0.04, s * 0.52, s * 1.3).normalize(),
	}));
	const gear = new Group();
	gear.name = "Refit machinery";
	gear.add(scan.root, scan.fan, crane.crane, weld.root);
	markOcclusion(gear);

	let epoch: number | undefined;
	let yard: number | undefined;
	return {
		gear,
		move(time: number, identity: number, near: boolean) {
			if (identity !== yard || (epoch !== undefined && time < epoch))
				epoch = undefined;
			yard = identity;
			if (epoch === undefined && near) {
				epoch = time - MathUtils.euclideanModulo(time, 6);
			}
			const t = epoch === undefined ? 0 : Math.min(T.complete, time - epoch);
			panel.position.set(
				REFIT.approach[0] -
					(REFIT.approach[0] - REFIT.seat[0]) * smooth(t, T.hoisted, T.seated),
				REFIT.seat[1],
				REFIT.seat[2] + 29 * (1 - smooth(t, T.beginDelivery, T.aligned)),
			);
			if (!near) return;
			crane.move(t, panel.position);
			weld.move(t);
			scan.move(t, time);
			workers.forEach(({ body, axis }, i) =>
				body.quaternion.setFromAxisAngle(
					axis,
					0.066 * Math.sin(time * (i ? 1.38 : 1.94) + i),
				),
			);
		},
	};
}
