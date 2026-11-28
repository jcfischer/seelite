/**
 * Node #324 part (b)'s browser tier: a raider interdicts the player in cruise
 * in the running game, both drop to normal flight, and they duel.
 *
 * The headless rows own the arithmetic — `tests/interdiction.test.ts`,
 * `tests/encounter.test.ts`, `tests/duel.test.ts`. What only the running game
 * can answer is the wiring: that `Game` steps the encounter in its own frame
 * order, drops the player's regime, lands the raider's fire through
 * `takeDamage`, puts a hostile contact on the scanner and the raider hull in
 * the near scene, reads the pilot's trigger, and schedules a raider on a leg.
 *
 * The break arm turns the ship with `setAttitude` at the courier's cruise turn
 * rate rather than through held keys: the keys' path to a turn rate is the
 * flight model's, and its own probes hold it. This one asks whether a turn at
 * that rate breaks a lock in the running game.
 */
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";

const ORIGIN =
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
const origin = await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, exit } = tally();

/** Helpers installed on every page: fly cruise, read the raider. */
const installHelpers = () => {
	const g = window.__seelite;
	const dt = g.units.MAX_DT;
	window.__int = {
		dt,
		/** Target the farthest body and fly until cruise is engaged. */
		cruise() {
			g.resetFlightToStart();
			let far = null;
			let farKm = 0;
			for (const body of g.world.system.bodies) {
				const d = Math.hypot(
					body.pos.x - g.world.ship.pos.x,
					body.pos.y - g.world.ship.pos.y,
					body.pos.z - g.world.ship.pos.z,
				);
				if (body.kind !== "star" && d > farKm) {
					far = body;
					farKm = d;
				}
			}
			g.targetId = far.id;
			g.faceTarget?.();
			g.engageCruise();
			for (let i = 0; i < 100 && g.regime !== "cruise"; i++) g.step(dt);
			return g.regime;
		},
		steps(seconds, each) {
			for (let i = 0; i < Math.round(seconds / dt); i++) {
				each?.();
				g.step(dt);
				g.render(dt);
			}
		},
		raider() {
			const contact = g.selectable().find((b) => b.scannerClass === "hostile");
			return {
				encounter: g.encounter
					? { phase: g.encounter.phase, name: g.encounter.name }
					: null,
				contact: contact
					? {
							id: contact.id,
							shipType: contact.shipType,
							scannerClass: contact.scannerClass,
						}
					: null,
				meshInScene: g.raiderMesh.parent !== null,
			};
		},
		pool: (c) => c.fore + c.aft + c.hull,
	};
};

// ---------------------------------------------------------------------------
// Hold course: interdicted, dropped, dueled, fired on, and able to fire back.
// ---------------------------------------------------------------------------

const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
watch(page);
await page.goto(gameUrl(origin, { seed: 42 }));
await bootedGame(page);
await page.evaluate(installHelpers);

const held = await page.evaluate(() => {
	const g = window.__seelite;
	const I = window.__int;
	const regimeAtStart = I.cruise();
	const scheduledByLaw = g.encounter;
	g.forceRaider("behind", 1, 30);
	const before = I.raider();
	I.steps(1.2);
	const appeared = I.raider();
	const regimeWhileContested = g.regime;
	I.steps(2.8);
	const afterCharge = {
		regime: g.regime,
		lastExit: g.lastExit,
		...I.raider(),
	};
	// The duel, flown hands-off for a minute: the raider closes and shoots.
	const poolBefore = I.pool(g.condition);
	let struck = false;
	I.steps(60, () => {
		if (I.pool(g.condition) < poolBefore - 1e-9) struck = true;
	});
	const afterDuel = {
		pool: I.pool(g.condition),
		struck,
		...I.raider(),
		lastExit: g.lastExit,
	};
	return {
		regimeAtStart,
		scheduledByLaw: scheduledByLaw !== null,
		before,
		appeared,
		regimeWhileContested,
		afterCharge,
		poolBefore,
		afterDuel,
	};
});

check(
	"the player is in cruise before the raider comes",
	held.regimeAtStart === "cruise",
);
check(
	"no raider is on the scanner before it appears",
	held.before.contact === null && !held.before.meshInScene,
	JSON.stringify(held.before),
);
check(
	"it appears as a hostile raider contact with its hull in the near scene",
	held.appeared.contact?.scannerClass === "hostile" &&
		held.appeared.contact?.shipType === "raider" &&
		held.appeared.meshInScene &&
		held.appeared.encounter?.phase === "contest",
	JSON.stringify(held.appeared),
);
check(
	"the player stays in cruise while the lock charges",
	held.regimeWhileContested === "cruise",
);
check(
	"a held course is interdicted: the player drops to normal flight and the duel starts",
	held.afterCharge.regime === "normal" &&
		held.afterCharge.lastExit.startsWith("interdicted by") &&
		held.afterCharge.encounter?.phase === "duel",
	JSON.stringify(held.afterCharge),
);
check(
	"the raider's fire lands on the player's condition",
	held.afterDuel.struck,
	`pool ${held.poolBefore.toFixed(1)} → ${held.afterDuel.pool.toFixed(1)}; ${JSON.stringify(held.afterDuel)}`,
);

// Fire back: aim at the raider every frame and hold Space.
const fired = await page.evaluate(() => {
	const g = window.__seelite;
	const I = window.__int;
	if (!g.encounter || g.encounter.phase !== "duel") {
		// `cruise()` resets the flight, which ends any encounter — so the raider
		// is forced after it, never before.
		I.cruise();
		g.forceRaider("ahead", 0.5, 20);
		I.steps(4);
	}
	if (!g.encounter?.raider) I.steps(0.2);
	const start = g.encounter?.raider
		? I.pool(g.encounter.raider.condition)
		: null;
	// **Heat, not energy, says the gun fired.** A shield recharge draws on the
	// bank too, so energy falls in a duel whether or not the trigger does
	// anything; heat only rises on a step the gun fired. Read before the
	// raider-present guard, so this row tests the trigger and not the fight.
	let fired = false;
	g.keys.add(" ");
	I.steps(20, () => {
		if (g.condition.heat > 0) fired = true;
		const r = g.encounter?.raider;
		if (!r) return;
		const to = {
			x: r.flight.ship.pos.x - g.world.ship.pos.x,
			y: r.flight.ship.pos.y - g.world.ship.pos.y,
			z: r.flight.ship.pos.z - g.world.ship.pos.z,
		};
		g.setAttitude(to, g.shipUp());
	});
	g.keys.delete(" ");
	return {
		start,
		end: g.encounter?.raider ? I.pool(g.encounter.raider.condition) : null,
		phase: g.encounter?.phase ?? null,
		lastExit: g.lastExit,
		fired,
	};
});

check(
	"Space fires the player's pulse laser in flight",
	fired.fired,
	JSON.stringify(fired),
);
check(
	"aimed fire damages the raider through its condition, or destroys it",
	fired.start !== null &&
		(fired.end === null
			? fired.lastExit.endsWith("destroyed") || fired.lastExit.endsWith("fled")
			: fired.end < fired.start),
	JSON.stringify(fired),
);

// ---------------------------------------------------------------------------
// Turn hard: the lock breaks and the player keeps cruising.
// ---------------------------------------------------------------------------

const broke = await page.evaluate(() => {
	const g = window.__seelite;
	const I = window.__int;
	I.cruise();
	g.forceRaider("alongside", 0.5, 30);
	I.steps(0.6);
	const appeared = I.raider();
	// The courier's cruise turn rate, which `scripts/measure-interdiction-contest.ts`
	// prints: 0.90 rad/s.
	const rate = 0.9;
	// **Touched first, as a pilot's turn begins** (#408). The turn is placed by
	// `setAttitude` for a known rate, which the game does not see as input; with
	// the leg now tracking its station (in-system-travel.md §12.5) the tracker
	// steered the nose straight back. A pilot's first touch of the controls ends
	// the tracking and it never recaptures, so one frame of yaw input stands for
	// that touch. Held for the whole turn, the key yawed against the placed turn
	// and the two cancelled.
	g.keys.add("d");
	g.step(I.dt);
	g.keys.delete("d");
	I.steps(4, () => {
		// A yaw about the ship's own up axis. Rotating about the world's y axis
		// instead turns an inclined nose by only `rate × √(1 − n.y²)` — which is
		// what the first version of this arm did, at a nose 41° below the horizon,
		// and the raider held its lock through a turn too slow to break it.
		const n = g.nose();
		const u = g.shipUp();
		const a = rate * I.dt;
		const across = {
			x: u.y * n.z - u.z * n.y,
			y: u.z * n.x - u.x * n.z,
			z: u.x * n.y - u.y * n.x,
		};
		const turned = {
			x: n.x * Math.cos(a) + across.x * Math.sin(a),
			y: n.y * Math.cos(a) + across.y * Math.sin(a),
			z: n.z * Math.cos(a) + across.z * Math.sin(a),
		};
		g.setAttitude(turned, u);
	});
	return {
		appeared,
		regime: g.regime,
		encounter: g.encounter,
		lastExit: g.lastExit,
		after: I.raider(),
	};
});

check(
	"a hard turn breaks the lock: the raider is gone and the player still cruises",
	broke.appeared.encounter?.phase === "contest" &&
		broke.regime === "cruise" &&
		broke.encounter === null &&
		broke.lastExit.startsWith("broke") &&
		broke.after.contact === null &&
		!broke.after.meshInScene,
	JSON.stringify(broke),
);
await page.close();

// ---------------------------------------------------------------------------
// ?raider: a leg draws its raider when the spool completes.
// ---------------------------------------------------------------------------

const playtest = await browser.newPage({
	viewport: { width: 900, height: 620 },
});
watch(playtest);
await playtest.goto(gameUrl(origin, { seed: 42, raider: true }));
await bootedGame(playtest);
await playtest.evaluate(installHelpers);
const leg = await playtest.evaluate(() => {
	const g = window.__seelite;
	const I = window.__int;
	I.cruise();
	return {
		regime: g.regime,
		legStartedAtS: g.legStartedAtS,
		encounter: g.encounter
			? { phase: g.encounter.phase, appearsAtS: g.encounter.appearsAtS }
			: null,
	};
});
check(
	"under ?raider a cruise leg schedules a raider when the spool completes",
	leg.regime === "cruise" &&
		leg.encounter?.phase === "inbound" &&
		leg.encounter.appearsAtS > leg.legStartedAtS,
	JSON.stringify(leg),
);
await playtest.close();

const INTERCEPTOR_FIXTURE = [
	["h1", "beam-laser", 2, "E"],
	["u1", "shield-booster", 1, "E"],
];
console.log(
	`fixture: interceptor with ${INTERCEPTOR_FIXTURE.map(([k, m, s, g]) => `${k}=${m}/${s}${g}`).join(", ")}`,
);

const matchProbe = async (
	fixture,
	{ stripped = false, syntheticWeakHull = false } = {},
) => {
	const matchPage = await browser.newPage({
		viewport: { width: 900, height: 620 },
	});
	watch(matchPage);
	await matchPage.goto(gameUrl(origin, { seed: 42 }));
	await bootedGame(matchPage);
	await matchPage.evaluate(installHelpers);
	const result = await matchPage.evaluate(
		async ({ fixture, stripped, syntheticWeakHull }) => {
			const match = await import("/src/raider-strength-match.ts");
			const loadouts = await import("/src/loadout.ts");
			const credit = await import("/src/kill-credit.ts");
			const lasers = await import("/src/laser-modules.ts");
			const groups = await import("/src/fire-group.ts");
			if (syntheticWeakHull) {
				const { HULL_SPECS } = await import("/src/hull.ts");
				HULL_SPECS.interceptor = {
					...HULL_SPECS.interceptor,
					integrity: 40,
					shieldPool: 40,
				};
			}
			const g = window.__seelite;
			const I = window.__int;
			if (fixture) {
				g.flownHull = "interceptor";
				g.commander = {
					...g.commander,
					hull: "interceptor",
					loadout: {
						...loadouts.stockLoadout("interceptor"),
						...Object.fromEntries(
							fixture.map(([key, module, size, grade]) => [
								key,
								loadouts.makeModule(module, size, grade),
							]),
						),
					},
				};
			}
			if (stripped)
				g.commander = {
					...g.commander,
					loadout: { plant: loadouts.makeModule("power-plant", 1) },
				};
			const pilot = { hull: g.flownHull, loadout: g.commander.loadout };
			I.cruise();
			g.forceRaider("behind", 1, 30);
			I.steps(1.2);
			const inContest = g.encounter;
			const identity = (loadout) =>
				JSON.stringify(
					Object.entries(loadout).map(([k, m]) => [
						k,
						m.module,
						m.size,
						m.grade,
					]),
				);
			const atContest = identity(inContest.loadout);
			const expected = match.selectRaiderFit(
				g.npcFitSeedFor(inContest.slot.key),
				pilot,
			);
			I.steps(2.8);
			const duel = g.encounter;
			const atDuel = duel?.phase === "duel" ? identity(duel.loadout) : null;
			g.cycleFireGroup?.();
			g.condition = { ...g.condition, hull: g.condition.hull - 1 };
			I.steps(10);
			const later = g.encounter;
			const rates = later?.raider?.combat?.laserRates ?? null;
			const expectedRates = lasers.groupLaserRates(
				expected.loadout,
				groups
					.fireGroups(expected.loadout, "raider")
					.find((x) => x.kind === "lasers"),
			);
			return {
				atContest,
				atDuel,
				atLater: later?.phase === "duel" ? identity(later.loadout) : null,
				expectedIdentity: identity(expected.loadout),
				verdict: expected.verdict,
				contestVerdict: inContest.fitVerdict,
				laterVerdict: later?.fitVerdict,
				rates,
				expectedRates,
				dpsFitted: credit.fittedDps({
					hull: "raider",
					loadout: expected.loadout,
				}),
				ratesDps: rates?.damagePerS ?? null,
				struck:
					g.condition.hull < g.condition.hullMax ||
					g.condition.fore < g.condition.shieldMax,
				rackFree: !match.hasRack(expected.loadout),
				starter: match.isStarterPilot(pilot),
			};
		},
		{ fixture, stripped, syntheticWeakHull },
	);
	await matchPage.close();
	return result;
};

const courierMatch = await matchProbe(null);
console.log(
	`courier raider fit: ${courierMatch.expectedIdentity} (${courierMatch.verdict.survivalS.toFixed(1)} s)`,
);
check(
	"an involuntary interdiction fields the selected fit, stable from contest into the duel",
	courierMatch.atContest === courierMatch.expectedIdentity &&
		courierMatch.atDuel === courierMatch.expectedIdentity &&
		courierMatch.atLater === courierMatch.expectedIdentity,
	JSON.stringify(courierMatch),
);
check(
	"the stock courier meets a rack-free raider inside the 20-45 s window",
	courierMatch.starter &&
		courierMatch.rackFree &&
		courierMatch.verdict.ok &&
		courierMatch.verdict.survivalS >= 20 &&
		courierMatch.verdict.survivalS <= 45,
	JSON.stringify(courierMatch.verdict),
);
check(
	"the raider's actual guns are the selected fit's",
	courierMatch.rates !== null &&
		Math.abs(courierMatch.ratesDps - courierMatch.dpsFitted) < 1e-9 &&
		courierMatch.rates.damagePerS === courierMatch.expectedRates.damagePerS,
	JSON.stringify([courierMatch.rates, courierMatch.expectedRates]),
);

const interceptorMatch = await matchProbe(INTERCEPTOR_FIXTURE);
console.log(
	`interceptor raider fit: ${interceptorMatch.expectedIdentity} (${interceptorMatch.verdict.survivalS.toFixed(1)} s)`,
);
check(
	"a fitted interceptor draws a stable fit under its own ceiling and 20 s floor",
	interceptorMatch.starter === false &&
		interceptorMatch.verdict.ok &&
		interceptorMatch.verdict.survivalS >= 20 &&
		interceptorMatch.verdict.strength <= interceptorMatch.verdict.ceiling &&
		interceptorMatch.atContest === interceptorMatch.expectedIdentity &&
		interceptorMatch.atLater === interceptorMatch.expectedIdentity,
	JSON.stringify(interceptorMatch),
);

console.log(
	"negative control: synthetic interceptor hull with 40 integrity and 40 shield pool",
);
const retainedFloor = await matchProbe([], { syntheticWeakHull: true });
check(
	"a synthetic weak hull fields the retained floor and records its failed verdict into the duel",
	retainedFloor.verdict.kind === "floor-retained" &&
		retainedFloor.verdict.ok === false &&
		retainedFloor.verdict.reason === "short" &&
		retainedFloor.verdict.survivalS > 0 &&
		retainedFloor.verdict.survivalS < 20 &&
		retainedFloor.contestVerdict?.kind === "floor-retained" &&
		retainedFloor.laterVerdict?.kind === "floor-retained" &&
		retainedFloor.atDuel === retainedFloor.expectedIdentity,
	JSON.stringify(retainedFloor),
);

for (const [name, result] of [
	["stock courier", courierMatch],
	["fitted interceptor", interceptorMatch],
	["stripped courier", await matchProbe(null, { stripped: true })],
	["synthetic weak hull", retainedFloor],
]) {
	check(
		`the ${name}'s encounter records the selected verdict throughout the duel`,
		JSON.stringify(result.contestVerdict) === JSON.stringify(result.verdict) &&
			JSON.stringify(result.laterVerdict) === JSON.stringify(result.verdict) &&
			result.atContest === result.expectedIdentity &&
			result.atLater === result.expectedIdentity,
		JSON.stringify(result),
	);
}

const scopePage = await browser.newPage({
	viewport: { width: 900, height: 620 },
});
watch(scopePage);
await scopePage.goto(gameUrl(origin, { seed: 42 }));
await bootedGame(scopePage);
const scope = await scopePage.evaluate(async () => {
	const enc = await import("/src/encounter.ts");
	const npc = await import("/src/npc-loadout.ts");
	const g = window.__seelite;
	const record = g.world.system.record;
	const defender = enc.defenderEncounter(
		g.slotOperational,
		record.index,
		record,
		{
			target: "relay-scope-control",
			instance: 0,
			ordinal: 0,
			calledAtS: g.world.gameTime,
		},
	);
	if (!defender) return { defender: null };
	const fit = g.encounterFit(defender);
	const ordinary = npc.npcLoadout("raider", g.npcFitSeedFor(defender.slot.key));
	return {
		origin: defender.origin,
		same: JSON.stringify(fit) === JSON.stringify(ordinary),
	};
});
check(
	"a relay defender still receives its ordinary seeded fit",
	scope.origin === "defender" && scope.same === true,
	JSON.stringify(scope),
);
await scopePage.close();

await browser.close();
exit();
