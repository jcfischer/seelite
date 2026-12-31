import * as THREE from "three";
import type { CabinId } from "./cockpit-eye";
import { containedFace, type ScreenFrame, screenMount } from "./cockpit-model";
import {
	DRILL_CAMERA,
	drillCameraActive,
	drillCameraOverlay,
	drillCameraPose,
} from "./drill-camera";
import { DrillCameraFeed, type DrillCameraPaint } from "./drill-camera-pass";
import { gpuSources } from "./gpu-sources";
import type { HullCutter } from "./hull";
import type { Vec3 } from "./vec3";

/** What the screen reads off the game: the gate's facts and where the cabin camera stands. */
export interface DrillCameraFrame {
	readonly view: "cockpit" | "chase";
	readonly cabin: CabinId;
	readonly quality: "high" | "low";
	readonly extension: number;
	readonly enabled: boolean;
	readonly cockpit: THREE.Object3D;
	readonly camera: THREE.Camera;
}

/** What a frame that may draw the feed adds: the hull's cutter, the scene and the flown axes. */
export interface DrillCameraDraw extends DrillCameraFrame {
	readonly cutter: HullCutter | undefined;
	readonly renderer: DrillCameraPaint;
	readonly scene: THREE.Object3D;
	readonly ship: THREE.Object3D;
	nose(): Vec3;
	up(): Vec3;
}

const orientFace = (face: THREE.Mesh, frame: ScreenFrame, step: number) => {
	face.rotation.x = -Math.PI / 2;
	face.position.y = frame.widthKm * 0.01 * step;
};

/** The Longwall bridge's drill-camera screen: the feed, its plate and the overlay over it. */
export class DrillCameraScreen {
	active = false;
	frames = -1;
	private overlayKey = "";
	private readonly corner = new THREE.Vector3();

	private constructor(
		readonly feed: DrillCameraFeed,
		readonly plane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>,
		private readonly overlay: {
			ctx: CanvasRenderingContext2D;
			texture: THREE.CanvasTexture;
		},
	) {}

	static build(
		frames: Record<string, ScreenFrame>,
		seat: THREE.Group,
	): DrillCameraScreen | null {
		const frame = frames.drillcam;
		if (!frame) return null;
		const aspect = frame.widthKm / frame.heightKm;
		const fit = containedFace(frame, aspect);
		const height = Math.max(1, Math.round(DRILL_CAMERA.widthTexels / aspect));
		const feed = new DrillCameraFeed(
			DRILL_CAMERA.widthTexels,
			height,
			DRILL_CAMERA.fovDeg,
		);
		const mount = screenMount(frame);
		mount.name = "miner-drillcam-mount";
		const plate = new THREE.Mesh(
			new THREE.PlaneGeometry(fit.widthKm, fit.heightKm),
			new THREE.MeshBasicMaterial({ color: 0x01090b, toneMapped: false }),
		);
		plate.name = "miner-drillcam-plate";
		orientFace(plate, frame, 1);
		mount.add(plate);
		const plane = new THREE.Mesh(
			new THREE.PlaneGeometry(fit.widthKm, fit.heightKm),
			new THREE.MeshBasicMaterial({
				map: feed.target.texture,
				toneMapped: false,
			}),
		);
		plane.name = "miner-drillcam-feed";
		plane.visible = false;
		orientFace(plane, frame, 1.04);
		mount.add(plane);
		const canvas = document.createElement("canvas");
		canvas.width = DRILL_CAMERA.widthTexels;
		canvas.height = height;
		const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
		const texture = new THREE.CanvasTexture(canvas);
		texture.colorSpace = THREE.SRGBColorSpace;
		const overlay = new THREE.Mesh(
			new THREE.PlaneGeometry(fit.widthKm, fit.heightKm),
			new THREE.MeshBasicMaterial({
				map: texture,
				transparent: true,
				depthWrite: false,
				toneMapped: false,
			}),
		);
		overlay.name = "miner-drillcam-overlay";
		orientFace(overlay, frame, 1.08);
		mount.add(overlay);
		seat.add(mount);
		const screen = new DrillCameraScreen(feed, plane, { ctx, texture });
		screen.paint();
		gpuSources.keepDrawn(texture, () => {
			screen.overlayKey = "";
		});
		return screen;
	}

	update(draw: DrillCameraDraw): void {
		const cutter = draw.cutter;
		const active =
			cutter !== undefined &&
			drillCameraActive({
				view: draw.view,
				cabin: draw.cabin,
				quality: draw.quality,
				extension: draw.extension,
				screenVisible: this.screenVisible(draw),
				enabled: draw.enabled,
			});
		if (active && cutter)
			this.feed.render(
				draw.renderer,
				draw.scene,
				draw.ship,
				drillCameraPose(
					draw.ship.position,
					draw.nose(),
					draw.up(),
					cutter,
					draw.extension,
				),
			);
		this.active = active;
		this.frames = this.feed.frames;
		this.plane.visible = active;
		this.paint();
	}

	report(frame: DrillCameraFrame & { readonly fov: number }) {
		return {
			active: this.active,
			frames: this.frames,
			enabled: frame.enabled,
			quality: frame.quality,
			view: frame.view,
			fov: frame.fov,
			cabin: frame.cabin,
			extension: frame.extension,
			screenVisible: this.screenVisible(frame),
			overlay: drillCameraOverlay(this.active, this.shownFrames()),
			target: {
				width: this.feed.target.width,
				height: this.feed.target.height,
			},
		};
	}

	dispose(): void {
		this.feed.dispose();
	}

	private screenVisible(frame: DrillCameraFrame): boolean {
		frame.cockpit.updateMatrixWorld(true);
		frame.camera.updateMatrixWorld(true);
		const p = this.plane.getWorldPosition(this.corner).project(frame.camera);
		return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z >= -1 && p.z <= 1;
	}

	private shownFrames(): number {
		return this.active ? Math.floor(this.frames / 30) * 30 : 0;
	}

	private paint(): void {
		const shown = this.shownFrames();
		const overlay = drillCameraOverlay(this.active, shown);
		const key = `${this.active}:${shown}`;
		if (key === this.overlayKey) return;
		this.overlayKey = key;
		const { ctx, texture } = this.overlay;
		const { width: w, height: h } = ctx.canvas;
		ctx.clearRect(0, 0, w, h);
		ctx.textAlign = "left";
		ctx.fillStyle = "#d8f6ff";
		ctx.font = "26px Menlo, monospace";
		ctx.fillText(overlay.title, 20, 40);
		if (this.active) {
			ctx.textAlign = "right";
			ctx.fillStyle = "#9fb7c0";
			ctx.font = "22px Menlo, monospace";
			ctx.fillText(overlay.line, w - 20, h - 18);
		} else {
			ctx.textAlign = "center";
			ctx.fillStyle = "#ffb347";
			ctx.font = "46px Menlo, monospace";
			ctx.fillText(overlay.line, w / 2, h / 2 + 16);
		}
		texture.needsUpdate = true;
	}
}
