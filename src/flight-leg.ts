import type { AttackSite } from "./attack-site";
import type { CarrierReading, ScanHold } from "./carrier-scan";
import { beginScanHold } from "./carrier-scan";
import type { ScoopNotice } from "./cargo-notice";
import type { ChargeNotice } from "./charge-notice";
import { type ChaseOrbit, ORBIT_ASTERN } from "./chase-orbit";
import type { Mass } from "./cruise";
import type { CruiseGuidanceState } from "./cruise-guidance";
import type { DesignationScan, ScanStandoff } from "./display-contact";
import type { DockPhase } from "./dock-session";
import type { DockingNotice } from "./docking-notice";
import type { Encounter, EncounterContact } from "./encounter";
import { type GunFeedback, QUIET_GUN } from "./gun-feedback";
import { HULL_ALARM_QUIET, type HullAlarm } from "./hull-alarm";
import type { Canister } from "./raider-wreck";
import type { Angular, Body } from "./sim";
import type { TrafficActor } from "./station-traffic";
import type { Vec3 } from "./vec3";
import type { WeaponMix } from "./audio-cue";
import {
	QUIET_WEAPONS,
	SILENT_WEAPONS,
	type WeaponSoundState,
} from "./weapon-sound";

/** What the ship is doing: #5's two regimes are one state here (the flight
 *  model is still the scaffold's stand-in) and cruise is the other. */
export type Regime = "normal" | "cruise";

/**
 * The scan facts one frame shares between the Target instrument and the Flight
 * console: the cell's own inputs, the actor behind the selection, and the
 * reading the pilot's knowledge row holds. A frame's value, not a fact about the
 * world — everything in it is re-derived from the row beside the live world, and
 * the memo below is only what stops that derivation running twice for one ship.
 */
export interface ScanFacts {
	designation: DesignationScan;
	actor: TrafficActor | undefined;
	reading: CarrierReading | null;
}

/** A memoised answer, with everything it was true about. */
export interface ScanFrame {
	active: boolean;
	target: Body | null;
	gameTime: number;
	chargeS: number;
	fitted: boolean;
	standoff: ScanStandoff | null;
	stamp: number;
	facts: ScanFacts;
}

/**
 * Everything one flight leg holds that a jump or a reset to the start must not
 * carry into the next one. `Game` keeps it as one value and arriving anywhere
 * replaces it whole, so a field added here is cleared by construction rather
 * than by a line someone has to remember (#121, 4dc9df6c, 4aa6db62, #353).
 * State a jump keeps and only a reset clears does not belong here.
 */
export interface FlightLeg {
	regime: Regime;
	spoolLeftS: number;
	throttle: number;
	cruiseSpeedKms: number;
	closingKms: number;
	legStartedAtS: number | null;
	lastLegS: number | null;
	encounter: Encounter | null;
	encounterView: EncounterContact | null;
	scanHold: ScanHold;
	scanFacts: ScanFrame | null;
	raiderFiring: boolean;
	attackSite: AttackSite | null;
	victimStruck: boolean;
	gunFeedback: GunFeedback;
	firedMuzzleIndices: readonly number[];
	weaponSoundState: WeaponSoundState;
	weaponMix: WeaponMix;
	canisters: Canister[];
	selectableCache: Body[] | null;
	selectableDiscoveries: readonly string[] | null;
	massesCache: Mass[] | null;
	massesAt: number;
	etaCache: number | null;
	etaAt: number;
	navEtaCache: Map<string, number | null>;
	navEtaAt: number;
	navOrder: string[];
	scoop: ScoopNotice;
	scoopRender: { text: string; alpha: number; accepted: boolean } | null;
	charged: ChargeNotice;
	chargedRender: { text: string; alpha: number } | null;
	ejectRefused: { text: string; left: number; phase: DockPhase | null };
	ejectRender: { text: string; alpha: number; refused: boolean } | null;
	ejectWarningRender: { text: string } | null;
	hullAlarm: HullAlarm;
	hullAlarmRender: { text: string } | null;
	gunAim: Vec3 | null;
	struckFor: number;
	lastExit: string;
	detour: CruiseGuidanceState | null;
	cruiseTrackId: string | null;
	faceTurnId: string | null;
	proximityFrameBodyId: string | null;
	dockingNotice: DockingNotice | null;
	pendingJump: number | null;
	rates: Angular;
	chaseOrbit: ChaseOrbit;
	missileRender: {
		text: string;
		incoming: boolean;
		x: number;
		y: number;
		width: number;
	} | null;
}

/** A leg as a boot starts it: at rest in normal flight, nothing drawn, held
 *  or pending. Every call returns fresh arrays and objects. */
export const newFlightLeg = (): FlightLeg => ({
	regime: "normal",
	spoolLeftS: 0,
	throttle: 0,
	cruiseSpeedKms: 0,
	closingKms: 0,
	legStartedAtS: null,
	lastLegS: null,
	encounter: null,
	encounterView: null,
	scanHold: beginScanHold(),
	scanFacts: null,
	raiderFiring: false,
	attackSite: null,
	victimStruck: false,
	gunFeedback: QUIET_GUN,
	firedMuzzleIndices: [],
	weaponSoundState: QUIET_WEAPONS,
	weaponMix: SILENT_WEAPONS,
	canisters: [],
	selectableCache: null,
	selectableDiscoveries: null,
	massesCache: null,
	massesAt: Number.NaN,
	etaCache: null,
	etaAt: Number.NEGATIVE_INFINITY,
	navEtaCache: new Map(),
	navEtaAt: Number.NEGATIVE_INFINITY,
	navOrder: [],
	scoop: { text: "", left: 0, accepted: true, canisterId: null },
	scoopRender: null,
	charged: { text: "", left: 0 },
	chargedRender: null,
	ejectRefused: { text: "", left: 0, phase: null },
	ejectRender: null,
	ejectWarningRender: null,
	hullAlarm: { ...HULL_ALARM_QUIET },
	hullAlarmRender: null,
	gunAim: null,
	struckFor: 0,
	lastExit: "",
	detour: null,
	cruiseTrackId: null,
	faceTurnId: null,
	proximityFrameBodyId: null,
	dockingNotice: null,
	pendingJump: null,
	rates: { pitch: 0, yaw: 0, roll: 0 },
	chaseOrbit: ORBIT_ASTERN,
	missileRender: null,
});

/**
 * Makes each leg field readable and writable on `prototype` under its old
 * name, forwarding to `this.leg`. The browser handle is the `Game` itself,
 * and probes read and set these fields by name (`__seelite.throttle`), so the
 * handle keeps every name the leg had as a loose field.
 */
export function forwardFlightLeg(prototype: object): void {
	for (const key of Object.keys(newFlightLeg()) as (keyof FlightLeg)[])
		Object.defineProperty(prototype, key, {
			configurable: true,
			get(this: { leg: FlightLeg }) {
				return this.leg[key];
			},
			set(this: { leg: FlightLeg }, value: unknown) {
				(this.leg as unknown as Record<string, unknown>)[key] = value;
			},
		});
}
