import type { SystemRecord } from "../galaxy";
import { distanceLy } from "../galaxy";
import { isCold, isWild, nameSystem, pilotName } from "./corridor";
import {
	COLD_ARRIVAL,
	ENCOUNTERS,
	ENCOUNTER_IDS,
	ENDING,
	type EncounterId,
	LAST_MAIL,
	type Line,
	MAIL,
	MULE_COMING,
	MULE_HERE,
	OPENING,
	OPENING_POINTER,
	STOPS,
} from "./script";
import { RANGE_LY, STOP_IDS, type StopId, type Trail } from "./trail";

export type SceneId = StopId | EncounterId;
export type LogKind = "log" | "heard" | "mail" | "chart" | "hint";
export interface LogEntry {
	readonly kind: LogKind;
	readonly title: string;
	readonly lines: readonly Line[];
}

/** Everything about a run that outlives a page. Plain JSON. */
export interface RunState {
	readonly v: 1;
	started: boolean;
	jumps: number;
	visited: number[];
	read: StopId[];
	met: Partial<Record<EncounterId, number>>;
	bound: { id: EncounterId; index: number } | null;
	metAtJump: number;
	charted: { index: number; name: string; by: "pilot" | "lind" }[];
	mail: number;
	muleCalls: number;
	log: LogEntry[];
	finished: boolean;
}

/** What the run reads off the ship each step. */
export interface Facts {
	readonly dt: number;
	readonly flying: boolean;
	readonly cruising: boolean;
	readonly scooping: boolean;
	readonly speedKms: number;
	readonly fuelLy: number;
	readonly tankLy: number;
	readonly sceneKm: number | null;
	readonly sceneSelected: boolean;
	readonly courseSet: boolean;
	readonly nextHop: number | null;
}

export type Effect =
	| { readonly kind: "place"; readonly id: SceneId }
	| { readonly kind: "fuel"; readonly ly: number }
	| { readonly kind: "refill" }
	| { readonly kind: "face" }
	| { readonly kind: "course"; readonly index: number }
	| { readonly kind: "mule"; readonly here: boolean }
	| { readonly kind: "lights" }
	| { readonly kind: "hail" }
	| { readonly kind: "ending" }
	| { readonly kind: "renamed" }
	| { readonly kind: "keep" };

export type Action =
	| { readonly kind: "reply"; readonly labels: readonly [string, string] }
	| { readonly kind: "face"; readonly name: string }
	| { readonly kind: "mule" }
	| { readonly kind: "chart" }
	| { readonly kind: "course"; readonly name: string; readonly index: number };

export const NEAR_KM = 3;
export const CHART_S = 10;
export const MULE_WAIT_S = 90;
export const STILL_KMS = 0.03;
const STOP_AFTER_S = 5;
const OVERHEAR_AFTER_S = 3;
const QUIET_JUMPS = 3;
const REBIND_LY = 2 * RANGE_LY;

export const lineSeconds = (line: Line): number =>
	Math.max(2.8, 1.4 + line.text.length * 0.058);

export const newRun = (): RunState => ({
	v: 1,
	started: false,
	jumps: 0,
	visited: [],
	read: [],
	met: {},
	bound: null,
	metAtJump: -1,
	charted: [],
	mail: 0,
	muleCalls: 0,
	log: [],
	finished: false,
});

type Stage =
	| "none"
	| "waiting"
	| "placed"
	| "close"
	| "asked"
	| "still"
	| "over";

/** The expedition as a state machine over the ship's facts. Holds no scene. */
export class ExpeditionRun {
	private here: SystemRecord;
	private readonly systems: readonly SystemRecord[];
	private readonly trail: Trail;
	private scene: SceneId | null = null;
	private stage: Stage = "none";
	private sceneClock = 0;
	private stillS = 0;
	private chartS: number | null = null;
	private muleS: number | null = null;
	private queue: Line[] = [];
	private shown: { line: Line; left: number } | null = null;
	private noteFor: (index: number) => string = () => "";

	constructor(
		readonly state: RunState,
		trail: Trail,
		systems: readonly SystemRecord[],
		here: SystemRecord,
	) {
		this.trail = trail;
		this.systems = systems;
		this.here = here;
		for (const c of state.charted) nameSystem(c.index, c.name);
	}

	setChartNote(note: (index: number) => string): void {
		this.noteFor = note;
	}

	nextStop(): StopId | null {
		const last = Math.max(
			-1,
			...this.state.read.map((id) => STOP_IDS.indexOf(id)),
		);
		return STOP_IDS[last + 1] ?? null;
	}

	nameOf(index: number): string {
		return (
			this.state.charted.find((c) => c.index === index)?.name ??
			(this.systems.find((s) => s.index === index) as SystemRecord).name
		);
	}

	pointer(): string {
		const next = this.nextStop();
		if (next === null)
			return "Nobody is waiting for you anywhere. Go where you like.";
		const name = this.nameOf(this.trail.stops[next]);
		const last = this.state.read
			.slice()
			.sort((a, b) => STOP_IDS.indexOf(b) - STOP_IDS.indexOf(a))[0];
		return last ? STOPS[last].pointer(name) : OPENING_POINTER(name);
	}

	caption(): Line | null {
		return this.shown?.line ?? null;
	}

	charting(): number | null {
		return this.chartS === null ? null : this.chartS / CHART_S;
	}

	muleDue(): number | null {
		return this.muleS;
	}

	currentScene(): SceneId | null {
		return this.stage === "none" || this.stage === "waiting"
			? null
			: this.scene;
	}

	begin(): void {
		if (this.state.started) return;
		this.state.started = true;
		const first = this.nameOf(this.trail.stops["long-spoon"]);
		const lines = OPENING(this.here.name, first);
		this.say(lines);
		this.keep("log", "BEFORE YOU GO", lines);
	}

	arrive(to: SystemRecord, jumped = true): Effect[] {
		const effects: Effect[] = [];
		if (jumped) this.passBy();
		this.here = to;
		this.queue = [];
		this.shown = null;
		this.chartS = null;
		this.muleS = null;
		this.stillS = 0;
		this.sceneClock = 0;
		this.scene = null;
		this.stage = "none";
		const s = this.state;
		if (jumped) s.jumps++;
		const stop = STOP_IDS.find((id) => this.trail.stops[id] === to.index);
		if (stop) {
			this.scene = stop;
			this.stage = s.read.includes(stop) ? "over" : "waiting";
			if (this.stage === "over") effects.push({ kind: "place", id: stop });
		} else if (s.bound?.index === to.index) {
			this.scene = s.bound.id;
			this.stage = "waiting";
		}
		const mail = MAIL[s.mail];
		if (jumped && mail && s.jumps >= mail.atJump) {
			s.mail++;
			this.say([mail.line]);
			this.keep("mail", mail.age, [mail.line]);
			effects.push({ kind: "hail" });
		}
		if (jumped && isCold(to) && !s.visited.some((i) => isCold(this.at(i))))
			this.say([{ who: "", text: COLD_ARRIVAL }]);
		if (!s.visited.includes(to.index)) s.visited.push(to.index);
		return effects;
	}

	private passBy(): void {
		const id = this.scene;
		if (id === null || id in STOPS) return;
		if (this.stage === "waiting" || this.stage === "over") return;
		const script = ENCOUNTERS[id as EncounterId];
		this.state.met[id as EncounterId] = -1;
		this.state.bound = null;
		this.state.metAtJump = this.state.jumps;
		this.keep(
			"heard",
			`ON THE RADIO, ${this.nameOf(this.here.index)}`,
			script.overheard,
		);
	}

	private at(index: number): SystemRecord {
		return this.systems.find((s) => s.index === index) as SystemRecord;
	}

	private quietEnough(index: number): boolean {
		return (
			isWild(index) &&
			!this.state.visited.includes(index) &&
			!Object.values(this.trail.stops).includes(index)
		);
	}

	private bindAhead(nextHop: number | null): void {
		const s = this.state;
		if (
			s.bound &&
			distanceLy(this.at(s.bound.index).pos, this.here.pos) > REBIND_LY
		)
			s.bound = null;
		if (s.bound || !isWild(this.here.index) || nextHop === null) return;
		if (s.jumps + 1 - s.metAtJump < QUIET_JUMPS) return;
		if (!this.quietEnough(nextHop)) return;
		const to = this.at(nextHop);
		const id = ENCOUNTER_IDS.find((e) => s.met[e] === undefined);
		if (!id || to.pos.x < ENCOUNTERS[id].fromLy) return;
		if (id === "recording" ? !isCold(to) : isCold(to)) return;
		s.bound = { id, index: nextHop };
		const hint = {
			who: "FAINT",
			text: ENCOUNTERS[id].hint(this.nameOf(nextHop)),
		};
		this.say([hint]);
		this.keep("hint", "FROM ONE JUMP AWAY", [hint]);
	}

	private say(lines: readonly Line[]): void {
		this.queue.push(...lines);
	}

	private keep(kind: LogKind, title: string, lines: readonly Line[]): void {
		this.state.log.push({ kind, title, lines });
	}

	private speaking(): boolean {
		return this.shown !== null || this.queue.length > 0;
	}

	private stepCaption(dt: number): void {
		if (this.shown) {
			this.shown.left -= dt;
			if (this.shown.left <= 0) this.shown = null;
		}
		if (!this.shown) {
			const line = this.queue.shift();
			if (line) this.shown = { line, left: lineSeconds(line) };
		}
	}

	stranded(facts: Facts): boolean {
		return isWild(this.here.index) && facts.fuelLy < this.nearestLy();
	}

	nearestLy(): number {
		let best = Number.POSITIVE_INFINITY;
		for (const s of this.systems)
			if (s.index !== this.here.index)
				best = Math.min(best, distanceLy(s.pos, this.here.pos));
		return best;
	}

	canChart(): boolean {
		return (
			isWild(this.here.index) &&
			!this.state.charted.some((c) => c.index === this.here.index)
		);
	}

	action(facts: Facts): Action | null {
		if (!facts.flying) return null;
		if (this.stage === "asked") {
			const replies = ENCOUNTERS[this.scene as EncounterId].replies;
			if (replies)
				return { kind: "reply", labels: [replies[0].label, replies[1].label] };
		}
		if (this.stage === "placed" && !facts.sceneSelected)
			return { kind: "face", name: this.sceneName() };
		if (this.stranded(facts) && this.muleS === null) return { kind: "mule" };
		if (
			!facts.cruising &&
			this.canChart() &&
			this.chartS === null &&
			this.stage !== "close" &&
			this.stage !== "still"
		)
			return { kind: "chart" };
		const next = this.nextStop();
		if (next && !facts.courseSet) {
			const index = this.trail.stops[next];
			if (index !== this.here.index)
				return { kind: "course", name: this.nameOf(index), index };
		}
		return null;
	}

	sceneName(): string {
		const id = this.scene;
		if (id === null) return "";
		return id in STOPS
			? STOPS[id as StopId].marker
			: ENCOUNTERS[id as EncounterId].marker;
	}

	press(key: "first" | "second", facts: Facts): Effect[] {
		const action = this.action(facts);
		if (!action) return [];
		if (action.kind === "reply")
			return this.reply(key === "first" ? 0 : 1, facts);
		if (key === "second") return [];
		switch (action.kind) {
			case "face":
				return [{ kind: "face" }];
			case "course":
				return [{ kind: "course", index: action.index }];
			case "chart":
				this.chartS = 0;
				return [];
			case "mule":
				this.muleS = MULE_WAIT_S;
				this.state.muleCalls++;
				this.say(MULE_COMING);
				return [{ kind: "hail" }];
		}
	}

	private reply(which: 0 | 1, facts: Facts): Effect[] {
		const id = this.scene as EncounterId;
		const reply = ENCOUNTERS[id].replies?.[which];
		if (!reply) return [];
		const effects: Effect[] = [];
		if (reply.fuelLy) {
			if (facts.fuelLy + reply.fuelLy < 0) return [];
			effects.push({ kind: "fuel", ly: facts.fuelLy + reply.fuelLy });
		}
		this.queue = [];
		this.shown = null;
		this.finishEncounter(id, which, reply.lines);
		return [...effects, { kind: "lights" }, { kind: "keep" }];
	}

	private finishEncounter(
		id: EncounterId,
		outcome: number,
		lines: readonly Line[],
	) {
		this.state.met[id] = outcome;
		this.state.bound = null;
		this.state.metAtJump = this.state.jumps;
		this.stage = "over";
		this.say(lines);
		this.keep(
			"heard",
			`${ENCOUNTERS[id].marker}, ${this.nameOf(this.here.index)}`,
			[...ENCOUNTERS[id].overheard, ...ENCOUNTERS[id].close, ...lines],
		);
	}

	private readStop(id: StopId, facts: Facts): Effect[] {
		const s = this.state;
		const script = STOPS[id];
		const effects: Effect[] = [{ kind: "hail" }];
		s.read.push(id);
		this.stage = "over";
		const next = this.nextStop();
		const original = next ? this.nameOf(this.trail.stops[next]) : "";
		if (id === "long-spoon")
			this.name(this.trail.stops["lind-4"], "LIND 4", "lind");
		const lines = script.log(original);
		this.queue = [];
		this.shown = null;
		this.say(lines);
		this.keep("log", script.title, lines);
		if (script.refuels) effects.push({ kind: "refill" });
		if (id === "second-opinion") {
			s.finished = true;
			const star = this.chartHere();
			const own = s.charted.filter((c) => c.by === "pilot").length;
			const end = [LAST_MAIL, ...ENDING(star, s.jumps, own)];
			this.say(end);
			this.keep("mail", "by way of a port with a band", [LAST_MAIL]);
			effects.push({ kind: "ending" });
		} else if (facts.nextHop === null && next)
			effects.push({ kind: "course", index: this.trail.stops[next] });
		return [...effects, { kind: "renamed" }, { kind: "keep" }];
	}

	private name(index: number, name: string, by: "pilot" | "lind"): void {
		if (this.state.charted.some((c) => c.index === index)) return;
		this.state.charted.push({ index, name, by });
		nameSystem(index, name);
	}

	private chartHere(): string {
		const known = this.state.charted.find((c) => c.index === this.here.index);
		if (known) return known.name;
		const n = this.state.charted.filter((c) => c.by === "pilot").length + 1;
		const name = `${pilotName()} ${n}`;
		const before = this.here.name;
		this.name(this.here.index, name, "pilot");
		const line = {
			who: "CHART",
			text: `${before} is ${name} now. ${this.noteFor(this.here.index)}`,
		};
		this.keep("chart", name, [line]);
		if (!this.state.finished) this.say([line]);
		return name;
	}

	tick(facts: Facts): Effect[] {
		if (!facts.flying) return [];
		this.stepCaption(facts.dt);
		const effects: Effect[] = [];
		this.bindAhead(facts.nextHop);
		if (this.chartS !== null) {
			if (facts.cruising) this.chartS = null;
			else {
				this.chartS += facts.dt;
				if (this.chartS >= CHART_S) {
					this.chartS = null;
					this.chartHere();
					effects.push({ kind: "renamed" }, { kind: "keep" });
				}
			}
		}
		if (this.muleS !== null) {
			this.muleS -= facts.dt;
			if (this.muleS <= 0) {
				this.muleS = null;
				this.say(MULE_HERE);
				effects.push(
					{ kind: "mule", here: true },
					{ kind: "fuel", ly: Math.min(facts.tankLy, facts.fuelLy + RANGE_LY) },
					{ kind: "hail" },
					{ kind: "keep" },
				);
			}
		}
		effects.push(...this.stepScene(facts));
		return effects;
	}

	private stepScene(facts: Facts): Effect[] {
		const id = this.scene;
		if (id === null) return [];
		const near =
			facts.sceneKm !== null && facts.sceneKm <= NEAR_KM && !facts.cruising;
		if (id in STOPS) {
			const stop = id as StopId;
			if (this.stage === "waiting") {
				this.sceneClock += facts.dt;
				if (this.sceneClock < STOP_AFTER_S) return [];
				this.stage = "placed";
				this.say([{ who: "", text: STOPS[stop].found }]);
				return [{ kind: "place", id }, { kind: "hail" }];
			}
			return this.stage === "placed" && near ? this.readStop(stop, facts) : [];
		}
		const script = ENCOUNTERS[id as EncounterId];
		switch (this.stage) {
			case "waiting":
				if (!facts.cruising && !facts.scooping) return [];
				this.sceneClock += facts.dt;
				if (this.sceneClock < OVERHEAR_AFTER_S) return [];
				this.stage = "placed";
				this.say(script.overheard);
				return [{ kind: "place", id }, { kind: "hail" }];
			case "placed":
				if (!near) return [];
				this.stage = "close";
				this.queue = [];
				this.shown = null;
				this.say(script.close);
				return [{ kind: "hail" }];
			case "close":
				if (this.speaking()) return [];
				this.stage = script.replies ? "asked" : "still";
				return [];
			case "still": {
				if (facts.sceneKm === null || facts.sceneKm > 4 * NEAR_KM) return [];
				if (facts.speedKms > STILL_KMS) {
					if (this.stillS > 3 && script.stirred && !this.speaking())
						this.say([script.stirred]);
					this.stillS = 0;
					return [];
				}
				this.stillS += facts.dt;
				if (this.stillS < (script.stillS ?? 0)) return [];
				this.finishEncounter(id as EncounterId, 0, script.after ?? []);
				return [{ kind: "keep" }];
			}
			default:
				return [];
		}
	}

	holding(): number | null {
		return this.stage === "still" ? this.stillS : null;
	}
}

/** A stored run, or null when it is not one this build wrote. */
export function parseRun(raw: unknown): RunState | null {
	const s = raw as RunState | null;
	return s &&
		typeof s === "object" &&
		s.v === 1 &&
		Array.isArray(s.read) &&
		Array.isArray(s.log)
		? s
		: null;
}
