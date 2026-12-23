import type * as THREE from "three";
import type { DisplayContact } from "../display-contact";
import type { SystemRecord } from "../galaxy";
import type { SystemContents } from "../system";
import {
	type Vec3,
	add,
	cross,
	dot,
	length,
	normalizeOr,
	scale,
	sub,
	v3,
} from "../vec3";
import { mix, seededRand } from "../rng";
import {
	type Action,
	type Effect,
	ExpeditionRun,
	type Facts,
	type RunState,
	type SceneId,
	newRun,
	parseRun,
} from "./run";
import { chartNote } from "./script";
import {
	type Tableau,
	buildTableau,
	disposeTableau,
	lightUp,
	presentTableau,
} from "./stage";
import { type Trail, planTrail } from "./trail";
import { isWild } from "./corridor";

export const EXPEDITION_STORE_KEY = "seelite:expedition-a1";

/** What the prototype asks of the game. `Game.expeditionPort` answers it. */
export interface ExpeditionPort {
	readonly systems: readonly SystemRecord[];
	record(): SystemRecord;
	contents(): SystemContents;
	bodies(): readonly { pos: Vec3; radiusKm: number }[];
	gameTime(): number;
	pos(): Vec3;
	vel(): Vec3;
	nose(): Vec3;
	flying(): boolean;
	cruising(): boolean;
	scooping(): boolean;
	fuelLy(): number;
	tankLy(): number;
	setFuel(ly: number): void;
	repair(): void;
	targetId(): string | null;
	face(id: string): void;
	setCourse(index: number): void;
	nextHop(): number | null;
	list(contact: DisplayContact): void;
	delist(contact: DisplayContact): void;
	hail(): void;
	clearNotice(): void;
	music(): void;
	scenes(): { near: THREE.Scene; far: THREE.Scene };
	envelope(): unknown;
}

export interface StoredExpedition {
	readonly envelope: unknown;
	readonly run: RunState;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The prototype's own checkpoint, kept apart from every Commander. */
export function readCheckpoint(store: Store): StoredExpedition | null {
	try {
		const raw = JSON.parse(store.getItem(EXPEDITION_STORE_KEY) ?? "null");
		const run = parseRun(raw?.run);
		return run && raw.envelope ? { envelope: raw.envelope, run } : null;
	} catch {
		return null;
	}
}

export interface ExpeditionPanel {
	readonly now: string;
	readonly keys: readonly string[];
	readonly sections: readonly {
		readonly title: string;
		readonly entries: readonly {
			readonly title: string;
			readonly lines: readonly string[];
		}[];
	}[];
}

const CLEAR_KM = 4e5;
const NOTICE_S = 6;
const clearOf = (
	at: Vec3,
	from: Vec3,
	bodies: readonly { pos: Vec3; radiusKm: number }[],
): boolean =>
	bodies.every((b) => {
		const keep = b.radiusKm * 2.5 + CLEAR_KM;
		const way = sub(at, from);
		const t = Math.max(
			0,
			Math.min(1, dot(sub(b.pos, from), way) / dot(way, way)),
		);
		const start = length(sub(b.pos, from));
		return (
			length(sub(b.pos, at)) > keep &&
			length(sub(b.pos, add(from, scale(way, t)))) >
				Math.min(keep, start * 0.98)
		);
	});

/** A still place off the ship's nose, clear of every body and of the way there. */
export function placeAhead(
	ship: { from: Vec3; nose: Vec3 },
	km: number,
	offRad: number,
	bodies: readonly { pos: Vec3; radiusKm: number }[],
	rand: () => number,
): Vec3 {
	const { from, nose } = ship;
	const side = normalizeOr(cross(nose, v3(0, 1, 0)), v3(1, 0, 0));
	const up = cross(side, nose);
	for (let tries = 0; tries < 80; tries++) {
		const off = offRad * (1 + tries / 12);
		const roll = rand() * Math.PI * 2;
		const dir = add(
			scale(nose, Math.cos(off)),
			scale(
				add(scale(side, Math.cos(roll)), scale(up, Math.sin(roll) * 0.4)),
				Math.sin(off),
			),
		);
		const at = add(from, scale(normalizeOr(dir, nose), km));
		if (clearOf(at, from, bodies)) return at;
	}
	return add(from, scale(up, km));
}

export class ExpeditionHost {
	readonly run: ExpeditionRun;
	readonly trail: Trail;
	private readonly port: ExpeditionPort;
	private readonly store: Store | null;
	private tableau: Tableau | null = null;
	private mule: (Tableau & { vel: Vec3; left: number }) | null = null;
	private contact: DisplayContact | null = null;
	private noticeS = 0;

	constructor(port: ExpeditionPort, seed: number, store: Store | null) {
		this.port = port;
		this.store = store;
		this.trail = planTrail(seed);
		const saved = store && readCheckpoint(store);
		this.run = new ExpeditionRun(
			saved?.run ?? newRun(),
			this.trail,
			port.systems,
			port.record(),
		);
		this.run.setChartNote((index) =>
			chartNote(
				index,
				port.contents().planets.map((p) => ({ moons: p.moons.length })),
			),
		);
		this.rename();
		this.apply(this.run.arrive(port.record(), false));
	}

	begin(): void {
		this.run.begin();
	}

	arrived(): void {
		this.clear();
		this.apply(this.run.arrive(this.port.record()));
		this.checkpoint();
		this.noticeS = NOTICE_S;
	}

	checkpoint(): void {
		if (!this.port.flying()) return;
		try {
			this.store?.setItem(
				EXPEDITION_STORE_KEY,
				JSON.stringify({ envelope: this.port.envelope(), run: this.run.state }),
			);
		} catch (error) {
			console.warn("expedition: checkpoint not kept", error);
		}
	}

	facts(dt = 0): Facts {
		const p = this.port;
		const hop = p.nextHop();
		return {
			dt,
			flying: p.flying(),
			cruising: p.cruising(),
			scooping: p.scooping(),
			speedKms: length(p.vel()),
			fuelLy: p.fuelLy(),
			tankLy: p.tankLy(),
			sceneKm: this.tableau ? length(sub(this.tableau.pos, p.pos())) : null,
			sceneSelected: this.contact !== null && p.targetId() === this.contact.id,
			courseSet: hop !== null,
			nextHop: hop,
		};
	}

	step(dt: number): void {
		if (this.noticeS > 0) {
			this.noticeS -= dt;
			if (this.noticeS <= 0) this.port.clearNotice();
		}
		if (this.mule) {
			this.mule.pos = add(this.mule.pos, scale(this.mule.vel, dt));
			this.mule.left -= dt;
			if (this.mule.left <= 0) {
				disposeTableau(this.mule);
				this.mule = null;
			}
		}
		this.apply(this.run.tick(this.facts(dt)));
	}

	key(code: string): boolean {
		if (code !== "Digit9" && code !== "Digit0") return false;
		const facts = this.facts();
		const action = this.run.action(facts);
		if (code === "Digit0" && action?.kind !== "reply") return false;
		this.apply(this.run.press(code === "Digit9" ? "first" : "second", facts));
		return true;
	}

	private apply(effects: readonly Effect[]): void {
		for (const e of effects)
			switch (e.kind) {
				case "place":
					this.place(e.id);
					break;
				case "fuel":
					this.port.setFuel(Math.max(0, Math.min(this.port.tankLy(), e.ly)));
					break;
				case "refill":
					this.port.setFuel(this.port.tankLy());
					this.port.repair();
					break;
				case "face":
					if (this.contact) this.port.face(this.contact.id);
					break;
				case "course":
					this.port.setCourse(e.index);
					break;
				case "mule":
					this.callMule();
					break;
				case "lights":
					if (this.tableau) lightUp(this.tableau);
					break;
				case "hail":
					this.port.hail();
					break;
				case "ending":
					this.port.music();
					break;
				case "renamed":
					this.rename();
					break;
				case "keep":
					this.checkpoint();
			}
	}

	private rename(): void {
		for (const c of this.run.state.charted) {
			const record = this.port.systems.find((s) => s.index === c.index);
			if (record) record.name = c.name;
			if (this.port.record().index === c.index)
				this.port.record().name = c.name;
		}
	}

	private callMule(): void {
		const p = this.port;
		const at = add(p.pos(), add(scale(p.nose(), 0.16), v3(0, 0.02, 0)));
		this.mule = {
			...buildTableau("mule", at),
			vel: { ...p.vel() },
			left: 45,
		};
	}

	private place(id: SceneId): void {
		const p = this.port;
		const { index } = p.record();
		const rand = seededRand(mix(0xa1, index));
		const isStop =
			index in
			Object.fromEntries(Object.values(this.trail.stops).map((i) => [i, true]));
		const star = p.bodies()[0];
		const toStar = star ? length(sub(star.pos, p.pos())) : 1.5e8;
		const at = isStop
			? placeAhead(
					{ from: p.pos(), nose: p.nose() },
					1.2e7,
					0.7,
					p.bodies(),
					rand,
				)
			: placeAhead(
					{ from: p.pos(), nose: p.nose() },
					Math.max(2.5e6, Math.min(6e6, toStar * 0.3)),
					0.2,
					p.bodies(),
					rand,
				);
		this.tableau = buildTableau(id, at);
		this.contact = {
			id: `expedition-${id}`,
			name: this.run.sceneName(),
			kind: isStop ? "wreck" : "ship",
			pos: { ...at },
			velocity: v3(),
			radiusKm: 0.05,
			color: 0xffd28c,
			standing: null,
			scannerClass: "unknown",
		};
		p.list(this.contact);
	}

	private clear(): void {
		if (this.tableau) disposeTableau(this.tableau);
		if (this.mule) disposeTableau(this.mule);
		if (this.contact) this.port.delist(this.contact);
		this.tableau = null;
		this.mule = null;
		this.contact = null;
	}

	present(camPos: Vec3): void {
		const { near, far } = this.port.scenes();
		const now = this.port.gameTime();
		if (this.tableau) presentTableau(this.tableau, camPos, near, far, now);
		if (this.mule) presentTableau(this.mule, camPos, near, far, now);
	}

	prompt(): string {
		const facts = this.facts();
		const held = this.run.holding();
		if (held !== null)
			return held > 0 ? "HOLDING STILL" : "BRING THE SHIP TO REST";
		const due = this.run.muleDue();
		if (due !== null) return `SOMETHING IS COMING. ${Math.ceil(due)} S`;
		const charting = this.run.charting();
		if (charting !== null) return `CHARTING ${Math.floor(charting * 100)}%`;
		const action = this.run.action(facts);
		if (!action) return "";
		if (action.kind === "chart" && this.run.caption()) return "";
		return actionText(action);
	}

	draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
		const caption = this.run.caption();
		const prompt = this.prompt();
		const unit = Math.max(13, Math.round(h * 0.021));
		ctx.save();
		ctx.textAlign = "center";
		let y = h * 0.13;
		const row = (text: string, font: string, fill: string) => {
			ctx.font = font;
			const half = ctx.measureText(text).width / 2;
			ctx.fillStyle = "rgba(4, 9, 14, 0.55)";
			ctx.fillRect(
				w / 2 - half - 10,
				y - unit * 1.05,
				half * 2 + 20,
				unit * 1.5,
			);
			ctx.fillStyle = fill;
			ctx.fillText(text, w / 2, y);
			y += unit * 1.5;
		};
		if (caption) {
			if (caption.who)
				row(
					caption.who,
					`600 ${Math.round(unit * 0.72)}px Menlo, monospace`,
					"#8fc7d8",
				);
			const font = `${unit}px "Helvetica Neue", Arial, sans-serif`;
			ctx.font = font;
			for (const text of wrap(ctx, caption.text, Math.min(w * 0.52, unit * 38)))
				row(text, font, "#f2ead8");
			y += unit * 0.5;
		}
		if (prompt)
			row(prompt, `${Math.round(unit * 0.78)}px Menlo, monospace`, "#ffd28c");
		ctx.restore();
	}

	panel(): ExpeditionPanel {
		const { state } = this.run;
		const of = (kind: string) =>
			state.log
				.filter((e) => e.kind === kind)
				.map((e) => ({
					title: e.title,
					lines: e.lines.map((l) => (l.who ? `${l.who}: ${l.text}` : l.text)),
				}))
				.reverse();
		const prompt = this.prompt();
		return {
			now: this.run.pointer(),
			keys: [
				...(prompt ? [prompt] : []),
				isWild(this.port.record().index)
					? `${state.jumps} jumps out · ${state.charted.filter((c) => c.by === "pilot").length} stars with your name`
					: "The course is set from the glass: 9 when it is offered.",
				"Fuel: cruise past a warm star, closer than two of its radii and not into it. The scoop fills on the way by.",
			],
			sections: [
				{ title: "WHAT THEY LEFT", entries: of("log") },
				{ title: "FROM HOME", entries: of("mail") },
				{
					title: "OVERHEARD",
					entries: [...of("hint").slice(0, 1), ...of("heard")],
				},
				{ title: "YOUR STARS", entries: of("chart") },
			].filter((s) => s.entries.length > 0),
		};
	}
}

function wrap(
	ctx: CanvasRenderingContext2D,
	text: string,
	width: number,
): string[] {
	const out: string[] = [];
	let line = "";
	for (const word of text.split(" ")) {
		const next = line ? `${line} ${word}` : word;
		if (line && ctx.measureText(next).width > width) {
			out.push(line);
			line = word;
		} else line = next;
	}
	return line ? [...out, line] : out;
}

export function actionText(action: Action): string {
	switch (action.kind) {
		case "reply":
			return `[9] ${action.labels[0]}     [0] ${action.labels[1]}`;
		case "face":
			return `[9] turn to: ${action.name}`;
		case "mule":
			return "[9] not enough fuel to leave. Call, and see who answers";
		case "chart":
			return "[9] chart this star";
		case "course":
			return `[9] set a course for ${action.name}`;
	}
}
