import { FlightHands } from "./hands";
import { DeckMotion, deckPose } from "./motion";
import type { DirectorState } from "../docking-director";
import { writeStatus } from "./status";
import {
	action,
	courier,
	curve,
	dialValues,
	instrumentPage,
} from "./instruments";
import type { CommandId } from "../commands";
import type { CruiseParams } from "../cruise";
import type { ScanConsoleReadout } from "../carrier-scan";
import frame from "./deck.html?raw";
import type { Dashboard } from "./model";
import style from "./deck.css?inline";
import { COCKPIT_FOV_DEG } from "../settings";
import { pages, pageSize, step } from "./layout";
import {
	narrowing,
	type RadioReading,
	radioMarkup,
	TYPE_SAMPLE,
} from "./radio";
import { Radar, radarKeys, type RadarData } from "./radar";
import type { ShipCondition } from "../ship-condition";
import { intoCameraFrame, type Quat } from "../hud";
import type { Vec3 } from "../vec3";

type Side = keyof typeof pages;
type Reading = RadarData & {
	params: CruiseParams;
	legal: string;
	keys: string[];
	used: number;
	capacity: number;
	scan: ScanConsoleReadout | null;
	station: boolean;
	docked: boolean;
	held: boolean;
	fitted: boolean;
	approach: DirectorState | null;
	computer: boolean;
	velocity: { title: string; speed: string; context: string };
	assist: string;
	charge: string;
	regime: string;
	throttle: number;
	condition: ShipCondition;
	heat: string;
	weapon: string;
	signals: string;
	name: string;
	kind: string;
	distance: string;
	eta: string;
	rel: string;
	berth: string;
	cargo: string;
	fuel: string;
	course: string;

	radio: RadioReading | null;
	sweep: boolean;
	direction: Vec3 | null;
	orientation: Quat;
	system: string;
};
const pc = (v: number, max: number) =>
	Math.round((v * 100) / Math.max(1, max)) + "%";
const html = (id: string) => document.getElementById(id)!;
const fields = (keys: string[]) =>
	keys
		.map((k) => '<div class="m-row"><span>' + k + "</span><b></b></div>")
		.join("");
export class CourierDeck {
	side: Side | null = null;
	slot = 0;
	sweep = false;
	root: HTMLElement;
	ui: HTMLElement;
	readonly motion: DeckMotion;
	private last = 0;
	private rendered = "";
	private radioDrawn = "";
	private typeface = { family: "", narrow: 1 };
	private readonly pen = document
		.createElement("canvas")
		.getContext("2d") as CanvasRenderingContext2D;
	private select: (page: (typeof pages.left)[number] | null) => void;
	private yaw = 0.44;
	private part = 0;
	private cursor = -1;
	get title() {
		return this.side ? pages[this.side][this.slot].title : null;
	}
	get hidden() {
		return this.root.hidden;
	}
	get ownsPanel() {
		return (
			this.scoped ||
			["Flight", "Systems", "Drive", "Tuning", "Target"].includes(
				this.title ?? "",
			)
		);
	}
	private slotOf(side: Side, title: string) {
		const index = pages[side].findIndex((p) => p.title === title);
		if (index < 0) throw new Error("Unknown cockpit page: " + title);
		return index;
	}
	openPage(side: Side, title: string) {
		this.open(side, this.slotOf(side, title));
	}
	due(sweep: boolean) {
		return (
			this.root.hidden ||
			!this.last ||
			sweep !== this.sweep ||
			performance.now() - this.last >= 50
		);
	}
	private controls() {
		if (this.scoped)
			return [
				...this.keys.querySelectorAll<HTMLButtonElement>(
					'button[id^="radar"]:enabled',
				),
			];
		return [
			...this.ui.querySelectorAll<HTMLButtonElement>(
				"article button:not([hidden],[disabled])",
			),
		];
	}
	focus(delta: number) {
		const list = this.controls();
		if (!list.length) return;
		if (this.cursor < 0 && delta < 0) this.cursor = 0;
		this.cursor = (this.cursor + delta + list.length) % list.length;
		list[this.cursor]?.focus();
	}
	activate() {
		if (
			this.ui.contains(document.activeElement) &&
			document.activeElement instanceof HTMLButtonElement
		)
			document.activeElement.click();
		else this.controls()[this.cursor]?.click();
	}
	status(readings: Parameters<typeof writeStatus>[1], mining: boolean) {
		writeStatus(html("mfd-alerts"), readings, true, mining);
		if (this.title === "Systems" && html("ship-status"))
			writeStatus(html("ship-status"), readings, false);
	}
	constructor(
		readonly dashboard: Dashboard,
		select: CourierDeck["select"],
		command: (id: CommandId) => void,
		pick: (id: string) => void,
		reply: (rowId: string) => void,
	) {
		this.select = select;
		document.body.style.setProperty("--page-width", pageSize.width + "px");
		document.body.style.setProperty("--page-height", pageSize.height + "px");
		const sheet = document.createElement("style");
		sheet.textContent = style;
		document.head.append(sheet);
		document.body.insertAdjacentHTML("beforeend", frame);
		this.root = html("mfd-frame");
		this.motion = new DeckMotion();
		this.root.hidden = true;
		this.keys = document.createElement("nav");
		this.keys.id = "mfd-keys";
		for (const side of ["left", "right"] as const) {
			pages[side].forEach((page, i) => {
				const b = document.createElement("button");
				b.id = side + i;
				b.textContent = page.label;
				b.setAttribute("aria-label", page.title);
				b.onclick = () => this.open(side, i);
				this.keys.append(b);
			});
		}
		this.root.append(this.keys);
		radarKeys.forEach((label, i) => {
			const button = document.createElement("button");
			button.id = "radar" + i;
			button.textContent = label;
			button.onclick = () => {
				if (i === 0) this.toggleRadar();
				else {
					if (!this.scoped) this.toggleRadar();
					this.radar.press(i);
					this.last = 0;
				}
			};
			this.keys.append(button);
		});
		html("scope").onpointerdown = (e) => {
			if (e.button !== 0 || !this.scoped) return;
			const id = this.radar.pick(e);
			if (id) pick(id);
		};
		html("scope").onclick = () => {
			if (!this.scoped) this.toggleRadar();
		};
		html("scope").onkeydown = (e) => {
			if (e.key !== "Enter" && e.key !== " ") return;
			e.preventDefault();
			e.stopPropagation();
			if (!e.repeat) this.toggleRadar();
		};
		html("flight-hands").querySelector("button")!.onclick = () =>
			this.open(null);
		this.hands = new FlightHands(html("flight-hands"));

		this.ui = document.createElement("section");
		this.ui.id = "mfd-ui";
		this.ui.hidden = true;
		this.ui.innerHTML =
			'<header><strong></strong><div><button data-side="left">1 · Port</button> <button data-side="">2 · Forward</button> <button data-side="right">3 · Stbd</button></div><span></span></header><article></article><footer><span></span><span></span><span></span><button></button></footer>';
		document.body.append(this.ui);
		this.ui.onclick = (e) => {
			const btn = (e.target as HTMLElement).closest("button");
			if (!btn) return;
			if (btn.dataset.command) return command(btn.dataset.command as CommandId);
			if (btn.hasAttribute("data-turn")) {
				this.yaw += Math.PI / 6;
				return;
			}
			if (btn.dataset.part) {
				this.part = Number(btn.dataset.part);
				return;
			}
			if (btn.hasAttribute("data-map"))
				return this.openPage("right", "Galaxy Map");
			if (!btn.hasAttribute("data-side") && !btn.hasAttribute("data-slot"))
				return;
			if (btn.dataset.side !== undefined)
				this.open((btn.dataset.side || null) as Side | null);
			else this.open(this.side, Number(btn.dataset.slot));
		};
		html("port").onclick = () => this.open("left");
		html("starboard").onclick = () => this.open("right");
		html("radio").onpointerdown = (e) => {
			if (e.button !== 0) return;
			const row = (e.target as HTMLElement).closest("button");
			if (row) reply(row.dataset.commsRow ?? "");
		};
		window.addEventListener("resize", () => this.pose(true));
		this.pose();
	}
	private fov: number = COCKPIT_FOV_DEG.normal;
	setFov(degrees: number) {
		if (this.fov === degrees) return;
		this.fov = degrees;
		if (!this.side) this.pose(true);
	}
	private keys: HTMLElement;
	readonly hands: FlightHands;
	lowered = false;
	scoped = false;
	private readonly radar = new Radar();
	get headsDown() {
		return this.lowered || this.scoped;
	}
	toggleRadar() {
		const show = !this.scoped;
		this.open(null);
		if (show) {
			this.scoped = true;
			this.root.dataset.radar = "";
			this.pose();
		}
	}

	private look() {
		return this.lowered ? ("controls" as const) : this.side;
	}
	private pose(instant = false) {
		this.root.style.setProperty(
			"--strip-bottom",
			50 - 8 / Math.tan((this.fov * Math.PI) / 360) + "vh",
		);
		this.motion.aim(
			deckPose(
				this.scoped ? "radar" : this.look(),
				this.fov,
				innerWidth / innerHeight,
			),
			instant,
		);
	}
	project(
		camera: Parameters<Dashboard["draw"]>[0],
		orientation: Parameters<Dashboard["draw"]>[1],
	) {
		const pose = this.motion.step();
		if (this.lowered)
			this.hands.bind(camera, this.dashboard.mesh, this.dashboard.throttle);
		if (!this.dashboard.draw(camera, orientation, pose)) return;
		for (const id of ["port", "starboard", "scope"])
			this.dashboard.place(
				html(id),
				id,
				id === "scope" ? 456 : 449,
				id === "scope" ? 266 : 272,
			);
		this.dashboard.place(html("radio"), "starboard", 449, 272);
		if (this.side)
			this.dashboard.place(
				document.body,
				this.side === "left" ? "port" : "starboard",
				pageSize.width,
				pageSize.height,
			);
		for (const key of this.keys.children)
			this.dashboard.place(key, key.id, 100, 76);
	}
	toggleHands() {
		const show = !this.lowered;
		this.open(null);
		if (show) {
			this.lowered = true;
			this.pose();
			html("flight-hands").hidden = false;
		}
	}
	private stow() {
		this.scoped = false;
		delete this.root.dataset.radar;
		this.lowered = false;
		this.hands.release();
		html("flight-hands").hidden = true;
	}
	open(side: Side | null, slot = 0) {
		this.cursor = -1;
		const moving = this.side !== side || this.headsDown;
		this.stow();
		this.side = side;
		this.slot = slot;
		if (moving) this.pose();
		this.last = 0;
		this.select(side ? pages[side][slot] : null);
	}
	cycle(delta: number) {
		if (!this.side) return false;
		this.open(this.side, step(this.side, this.slot, delta, this.sweep));
		return true;
	}
	hide() {
		if (this.root.hidden) return;
		this.root.hidden = true;
		this.ui.hidden = true;
		this.ui.querySelector("article")!.replaceChildren();
		this.stow();
		this.side = null;
		this.rendered = "";
		delete document.body.dataset.mfd;
		delete document.body.dataset.mfdPrimary;
		this.pose(true);
	}
	draw(d: Reading) {
		if (this.root.hidden) {
			this.root.hidden = false;
			this.pose(true);
		}
		if (this.sweep !== d.sweep || !this.last)
			html("right" + this.slotOf("right", "Sweep")).toggleAttribute(
				"disabled",
				!d.sweep,
			);
		this.sweep = d.sweep;
		this.last = performance.now();
		this.ui.querySelectorAll("header button").forEach((el, i) => {
			const label = d.keys[i] + " · " + ["Port", "Forward", "Stbd"][i];
			if (el.textContent !== label) el.textContent = label;
		});
		for (const [i, id] of [
			[0, "port"],
			[2, "starboard"],
		] as const) {
			const label = html(id).querySelector("b")!;
			if (label.textContent !== d.keys[i]) label.textContent = d.keys[i];
		}
		const c = d.condition;
		const [reference, inertial = ""] = d.velocity.context.split(" · ");
		const values: Record<string, string> = {
			flabel: d.velocity.title,
			speed: d.velocity.speed,
			reference,
			inertial: inertial.replace("INERTIAL", "INR"),
			throttle: "THR " + Math.round(d.throttle * 100) + "%",
			assist: "ASSIST " + d.assist,
			phase: d.keys[3] + " · " + d.regime,
			charge: "CHG " + d.charge,
			shield: pc(Math.min(c.fore, c.aft), c.shieldMax),
			hull: pc(c.hull, c.hullMax),
			heat: d.heat,
			weapon: d.weapon,
			hail: d.signals === "NONE" ? "COMMS" : d.signals,
			kind: d.kind,
			destination: d.name,
			distance: d.distance,
			eta: "ETA " + d.eta,
			relativeSpeed: d.rel,
			clearance: d.berth,
			course: d.course,
			cargo: d.cargo,
			fuel: d.fuel,
		};
		for (const [key, value] of Object.entries(values)) {
			const el = html(key);
			if (el.textContent !== value) el.textContent = value;
		}
		html("thrust-level").textContent = values.throttle;
		html("throttle").style.setProperty("--level", values.throttle.slice(4));
		this.radar.draw(d, this.scoped);
		if (this.scoped) {
			const selected = d.contacts.find((c) => c.selected);
			const up = d.direction
				? intoCameraFrame(d.direction, d.orientation).y
				: 0;
			const elevation =
				(Math.asin(Math.max(-1, Math.min(1, up))) * 180) / Math.PI;
			html("scopeTarget").textContent = selected
				? [
						d.name.slice(0, 16),
						d.distance,
						d.rel,
						Math.round(elevation) + "°",
					].join(" · ")
				: "SELECT A CONTACT";
		}
		this.drawRadio(d.radio, d.keys[2]);
		this.detail(d, values);
	}

	private typeNarrowing(face: HTMLElement): number {
		const { fontFamily } = getComputedStyle(face);
		if (fontFamily !== this.typeface.family) {
			this.pen.font = `100px ${fontFamily}`;
			const ems = this.pen.measureText(TYPE_SAMPLE).width / 100;
			this.typeface = { family: fontFamily, narrow: narrowing(ems) };
		}
		return this.typeface.narrow;
	}

	private drawRadio(radio: RadioReading | null, screenKey: string) {
		const face = html("radio");
		face.hidden = radio === null;
		const markup = radio ? radioMarkup(radio, screenKey) : "";
		if (markup === this.radioDrawn) return;
		this.radioDrawn = markup;
		face.innerHTML = `<div class="set">${markup}</div>`;
		face.dataset.state = radio?.screen.state ?? "";
		face.style.setProperty("--narrow", String(this.typeNarrowing(face)));
	}

	private decorate(title: string, d: Reading) {
		const panel = document.querySelector<HTMLElement>(
			'#live-cockpit .lc-panel[data-active="true"] .lc-panel-body',
		);
		if (!panel) return;
		const rail = panel.querySelector("[data-live-contacts-rail]");
		if (title === "Contacts" && rail) {
			let plot = rail.querySelector("svg");
			if (!plot) {
				plot = html("scope").cloneNode(true) as unknown as SVGSVGElement;
				for (const attr of ["id", "style", "tabindex", "role", "aria-label"])
					plot.removeAttribute(attr);
				plot.querySelectorAll("[id]").forEach((el) => {
					el.removeAttribute("id");
				});
				plot.querySelectorAll("text").forEach((el) => el.remove());
				rail.append(plot);
			}
			const group = plot.querySelector("g+g")!;
			plot
				.querySelector("g > g")!
				.setAttribute(
					"transform",
					html("scopePlate").firstElementChild!.getAttribute("transform")!,
				);
			if (group.innerHTML !== html("tracks").innerHTML)
				group.innerHTML = html("tracks").innerHTML;
		}
		if (title === "Hold" && panel.matches("[data-live-hold-body]")) {
			let meter = panel.querySelector("meter");
			if (!meter) {
				meter = document.createElement("meter");
				meter.setAttribute("aria-label", "Cargo capacity");
				panel.prepend(meter);
			}
			meter.max = d.capacity;
			meter.value = d.used;
		}
		if (title === "Comms") {
			const berth = panel.querySelector("[data-live-berth-label]");
			const standing = panel.querySelector("[data-live-standing-label]");
			if (berth) berth.textContent = d.berth;
			if (standing) standing.textContent = d.legal;
		}
		if (
			title === "Controls" &&
			panel.matches("[data-live-controls-body]") &&
			!panel.querySelector(".deck-filter")
		) {
			const input = document.createElement("input");
			input.className = "deck-filter";
			input.type = "search";
			input.placeholder = "Find control or binding";
			input.onkeydown = (e) => {
				e.stopPropagation();
				if (e.key === "Escape") {
					input.value = "";
					input.blur();
					filter();
				}
			};
			const filter = () =>
				panel
					.querySelectorAll<HTMLElement>(".lc-controls-row")
					.forEach(
						(row) =>
							(row.style.display = row.textContent
								?.toLowerCase()
								.includes(input.value.toLowerCase())
								? ""
								: "none"),
					);
			input.oninput = filter;
			panel.prepend(input);
		}
	}
	private detail(d: Reading, v: Record<string, string>) {
		const side = this.side;
		const key = [side, this.slot, d.sweep, this.scoped].join("/");
		const changed = this.rendered !== key;
		this.rendered = key;
		if (changed)
			for (const button of this.keys.children) {
				if (button.id.startsWith("radar")) {
					button.toggleAttribute("hidden", !!side);
					continue;
				}
				const active = side
					? button.id === side + String(this.slot)
					: button.id.endsWith("0");
				button.setAttribute("aria-current", String(active));
				button.toggleAttribute(
					"hidden",
					this.scoped || (!!side && !button.id.startsWith(side)),
				);
			}
		if (!side) {
			if (changed) {
				delete document.body.dataset.mfd;
				delete document.body.dataset.mfdPrimary;
				this.ui.hidden = true;
				this.ui.querySelector("article")!.replaceChildren();
			}
			return;
		}
		const left = side === "left";
		const primary = this.ownsPanel;
		const title = pages[side][this.slot].title;
		const article = this.ui.querySelector("article")!;
		const footer = this.ui.querySelector("footer")!;
		if (changed) {
			document.body.dataset.mfd = side;
			document.body.toggleAttribute("data-mfd-primary", primary);
			this.ui.hidden = false;
			this.ui.querySelector("strong")!.textContent =
				pages[side][this.slot].title + " / " + (left ? "Ship" : "Operations");
			const choice = this.slotOf(side, pages[side][this.slot].next);
			const btn = footer.querySelector("button")!;
			btn.dataset.slot = String(choice);
			btn.textContent = pages[side][choice].title + " ›";
			article.hidden = !primary;
			if (!primary) article.replaceChildren();
			article.scrollTop = 0;
			if (primary && this.slot !== 0) article.innerHTML = instrumentPage(title);
			else if (primary) {
				article.innerHTML =
					"<section><small></small><h2></h2>" +
					fields(
						left
							? [
									"Reference",
									"Inertial",
									"Throttle",
									"Assist",
									"Fuel",
									"Weapons",
								]
							: ["Range", "ETA", "Relative speed", "Docking", "Hold", "System"],
					) +
					"</section><section>" +
					(left
						? "<small>Ship condition</small>" +
							["Fore shield", "Aft shield", "Hull", "Energy bank", "Heat"]
								.map(
									(n) =>
										'<div class="m-row"><span>' +
										n +
										'</span><meter min="0" max="100"></meter><b></b></div>',
								)
								.join("")
						: '<svg viewBox="-165 -135 330 270"><g stroke="#457e70" fill="none"><circle r="110"/><circle r="72"/><circle r="36"/><path d="M-127 0H127M0 -127V127"/></g><g stroke="#ffcb71" stroke-width="2"><line/><circle r="6" fill="#ffcb71"/></g></svg><center></center>') +
					"</section>";
				article
					.querySelector("section")!
					.insertAdjacentHTML(
						"beforeend",
						left
							? action("fly.assist", "Assist") +
									" " +
									action("fly.cruise", "Cruise")
							: action("fight.faceTarget", "Face target") +
									" " +
									action("dock.clearance", "Clearance") +
									" " +
									action("dock.computer", "Dock") +
									' <button data-command="dock.launch">Launch</button>',
					);
				if (!left)
					article
						.querySelector("section+section")!
						.insertAdjacentHTML("beforeend", '<div id="scan-data"></div>');
			}
		}
		this.ui.querySelector("header span")!.textContent = d.system;
		const items = [
			d.name + " · " + d.distance,
			d.velocity.speed,
			"HULL " + v.hull + " · HEAT " + v.heat,
		];
		footer
			.querySelectorAll("span")
			.forEach((el, i) => (el.textContent = items[i]));
		if (!primary) {
			this.decorate(title, d);
			return;
		}
		if (title === "Systems") return this.renderSystems(article, d, v);
		if (title === "Drive" || title === "Tuning")
			return this.renderDrive(article, d, title);
		if (!left) {
			const scan = d.scan;
			const info = html("scan-data");
			info.textContent = scan
				? [
						scan.name,
						scan.registry,
						scan.standing,
						"HELD " + scan.manifest,
						"READ " + scan.age,
					].join(" · ")
				: d.course;
			const dock = article.querySelector<HTMLButtonElement>(
				'[data-command="dock.computer"]',
			)!;
			dock.hidden = d.docked || ((!d.station || !d.fitted) && !d.computer);
			const launch = article.querySelector<HTMLButtonElement>(
				'[data-command="dock.launch"]',
			)!;
			launch.hidden = !d.docked;
			launch.toggleAttribute("data-live-launch", d.docked && !d.held);
			launch.disabled = d.held;
			launch.textContent = d.held ? "Launch held" : "Launch";
			dock.textContent = d.computer ? "Disengage" : "Auto dock";
			article.querySelector<HTMLButtonElement>(
				'[data-command="dock.clearance"]',
			)!.hidden = d.docked || !d.station;
		}

		article.querySelector("small")!.textContent = left ? v.flabel : v.kind;
		article.querySelector("h2")!.textContent = left ? v.speed : v.destination;
		const c = d.condition;
		const data = left
			? [
					v.reference,
					v.inertial || "—",
					v.throttle.slice(4),
					d.assist,
					d.fuel.replace("FUEL ", ""),
					d.weapon,
					pc(c.fore, c.shieldMax),
					pc(c.aft, c.shieldMax),
					v.hull,
					pc(c.energy, c.energyMax),
					v.heat,
				]
			: [
					d.distance,
					d.eta,
					d.rel.replace("REL ", "") || "—",
					d.berth,
					d.cargo.replace("HOLD ", ""),
					d.system,
				];
		article
			.querySelectorAll("b")
			.forEach((el, i) => (el.textContent = data[i]));
		article
			.querySelectorAll("meter")
			.forEach((el, i) => (el.value = parseFloat(data[i + 6]) || 0));
		if (!left) {
			const a = d.approach;
			const direction = a
				? { x: -a.axisOut.x, y: -a.axisOut.y, z: -a.axisOut.z }
				: d.direction;
			const dir = direction && intoCameraFrame(direction, d.orientation);
			if (a) {
				article.querySelector("small")!.textContent =
					"Docking approach · " + a.clearanceKind;
				const roll =
					a.rollSignedDeg === null ? "—" : a.rollSignedDeg.toFixed(1) + "°";
				html("scan-data").textContent =
					"Corridor " +
					a.axis.position.deg.toFixed(1) +
					"° · Roll " +
					roll +
					" · " +
					d.berth;
			}
			const angle = dir
				? (Math.acos(Math.min(1, Math.max(-1, -dir.z))) * 180) / Math.PI
				: 0;
			const scale = dir
				? Math.min(110, angle * 2) / (Math.hypot(dir.x, dir.y) || 1)
				: 0;
			const x = dir ? dir.x * scale : 0,
				y = dir ? -dir.y * scale : 0;
			article.querySelector("line")!.setAttribute("x2", String(x));
			article.querySelector("line")!.setAttribute("y2", String(y));
			article.querySelector("g+g circle")!.setAttribute("cx", String(x));
			article.querySelector("g+g circle")!.setAttribute("cy", String(y));
			article.querySelector("center")!.textContent = dir
				? angle.toFixed(1) + (a ? "° TO ENTRY AXIS" : "° OFF NOSE")
				: "SELECT CONTACT";
		}
	}
	private renderSystems(
		article: HTMLElement,
		d: Reading,
		v: Record<string, string>,
	) {
		const c = d.condition;
		html("ship-condition").textContent =
			"FORE " +
			pc(c.fore, c.shieldMax) +
			" · AFT " +
			pc(c.aft, c.shieldMax) +
			" · HULL " +
			v.hull +
			" · BANK " +
			pc(c.energy, c.energyMax) +
			" · HEAT " +
			v.heat;
		const svg = article.querySelector("svg")!;
		const key = this.yaw + "/" + this.part;
		if (svg.dataset.pose !== key) {
			svg.dataset.pose = key;
			svg.innerHTML = courier(this.yaw, this.part);
		}
		article
			.querySelectorAll("[data-part]")
			.forEach((el, i) =>
				el.setAttribute("aria-current", String(this.part === i)),
			);
		article.querySelector("[data-part-value]")!.textContent = [
			d.regime + " · " + d.charge,
			d.weapon + " · HEAT " + d.heat,
			v.speed + " · ASSIST " + d.assist,
			"HULL " + v.hull + " · SHIELD " + v.shield,
		][this.part];
	}
	private renderDrive(article: HTMLElement, d: Reading, title: string) {
		const values = dialValues(d.params);
		const data =
			title === "Drive"
				? [
						d.regime,
						d.charge,
						d.fuel,
						d.course,
						values[1],
						values[2],
						values[5],
					]
				: values;
		article.querySelectorAll("output").forEach((el, i) => {
			if (el.value !== data[i]) el.value = data[i];
		});
		const line = article.querySelector("polyline");
		if (line && line.dataset.params !== values.join()) {
			line.dataset.params = values.join();
			line.setAttribute("points", curve(d.params));
		}
	}
}
