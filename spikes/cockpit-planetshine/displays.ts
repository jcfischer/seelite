import { Group } from "three";
import type { ScreenFrame } from "../../src/cockpit-model";
import { cockpitCanvasFace } from "../../src/cockpit-text";

const readings: Record<string, string[]> = {
	flight: ["FLIGHT", "218 m/s", "ASSIST   ON"],
	systems: ["SYSTEMS", "SHIELDS   100%"],
	target: ["TARGET", "ORBITAL", "RANGE   31.6 km", "CLOSING   18 m/s"],
	fallback: ["COURIER    /    LOCAL", "APPROACH"],
	"notices+lasers": ["WEAPONS SAFE", "LASER   STANDBY"],
	"ore+survey": ["SURVEY   /   IDLE"],
};
export function instruments(screens: Record<string, ScreenFrame>) {
	const group = new Group();
	for (const [name, frame] of Object.entries(screens)) {
		const width = 768,
			height = Math.round((width * frame.heightKm) / frame.widthKm);
		const { ctx, mount } = cockpitCanvasFace({ name, frame, width, height });
		group.add(mount);
		ctx.fillStyle = "#031419";
		ctx.fillRect(0, 0, width, height);
		ctx.lineWidth = 5;
		ctx.strokeStyle = "#26727c";
		ctx.strokeRect(9, 9, width - 18, height - 18);
		if (name === "radar") {
			ctx.translate(width / 2, height / 2);
			for (const fraction of [0.25, 0.5, 0.75, 1]) {
				ctx.beginPath();
				ctx.ellipse(
					0,
					0,
					width * 0.44 * fraction,
					height * 0.36 * fraction,
					0,
					0,
					Math.PI * 2,
				);
				ctx.stroke();
			}
			for (const sign of [-1, 1]) {
				ctx.beginPath();
				ctx.moveTo(0, 0);
				ctx.lineTo(sign * width * 0.29, -height * 0.28);
				ctx.stroke();
			}
			for (const [x, y, h] of [
				[-175, 29, 84],
				[122, -60, 54],
				[65, 72, 48],
			]) {
				ctx.fillStyle = "#f7b34d";
				ctx.fillRect(x, y - h, 4, h);
				ctx.fillRect(x - 9, y - h, 22, 14);
			}
			ctx.fillStyle = "#b5ffff";
			ctx.fillRect(-14, -5, 28, 10);
		} else {
			const rows = readings[name] ?? [name.toUpperCase()];
			rows.forEach((row, i) => {
				const size = Math.min(i === 1 ? 78 : 45, height / (rows.length + 1));
				ctx.font = "600 " + size + "px monospace";
				ctx.fillStyle = i === 1 ? "#d4faff" : "#55c6d4";
				ctx.textBaseline = "middle";
				ctx.fillText(row, 36, (height * (i + 0.5)) / rows.length, width - 72);
			});
		}
	}
	return group;
}
