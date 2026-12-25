import { Group } from "three";
import type { StationType } from "./station";
import { utilityShuttle } from "./utility-shuttle";
import type { Vec3 } from "./vec3";

interface Approach {
	type: StationType;
	seed: number;
	time: number;
	distanceKm: number;
	silhouetteKm: number;
	traffic: readonly { pos: Vec3; reachKm: number }[];
}

export const ACTIVITY_RANGE_KM = 16;

export class StationActivity {
	private readonly frame = new Group();
	private utility?: ReturnType<typeof utilityShuttle>;

	detach() {
		this.frame.removeFromParent();
	}

	update(station: Group, approach: Approach) {
		const { type, seed, time, distanceKm, silhouetteKm, traffic } = approach;
		if (
			type !== "outpost" ||
			!(distanceKm < ACTIVITY_RANGE_KM) ||
			!(silhouetteKm > 0) ||
			!Number.isFinite(time + seed)
		) {
			this.detach();
			return;
		}
		if (!this.utility) {
			this.utility = utilityShuttle();
			this.frame.add(this.utility.root);
		}
		if (this.frame.parent !== station) station.add(this.frame);
		this.frame.scale.setScalar(1 / station.scale.x);
		const { root, pulse } = this.utility;
		const phase =
			((time % 113) * 2 * Math.PI) / 113 + ((seed % 997) * 2 * Math.PI) / 997;
		const sin = Math.sin(phase);
		const cos = Math.cos(phase);
		const radius = silhouetteKm + 0.065;
		root.position.set(radius * cos, radius * sin, 0.21 + 0.18 * sin);
		root.rotation.set(
			0,
			-Math.atan2(0.18 * cos, radius),
			phase + Math.PI / 2,
			"ZYX",
		);
		root.visible = !traffic.some(
			({ pos, reachKm }) =>
				Math.hypot(
					root.position.x - pos.x,
					root.position.y - pos.y,
					root.position.z - pos.z,
				) <
				reachKm + 0.035,
		);
		pulse.color.setScalar(0.5 + 5 * Math.max(0, Math.cos(phase * 59)) ** 20);
	}
}
