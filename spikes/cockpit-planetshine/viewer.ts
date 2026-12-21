import * as T from "three";
import { faintField } from "../../src/backdrop";
import { CABIN_FAR_KM, CABIN_NEAR_KM } from "../../src/cabin-pass";
import {
	buildAuthoredCabin,
	buildPerimeterLamps,
	cabinConsoleLamps,
	carriedConsoleLamp,
	prepareCockpitModel,
} from "../../src/cockpit-model";
import {
	equirectEnvironment,
	hemisphereIntensityFor,
	LIGHT_RIG as rig,
} from "../../src/light-rig";
import { appearanceFor } from "../../src/planet-appearance";
import { buildBodyVisual } from "../../src/planet-surface";
import { COCKPIT_FOV_DEG } from "../../src/settings";
import { STATION_ORBIT_R_OVER_R as floor } from "../../src/system";
import { BACKDROP_RADIUS } from "../../src/units";
import { palettes } from "../planetshine/light";
import { sampleCanopy } from "./canopy";
import { instruments } from "./displays";

const main = document.querySelector("main")!;
const el = (id: string) => document.getElementById(id)!;
const slider = (id: string) => el(id) as HTMLInputElement;
const longitude = slider("longitude");
const roll = slider("roll"),
	phase = slider("phase"),
	distance = slider("distance"),
	gain = slider("gain"),
	wipe = slider("wipe");
distance.min = String(floor);
distance.value = distance.min;

const uniforms = {
	rays: { value: Array.from({ length: 4 }, () => new T.Vector3()) },
	bounceTint: { value: new T.Color() },
	splitX: { value: 0 },
	lobe: { value: new T.Vector4() },
};

function illuminate(root: T.Group) {
	const materials = new Set<T.MeshStandardMaterial>();
	root.traverse((o) => {
		if (o instanceof T.Mesh)
			for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
				if (m instanceof T.MeshStandardMaterial && !m.emissive.getHex())
					materials.add(m);
			}
	});
	for (const m of materials) {
		const hook = m.onBeforeCompile;
		const key = m.customProgramCacheKey();
		m.customProgramCacheKey = () => key + "|cabin-planetshine";
		m.onBeforeCompile = (shader, renderer) => {
			hook.call(m, shader, renderer);
			Object.assign(shader.uniforms, uniforms);
			const end = "#include <lights_fragment_end>";
			if (!shader.fragmentShader.includes(end))
				throw Error("Missing indirect light stage");
			shader.fragmentShader =
				`
    uniform vec3 rays[4], bounceTint;
    uniform vec4 lobe;
    uniform float splitX;
   ` +
				shader.fragmentShader.replace(
					end,
					`
    if(gl_FragCoord.x >= splitX){
     vec3 n = inverseTransformDirection(geometryNormal,viewMatrix);
     float bounce=0.;
     for(int i=0;i<4;i++) bounce+=max(dot(rays[i],n),0.);
     irradiance+=bounceTint*bounce;
     vec3 r=inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix);
     float softness=.12+.38*material.roughness;
     float highlight=smoothstep(lobe.w-softness,lobe.w+softness,dot(normalize(r),lobe.xyz));
     radiance+=bounceTint*bounce*highlight;
    }
    ${end}`,
				);
		};
	}
}

async function start() {
	const renderer = new T.WebGLRenderer({ antialias: true });
	renderer.toneMapping = T.ACESFilmicToneMapping;
	renderer.autoClear = false;
	renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
	const canvas = renderer.domElement;
	main.prepend(canvas);
	const scene = new T.Scene(),
		space = new T.Scene();
	const camera = new T.PerspectiveCamera(
		COCKPIT_FOV_DEG.normal,
		1,
		CABIN_NEAR_KM,
		CABIN_FAR_KM,
	);
	const far = new T.PerspectiveCamera(camera.fov, 1, 1, 2000);
	const stars = faintField(42);
	const geo = new T.BufferGeometry();
	geo.setAttribute("position", new T.BufferAttribute(stars.positions, 3));
	geo.setAttribute("color", new T.BufferAttribute(stars.colors, 3));
	const field = new T.Points(
		geo,
		new T.PointsMaterial({
			size: 1.5,
			sizeAttenuation: false,
			vertexColors: true,
		}),
	);
	field.scale.setScalar(1550 / BACKDROP_RADIUS);
	space.add(field);
	renderer.setClearColor(0x03060b);
	const sphere = new T.SphereGeometry(1, 144, 96);
	const worlds = palettes.map(({ warmth, tint, name }) => {
		const body = buildBodyVisual(
			appearanceFor("planet", "planet-2", warmth, false),
			sphere,
			{ sunColor: rig.sun.color },
		);
		body.group.scale.setScalar(100);
		space.add(body.group);
		return { body, tint: new T.Color().fromArray(tint), name };
	});
	const sun = new T.DirectionalLight(rig.sun.color, rig.sun.intensity);
	const hemi = new T.HemisphereLight(
		rig.hemisphere.sky,
		rig.hemisphere.ground,
		hemisphereIntensityFor(true, "high"),
	);
	const fill = new T.DirectionalLight(rig.fill.color, rig.fill.intensity);
	scene.add(sun, hemi, fill);
	const env = equirectEnvironment(rig.sun.color);
	const sky = new T.DataTexture(
		env.data,
		env.width,
		env.height,
		T.RGBAFormat,
		T.FloatType,
	);
	sky.mapping = T.EquirectangularReflectionMapping;
	sky.needsUpdate = true;
	scene.environment = sky;
	scene.environmentIntensity = rig.environmentIntensity;
	await prepareCockpitModel();
	const cabin = buildAuthoredCabin();
	for (const lamp of cabinConsoleLamps("courier")) {
		const carried = carriedConsoleLamp(lamp);
		const light = new T.PointLight(
			lamp.color,
			carried.intensity,
			carried.distanceKm,
			carried.decay,
		);
		light.position.fromArray(lamp.positionM);
		cabin.modelSpace.add(light);
	}
	cabin.modelSpace.add(...buildPerimeterLamps());
	illuminate(cabin.root);
	scene.add(cabin.root, instruments(cabin.screens));
	let world = 0,
		mode = 2,
		held = false,
		spin = false,
		last = 0;
	let yaw = 0,
		pitch = 0;
	function render() {
		const off = mode === 0 || held;
		const split = mode === 1 && !held;
		let cut = 0;
		if (split) cut = wipe.valueAsNumber / 100;
		if (off) cut = 1;
		uniforms.splitX.value = canvas.width * cut;
		el("edge").hidden = !split;
		el("edge").style.left = cut * 100 + "%";
		el("wipeLabel").hidden = mode !== 1;
		camera.rotation.set(pitch, yaw, 0, "YXZ");
		far.quaternion.copy(camera.quaternion);
		fill.position
			.fromArray(rig.fill.direction)
			.applyQuaternion(camera.quaternion);
		renderer.clear();
		renderer.render(space, far);
		renderer.clearDepth();
		renderer.render(scene, camera);
	}
	function update() {
		const d = distance.valueAsNumber,
			a = phase.valueAsNumber,
			r = roll.valueAsNumber;
		const sample = sampleCanopy({
			roll: r,
			phase: a,
			distance: d,
			bearing: 47,
		});
		const current = worlds[world];
		for (const item of worlds) item.body.group.visible = item === current;
		const body = current.body;
		body.group.position
			.copy(sample.planet)
			.multiplyScalar(d * body.group.scale.x);
		body.group.quaternion.copy(sample.orientation);
		body.group.rotateY(T.MathUtils.degToRad(longitude.valueAsNumber));
		el("longitudeValue").textContent = longitude.value + "°";
		field.quaternion.copy(sample.orientation);
		body.setSunDirection(sample.sun, 0.00465);
		sun.position.copy(sample.sun);
		hemi.position.copy(sample.sun);
		scene.environmentRotation.setFromQuaternion(
			new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), sample.sun),
		);
		const mean = new T.Vector3();
		sample.rays.forEach((ray, i) => {
			uniforms.rays.value[i].copy(ray);
			mean.add(ray);
		});
		mean.normalize();
		uniforms.lobe.value.set(mean.x, mean.y, mean.z, Math.sqrt(1 - 1 / (d * d)));
		uniforms.bounceTint.value
			.copy(current.tint)
			.multiply(sun.color)
			.multiplyScalar(sun.intensity * gain.valueAsNumber);
		el("rollValue").textContent = r.toFixed(0) + "°";
		el("phaseValue").textContent = a + "°";
		el("distanceValue").textContent = d.toFixed(2) + " R";
		el("gainValue").textContent = gain.valueAsNumber.toFixed(1) + "×";
		el("power").textContent =
			current.name + "  /  " + (sample.energy > 0 ? "lit disk" : "no bounce");
		render();
	}
	function fit() {
		camera.aspect = far.aspect = main.clientWidth / main.clientHeight;
		far.fov = camera.fov;
		camera.updateProjectionMatrix();
		far.updateProjectionMatrix();
		renderer.setSize(main.clientWidth, main.clientHeight, false);
		render();
	}
	function choices(id: string, action: (i: number) => void) {
		const buttons = Array.from(el(id).querySelectorAll("button"));
		const select = (index: number) => {
			buttons.forEach((button, i) =>
				button.setAttribute("aria-pressed", String(i === index)),
			);
			action(index);
		};
		buttons.forEach((button, i) => (button.onclick = () => select(i)));
		return select;
	}
	const setMode = choices("mode", (i) => {
		mode = i;
		render();
	});
	const setWorld = choices("world", (i) => {
		world = i;
		update();
	});
	const setView = choices("view", (i) => {
		yaw = i === 2 ? 0.72 : 0;
		pitch = i === 1 ? -0.37 : 0;
		camera.fov = i === 3 ? COCKPIT_FOV_DEG.wide : COCKPIT_FOV_DEG.normal;
		fit();
	});
	function frame(now: number) {
		roll.value = String(
			(roll.valueAsNumber + Math.min(100, now - last) * 0.018) % 360,
		);
		last = now;
		update();
	}
	function animate(on: boolean) {
		spin = on;
		last = performance.now();
		el("spin").setAttribute("aria-pressed", String(on));
		renderer.setAnimationLoop(on ? frame : null);
	}
	el("spin").onclick = () => animate(!spin);
	el("below").onclick = () => {
		animate(false);
		roll.value = "270";
		update();
	};
	el("day").onclick = () => {
		phase.value = "0";
		update();
	};
	el("night").onclick = () => {
		phase.value = "180";
		update();
	};
	el("reset").onclick = () => {
		animate(false);
		for (const input of [phase, roll, gain, wipe, longitude])
			input.value = input.defaultValue;
		distance.value = distance.min;
		setMode(2);
		setWorld(0);
		setView(0);
	};
	for (const input of [phase, roll, distance, gain, wipe, longitude])
		input.oninput = () => {
			if (input === roll) animate(false);
			update();
		};
	canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
	canvas.onpointermove = (e) => {
		if (!canvas.hasPointerCapture(e.pointerId)) return;
		yaw = T.MathUtils.clamp(yaw + e.movementX * 0.003, -1.3, 1.3);
		pitch = T.MathUtils.clamp(pitch + e.movementY * 0.003, -0.8, 0.55);
		el("view")
			.querySelectorAll("button")
			.forEach((b) => b.setAttribute("aria-pressed", "false"));
		render();
	};
	window.onkeydown = (e) => {
		if (e.repeat) return;
		if (e.code === "KeyB") {
			held = true;
			render();
		}
		if (e.code === "KeyH") document.body.classList.toggle("clean");
	};
	function release() {
		held = false;
		render();
	}
	window.onkeyup = (e) => {
		if (e.code === "KeyB") release();
	};
	window.onblur = release;
	new ResizeObserver(fit).observe(main);
	fit();
	update();
	el("status").hidden = true;
}
start().catch((error) => {
	el("status").textContent = String(error);
	console.error(error);
});
