import { ejectWarningDue, stepEjectWarning } from "./death-cost";
import type { DockPhase } from "./dock-session";
import {
	EJECT_IDLE,
	EJECT_REFUSED_S,
	EJECT_REFUSED_TEXT,
	type EjectHold,
	ejectRefusal,
	idleEjectHold,
	stepEjectControl,
} from "./eject";

/** A refusal said on the glass, and the dock phase it was said in. */
export interface EjectRefusedRow {
	text: string;
	left: number;
	phase: DockPhase | null;
}

/** What the eject control reads off the game, and the few things it asks the game to do. */
export interface EjectHost {
	refused(): EjectRefusedRow;
	setRefused(row: EjectRefusedRow): void;
	phase(): DockPhase;
	openingActive(): boolean;
	headTurned(): boolean;
	held(): boolean;
	down(): boolean;
	podFitted(): boolean;
	permadeath(): boolean;
	alive(): boolean;
	hull(): number;
	hostileDamagePerS(): number;
	refuseDocked(): void;
	warn(): void;
	dead(): boolean;
	gameTime(): number;
	now(): number;
	launchPod(): void;
}

/** The eject control: the hold toward an eject, its refusals, the low-hull warning, and the eject itself. */
export class EjectControl {
	hold: EjectHold = EJECT_IDLE;
	windowFocused = true;
	private ejects = 0;
	private lastEject: { gameTime: number; atMs: number } | null = null;
	private due = false;
	private said = 0;
	private warningSpoken = false;

	constructor(private readonly host: EjectHost) {}

	get count(): number {
		return this.ejects;
	}

	get last(): { gameTime: number; atMs: number } | null {
		return this.lastEject;
	}

	get warningDue(): boolean {
		return this.due;
	}

	get warningsSaid(): number {
		return this.said;
	}

	step(dt: number): void {
		const said = this.host.refused();
		this.host.setRefused(
			said.phase === this.host.phase()
				? { ...said, left: Math.max(0, said.left - dt) }
				: { text: "", left: 0, phase: null },
		);
		this.stepWarning();
		if (this.host.openingActive()) {
			this.idle();
			return;
		}
		const live =
			this.windowFocused && !this.host.headTurned() && this.host.held();
		const down = this.host.down();
		const refusal = ejectRefusal({
			phase: this.host.phase(),
			podFitted: this.host.podFitted(),
		});
		const step = stepEjectControl(this.hold, { live, down }, dt, refusal);
		this.hold = step.hold;
		if (step.event?.kind === "eject") this.eject();
		else if (step.event?.kind === "refused") {
			this.host.setRefused({
				text: EJECT_REFUSED_TEXT[step.event.refusal],
				left: EJECT_REFUSED_S,
				phase: this.host.phase(),
			});
			if (step.event.refusal === "docked") this.host.refuseDocked();
		}
	}

	idle(): void {
		this.hold = idleEjectHold(this.hold, this.host.down());
	}

	loseFocus(): void {
		this.windowFocused = false;
		this.idle();
	}

	regainFocus(): void {
		this.windowFocused = true;
	}

	eject(): void {
		if (this.host.dead()) return;
		this.ejects += 1;
		this.lastEject = { gameTime: this.host.gameTime(), atMs: this.host.now() };
		this.host.launchPod();
	}

	private stepWarning(): void {
		const due =
			!this.host.openingActive() &&
			ejectWarningDue({
				podFitted: this.host.podFitted(),
				permadeath: this.host.permadeath(),
				flying: this.host.phase() === "flying",
				alive: this.host.alive(),
				hull: this.host.hull(),
				hostileDamagePerS: this.host.hostileDamagePerS(),
			});
		const step = stepEjectWarning(this.warningSpoken, due);
		this.warningSpoken = step.spoken;
		this.due = due;
		if (step.speak) {
			this.said += 1;
			this.host.warn();
		}
	}
}
