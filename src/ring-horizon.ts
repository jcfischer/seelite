import * as THREE from "three";
import type { FieldPlan } from "./asteroid-field";
import {
	RING_FADE_START_KM,
	RING_FADE_END_KM,
	RING_WAKE,
	RING_CELL_KM,
	RING_THICKNESS_KM,
} from "./ring-field";
import { ringDensity } from "./ring-density";
import { RING_INNER, RING_OUTER } from "./ring-frame";
import type { Vec3 } from "./vec3";

const side = 176;
const layers = 6;
const vertexShader = `
uniform vec3 cameraLocal;
uniform vec3 origin;
uniform vec2 radial;
uniform float pixels, radiusKm;
uniform sampler2D bands;
varying vec3 grain;
varying float opacity;

vec3 randomCell(vec2 id,float layer){
 vec3 p=fract(vec3(id.x,id.y,layer)*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yxz+33.33);
 return fract((p.xxy+p.yxx)*p.zyx);
}

void main(){
 int id=gl_VertexID;
 float level=float(id/(SIDE*SIDE));
 float edge=${RING_CELL_KM}*pow(2.4,level);
 vec2 grid=vec2(float(id%SIDE),float((id/SIDE)%SIDE))-float(SIDE/2);
 vec2 cell=floor(cameraLocal.xz/edge)+grid;
 grain=randomCell(cell,level);
 vec2 point=(cell+.06+.88*grain.xy)*edge;
 vec3 offset=vec3(point.x,(grain.z-.5)*${RING_THICKNESS_KM},point.y)-origin;
 vec4 view=modelViewMatrix*vec4(offset,1.);
 float d=length(view.xyz);
 float incoming=level==0.?smoothstep(${RING_FADE_START_KM.toFixed(1)},${RING_FADE_END_KM.toFixed(1)},d):smoothstep(22.,34.,d/edge);
 float outgoing=1.-smoothstep(52.8,81.6,d/edge);
 float t=(length(radial+point)/radiusKm-${RING_INNER})/(${RING_OUTER - RING_INNER});
 float density=texture2D(bands,vec2(t,.5)).r;
 float size=.05+.32*pow(grain.z,5.);
 float wake=.76+.24*sin(${RING_WAKE[0]}*point.x+${RING_WAKE[1]}*point.y+sin(${RING_WAKE[2]}*point.y));
 opacity=incoming*outgoing*density*wake*(.55+.45*grain.y);
 gl_Position=projectionMatrix*view;
 gl_PointSize=clamp(size*edge*pixels/max(d,1.),1.3,11.);
 if(opacity<.005||view.z>0.)gl_Position=vec4(2.,2.,2.,1.);
}`;
const fragmentShader = `
varying vec3 grain;
varying float opacity;
uniform float sunlight;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 p.y+=p.x*(grain.x-.5);
 float r=dot(p,p)+.22*abs(p.x-p.y*grain.y);
 if(r>1.) discard;
 float frost=.5+.5*grain.z-.27*p.y+.16*p.x;
 vec3 c=mix(vec3(.36,.55,.79),vec3(.96,.98,1.),grain.y);
 gl_FragColor=vec4(c*frost*(.13+sunlight),opacity);
 #include <colorspace_fragment>
}`;

/** Six nested sampling grids fixed in the ring frame. Each handoff finishes
 * inside the inscribed circle of the finer grid, before any row recycles. */
export class RingHorizon {
	readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly bands: THREE.DataTexture;
	constructor(plan: FieldPlan) {
		const { radial, radiusKm, seedOffset } = plan.ring!;
		const data = new Uint8Array(4096);
		for (let i = 0; i < data.length; i++)
			data[i] = Math.round(
				255 * ringDensity(i / (data.length - 1), seedOffset),
			);
		this.bands = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
		this.bands.minFilter = this.bands.magFilter = THREE.LinearFilter;
		this.bands.needsUpdate = true;
		const geometry = new THREE.BufferGeometry();
		geometry.setDrawRange(0, side * side * layers);
		const material = new THREE.ShaderMaterial({
			defines: { SIDE: side },
			uniforms: {
				cameraLocal: { value: new THREE.Vector3() },
				origin: { value: new THREE.Vector3() },
				radial: { value: new THREE.Vector2(radial.x, radial.z) },
				radiusKm: { value: radiusKm },
				bands: { value: this.bands },
				pixels: { value: 0 },
				sunlight: { value: 1 },
			},
			vertexShader,
			fragmentShader,
			transparent: true,
			depthWrite: false,
		});
		this.points = new THREE.Points(geometry, material);
		this.points.frustumCulled = false;
		this.points.name = "ring-horizon";
	}
	update(local: Vec3, origin: Vec3, pixels: number, sunlight: number) {
		const u = this.points.material.uniforms;
		u.cameraLocal.value.copy(local);
		u.origin.value.copy(origin);
		u.pixels.value = pixels;
		u.sunlight.value = sunlight;
	}
	dispose() {
		this.points.geometry.dispose();
		this.points.material.dispose();
		this.bands.dispose();
	}
}
