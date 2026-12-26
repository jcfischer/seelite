import { expect, test } from "bun:test";
import {
	type FlightLeg,
	forwardFlightLeg,
	newFlightLeg,
} from "../src/flight-leg";
import { ORBIT_ASTERN } from "../src/chase-orbit";
import { QUIET_GUN } from "../src/gun-feedback";
import { QUIET_WEAPONS, SILENT_WEAPONS } from "../src/weapon-sound";

const SHARED_CONSTANTS: readonly unknown[] = [
	QUIET_GUN,
	QUIET_WEAPONS,
	SILENT_WEAPONS,
	ORBIT_ASTERN,
];

class Handle {
	leg: FlightLeg = newFlightLeg();
	arrive() {
		this.leg = newFlightLeg();
	}
}
forwardFlightLeg(Handle.prototype);

type Loose = Record<keyof FlightLeg, unknown>;

const flown = (): Loose => ({
	regime: "cruise",
	spoolLeftS: 1.5,
	throttle: 0.7,
	cruiseSpeedKms: 3e5,
	closingKms: -2,
	legStartedAtS: 900,
	lastLegS: 68,
	encounter: { raider: true },
	encounterView: { id: "raider" },
	scanHold: { key: "carrier", chargeS: 4 },
	scanFacts: { active: true },
	raiderFiring: true,
	attackSite: { provoked: true },
	victimStruck: true,
	gunFeedback: { heat: 1 },
	firedMuzzleIndices: [0, 1],
	weaponSoundState: { loop: true },
	weaponMix: { gain: 1 },
	canisters: [{ id: "c1" }],
	selectableCache: [{ id: "b1" }],
	selectableDiscoveries: ["d1"],
	massesCache: [{ id: "b1" }],
	massesAt: 900,
	etaCache: 61,
	etaAt: 900,
	navEtaCache: new Map([["b1", 61]]),
	navEtaAt: 900,
	navOrder: ["b1"],
	scoop: { text: "SCOOPED", left: 3, accepted: true, canisterId: "c1" },
	scoopRender: { text: "SCOOPED", alpha: 1, accepted: true },
	charged: { text: "CHARGED", left: 2 },
	chargedRender: { text: "CHARGED", alpha: 1 },
	ejectRefused: { text: "NO", left: 1, phase: "flying" },
	ejectRender: { text: "EJECT", alpha: 1, refused: false },
	ejectWarningRender: { text: "WARN" },
	hullAlarm: { due: true, sinceSoundS: 1 },
	hullAlarmRender: { text: "HULL" },
	gunAim: { x: 1, y: 0, z: 0 },
	struckFor: 2,
	lastExit: "arrived",
	detour: { waypoint: 1 },
	cruiseTrackId: "t1",
	faceTurnId: "f1",
	proximityFrameBodyId: "p1",
	dockingNotice: { text: "DOCK" },
	pendingJump: 7,
	rates: { pitch: 1, yaw: 1, roll: 1 },
	chaseOrbit: { yawRad: 1, elevationRad: 1 },
	missileRender: { text: "M", incoming: true, x: 0, y: 0, width: 1 },
});

test("a flown leg's every field is gone after arriving, whatever it was set to", () => {
	const pristine = structuredClone(newFlightLeg());
	const handle = new Handle() as Handle & Loose;
	for (const [key, value] of Object.entries(flown()))
		(handle as unknown as Record<string, unknown>)[key] = value;
	expect(Object.keys(flown()).sort()).toEqual(Object.keys(pristine).sort());
	expect(handle.leg).not.toEqual(pristine);
	handle.arrive();
	expect(handle.leg).toEqual(pristine);
});

test("a leg mutated in place does not reach the next one", () => {
	const first = newFlightLeg();
	const second = newFlightLeg();
	for (const key of Object.keys(first) as (keyof FlightLeg)[]) {
		const value = first[key];
		if (value === null || typeof value !== "object") continue;
		if (SHARED_CONSTANTS.includes(value)) continue;
		expect({ key, shared: value === second[key] }).toEqual({
			key,
			shared: false,
		});
	}
	first.canisters.push({} as FlightLeg["canisters"][number]);
	first.rates.pitch = 1;
	first.scoop.text = "SCOOPED";
	first.navEtaCache.set("b1", 61);
	first.navOrder.push("b1");
	expect(newFlightLeg()).toEqual(second);
});

test("the shared constants a leg starts from are the modules' own", () => {
	const leg = newFlightLeg();
	expect(leg.gunFeedback).toBe(QUIET_GUN);
	expect(leg.weaponSoundState).toBe(QUIET_WEAPONS);
	expect(leg.weaponMix).toBe(SILENT_WEAPONS);
	expect(leg.chaseOrbit).toBe(ORBIT_ASTERN);
});

test("a leg starts at rest in normal flight with nothing pending", () => {
	const leg = newFlightLeg();
	expect(leg.regime).toBe("normal");
	expect(leg.throttle).toBe(0);
	expect(leg.rates).toEqual({ pitch: 0, yaw: 0, roll: 0 });
	expect(leg.firedMuzzleIndices).toEqual([]);
	expect(leg.selectableDiscoveries).toBeNull();
	expect(leg.canisters).toEqual([]);
	expect(leg.pendingJump).toBeNull();
	expect(leg.encounter).toBeNull();
});

test("a leg's first question about the bodies or the clock is never answered from a cache", () => {
	const leg = newFlightLeg();
	const bootClockS = 0;
	expect(leg.massesAt === bootClockS).toBe(false);
	expect(bootClockS - leg.etaAt).toBe(Number.POSITIVE_INFINITY);
	expect(bootClockS - leg.navEtaAt).toBe(Number.POSITIVE_INFINITY);
	expect(leg.navEtaCache.size).toBe(0);
	expect(leg.navOrder).toEqual([]);
});

test("the handle reads and writes every leg field by its old name", () => {
	const handle = new Handle() as Handle & Loose;
	for (const key of Object.keys(newFlightLeg()) as (keyof FlightLeg)[]) {
		const marker = { key };
		(handle as unknown as Record<string, unknown>)[key] = marker;
		expect(handle.leg[key]).toBe(marker as never);
		expect((handle as unknown as Record<string, unknown>)[key]).toBe(marker);
	}
	expect(Object.keys(handle)).toEqual(["leg"]);
});
