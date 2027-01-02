import { STATION_GEOMETRY } from "./station";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
	MERIDIAN_HUB_RADIUS_KM,
	MERIDIAN_HUB_Z,
	MERIDIAN_BRIDGE_Z,
	MERIDIAN_CENTER_Z,
	MERIDIAN_LENGTH_KM,
	MERIDIAN_OFFSET_KM,
	MERIDIAN_RADIUS_KM,
	type MeridianSide,
	meridianPhase,
} from "./meridian";

type XYZ = [number, number, number];
function batch(group: T.Group) {
	group.updateMatrixWorld(true);
	const groups = new Map<T.Material, T.BufferGeometry[]>();
	group.traverse((m) => {
		if (!(m instanceof T.Mesh)) return;
		const parts = groups.get(m.material) ?? [];
		parts.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
		groups.set(m.material, parts);
	});
	group.clear();
	for (const [mat, geos] of groups) {
		const mesh = new T.Mesh(mergeGeometries(geos), mat);
		mesh.name = mat.name || "meridian-batch";
		group.add(mesh);
	}
}
const tau = 2 * Math.PI;
function meridianMaterials() {
	let seed = 1104;
	function rand() {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	}
	function texture(
		w: number,
		h: number,
		draw: (c: CanvasRenderingContext2D) => void,
	) {
		if (typeof document === "undefined") return new T.Texture();
		const c = document.createElement("canvas");
		const scale = w >= 2048 ? 0.5 : 1;
		c.width = w * scale;
		c.height = h * scale;
		const ctx = c.getContext("2d")!;
		ctx.scale(scale, scale);
		draw(ctx);
		const map = new T.CanvasTexture(c);
		map.colorSpace = T.SRGBColorSpace;
		map.anisotropy = 8;
		return map;
	}
	function surface(map: T.Texture, bumpScale = 0.004) {
		return new T.MeshStandardMaterial({
			map,
			bumpMap: map,
			bumpScale,
			roughness: 0.68,
			metalness: 0.29,
		});
	}
	const skin = surface(
		texture(3072, 4096, (c) => {
			c.fillStyle = "#38424a";
			c.fillRect(0, 0, 3072, 4096);
			for (let x = 0; x < 3072; x += 32)
				for (let y = 0; y < 4096; y += 64) {
					let k = 130 + rand() * 55;
					if (x % 512 < 128) k *= 0.52;
					c.fillStyle = "rgb(" + k + "," + (k + 4) + "," + (k + 6) + ")";
					c.fillRect(x, y, 31, 63);
					for (let j = 0; j < 9; j++) {
						c.fillStyle = rand() < 0.6 ? "#15253426" : "#ffeed71e";
						c.fillRect(
							x + rand() * 24,
							y + rand() * 45,
							rand() * 8,
							rand() * 18,
						);
					}
				}
			for (let x = 0; x < 3072; x += 512) {
				for (let j = 0; j < 2; j++) {
					const a = x + 144 + j * 304;
					c.fillStyle = "#25333e";
					c.fillRect(a, 0, 34, 4096);
					for (let y = 0; y < 4096; y += 6) {
						c.fillStyle = rand() < 0.1 ? "#ffe4a1" : "#607681";
						c.fillRect(a + 2, y, 29, 3);
					}
				}
				for (let y of [64, 3984, 1920]) {
					c.fillStyle = "#b94c1b";
					c.fillRect(x, y, 512, 48);
				}
			}
		}),
	);
	const glazing = texture(3072, 4096, (c) => {
		for (let x = 0; x < 3072; x += 512) {
			c.fillStyle = "#081725";
			c.fillRect(x, 0, 128, 4096);
			for (let i = 0; i < 128; i += 16)
				for (let y = 0; y < 4096; y += 16) {
					const k = rand();
					c.fillStyle =
						k < 0.08
							? "#ffcc76"
							: "hsl(" +
								(183 + rand() * 22) +
								" 57% " +
								(25 + rand() * 42) +
								"%)";
					c.fillRect(x + i + 1, y + 1, 14, 13);
				}
		}
	});
	skin.name = "meridian-shell";
	skin.emissiveMap = glazing;
	skin.emissive.setScalar(1.3);
	function cap(id: string) {
		return surface(
			texture(2048, 2048, (c) => {
				c.translate(1024, 1024);
				c.fillStyle = "#162532";
				c.fillRect(-1024, -1024, 2048, 2048);
				for (let j = 0; j < 120; j++) {
					c.rotate(tau / 120);
					for (let r = 190; r < 1020; r += 24) {
						const k = rand() * 60 + 106;
						c.strokeStyle = "rgb(" + k + "," + (k + 8) + "," + (k + 10) + ")";
						if (j % 10 === 0 || r > 910) c.strokeStyle = "#48515b";
						if (j < 8 && r > 500) c.strokeStyle = "#f37327";
						c.lineWidth = 22;
						c.beginPath();
						c.arc(0, 0, r, 0, 0.05);
						c.stroke();
						if (rand() < 0.27) {
							c.strokeStyle = "#ffda90";
							c.lineWidth = 3;
							c.stroke();
						}
					}
				}
				c.fillStyle = "#21303c";
				c.fillRect(-249, -883, 498, 273);
				c.fillStyle = "#f2eadd";
				c.font = "bold 270px Helvetica";
				c.textAlign = "center";
				c.fillText(id, 0, -650);
			}),
		);
	}
	const plates = surface(
		texture(1024, 256, (c) => {
			c.fillStyle = "#2b3641";
			c.fillRect(0, 0, 1024, 256);
			for (let x = 0; x < 1024; x += 64)
				for (let y = 0; y < 256; y += 32) {
					const v = 94 + rand() * 93;
					c.fillStyle = "rgb(" + v + "," + (v + 5) + "," + (v + 9) + ")";
					if (x === 64 || x === 896) c.fillStyle = "#e26924";
					c.fillRect(x, y, 63, 31);
					c.fillStyle = "#273440";
					if (rand() < 0.55) c.fillRect(x + 4, y + 6, 21, 5);
					for (let j = 0; j < 9; j++) {
						c.fillStyle = "#faf4da35";
						c.fillRect(x + rand() * 56, y + rand() * 24, 7, 4);
					}
				}
		}),
		0.00035,
	);

	const capSeed = seed;
	return (side: MeridianSide) => {
		seed = capSeed;
		const shell = skin.clone();
		shell.map = shell.bumpMap = skin.map!.clone();
		shell.emissiveMap = glazing.clone();
		const panels = plates.clone();
		panels.map = panels.bumpMap = plates.map!.clone();
		return { skin: shell, plates: panels, end: cap(side === -1 ? "01" : "02") };
	};
}
export interface MeridianPaint {
	make?: ReturnType<typeof meridianMaterials>;
}
export function buildMeridian(side: MeridianSide, paint: MeridianPaint = {}) {
	const { skin, plates, end } = (paint.make ??= meridianMaterials())(side);
	const fixed = new T.Group();
	const steel = new T.MeshStandardMaterial({
			color: 0x526374,
			metalness: 0.47,
			roughness: 0.54,
		}),
		chalk = new T.MeshStandardMaterial({ color: 0xbfc4c7 }),
		oxide = new T.MeshStandardMaterial({ color: 0xe26121 }),
		dark = new T.MeshStandardMaterial({ color: 0x172332 }),
		lamp = new T.MeshBasicMaterial({ color: 0xffda86 }),
		blue = new T.MeshBasicMaterial({ color: 0x77ffff });
	const unit = new T.BoxGeometry();
	function mesh(
		parent: T.Group,
		geo: T.BufferGeometry,
		mat: T.Material,
		pos: XYZ,
	) {
		const m = new T.Mesh(geo, mat);
		parent.add(m);
		m.position.set(...pos);
		return m;
	}
	function box(parent: T.Group, mat: T.Material, pos: XYZ, size: XYZ) {
		const m = mesh(parent, unit, mat, pos);
		m.scale.set(...size);
		return m;
	}
	function tube(
		parent: T.Group,
		mat: T.Material,
		r: number,
		z: number,
		len: number,
	) {
		const m = mesh(parent, new T.CylinderGeometry(r, r, len, 128), mat, [
			0,
			0,
			z,
		]);
		m.rotation.x = Math.PI / 2;
		return m;
	}
	function ring(
		parent: T.Group,
		mat: T.Material,
		r: number,
		z: number,
		width: number,
	) {
		mesh(parent, new T.TorusGeometry(r, width, 4, 80), mat, [0, 0, z]);
	}
	const body = new T.Group();
	tube(body, skin, MERIDIAN_RADIUS_KM, 0, MERIDIAN_LENGTH_KM);
	for (let z = -15; z <= 15; z += 1.5) {
		ring(body, steel, 3, z, 0.042);
		ring(body, chalk, 3.02, z, 0.028);
		if (z % 6 === 0) ring(body, oxide, 3.013, z + 0.07, 0.038);
	}

	for (let s of [-1, 1]) {
		const face = new T.Group();
		body.add(face);
		face.rotation.y = s > 0 ? 0 : Math.PI;
		mesh(face, new T.CircleGeometry(3, 144), end, [0, 0, 15.012]);
		for (let r of [0.73, 1.1, 1.9, 2.75, 2.95])
			ring(face, steel, r, 15.022, 0.028);
		for (let i = 0; i < 12; i++) {
			const a = (i * tau) / 12;
			box(
				face,
				i === 0 ? oxide : chalk,
				[1.76 * Math.cos(a), 1.76 * Math.sin(a), 15.04],
				[2.33, 0.045, 0.066],
			).rotation.z = a;
		}
		tube(face, dark, 0.72, 15.12, 0.22);
		ring(face, oxide, 0.65, 15.232, 0.035);
		buildHub(s, face.rotation.y);
	}
	function buildHub(s: number, rotation: number) {
		const hub = new T.Group();
		hub.rotation.y = rotation;
		fixed.add(hub);
		tube(hub, plates, MERIDIAN_HUB_RADIUS_KM, MERIDIAN_HUB_Z, 0.75);

		const plane = STATION_GEOMETRY.trade.aperturePlaneKm - MERIDIAN_CENTER_Z;
		if (s < 0) tube(hub, dark, 0.41, 16.23, 0.62);
		else {
			const z = plane - 0.004;
			const sideWall = new T.CylinderGeometry(
				0.41,
				0.41,
				z - 15.92,
				96,
				1,
				true,
			);
			mesh(hub, sideWall, dark, [0, 0, (z + 15.92) / 2]).rotation.x =
				Math.PI / 2;
			mesh(hub, new T.RingGeometry(0.18, 0.41, 96), steel, [0, 0, z]);
			const { widthKm, heightKm } = STATION_GEOMETRY.trade.aperture;
			for (const sign of [-1, 1]) {
				box(
					hub,
					plates,
					[0, sign * (0.1 + heightKm / 4), z],
					[0.4, 0.2 - heightKm / 2, 0.014],
				);
				box(
					hub,
					plates,
					[sign * (0.1 + widthKm / 4), 0, z],
					[0.2 - widthKm / 2, heightKm, 0.014],
				);
				box(hub, blue, [0, sign * 0.084, z + 0.009], [0.35, 0.005, 0.003]);
				for (let k = -8; k <= 8; k++)
					box(
						hub,
						lamp,
						[k * 0.021, sign * 0.15, z + 0.01],
						[0.009, 0.004, 0.005],
					);
			}
		}
		const faceZ = s > 0 ? plane - 0.004 : 16.565;
		for (let j = 0; j < 48; j++) {
			const a = (j * tau) / 48;
			const arm = new T.Group();
			hub.add(arm);
			arm.rotation.z = a;
			box(
				arm,
				j % 6 === 0 ? oxide : chalk,
				[0.414, 0, faceZ - 0.315],
				[0.038, 0.048, 0.48],
			);
			for (let k = 0; k < 4; k++)
				box(
					arm,
					k === 0 ? blue : lamp,
					[0.435, 0, faceZ - 0.46 + k * 0.09],
					[0.006, 0.034, 0.006],
				);
			box(arm, steel, [0.328, 0, faceZ - 0.005], [0.152, 0.04, 0.047]);
		}
		ring(hub, chalk, 0.4, faceZ, 0.014);
		ring(hub, oxide, 0.257, faceZ, 0.021);
	}
	buildBridges();
	function buildBridges() {
		function rod(a: XYZ, b: XYZ, mat: T.Material, width: number) {
			const v = new T.Vector3(...a),
				w = new T.Vector3(...b);
			const m = box(fixed, mat, v.clone().lerp(w, 0.5).toArray(), [
				width,
				width,
				v.distanceTo(w),
			]);
			m.lookAt(w);
		}
		for (let s of [-1, 1]) {
			for (let q of [-1, 1]) {
				const z = MERIDIAN_BRIDGE_Z * s + 0.126 * q;
				for (let p of [-1, 1]) {
					const y = 0.29 * p;
					rod([0, y, z], [-side * MERIDIAN_OFFSET_KM, y, z], chalk, 0.032);
					for (let j = 0; j < 13; j++) {
						const step = (-side * MERIDIAN_OFFSET_KM) / 13;
						const x = j * step;
						rod([x, y, z], [x + step, 0, z], steel, 0.021);
						rod([x, y, z], [x + step, y, z - 0.252 * q], steel, 0.013);
					}
				}
				rod([0, 0, z], [-side * MERIDIAN_OFFSET_KM, 0, z], oxide, 0.057);
			}
		}
	}
	batch(body);
	batch(fixed);
	body.name = "meridian-rotor";
	const root = new T.Group();
	root.name = "meridian";
	root.position.z = MERIDIAN_CENTER_Z;
	root.add(fixed, body);
	return {
		side,
		root,
		update(time: number, distance: number, quality: string) {
			body.rotation.z = meridianPhase(side, time);
			const detail = distance < (quality === "high" ? 180 : 100);
			for (const child of body.children)
				if (child instanceof T.Mesh)
					child.visible =
						detail || child.material === skin || child.material === end;
			for (const child of fixed.children)
				if (child instanceof T.Mesh)
					child.visible =
						detail ||
						child.material === plates ||
						child.material === chalk ||
						child.material === dark;
		},
	};
}
