import * as THREE from "three";
import { makeSplicer } from "./shader-splice";

const varyings = "varying vec3 rockPos, rockN;\n";

export function fieldRockMaterial(map: THREE.Texture) {
	const material = new THREE.MeshLambertMaterial({ map, vertexColors: true });
	material.customProgramCacheKey = () => "field-geology";
	material.onBeforeCompile = (shader) => {
		const { log, splice } = makeSplicer("field rock");
		material.userData.rockSplices = log;
		shader.vertexShader =
			varyings +
			splice(
				"vertex",
				shader.vertexShader,
				"#include <begin_vertex>",
				`#include <begin_vertex>
rockPos=position;
rockN=normal;`,
			);
		shader.fragmentShader =
			varyings +
			splice(
				"fragment",
				shader.fragmentShader,
				"#include <map_fragment>",
				`
vec3 w=pow(abs(normalize(rockN)),vec3(5.));
w/=dot(w,vec3(1.));
vec3 pRock=rockPos*1.07;
vec3 grain=texture2D(map,pRock.yz).rgb*w.x+texture2D(map,pRock.xz).rgb*w.y+texture2D(map,pRock.xy).rgb*w.z;
float stoneHeight=dot(grain,vec3(.3,.59,.11));
diffuseColor.rgb*=clamp(.5+4.*stoneHeight,.52,1.62);`,
			);
		shader.fragmentShader = splice(
			"fragment",
			shader.fragmentShader,
			"#include <normal_fragment_maps>",
			`
vec3 dx=normalize(dFdx(-vViewPosition)),dy=normalize(dFdy(-vViewPosition));
vec3 grad=dFdx(stoneHeight)*cross(dy,normal)+dFdy(stoneHeight)*cross(normal,dx);
normal=normalize(normal-1.6*grad);`,
		);
		shader.fragmentShader = splice(
			"fragment",
			shader.fragmentShader,
			"#include <opaque_fragment>",
			`
#if NUM_DIR_LIGHTS > 0
vec3 halfSun=normalize(directionalLights[0].direction + normalize(vViewPosition));
float glint=pow(saturate(dot(normal,halfSun)),26.);
outgoingLight+=reflectedLight.directDiffuse*glint*vMapUv.x*2.5;
#endif
#include <opaque_fragment>`,
		);
	};
	return material;
}
