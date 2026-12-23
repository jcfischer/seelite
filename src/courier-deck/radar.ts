import type { ScannerContact } from "../cockpit";
import type { DisplayContact } from "../display-contact";

export const radarKeys = [
	"ZOOM",
	"RNG−",
	"RNG+",
	"TRACK",
	"FILTER",
	"MODE",
	"RESET",
];
const filters = ["ALL", "SHIPS", "THREATS", "NAV"];
export type RadarData = {
	contacts: ScannerContact[];
	traffic: readonly Pick<DisplayContact, "id" | "kind" | "scannerClass">[];
	range: number;
	project: (radius: number) => ScannerContact[];
};
export class Radar {
	private step = 0;
	tracking = false;
	filter = 0;
	top = false;
	private points: { x: number; y: number; id: string }[] = [];
	private last = "";
	private selected?: string;
	private readonly maxStep = 4;
	press(i: number) {
		if (i === 1 || i === 2) {
			this.tracking = false;
			this.step = Math.min(
				this.maxStep,
				Math.max(0, this.step + (i === 1 ? 1 : -1)),
			);
		}
		if (i === 3) this.tracking = !this.tracking;
		if (i === 4) this.filter = (this.filter + 1) % filters.length;
		if (i === 5) this.top = !this.top;
		if (i === 6) {
			this.step = 0;
			this.tracking = false;
			this.filter = 0;
			this.top = false;
		}
	}
	radius(range: number, target?: number) {
		if (this.tracking) {
			this.step = 0;
			if (target !== undefined)
				while (
					this.step < this.maxStep &&
					target * 1.15 <= range / 10 ** (this.step + 1)
				)
					this.step++;
		}
		return range / 10 ** this.step;
	}
	private visible(p: ScannerContact, traffic: RadarData["traffic"]) {
		if (p.selected || !this.filter) return true;
		const c = traffic.find((t) => t.id === p.id);
		if (this.filter === 1) return c?.kind === "ship";
		if (this.filter === 2) return c?.scannerClass === "hostile";
		return !c || c.kind === "station" || c.kind === "relay";
	}
	plot(data: RadarData) {
		const selected = data.contacts.find((c) => c.selected);
		const radius = this.radius(data.range, selected?.distanceKm);
		const contacts =
			radius === data.range ? data.contacts : data.project(radius);
		return {
			radius,
			selected,
			rows: contacts.filter((p) => this.visible(p, data.traffic)),
		};
	}
	pick(e: MouseEvent) {
		const rects = document.querySelectorAll<SVGRectElement>("#tracks rect");
		const hits = this.points
			.map((p, i) => {
				const box = rects[i].getBoundingClientRect();
				const distance = Math.hypot(
					e.clientX - box.x - box.width / 2,
					e.clientY - box.y - box.height / 2,
				);
				return { id: p.id, distance };
			})
			.filter((p) => p.distance <= 18);
		if (!hits.length) return;
		const nearest = Math.min(...hits.map((h) => h.distance));
		const group = hits.filter((h) => h.distance <= nearest + 9);
		const current = group.findIndex((point) => point.id === this.selected);
		if (current < 0) return group.find((h) => h.distance === nearest)?.id;
		return group[(current + 1) % group.length].id;
	}
	draw(data: RadarData, focused: boolean) {
		const { radius, selected, rows } = this.plot(data);
		const text = (id: string, value: string) => {
			const node = document.getElementById(id)!;
			if (node.textContent !== value) node.textContent = value;
		};
		const states = [
			focused,
			this.step > 0,
			false,
			this.tracking,
			this.filter !== 0,
			this.top,
			false,
		];
		states.forEach((on, i) => {
			const button = document.getElementById("radar" + i)!;
			button.setAttribute("aria-current", String(on));
			button.toggleAttribute(
				"disabled",
				(i === 1 && this.step === this.maxStep && !this.tracking) ||
					(i === 2 && this.step === 0 && !this.tracking),
			);
		});
		text("scopeRange", radius.toLocaleString("en-US") + " KM");
		text("contacts", rows.length + " TRACKS");
		if (focused) {
			text("phase", (this.top ? "PLAN" : "3D") + " · " + filters[this.filter]);
			const track = selected ? "TRACK" : "NO TRACK";
			text("charge", this.tracking ? track : "MANUAL");
		}
		const grid = document.querySelector("#scopePlate > g")!;
		const scale = this.top ? "scale(.4 .78)" : "scale(1 .75)";
		if (grid.getAttribute("transform") !== scale)
			grid.setAttribute("transform", scale);
		this.selected = selected?.id;
		this.points = [];
		const tracks = rows
			.map((p) => {
				const x = (p.baseXPercent - 50) * (this.top ? 2.06 : 4.8);
				const y = (p.baseYPercent - 50) * (this.top ? 2.8 : 2.35);
				const h = this.top
					? 0
					: Math.max(-87 - y, Math.min(87 - y, p.tipOffsetPx * 0.8));
				const size = p.selected ? 7 : 4;
				this.points.push({ x, y: y + h, id: p.id });
				const mark =
					this.top && p.tipOffsetPx !== 0
						? '<path d="M-3 4L0 0L3 4" transform="translate(0 ' +
							-Math.sign(p.tipOffsetPx) * 13 +
							") scale(1 " +
							Math.sign(p.tipOffsetPx) +
							')"/>'
						: "";
				const hostile =
					data.traffic.find((t) => t.id === p.id)?.scannerClass === "hostile";
				const base = hostile ? "#ff7864" : "#8edcff";
				const color = p.selected ? "#fff3b4" : base;
				return `<g transform="translate(${x} ${y})" stroke="${color}" fill="none" stroke-width="2"><path d="M-4 0H4 M0 0V${h}"/><rect transform="translate(0 ${h}) rotate(45)" x="${-size}" y="${-size}" width="${size * 2}" height="${size * 2}"/>${mark}</g>`;
			})
			.join("");
		if (this.last !== tracks) {
			document.getElementById("tracks")!.innerHTML = tracks;
			this.last = tracks;
		}
	}
}
