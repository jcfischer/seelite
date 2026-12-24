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
import { EMISSIVE_CEILING } from "../light-rig";
const scale = COCKPIT_MODEL_KM_PER_M * 0.4;
/**
 * Fit the export to the cabin's lighting contract, as `adoptCockpitTemplate`
 * does for the cockpit models: every mesh casts and receives shadow, which is
 * also what lets the ambient occlusion see it, and the lamps are brought inside
 * the emissive ceiling with their relative strengths kept. A material the export
 * left dark is not a lamp and keeps its intensity.
 */
export function adoptDeck(scene: Group) {
	const lamps = new Set<MeshStandardMaterial>();
	scene.traverse((o) => {
		if (o instanceof Mesh) {
			o.castShadow = true;
			o.receiveShadow = true;
		}
		if (
			o instanceof Mesh &&
			o.material instanceof MeshStandardMaterial &&
			o.material.emissive.getHex() !== 0
		)
			lamps.add(o.material);
	});
	const divisor = Math.max(
		1,
		...[...lamps].map((m) => m.emissiveIntensity / EMISSIVE_CEILING),
	);
	for (const m of lamps) m.emissiveIntensity /= divisor;
}
export async function loadDeck() {
	const { scene } = await new GLTFLoader()
		.setMeshoptDecoder(MeshoptDecoder)
		.loadAsync(COURIER_DECK_GLB_URL);
	adoptDeck(scene);
	scene.traverse((o) => {
		if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial))
			return;
		const m = o.material;
		if (m.emissive.getHex() === 0) {
			m.userData.deckFinish = true;
			m.emissive.copy(m.color).multiplyScalar(0.38);
			m.onBeforeCompile = (s) => {
				s.vertexShader =
					"varying vec3 localPosition;\n" +
					s.vertexShader.replace(
						"#include <begin_vertex>",
						"#include <begin_vertex>\nlocalPosition=position;",
					);
				s.fragmentShader =
					`varying vec3 localPosition;
float scuff(vec3 p) {
 vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 vec4 h=dot(i,vec3(1.,57.,113.))+vec4(0.,1.,57.,58.);
 vec4 n=mix(fract(sin(h)*43758.54),fract(sin(h+113.)*43758.54),f.z);
 return mix(mix(n.x,n.y,f.x),mix(n.z,n.w,f.x),f.y);
}
` +
					s.fragmentShader.replace(
						"#include <color_fragment>",
						`#include <color_fragment>
 vec3 grain=fract(floor(localPosition*620.)*.1031);
 grain+=dot(grain,grain.yzx+33.33);
 float grit=fract((grain.x+grain.y)*grain.z);
 diffuseColor.rgb*=.80+.4*grit;
 if(localPosition.y>-.1 || localPosition.z < -2.6){
   float patina=scuff(localPosition*4.7)*.54+scuff(localPosition*24.)*.3+scuff(localPosition*106.)*.16;
   float score=scuff(localPosition*vec3(19.,365.,11.));
   float nicks=smoothstep(.73,.87,score*.55+grit*.18+patina*.27);
   vec3 worn=mix(vec3(.26,.20,.165),vec3(.48,.425,.35),grit);
   diffuseColor.rgb=mix(diffuseColor.rgb*(.34+1.12*patina),worn,nicks);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.065,.034,.018),.65*smoothstep(.60,.79,patina));
   totalEmissiveRadiance*=.23+1.25*patina;
 }`,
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

	throttle = 0;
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
		this.drive(0, 0, 0, 0, 0);
	}
	drive(
		throttle: number,
		pitch: number,
		yaw: number,
		roll: number,
		dt: number,
	) {
		const clamp = (x: number) => Math.max(-1, Math.min(1, x));
		const alpha = -Math.expm1(-12 * dt);
		this.stick.rotation.x +=
			(clamp(pitch) * 0.31 - this.stick.rotation.x) * alpha;
		this.stick.rotation.z +=
			(-clamp(roll) * 0.3 - this.stick.rotation.z) * alpha;
		const [lever, left, right] = this.parts;
		this.throttle = throttle;
		lever.part.position.z = lever.z + 0.065 - throttle * 0.18;

		const delta = clamp(yaw) * 0.046;
		left.part.position.z += (left.z + delta - left.part.position.z) * alpha;
		right.part.position.z += (right.z - delta - right.part.position.z) * alpha;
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
