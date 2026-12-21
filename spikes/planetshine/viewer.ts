import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
	prepareCoriolisModel,
	standardMaterials,
} from "../../src/coriolis-flight";
import { equirectEnvironment, LIGHT_RIG as rig } from "../../src/light-rig";
import { appearanceFor } from "../../src/planet-appearance";
import { buildBodyVisual } from "../../src/planet-surface";
import { STATION_GEOMETRY } from "../../src/station";
import { buildStationForm } from "../../src/station-mesh";
import { STATION_ORBIT_R_OVER_R as floor } from "../../src/system";
import { diskLight, palettes, sunlight } from "./light";

const el = (id: string) => document.getElementById(id)!;
const slider = (id: string) => el(id) as HTMLInputElement;
const main = document.querySelector("main")!;
const phase = slider("phase"),
	distance = slider("distance"),
	gain = slider("gain"),
	wipe = slider("wipe");
distance.min = String(floor);
distance.value = distance.min;
const receivers = Array.from({ length: 4 }, () => new T.Vector3());
const uniforms = {
	planetRays: { value: receivers },
	reflectedTint: { value: new T.Color() },
	splitX: { value: 0 },
};

function illuminate(exterior: T.Object3D) {
	for (const material of standardMaterials(exterior)) {
		if (material.emissive.getHex() !== 0) continue;
		const previous = material.onBeforeCompile;
		const key = material.customProgramCacheKey();
		material.customProgramCacheKey = () => key + "|planetshine";
		material.onBeforeCompile = (shader, renderer) => {
			previous.call(material, shader, renderer);
			Object.assign(shader.uniforms, uniforms);
			const end = "#include <lights_fragment_end>";
			if (!shader.fragmentShader.includes(end))
				throw Error("Missing indirect light stage");
			shader.fragmentShader =
				`uniform vec3 planetRays[4];
    uniform vec3 reflectedTint;
    uniform float splitX;
   ` +
				shader.fragmentShader.replace(
					end,
					`
    if(gl_FragCoord.x >= splitX){
     vec3 worldN=inverseTransformDirection(geometryNormal,viewMatrix);
     float bounce=0.;
     for(int i=0;i<4;i++) bounce+=max(dot(planetRays[i],worldN),0.);
     irradiance+=bounce*reflectedTint;
    }
    ${end}`,
				);
		};
	}
}

async function start() {
	const renderer = new T.WebGLRenderer({ antialias: true });
	renderer.toneMapping = T.ACESFilmicToneMapping;
	renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
	main.prepend(renderer.domElement);
	const scene = new T.Scene();
	const camera = new T.PerspectiveCamera(42, 1, 0.01, 2000);
	const orbit = new OrbitControls(camera, renderer.domElement);
	orbit.enablePan = false;
	orbit.minDistance = 0.68;
	orbit.maxDistance = 7;
	const sun = new T.DirectionalLight(rig.sun.color, rig.sun.intensity);
	const hemi = new T.HemisphereLight(
		rig.hemisphere.sky,
		rig.hemisphere.ground,
		rig.hemisphere.intensity,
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
	scene.background = new T.Color(0x03060b);
	await prepareCoriolisModel();
	const station = buildStationForm("trade", "a", 0, 0, 0);
	station.root.scale.setScalar(STATION_GEOMETRY.trade.coreRadiusKm);
	scene.add(station.root);
	const detail = station.lateDetail!;
	detail.request();
	while (!detail.attached) {
		if (detail.failure) throw detail.failure;
		await new Promise((resolve) => setTimeout(resolve, 40));
	}
	illuminate(station.root.getObjectByName("industrial-coriolis-exterior")!);
	const sphere = new T.SphereGeometry(1, 144, 96);
	const worlds = palettes.map(({ name, warmth, tint }) => {
		const body = buildBodyVisual(
			appearanceFor("planet", "planet-4", warmth, false),
			sphere,
			{ sunColor: rig.sun.color },
		);
		body.group.scale.setScalar(100);
		scene.add(body.group);
		return { name, body, tint: new T.Color().fromArray(tint) };
	});
	let strength = 0,
		mode = 2,
		world = 0,
		held = false,
		spinning = false;
	const poses = [
		[1.12, 0.43, 1.63, 0],
		[-0.22, 0.095, 0.89, 0.4],
		[-1.48, 0.3, -1.6, 0],
		[0.55, 0.35, -1.92, 0],
	];
	function draw() {
		const split = mode === 1 && !held;
		const off = mode === 0 || held;
		el("flux").textContent = (off ? 0 : 100 * strength).toFixed(1) + "%";
		let cut = 0;
		if (split) cut = wipe.valueAsNumber / 100;
		if (off) cut = 1;
		uniforms.splitX.value = renderer.domElement.width * cut;
		el("edge").hidden = !split;
		el("edge").style.left = cut * 100 + "%";
		el("wipeLabel").hidden = mode !== 1;
		fill.position
			.fromArray(rig.fill.direction)
			.applyQuaternion(camera.quaternion);
		renderer.render(scene, camera);
	}
	function update() {
		const angle = phase.valueAsNumber,
			d = distance.valueAsNumber,
			scale = gain.valueAsNumber;
		const dir = sunlight(angle);
		sun.position.set(dir.x, dir.y, dir.z);
		hemi.position.copy(sun.position);
		scene.environmentRotation.set(0, Math.atan2(-dir.z, dir.x), 0);
		const current = worlds[world];
		for (const item of worlds) item.body.group.visible = item === current;
		current.body.group.position.z = d * current.body.group.scale.x;
		current.body.setSunDirection(sun.position, 0.00465);
		const rays = diskLight(d, angle);
		rays.forEach((v, i) => receivers[i].set(v.x, v.y, v.z));
		const tint = uniforms.reflectedTint.value
			.copy(current.tint)
			.multiply(sun.color)
			.multiplyScalar(scale * sun.intensity);
		strength =
			(rays.reduce((sum, v) => sum + v.z, 0) *
				Math.max(tint.r, tint.g, tint.b)) /
			sun.intensity;

		el("host").textContent = current.name + " world";
		el("angle").textContent = angle + "°";
		el("range").textContent = d.toFixed(2) + " R";
		el("gainText").textContent = scale.toFixed(1) + "×";
		draw();
	}
	function group(id: string, action: (i: number) => void) {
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
	const setMode = group("mode", (i) => {
		mode = i;
		draw();
	});
	const setWorld = group("world", (i) => {
		world = i;
		update();
	});
	const view = group("views", (i) => {
		const [x, y, z, target] = poses[i];
		orbit.target.set(0, 0, target);
		orbit.minDistance = i === 1 ? 0.32 : 0.68;
		camera.position.set(x, y, z);
		orbit.update();
		draw();
	});
	group("presets", (i) => {
		phase.value = String([0, 90, 180, 0][i]);
		distance.value = i === 3 ? distance.max : distance.min;
		update();
	});
	for (const input of [gain, phase, distance, wipe])
		input.oninput = () => {
			if (input === phase || input === distance)
				el("presets")
					.querySelectorAll("button")
					.forEach((b) => b.removeAttribute("aria-pressed"));
			update();
		};
	const spin = el("spin");
	let last = 0;
	function frame(now: number) {
		station.spinner.rotation.z += Math.min(100, now - last) * 0.00022;
		last = now;
		draw();
	}
	spin.onclick = () => {
		spinning = !spinning;
		spin.setAttribute("aria-pressed", String(spinning));
		last = performance.now();
		renderer.setAnimationLoop(spinning ? frame : null);
	};
	el("reset").onclick = () => {
		if (spinning) spin.click();
		station.spinner.rotation.z = 0;
		phase.value = phase.defaultValue;
		distance.value = distance.min;
		gain.value = gain.defaultValue;
		wipe.value = wipe.defaultValue;
		phase.dispatchEvent(new Event("input"));
		setMode(2);
		setWorld(0);
		view(0);
	};
	window.addEventListener("keydown", (event) => {
		if (event.code !== "KeyB") return;
		event.preventDefault();
		if (!held) {
			held = true;
			draw();
		}
	});
	function release() {
		if (held) {
			held = false;
			draw();
		}
	}
	window.addEventListener("keyup", (event) => {
		if (event.code === "KeyB") release();
	});
	window.addEventListener("blur", release);
	orbit.addEventListener("change", draw);
	new ResizeObserver(() => {
		camera.aspect = main.clientWidth / main.clientHeight;
		camera.updateProjectionMatrix();
		renderer.setSize(main.clientWidth, main.clientHeight, false);
		draw();
	}).observe(main);
	view(0);
	update();
	el("status").hidden = true;
}
start().catch((error) => {
	el("status").textContent = String(error);
	console.error(error);
});
