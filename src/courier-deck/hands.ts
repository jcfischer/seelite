import { Raycaster, Vector2, type Group, type PerspectiveCamera } from "three";
const axes = () => ({ pitch: 0, yaw: 0, roll: 0, trim: 0 });
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
export function dragInput(part: string, x: number, y: number) {
	const out = axes();
	if (part === "stick") {
		out.pitch = clamp(y);
		out.roll = clamp(x);
	}
	if (part === "lever" || part === "panelThrottle") out.trim = clamp(-y);
	if (part === "pedalL" || part === "pedalR")
		out.yaw = clamp(x + (part === "pedalL" ? y : -y));
	return out;
}
export class FlightHands {
	private drag?: {
		part: string;
		x: number;
		y: number;
		id: number;
		start: number;
	};
	private camera?: PerspectiveCamera;
	private mesh?: Group;
	input = axes();
	private level = 0;
	private pending: number | null = null;
	takeThrottle() {
		const t = this.pending;
		this.pending = null;
		return t;
	}
	bind(camera: PerspectiveCamera, mesh: Group, level: number) {
		this.level = level;
		this.camera = camera;
		this.mesh = mesh;
	}
	release(cancel = true) {
		if (cancel) this.pending = null;
		this.drag = undefined;
		this.input = axes();
	}
	constructor(surface: HTMLElement) {
		surface.onpointerdown = (e) => {
			if (
				!this.camera ||
				!this.mesh ||
				this.drag ||
				e.target !== surface ||
				e.button !== 0
			)
				return;
			const ray = new Raycaster();
			ray.setFromCamera(
				new Vector2(
					(e.clientX * 2) / innerWidth - 1,
					1 - (e.clientY * 2) / innerHeight,
				),
				this.camera,
			);
			const hit = ray.intersectObject(this.mesh)[0];
			if (!hit) return;
			let group = hit.object;
			while (group.parent && group.parent !== this.mesh) group = group.parent;
			if (
				!["lever", "panelThrottle", "stick", "pedalL", "pedalR"].includes(
					group.name,
				)
			)
				return;
			this.drag = {
				part: group.name,
				start: this.level,
				x: e.clientX,
				y: e.clientY,
				id: e.pointerId,
			};
			surface.setPointerCapture(e.pointerId);
		};
		surface.onpointermove = (e) => {
			const d = this.drag;
			if (!d || e.pointerId !== d.id) return;
			const travel = innerHeight * (d.part === "panelThrottle" ? 0.075 : 0.12);
			if (d.part === "lever" || d.part === "panelThrottle")
				this.pending = Math.max(
					0,
					Math.min(1, d.start + (d.y - e.clientY) / travel),
				);
			this.input = dragInput(
				d.part,
				(e.clientX - d.x) / travel,
				(e.clientY - d.y) / travel,
			);
		};
		surface.onpointerup =
			surface.onpointercancel =
			surface.onlostpointercapture =
				(e) => {
					if (this.drag?.id === e.pointerId)
						this.release(e.type !== "pointerup");
				};
		window.addEventListener("blur", () => this.release());
		document.addEventListener("visibilitychange", () => this.release());
	}
}
