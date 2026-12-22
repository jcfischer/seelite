import {
	Group,
	Vector3,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	type PerspectiveCamera,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { COURIER_DECK_GLB_URL } from "../model-urls";
import { COCKPIT_MODEL_KM_PER_M } from "../cockpit-model";

export async function loadDeck() {
	const { scene } = await new GLTFLoader().loadAsync(COURIER_DECK_GLB_URL);
	scene.traverse((o) => {
		if (!(o instanceof Mesh)) return;
		o.geometry.computeVertexNormals();
		const m = o.material;
		if (m instanceof MeshStandardMaterial && m.map) {
			m.emissiveMap = m.map;
			m.emissive.setScalar(0.54);
			m.color.setScalar(0.34);
		}
	});
	return new Dashboard(scene);
}

export class Dashboard {
	private readonly metres = new Vector3().setScalar(COCKPIT_MODEL_KM_PER_M);
	private readonly projection = new Matrix4();
	private readonly registration = new DOMMatrix();
	private until = 0;
	constructor(readonly mesh: Group) {
		mesh.matrixAutoUpdate = false;
		mesh.visible = false;
	}
	moved() {
		this.until = performance.now() + 450;
	}
	draw(camera: PerspectiveCamera, deck: HTMLElement) {
		if (this.until) {
			this.registration.setMatrixValue(getComputedStyle(deck).transform);
			if (performance.now() >= this.until) this.until = 0;
		}
		const { a, b, c, d, e, f } = this.registration;
		const x = 2 / innerWidth,
			y = 2 / innerHeight;
		const px = camera.projectionMatrix.elements[0],
			py = camera.projectionMatrix.elements[5];
		this.projection.set(
			(a * 836 * x) / px,
			(-c * 470.5 * x) / px,
			(1 - x * (e + 836 * a + 470.5 * c)) / px,
			0,
			(-b * 836 * y) / py,
			(d * 470.5 * y) / py,
			(y * (f + 836 * b + 470.5 * d) - 1) / py,
			0,
			0,
			0,
			1,
			0,
			0,
			0,
			0,
			1,
		);
		this.mesh.matrix
			.makeRotationFromQuaternion(camera.quaternion)
			.multiply(this.projection)
			.scale(this.metres);
		this.mesh.matrixWorldNeedsUpdate = true;
	}
}
