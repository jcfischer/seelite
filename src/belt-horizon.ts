import * as THREE from "three";
import { fieldCentre, type FieldPlan } from "./asteroid-field";
import { gantryOffset, gantryParts, nearbyCluster } from "./belt-gantry";
import { DOMAIN } from "./domains";
import { stream, type SystemRecord } from "./galaxy";
import { mix } from "./rng";
import { sub, type Vec3 } from "./vec3";

const vertexShader = `
attribute float radius;
uniform float pixels;
uniform float phase;
varying float opacity;
varying float warmth;
void main(){
 float a=phase*3.+position.x*.87+position.y;
 float b=phase*5.+position.z*2.;
 vec3 drift=vec3(cos(a),sin(a),sin(b))*.11;
 vec4 p=modelViewMatrix*vec4(position+drift,1.);
 float depth=max(1.,-p.z);
 float size=radius*pixels*2./depth;
 gl_Position=projectionMatrix*p;
 gl_PointSize=clamp(size,1.35,5.);
 opacity=smoothstep(2.,9.,depth)*min(1.,size*size)
    *(1.-smoothstep(2000.,2500.,length(modelViewMatrix[3].xyz)));
 warmth=.5+.5*sin(33.*position.x);
}`;

const fragmentShader = `
varying float opacity;
varying float warmth;
uniform vec3 lightDir;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float r=dot(p,p);
 if(r>1.)discard;
 vec3 n=vec3(p.x,-p.y,sqrt(1.-r));
 vec3 light=mat3(viewMatrix)*lightDir;
 vec3 c=mix(vec3(.28,.32,.36),vec3(.49,.33,.19),warmth);
 gl_FragColor=vec4(c*(.28+.82*max(0.,dot(n,light))),opacity*.86);
 #include <colorspace_fragment>
}`;

function oreWheel() {
	const wheel = new THREE.Group();
	wheel.name = "belt-gantry";
	wheel.position.copy(gantryOffset);
	const geometry = new THREE.BoxGeometry();
	const materials = {
		steel: new THREE.MeshStandardMaterial({ color: 0x97a9b8, metalness: 0.32 }),
		cargo: new THREE.MeshStandardMaterial({ color: 0x425166 }),
		hazard: new THREE.MeshStandardMaterial({
			color: 0xff9125,
			emissive: 0x662200,
		}),
		lamp: new THREE.MeshBasicMaterial({ color: 0xb9fcff }),
	};
	const matrix = new THREE.Matrix4();
	for (const [finish, material] of Object.entries(materials)) {
		const parts = gantryParts.filter((p) => p.finish === finish);
		const batch = new THREE.InstancedMesh(geometry, material, parts.length);
		for (const [i, p] of parts.entries()) {
			const [x, y, z] = p.axes;
			matrix.makeBasis(
				new THREE.Vector3().copy(x),
				new THREE.Vector3().copy(y),
				new THREE.Vector3().copy(z),
			);
			matrix.scale(new THREE.Vector3(...p.half).multiplyScalar(2));
			matrix.setPosition(p.centre.x, p.centre.y, p.centre.z);
			batch.setMatrixAt(i, matrix);
		}
		wheel.add(batch);
	}
	return {
		wheel,
		dispose() {
			for (const part of wheel.children)
				(part as THREE.InstancedMesh).dispose();
			for (const material of Object.values(materials)) material.dispose();
			geometry.dispose();
		},
	};
}

const grains = 54000;

export class BeltHorizon {
	readonly root = new THREE.Group();
	private readonly mill = oreWheel();
	private readonly position = new THREE.BufferAttribute(
		new Float32Array(3 * grains),
		3,
	);
	private readonly radius = new THREE.BufferAttribute(
		new Float32Array(grains),
		1,
	);
	private active?: FieldPlan;
	private random?: () => number;
	readonly points = new THREE.Points(
		new THREE.BufferGeometry(),
		new THREE.ShaderMaterial({
			uniforms: {
				pixels: { value: 0 },
				phase: { value: 0 },
				lightDir: { value: new THREE.Vector3() },
			},
			vertexShader,
			fragmentShader,
			transparent: true,
			depthWrite: false,
		}),
	);
	constructor(
		private readonly record: SystemRecord,
		readonly clusters: readonly FieldPlan[],
	) {
		this.root.name = "belt-horizon";
		this.root.visible = false;
		this.root.add(this.points, this.mill.wheel);
		this.points.name = "belt-ribbon";
		this.points.frustumCulled = false;
		this.points.geometry.setAttribute("position", this.position);
		this.points.geometry.setAttribute("radius", this.radius);
	}

	private scatter(plan: FieldPlan) {
		const g = this.points.geometry;
		if (this.active !== plan) {
			this.active = plan;
			g.setDrawRange(0, 0);
			this.random = stream(
				mix(this.record.seed, plan.slot),
				DOMAIN.ASTEROID_ANCHOR,
			);
		}
		const start = g.drawRange.count;
		if (start === grains) return;
		const roll = this.random!;
		const end = Math.min(grains, start + 6000);
		const { position, radius } = this;
		const scatter = () => roll() + roll() + roll() - 1.5;
		for (let i = start; i < end; i++) {
			const u = 2 * roll() - 1;
			const x = 24 * u + 1396 * u * u * u;
			const t = x + 0.8 * Math.sin(x * 0.27) + 8 * Math.sin(x * 0.084);
			const width = 6 + 0.032 * Math.abs(t) + 3 * Math.cos(t * 0.048);
			const strand = roll() < 0.68 ? 1 : 2.6;
			const y =
				-0.11 * t + 9 * Math.sin(0.044 * t) + width * strand * scatter();
			const z =
				0.047 * t + 3 * Math.sin(0.078 * t) + 0.35 * width * strand * scatter();
			position.setXYZ(i, t, y, z);
			radius.setX(i, (0.029 + 0.00019 * Math.abs(t)) * (0.8 + 4 * roll() ** 3));
		}
		g.setDrawRange(0, end);
		position.addUpdateRange(start * 3, (end - start) * 3);
		radius.addUpdateRange(start, end - start);
		position.needsUpdate = true;
		radius.needsUpdate = true;
	}

	update(camera: Vec3, time: number, pixels: number) {
		const plan = nearbyCluster(this.clusters, camera, time);
		this.root.visible = !!plan;
		if (!plan) return;
		this.scatter(plan);
		const centre = fieldCentre(plan, time);
		this.root.position.copy(sub(centre, camera));
		this.root.quaternion.copy(plan.rotation);
		const { uniforms } = this.points.material;
		uniforms.lightDir.value.set(-centre.x, -centre.y, -centre.z).normalize();
		uniforms.phase.value = ((time % 1200) * Math.PI) / 600;
		uniforms.pixels.value = pixels;
		this.root.updateMatrixWorld(true);
	}

	dispose() {
		this.root.removeFromParent();
		this.mill.dispose();
		this.points.geometry.dispose();
		this.points.material.dispose();
	}
}
