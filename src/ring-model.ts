import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { iceFamilies, iceSurface, ringHeightfield } from "./ring-ice";
import { radiusAt } from "./rock-heightfields";
import { RING_FADE_START_KM, RING_FADE_END_KM } from "./ring-field";
import { RING_RADIUS } from "./ring-frame";
import type { Vec3 } from "./vec3";
import { positionOnOrbit } from "./system";
import type { FieldPlan } from "./asteroid-field";
import { prebuildRingPieces } from "./ring-pieces";
import { rockPiecesThread } from "./rock-pieces-thread";

const unit: THREE.BufferGeometry[] = [];
const levels: THREE.BufferGeometry[][] = Array.from(
	{ length: iceFamilies },
	() => [],
);
function sphere(level: number) {
	if (unit[level]) return unit[level];
	const base = new THREE.IcosahedronGeometry(1, [35, 6, 1][level]);
	base.deleteAttribute("uv");
	base.deleteAttribute("normal");
	unit[level] = mergeVertices(base, 0.000001);
	base.dispose();
	return unit[level];
}
export function ringGeometry(k: number, level: number) {
	if (levels[k][level]) return levels[k][level];
	const field = ringHeightfield({ shapeSeed: k });
	const mesh = sphere(level).clone();
	const pos = mesh.attributes.position;
	const fault = new Float32Array(pos.count);
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i),
			y = pos.getY(i),
			z = pos.getZ(i);
		const r = radiusAt(field, [x, y, z]) / Math.hypot(x, y, z);
		pos.setXYZ(i, r * x, r * y, r * z);
		fault[i] = iceSurface(k, [x, y, z]).fault;
	}
	mesh.setAttribute("fault", new THREE.BufferAttribute(fault, 1));
	mesh.computeVertexNormals();
	levels[k][level] = mesh;
	return mesh;
}

const meshOverlap = 1.025;
const vertexShader = `
#include <batching_pars_vertex>
attribute float fault;
varying float cleft;
varying vec3 localP, worldP, normalW, tint, eye;
void main(){
 #include <batching_vertex>
 mat4 shape=modelMatrix*batchingMatrix;
 float farFade=1.-smoothstep(${(RING_FADE_START_KM * meshOverlap).toFixed(1)},${(RING_FADE_END_KM * meshOverlap).toFixed(1)},length(shape[3].xyz-cameraPosition));
 vec4 w=shape*vec4(position*farFade,1.);
 worldP=w.xyz-cameraPosition;
 localP=position;
 cleft=fault;
 normalW=normalize(mat3(shape)*normal);
 tint=vec3(.447,.654,.824);
 eye=normalize((-worldP)*mat3(shape));
 gl_Position=projectionMatrix*viewMatrix*w;
}
`;
const fragmentShader = `
varying float cleft;
varying vec3 localP, worldP, normalW, tint, eye;
uniform vec3 sun;
uniform float sunVisibility;
float hash(vec3 p){
 p=fract(p*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yxz+33.33);
 return fract((p.x+p.y)*p.z);
}
float grain(vec3 p){
 vec3 i=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(
 mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z);
}
float mist(vec3 p){
 return grain(p)*.55+grain(p*2.13)*.25+grain(p*4.3)*.13+grain(p*9.)*.07;
}
float seam(float x,float width){
 float a=max(.0001,fwidth(x));
 return 1.-smoothstep(0.,width+a,abs(x));
}
void main(){
 vec3 V=normalize(-worldP);
 vec3 N=normalize(normalW);
 vec3 G=normalize(cross(dFdx(worldP),dFdy(worldP)));
 vec3 p=localP;
 float edge=1.-max(0.,dot(N,V));
 float frost=.43,crack=0.,inclusion=0.,rime=0.,gloss=.55;
 #if DETAIL > 0
 float m=mist(p*3.7+6.2);
 float grainy=grain(p*36.);
 frost=smoothstep(.34,.7,m*.86+grainy*.14);
 crack=seam(cleft+.018*(grainy-.5),.010);
 float shards=grain(p*7.5);
 vec3 bulk=p-normalize(eye)*.12;
 inclusion=seam(dot(bulk,vec3(.82,-.47,.65))+.075*(shards-.5)-.17,.018);
 #endif
 #if DETAIL == 2
 float grit=grain(p*134.);
 float snow=mist(vec3(p.x*16.,p.y*53.,p.z*23.));
 float bands=dot(p,vec3(.43,-.81,.36))+m*.137;
 float flakes=grain(p*243.);
 float cleavage=fract(bands*7.4)-.5;
 float streak=seam(cleavage,.023)*smoothstep(.36,.75,grain(p*12.));
 float sub=dot(p,vec3(-.91,.14,.33))+.08*(mist(p*8.)-.5);
 float fissure=seam(sub+.061,.006)+seam(sub-.272,.004)*smoothstep(.32,.58,shards);
 float fine=seam(grain(p*8.1)+.07*(grainy-.5)-.49,.003);
 float pools=smoothstep(.33,.66,shards+.15*(grainy-.5));
 crack+=streak*.73+fissure*.86+fine*pools*.21;
 vec3 b=p-normalize(eye)*(.08+.13*shards);
 float line=dot(b,vec3(-.19,.8,.41))+.05*mist(b*8.);
 inclusion+=.42*seam(fract(line*4.)-.5,.042)+.62*seam(line-.13,.027);
 rime=smoothstep(.68,.88,flakes*.48+snow*.52)*.65;
 frost=smoothstep(.24,.92,frost*.67+snow*.32+grit*.13);
 float bump=grainy*.36+grit*.1+snow*.33+shards*.45;
 N=normalize(N+(dFdx(bump)*normalize(dFdx(worldP))+dFdy(bump)*normalize(dFdy(worldP)))*.6);
 gloss=1.-.85*frost;
 #endif
 N=normalize(mix(N,G,.26));
 float light=max(0.,dot(N,sun));
 float wrap=smoothstep(-.72,.96,dot(N,sun));
 float facing=max(0.,dot(N,V));
 float fresnel=.035+.965*pow(1.-facing,4.);
 float thin=pow(edge,1.65);
 float reflected=max(0.,dot(N,normalize(V+sun)));
 float spec=pow(reflected,68.)*.43+pow(reflected,290.)*2.;
 float planet=pow(max(0.,-reflect(-V,N).x),5.);
 vec3 body=mix(vec3(.004,.024,.066),vec3(.052,.26,.38),wrap);
 body*=.45+.55*sunVisibility;
 body+=vec3(.05,.30,.48)*inclusion*.76;
 vec3 white=vec3(.72,.89,1.)*(.12+.22*wrap+.84*light*sunVisibility);
 vec3 c=mix(body,white,frost*.96);
 c+=vec3(.06,.48,.78)*thin*(.38+.86*wrap)*(.4+.6*sunVisibility);
 c+=vec3(.72,.96,1.)*(crack*.68+rime)*(.36+.78*wrap);
 c+=vec3(.6,.85,1.)*fresnel*.45+vec3(1.,.65,.38)*planet*fresnel;
 c+=vec3(1.,.96,.9)*spec*gloss*sunVisibility;
 c*=mix(tint,vec3(1.),.28)*(.64+.36*sunVisibility);
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
}
`;
export class RingModel {
	private readonly sun = { value: new THREE.Vector3() };
	private readonly sunVisibility = { value: 1 };
	private readonly materials = [2, 1].map(
		(level) =>
			new THREE.ShaderMaterial({
				uniforms: { sun: this.sun, sunVisibility: this.sunVisibility },
				defines: { DETAIL: level },
				vertexShader,
				fragmentShader,
			}),
	);
	material(near: boolean) {
		return this.materials[near ? 0 : 1];
	}
	update(plan: FieldPlan, time: number, offset = plan.offsetKm) {
		if (!offset) return 1;
		const centre = positionOnOrbit(plan.orbit, time);
		const sun = this.sun.value.set(-centre.x, -centre.y, -centre.z).normalize();
		this.sunVisibility.value = ringSunlight(offset, sun, plan.ring?.radiusKm);
		return this.sunVisibility.value;
	}
	dispose() {
		for (const material of this.materials) material.dispose();
	}
}
export function ringSunlight(
	offset: Vec3,
	s: Vec3,
	radiusKm = Math.hypot(offset.x, offset.y, offset.z) / RING_RADIUS,
) {
	const scale = 1 / radiusKm;
	const d = -(offset.x * s.x + offset.y * s.y + offset.z * s.z) * scale;
	if (d < 0) return 1;
	const v = Math.sqrt(
		Math.max(
			0,
			(Math.hypot(offset.x, offset.y, offset.z) * scale) ** 2 - d ** 2,
		),
	);
	const t = Math.max(0, Math.min(1, (v - 0.98) / 0.04));
	return t * t * (3 - 2 * t);
}
let warming: Promise<void> | undefined;
export async function loadRingGeometry(
	yieldSlice: () => Promise<void>,
	live: () => boolean,
) {
	if (typeof window !== "undefined" && !warming) {
		warming = Promise.resolve()
			.then(() => {
				const thread = rockPiecesThread();
				return prebuildRingPieces(thread.build).finally(thread.close);
			})
			.catch((error) => {
				warming = undefined;
				console.warn("Ice geometry will build at first contact", error);
			});
	}
	for (let k = 0; k < iceFamilies; k++) {
		for (let l = 0; l < 3; l++) {
			if (!live()) return;
			if (levels[k][l]) continue;
			if (!unit[l]) {
				sphere(l);
				await yieldSlice();
				if (!live()) return;
			}
			if (l === 0) {
				ringHeightfield({ shapeSeed: k });
				await yieldSlice();
				if (!live()) return;
			}
			ringGeometry(k, l);
			await yieldSlice();
		}
	}
	return levels;
}
