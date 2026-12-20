import type { DockPhase } from "./dock-session";
import { numbersPhrase } from "./comms";
import {
	initialMusicState,
	type MusicArms,
	type MusicReading,
	type MusicScene,
	type MusicState,
	type MusicStep,
	numbersOn,
	numbersRoom,
	type SetPieceCue,
	type StationWaltz,
	stepMusic,
	waltzDuckDb,
} from "./music-director";
import { type MusicFirst, withFirst } from "./music-firsts";
import type { MusicCommand, Song } from "./music-score";
import { waltzSong } from "./station-waltz";

/** What the director reads off the game each frame, beside what the conductor holds itself. */
export interface MusicFacts
	extends Omit<
		MusicReading,
		"scene" | "waltz" | "wallDtS" | "heard" | "firsts" | "cue"
	> {
	readonly dockPhase: DockPhase;
	readonly dead: boolean;
	readonly openingActive: boolean;
	readonly jumping: boolean;
	readonly computerEngaged: boolean;
}

type SampleLoad = Extract<
	NonNullable<MusicStep["samples"]>,
	{ load: unknown }
>["load"];

/** What the conductor asks of the game: its facts, the synth, the ship's duck and the numbers voice. */
export interface ConductorHost {
	facts(): MusicFacts;
	audible(): boolean;
	send(command: MusicCommand): void;
	preload(load: SampleLoad): void;
	releaseSamples(): void;
	duckShip(db: number): void;
	renderNumbersAhead(phrase: string): void;
	sayNumbers(voice: string, room: ReturnType<typeof numbersRoom>): void;
	loadWaltzVersions(): Promise<Readonly<Record<string, Song>>>;
	nearestStation(): { key: string; id: string } | null;
	stationWaltz(id: string): string;
	openSound(): void;
	saveDirty(): void;
}

/** The URL-chosen settings the conductor plays under. */
export interface ConductorOptions {
	readonly arms: MusicArms;
	readonly waltzNamed: boolean;
	readonly waltzOverride: string | null;
}

/** The scene the director plays for, read off the game's facts. */
export function musicScene(facts: MusicFacts): MusicScene {
	const docked = facts.dockPhase === "docked" || facts.dockPhase === "arriving";
	if (facts.dead) return "dead";
	if (facts.openingActive) return docked ? "docked" : "flight";
	if (facts.jumping) return "witchspace";
	if (facts.computerEngaged) return "dockingComputer";
	return docked ? "docked" : "flight";
}

/** The adaptive music's glue: it feeds the director each frame and carries out what the director says. */
export class MusicConductor {
	state: MusicState = initialMusicState();
	firsts: readonly MusicFirst[] = [];
	private cued: SetPieceCue | null = null;
	private bootCued = false;
	private versions: Readonly<Record<string, Song>> | null = null;
	private versionsAsked = false;
	private picked: { key: string; waltz: StationWaltz } | null = null;
	private numbersAhead: { seed: number; n: number } | null = null;

	constructor(
		private readonly host: ConductorHost,
		private readonly options: ConductorOptions,
	) {}

	get waltzVersion(): string | null {
		return this.state.waltzKey;
	}

	cue(piece: SetPieceCue): void {
		this.cued = piece;
	}

	cueBootPiece(): void {
		if (this.bootCued) return;
		this.bootCued = true;
		this.cued = "boot";
		this.host.openSound();
	}

	markFirst(first: MusicFirst): void {
		const next = withFirst(this.firsts, first);
		if (next === this.firsts) return;
		this.firsts = next;
		this.host.saveDirty();
	}

	step(dt: number, wallDtS: number): void {
		if (!this.versionsAsked) {
			this.versionsAsked = true;
			this.host
				.loadWaltzVersions()
				.then((versions) => {
					this.versions = versions;
				})
				.catch((error: unknown) => {
					this.versionsAsked = false;
					console.warn("docking waltz versions failed to load", error);
				});
		}
		const facts = this.host.facts();
		const scene = musicScene(facts);
		const step = stepMusic(
			this.state,
			{
				scene,
				ready: facts.ready,
				held: facts.held,
				cruise: facts.cruise,
				encounter: facts.encounter,
				sinceStruckS: facts.sinceStruckS,
				raiderFiring: facts.raiderFiring,
				engaged: facts.engaged,
				standing: facts.standing,
				shieldShare: facts.shieldShare,
				hullShare: facts.hullShare,
				systemSeed: facts.systemSeed,
				stationRole: facts.stationRole,
				waltz: scene === "dockingComputer" ? this.dockingWaltz() : null,
				wallDtS,
				gameTimeS: facts.gameTimeS,
				heard: this.host.audible(),
				firsts: this.firsts,
				cue: this.cued,
			},
			dt,
			this.options.arms,
		);
		this.cued = null;
		this.state = step.state;
		if (step.played) this.markFirst(step.played);
		if (step.samples) {
			if ("load" in step.samples) this.host.preload(step.samples.load);
			else this.host.releaseSamples();
		}
		for (const command of step.commands) this.host.send(command);
		this.host.duckShip(waltzDuckDb(step.state, this.host.audible()));
		const seed = facts.systemSeed;
		if (numbersOn(this.options.arms, seed) && step.state.bed === "flight") {
			const n = step.state.voiceN;
			const ahead = this.numbersAhead;
			if (!ahead || seed !== ahead.seed || n !== ahead.n) {
				this.numbersAhead = { seed, n };
				this.host.renderNumbersAhead(numbersPhrase(seed, n));
			}
		}
		if (step.voice)
			this.host.sayNumbers(step.voice, numbersRoom(this.options.arms, seed));
	}

	private dockingWaltz(): StationWaltz | null {
		if (this.options.waltzNamed && this.options.waltzOverride === null)
			return null;
		if (this.state.waltz === "playing") return null;
		const nearest = this.host.nearestStation();
		if (!nearest) return null;
		if (this.picked?.key === nearest.key) return this.picked.waltz;
		const version =
			this.options.waltzOverride ?? this.host.stationWaltz(nearest.id);
		const song = waltzSong(version, this.versions);
		if (!song) return null;
		this.picked = { key: nearest.key, waltz: { version, song } };
		return this.picked.waltz;
	}
}
