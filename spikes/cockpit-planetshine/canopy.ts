import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { diskLight, sunlight } from "../planetshine/light";

interface Pose {
	roll: number;
	phase: number;
	distance: number;
	bearing: number;
}

export function sampleCanopy({ roll, phase, distance, bearing }: Pose) {
	const orientation = new Quaternion().setFromEuler(
		new Euler(
			0,
			Math.PI - MathUtils.degToRad(bearing),
			MathUtils.degToRad(roll),
			"ZYX",
		),
	);
	orientation.multiply(
		new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI),
	);
	const planet = new Vector3(0, 0, 1).applyQuaternion(orientation);
	const star = sunlight(phase);
	const sun = new Vector3(star.x, star.y, star.z).applyQuaternion(orientation);
	const dir = new Vector3();
	const rays = diskLight(distance, phase, (x, y, z) => {
		dir.set(x, y, z).applyQuaternion(orientation);
		const sill = MathUtils.smoothstep(dir.y, -0.1, 0.06);
		const back = MathUtils.smoothstep(-dir.z, -0.12, 0.24);
		return sill * back;
	}).map((v) => new Vector3(v.x, v.y, v.z).applyQuaternion(orientation));
	const energy = rays.reduce((sum, v) => sum + planet.dot(v), 0);
	return { planet, sun, rays, energy, orientation };
}
