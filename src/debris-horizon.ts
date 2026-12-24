import * as THREE from "three";
import { fieldCentre, type FieldPlan } from "./asteroid-field";
import { debrisRocks, DEBRIS_ATTEMPTS } from "./debris-field";
import type { SystemRecord } from "./galaxy";
import { sub, length, type Vec3 } from "./vec3";

const vertexShader = `
attribute float radius;
attribute float sector;
uniform float mounted[SECTORS];
uniform float pixels;
varying float shade;
void main() {
 vec4 p=modelViewMatrix*vec4(position,1.);
 float size=2.*radius*pixels/max(1.,-p.z);
 if(mounted[int(sector)]>0.5||size<0.12||p.z>=0.){
  gl_PointSize=1.;
  gl_Position=vec4(2.,2.,2.,1.);
  shade=0.;
  return;
 }
 gl_Position=projectionMatrix*p;
 gl_PointSize=clamp(size,1.,32.);
 shade=min(1.,size*size);
}`;
const fragmentShader = `
varying float shade;
uniform vec3 lightDir;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float r=dot(p,p);
 if(r>1.)discard;
 vec3 n=vec3(p.x,-p.y,sqrt(1.-r));
 vec3 light=mat3(viewMatrix)*lightDir;
 vec3 c=vec3(.31,.27,.24)*(.075+.85*max(0.,dot(n,light)));
 gl_FragColor=vec4(c*shade,1.);
 #include <colorspace_fragment>
}`;

export class DebrisHorizon {
	readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private next = 0;
	private readonly mounted: Float32Array;
	constructor(
		private readonly record: SystemRecord,
		private readonly plans: readonly FieldPlan[],
	) {
		const geometry = new THREE.BufferGeometry();
		const cap = plans.length * DEBRIS_ATTEMPTS;
		this.mounted = new Float32Array(plans.length);
		for (const [key, width] of [
			["position", 3],
			["radius", 1],
			["sector", 1],
		] as const) {
			geometry.setAttribute(
				key,
				new THREE.BufferAttribute(new Float32Array(cap * width), width),
			);
		}
		geometry.setDrawRange(0, 0);
		this.points = new THREE.Points(
			geometry,
			new THREE.ShaderMaterial({
				defines: { SECTORS: plans.length },
				uniforms: {
					pixels: { value: 0 },
					mounted: { value: this.mounted },
					lightDir: { value: new THREE.Vector3() },
				},
				vertexShader,
				fragmentShader,
			}),
		);
		this.points.name = "distant-debris";
		this.points.frustumCulled = false;
		this.points.visible = false;
	}
	private append() {
		const i = this.next++,
			plan = this.plans[i];
		const g = this.points.geometry;
		const { position, radius, sector } = g.attributes;
		const start = g.drawRange.count;
		let j = start;
		for (const rock of debrisRocks(this.record, plan)) {
			const a = rock.anchor;
			position.setXYZ(j, a.x, a.y, a.z + (plan.offsetKm?.z ?? 0));
			sector.setX(j, i);
			radius.setX(j++, rock.radiusKm);
		}
		for (const attr of [position, radius, sector]) {
			if (attr instanceof THREE.BufferAttribute)
				attr.addUpdateRange(start * attr.itemSize, (j - start) * attr.itemSize);
			attr.needsUpdate = true;
		}
		g.setDrawRange(0, j);
	}
	update(
		camera: Vec3,
		time: number,
		pixels: number,
		draws: readonly { plan: FieldPlan; meshesInstalled: boolean }[],
	) {
		const centre = fieldCentre(this.plans[0], time);
		const d = sub(centre, camera);
		this.points.visible = length(d) < 5000;
		if (!this.points.visible) return;
		if (this.next < this.plans.length) this.append();
		this.points.position.set(d.x, d.y, d.z);
		this.points.updateMatrixWorld(true);
		this.mounted.fill(0);
		for (const draw of draws) {
			if (draw.plan.kind === "debris-sector" && draw.meshesInstalled)
				this.mounted[draw.plan.slot - this.plans[0].slot] = 1;
		}
		this.points.material.uniforms.pixels.value = pixels;
		this.points.material.uniforms.lightDir.value
			.set(-centre.x, -centre.y, -centre.z)
			.normalize();
	}
	dispose() {
		this.points.removeFromParent();
		this.points.geometry.dispose();
		this.points.material.dispose();
	}
}
