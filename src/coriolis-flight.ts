/** Default Coriolis: authored exterior with production berths and navigation fittings. */
import * as THREE from "three";
import {
	applyStationKeyLight,
	exposeStationMaterial,
	exposeStationMaterials,
} from "./station-light";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { sharedImagePlugin } from "./shared-image";
import { loadingPanel, loadRequiredModels } from "./model-load-view";
import type { ModelLoader, ModelProgressListener } from "./model-progress";
import {
	buildCoriolisNavigation,
	coriolisMounts,
	installCoriolisBuilder,
	setStationDetail,
	type StationFixture,
	stationSilhouetteKm,
	type StationMesh,
} from "./station-mesh";
import { STATION_GEOMETRY } from "./station";
import { stationInterior } from "./station-interior";
import { buildStationInterior, NAMEPLATE_NAME } from "./station-interior-mesh";
import { buildCoriolisBraces } from "./coriolis-braces";
import { bindCoriolisWeatheredSteel } from "./coriolis-weathered-steel";
import { shared, disposeSubtree } from "./gpu-teardown";
import { StationPlanetshine } from "./station-planetshine";
import { CORIOLIS_DETAIL_GLB_URL, CORIOLIS_GLB_URL } from "./model-urls";

/** Principal ruling: https://github.com/jcfischer/seelite/issues/1142 */
export const CORIOLIS_PAINT_LIFT = 2.3;
/** https://github.com/jcfischer/seelite/issues/1219, https://github.com/jcfischer/seelite/issues/1231 */
export const CORIOLIS_BUMP_SCALE = 0.022;

/** The principal's ruling of 2026-11-09 keeps the prototype's albedo bump on the
 * authored Coriolis at Porter's scale; three normalises the surface derivatives,
 * so the figure carries from the authored model's metres into the world units the
 * station is drawn in. */
export function applyAlbedoBump(material: THREE.MeshStandardMaterial) {
	const map = material.map;
	if (!map) return;
	if (material.bumpMap === map && material.bumpScale === CORIOLIS_BUMP_SCALE)
		return;
	material.bumpMap = map;
	material.bumpScale = CORIOLIS_BUMP_SCALE;
	material.needsUpdate = true;
}
export function standardMaterials(root: THREE.Object3D) {
	const materials = new Set<THREE.MeshStandardMaterial>();
	root.traverse((o) => {
		if (o instanceof THREE.Mesh)
			for (const m of Array.isArray(o.material) ? o.material : [o.material])
				if (m instanceof THREE.MeshStandardMaterial) materials.add(m);
	});
	return materials;
}

const CORIOLIS_FLOOD_GAIN = 1.75;

function buildSlotFrames() {
	const { aperture, aperturePlaneKm } = STATION_GEOMETRY.trade;
	const railWidthKm = 0.0005;
	const railDepthKm = 0.002;
	const halfWidth = aperture.widthKm / 2;
	const halfHeight = aperture.heightKm / 2;
	const depthsKm = [0.012, 0.024, 0.034];
	const finishes = [
		{ offsetKm: -0.001, color: new THREE.Color(0x151923) },
		{ offsetKm: 0.001, color: new THREE.Color(0x978b75) },
	];
	const frames = new THREE.InstancedMesh(
		new THREE.BoxGeometry(),
		new THREE.MeshBasicMaterial({
			polygonOffset: true,
			polygonOffsetFactor: -12,
			polygonOffsetUnits: -64,
		}),
		depthsKm.length * finishes.length * 4,
	);
	frames.name = "coriolis-slot-frames";
	const matrix = new THREE.Matrix4();
	let index = 0;
	for (const depth of depthsKm) {
		for (const { offsetKm, color } of finishes) {
			const z = aperturePlaneKm - depth + offsetKm;
			for (const side of [-1, 1]) {
				matrix.makeScale(railWidthKm, aperture.heightKm, railDepthKm);
				matrix.setPosition(side * (halfWidth + railWidthKm / 2), 0, z);
				frames.setMatrixAt(index, matrix);
				frames.setColorAt(index++, color);

				matrix.makeScale(aperture.widthKm, railWidthKm, railDepthKm);
				matrix.setPosition(0, side * (halfHeight + railWidthKm / 2), z);
				frames.setMatrixAt(index, matrix);
				frames.setColorAt(index++, color);
			}
		}
	}
	return frames;
}

export type IndustrialCoriolisBuilder = ((
	berthSeed: number,
	color: number,
) => StationMesh) & {
	addDetail(detail: THREE.Group): void;
};

export const DETAIL_RETRY_MS = 10_000;

export function createIndustrialCoriolisBuilder(
	template: THREE.Group,
	fetchDetail?: () => Promise<THREE.Group>,
	now: () => number = () => performance.now(),
): IndustrialCoriolisBuilder {
	const materials = standardMaterials(template);
	const divisor = exposeStationMaterials(materials);
	for (const m of materials) applyAlbedoBump(m);
	const byName = new Map([...materials].map((m) => [m.name, m]));
	const maps = new Map<string, THREE.Texture>();
	for (const m of materials) if (m.map) maps.set(m.map.name, m.map);
	let detail: THREE.Group | undefined;
	let pending = false;
	let failure: unknown;
	let retryAt = 0;
	const requestDetail = () => {
		if (detail || pending || !fetchDetail || now() < retryAt) return;
		pending = true;
		fetchDetail().then(
			(scene) => {
				pending = false;
				failure = undefined;
				addDetail(scene);
			},
			(error) => {
				pending = false;
				failure = error;
				retryAt = now() + DETAIL_RETRY_MS;
				console.warn("Coriolis scale detail failed to load", error);
			},
		);
	};
	const live = new Map<StationMesh, THREE.Object3D>();
	const attach = (mesh: StationMesh, exterior: THREE.Object3D) => {
		if (!detail) return;
		for (const part of detail.children) {
			const copy = part.clone(true);
			mesh.planetshine?.bind(copy);
			exterior.add(copy);
			copy.traverse((o) => {
				if (o.userData.minDetail) mesh.accessories.push(o);
			});
		}
		exterior.updateMatrixWorld(true);
		setStationDetail(mesh, mesh.detail);
	};
	// https://github.com/jcfischer/seelite/issues/1142
	const palettes = new Map<string, THREE.MeshStandardMaterial>();
	// One loaded asset for this page, retained across system changes.
	template.name = "industrial-coriolis-exterior";
	template.traverse((o) => {
		if (o instanceof THREE.Mesh) {
			shared(o.geometry);
			for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
				shared(m);
				for (const value of Object.values(m))
					if (value instanceof THREE.Texture) shared(value);
			}
		}
	});
	const placed = template.clone(true);
	placed.scale.setScalar(0.001);
	const navigationMounts = coriolisMounts(placed);
	const braces = buildCoriolisBraces(byName);
	const build = (berthSeed: number, _color: number): StationMesh => {
		const exterior = template.clone(true);
		if (braces) exterior.add(braces.clone());
		exterior.scale.setScalar(0.001);
		exterior.traverse((o) => {
			if (
				!(o instanceof THREE.Mesh) ||
				!(o.material instanceof THREE.MeshStandardMaterial) ||
				!o.name.startsWith("ceramic-steel-")
			)
				return;
			const key = o.material.uuid;
			let paint = palettes.get(key);
			if (!paint) {
				paint = shared(o.material.clone());
				paint.color.multiplyScalar(CORIOLIS_PAINT_LIFT);
				paint.roughness = Math.max(paint.roughness, 0.82);
				applyStationKeyLight(paint);
				palettes.set(key, paint);
			}
			o.material = paint;
			if (o.name === "ceramic-steel-0") o.name = "core";
		});
		const planetshine = new StationPlanetshine();
		planetshine.bind(exterior);
		bindCoriolisWeatheredSteel(exterior);
		const spinner = new THREE.Group();
		spinner.name = "industrial-coriolis-spinner";
		const geometry = STATION_GEOMETRY.trade;
		const interior = stationInterior(
			"trade",
			geometry.aperturePlaneKm,
			berthSeed,
		);
		// Recess only the rendered mouth; berth coordinates remain the sim's.
		const bay = buildStationInterior(
			"trade",
			interior,
			0.03,
			berthSeed,
			CORIOLIS_FLOOD_GAIN,
		);
		const fixtures: StationFixture[] = [];
		const aperture = buildCoriolisNavigation(fixtures, navigationMounts);
		aperture.add(bay, buildSlotFrames());
		spinner.add(exterior, aperture);
		exterior.traverse((o) => {
			if (o.name === "habitation-amber") {
				o.name = "windows";
				o.userData.minDetail = "reduced";
			}
		});
		const km = new THREE.Group();
		km.name = "km";
		km.scale.setScalar(1 / geometry.coreRadiusKm);
		km.add(spinner);
		const root = new THREE.Group();
		root.add(km);
		const nameplates: THREE.Mesh[] = [];
		const accessories: THREE.Object3D[] = [];
		root.traverse((o) => {
			if (o.userData.minDetail) accessories.push(o);
			if (o.name === NAMEPLATE_NAME && o instanceof THREE.Mesh)
				nameplates.push(o);
		});
		const mesh: StationMesh = {
			root,
			spinner,
			type: "trade",
			formId: "a",
			silhouetteKm: stationSilhouetteKm("trade", "a"),
			detail: "full",
			fixtures,
			accessories,
			nameplates,
			greebles: [],
			dispose: () => {
				live.delete(mesh);
				disposeSubtree(root);
			},
			planetshine,
			lateDetail: {
				request: requestDetail,
				get attached() {
					return detail !== undefined;
				},
				get failure() {
					return failure;
				},
			},
		};
		if (detail) attach(mesh, exterior);
		else live.set(mesh, exterior);
		return mesh;
	};
	const addDetail = (scene: THREE.Group) => {
		if (detail) return;
		scene.traverse((o) => {
			if (!(o instanceof THREE.Mesh)) return;
			o.castShadow = true;
			o.receiveShadow = true;
			shared(o.geometry);
			const own = o.material as THREE.MeshStandardMaterial;
			const base = byName.get(own.name);
			if (base) {
				o.material = base;
				return;
			}
			exposeStationMaterial(own, divisor);
			const map = maps.get(own.userData.baseColorMap);
			if (map) {
				own.map = map;
				own.needsUpdate = true;
			}
			applyAlbedoBump(own);
			byName.set(own.name, shared(own));
		});
		detail = scene;
		for (const [mesh, exterior] of live) attach(mesh, exterior);
		live.clear();
	};
	return Object.assign(build, { addDetail });
}

async function loadIndustrialStationBuilder(
	onProgress?: ModelProgressListener,
) {
	const gltf = await new GLTFLoader()
		.setMeshoptDecoder(MeshoptDecoder)
		.register(sharedImagePlugin())
		.loadAsync(CORIOLIS_GLB_URL, onProgress);
	gltf.scene.traverse((o) => {
		if (o instanceof THREE.Mesh) {
			o.castShadow = true;
			o.receiveShadow = true;
		}
	});
	return createIndustrialCoriolisBuilder(gltf.scene, async () => {
		const loaded = await new GLTFLoader()
			.setMeshoptDecoder(MeshoptDecoder)
			.loadAsync(CORIOLIS_DETAIL_GLB_URL);
		return loaded.scene;
	});
}

let ready: Promise<void> | undefined;
/** Required when the home exterior or postcard frame draws trade/a; otherwise
 * the session queue installs this behind the procedural stand-in. `onProgress` hears the download this call starts; a call that
 * finds one already started or done hears nothing, and the boot's tracker
 * counts it on resolve (`model-progress.ts`). */
export function prepareCoriolisModel(
	onProgress?: ModelProgressListener,
): Promise<void> {
	return (ready ??= loadIndustrialStationBuilder(onProgress)
		.then(installCoriolisBuilder)
		.catch((error) => {
			ready = undefined;
			throw error;
		}));
}

/** Workbench loading panel. Game and postcard boot select their required
 * model IDs in main.ts instead of unconditionally requiring a Coriolis. */
export function prepareCoriolisPage(
	also: readonly ModelLoader[] = [],
): Promise<void> {
	return loadRequiredModels(
		[prepareCoriolisModel, ...also],
		loadingPanel(also.length ? "game" : "station"),
	);
}
