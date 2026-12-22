import {
	Group,
	Mesh,
	MeshStandardMaterial,
	PerspectiveCamera,
	Vector3,
	Matrix4,
	type Quaternion,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { COURIER_DECK_GLB_URL } from "../model-urls";
import { screenMatrix, type deckPose } from "./motion";
import { COCKPIT_MODEL_KM_PER_M } from "../cockpit-model";
const scale = COCKPIT_MODEL_KM_PER_M * 0.4;
export async function loadDeck() {
	const { scene } = await new GLTFLoader()
		.setMeshoptDecoder(MeshoptDecoder)
		.loadAsync(COURIER_DECK_GLB_URL);
	scene.traverse((o) => {
		if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial))
			return;
		const m = o.material;
		if (m.emissive.getHex() === 0) {
			m.emissive.copy(m.color).multiplyScalar(0.38);
			m.onBeforeCompile = (s) => {
				s.vertexShader =
					"varying vec3 localPosition;\n" +
					s.vertexShader.replace(
						"#include <begin_vertex>",
						"#include <begin_vertex>\nlocalPosition=position;",
					);
				s.fragmentShader =
					"varying vec3 localPosition;\n" +
					s.fragmentShader.replace(
						"#include <color_fragment>",
						`#include <color_fragment>
 vec3 grain=fract(floor(localPosition*620.)*.1031);
 grain+=dot(grain,grain.yzx+33.33);
 diffuseColor.rgb*=.75+.5*fract((grain.x+grain.y)*grain.z);`,
					);
			};
		}
	});
	return new Dashboard(scene);
}
type Pose = ReturnType<typeof deckPose>;
export class Dashboard {
	private readonly camera = new PerspectiveCamera();
	private readonly projection = new Matrix4();
	private readonly stick;
	private readonly parts;
	private last?: Pose;
	private width = 0;
	private height = 0;
	private planes = new Map<string, Matrix4>();
	constructor(readonly mesh: Group) {
		mesh.scale.setScalar(scale);
		mesh.visible = false;
		this.stick = mesh.getObjectByName("stick")!;
		this.parts = ["lever", "pedalL", "pedalR"].map((name) => {
			const part = mesh.getObjectByName(name)!;
			return { part, z: part.position.z };
		});
	}
	drive(throttle: number, pitch: number, yaw: number, roll: number) {
		this.stick.rotation.set(
			Math.max(-1, Math.min(1, pitch)) * 0.31,
			0,
			-Math.max(-1, Math.min(1, roll)) * 0.3,
		);
		const [lever, left, right] = this.parts;
		yaw = Math.max(-1, Math.min(1, yaw));
		lever.part.position.z = lever.z - throttle * 0.125;
		left.part.position.z = left.z + yaw * 0.046;
		right.part.position.z = right.z - yaw * 0.046;
	}
	draw(camera: PerspectiveCamera, orientation: Quaternion, pose: Pose) {
		this.mesh.quaternion.copy(orientation);
		camera.quaternion.copy(orientation).multiply(pose.rotation);
		camera.position
			.copy(pose.eye)
			.multiplyScalar(scale)
			.applyQuaternion(orientation);
		const zoom =
			Math.tan((camera.fov * Math.PI) / 360) /
			Math.tan((pose.fov * Math.PI) / 360);
		if (camera.zoom !== zoom) {
			camera.zoom = zoom;
			camera.updateProjectionMatrix();
		}
		if (
			this.last === pose &&
			this.width === innerWidth &&
			this.height === innerHeight
		)
			return false;
		this.last = pose;
		this.width = innerWidth;
		this.height = innerHeight;
		this.camera.position.copy(pose.eye);
		this.camera.quaternion.copy(pose.rotation);
		this.camera.updateMatrixWorld();
		this.projection.multiplyMatrices(
			camera.projectionMatrix,
			this.camera.matrixWorldInverse,
		);
		this.planes.clear();
		return true;
	}
	place(el: Element, id: string, width: number, height: number) {
		let m = this.planes.get(id);
		if (!m) {
			m = screenMatrix(
				this.mesh.getObjectByName(id)!.userData.plane,
				this.projection,
				this.width,
				this.height,
			);
			this.planes.set(id, m);
		}
		const css = m.clone().scale(new Vector3(1 / width, 1 / height, 1));
		css.elements[2] = css.elements[6] = css.elements[14] = 0;
		css.elements[10] = 1;
		const value = "matrix3d(" + css.elements.join(",") + ")";
		if (el === document.body)
			document.body.style.setProperty("--deck-page", value);
		else (el as HTMLElement).style.transform = value;
	}
}
