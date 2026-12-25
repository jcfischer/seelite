import * as THREE from "three";
import { fieldCentre, type FieldPlan } from "./asteroid-field";
import { debrisRocks, DEBRIS_ATTEMPTS } from "./debris-field";
import type { SystemRecord } from "./galaxy";
import { sub, length, type Vec3 } from "./vec3";

const vertexShader = `
attribute vec3 anchor;
attribute float radius;
attribute float sector;
attribute vec3 twist;
uniform float mounted[SECTORS];
uniform float pixels;
varying vec3 local;
varying float shade;
void main() {
 vec4 p=modelViewMatrix*vec4(anchor,1.);
 float size=2.*radius*pixels/max(1.,-p.z);
 if(mounted[int(sector)]>0.5||size<0.12||p.z>=0.){
  gl_Position=vec4(2.,2.,2.,1.);
  shade=0.;
  local=vec3(0.);
  return;
 }
 vec3 offset=position+cross(twist,position)+.25*abs(position)*twist;
 local=anchor+offset*(radius/max(.08,min(1.,size)));
 gl_Position=projectionMatrix*modelViewMatrix*vec4(local,1.);
 shade=min(1.,size*size);
}`;
const fragmentShader = `
varying vec3 local;
varying float shade;
uniform vec3 lightDir;
void main(){
 vec3 n=normalize(cross(dFdx(local),dFdy(local)));
 vec3 c=vec3(.31,.27,.24)*(.075+.85*max(0.,dot(n,lightDir)));
 gl_FragColor=vec4(c*shade,1.);
 #include <colorspace_fragment>
}`;

function shardGeometry() {
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.Float32BufferAttribute(
			[
				0.83, 0.09, 0.05, -0.68, -0.22, 0.14, 0.09, 0.71, -0.12, -0.12, -0.56,
				-0.14, -0.14, 0.06, 0.86, 0.18, -0.19, -0.78,
			],
			3,
		),
	);
	geometry.setIndex([
		0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5,
	]);
	geometry.instanceCount = 0;
	return geometry;
}

export class DebrisHorizon {
	readonly points: THREE.Mesh<
		THREE.InstancedBufferGeometry,
		THREE.ShaderMaterial
	>;
	private next = 0;
	private readonly mounted: Float32Array;
	constructor(
		private readonly record: SystemRecord,
		private readonly plans: readonly FieldPlan[],
	) {
		const geometry = shardGeometry();
		const cap = plans.length * DEBRIS_ATTEMPTS;
		this.mounted = new Float32Array(plans.length);
		for (const [key, width] of [
			["anchor", 3],
			["twist", 3],
			["radius", 1],
			["sector", 1],
		] as const) {
			geometry.setAttribute(
				key,
				new THREE.InstancedBufferAttribute(
					new Float32Array(cap * width),
					width,
				),
			);
		}

		this.points = new THREE.Mesh(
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
		const { anchor, twist, radius, sector } = g.attributes;
		const start = g.instanceCount;
		let j = start;
		for (const rock of debrisRocks(this.record, plan)) {
			const a = rock.anchor;
			twist.setXYZ(
				j,
				rock.spinAxis.x * 0.55,
				rock.spinAxis.y * 0.55,
				rock.spinAxis.z * 0.55,
			);
			anchor.setXYZ(j, a.x, a.y, a.z + (plan.offsetKm?.z ?? 0));
			sector.setX(j, i);
			radius.setX(j++, rock.radiusKm);
		}
		for (const attr of [anchor, twist, radius, sector]) {
			if (attr instanceof THREE.BufferAttribute)
				attr.addUpdateRange(start * attr.itemSize, (j - start) * attr.itemSize);
			attr.needsUpdate = true;
		}
		g.instanceCount = j;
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
