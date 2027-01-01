/**
 * Node #324 part (b)'s death path in the running game, by the principal's
 * ruling O5 (2026-09-14), narrowed by #654 (the principal's Q2 ruling on
 * #238, 2026-10-03): a death keeps the world and reverts only the commander.
 *
 * The headless rows in `tests/save-store.test.ts` own the store's half: the
 * world at the death beside the last dock's commander, a permadeath
 * commander refused, and a retired store writing nothing more. What only the
 * running game can answer is the wiring and the reload:
 *
 * 1. **With a save attached**, a hull at zero reverts the commander to the
 *    last dock and the page reloads into it — the leg's credits are gone and
 *    the ship is whole again, while the leg's world change (heat, written
 *    through the world's own writer) is still there.
 * 2. **Under `?no-save`**, there is nothing to restore: the ship stays
 *    destroyed, the clock holds, and the Commander overlay opens.
 * 3. **A death after a launch** (#660 D1, node #702) restores the commander
 *    as it launched — its credits — and the reload wakes docked at that
 *    station; since node #704 a death without ejecting costs the ship.
 * 4. **A death before the first dock** (#660 D10) wakes a new commander
 *    docked at the start system's trade station, in the world the death
 *    happened in.
 * 5. **An eject** (#660 D2, node #704), by the pilot's own held key with a
 *    pod fitted, wakes at the launch station with the launch hull and the
 *    other fittings, the hold empty and the pod spent; arm 3's death without
 *    ejecting, pod fitted, wakes in a stock courier with nothing (D4, D6).
 *    Both are told on the docked console what the death took.
 * 6. **The eject warning** (#660 D12) paints on the deck below the derived
 *    threshold with a pod fitted, names the key, and is said once per
 *    crossing.
 *
 * The kill is started from a timer inside the page so this script's `evaluate`
 * returns before the reload destroys the page it ran in.
 */
// A default-layout probe (#381 D11): arm 5 holds Backspace by name, as the
// shipped layout binds the eject, and a moved default turns it red for that
// reason.
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { marketInService } from "./lib/market-in-service.mjs";
import {
	warningIsPainted,
	warningPaintDiff,
} from "./lib/death-warning-paint.mjs";
import { awaitReload, shootClip, warningClip } from "./lib/death-recovery.mjs";
import {
	installDeathFrameObserver,
	inspectDeathReload,
	inspectDockHandoff,
	inspectMinimumTime,
	readDeathFrame,
} from "./lib/death-frame-probe.mjs";
import { installFakePad, STANDARD_INDEX } from "./lib/fake-pad.mjs";
import {
	installFlightFixtureHooks,
	rememberFlightFixture,
} from "./lib/probe-flight-fixture.mjs";

const ORIGIN =
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
const origin = await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, watchShaders, exit } = tally();

const DOCK_CREDITS = 4242;
const LEG_CREDITS = 9999;

// ---------------------------------------------------------------------------
// Arm 1: a save attached. Death reverts to the last dock and reloads.
// ---------------------------------------------------------------------------

const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
watch(page);
await page.goto(gameUrl(origin, { seed: 42 }));
await bootedGame(page);
const deathLaw = await page.evaluate(async () => {
	const module = await import("/src/death-frame.ts");
	return { key: module.DEATH_FRAME_KEY };
});

const armed = await page.evaluate(
	async ({ dock, leg }) => {
		const g = window.__seelite;
		if (!g.saveStore) return { store: false };
		const ws = await import("/src/world-state.ts");
		const legal = await import("/src/legal.ts");
		// The dock checkpoint, then a leg that moved on from it — in the
		// commander (credits) and in the world (Wanted heat, #654).
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			credits: dock,
		});
		g.saveStore.markDirty();
		g.saveFlush("dock");
		await g.saveStore.settled();
		const standingAtDock = g.legalStanding();
		g.commerceWorld = ws.setLegalHeat(
			g.commerceWorld,
			g.world.system.record.galaxy,
			(legal.WANTED_HEAT + legal.FUGITIVE_HEAT) / 2,
			g.world.gameTime,
		);
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			credits: leg,
		});
		g.saveStore.markDirty();
		g.saveFlush("jump");
		await g.saveStore.settled();
		const read = async (kind) =>
			(await g.save.backend.read(g.save.defaultSlot, kind))?.commander?.state
				?.credits ?? null;
		return {
			store: true,
			live: await read("live"),
			lastDocked: await read("lastDocked"),
			standingAtDock,
			standingOnLeg: g.legalStanding(),
		};
	},
	{ dock: DOCK_CREDITS, leg: LEG_CREDITS },
);

check(
	"the fixture: a dock checkpoint behind a leg that moved on, in both halves",
	armed.store &&
		armed.lastDocked === DOCK_CREDITS &&
		armed.live === LEG_CREDITS &&
		armed.standingAtDock === "clean" &&
		armed.standingOnLeg === "wanted",
	JSON.stringify(armed),
);

const reloaded = page.waitForEvent("load", { timeout: 20000 });
const killed = await page.evaluate(async () => {
	const g = window.__seelite;
	setTimeout(() => g.takeDamage(1e6, "fore", "probe"), 0);
	return true;
});
let reloadSeen = false;
try {
	await reloaded;
	reloadSeen = true;
} catch {
	reloadSeen = false;
}
check("a hull at zero reloads the page", killed && reloadSeen);

let after = null;
if (reloadSeen) {
	await bootedGame(page);
	after = await page.evaluate(async () => {
		const g = window.__seelite;
		const c = g.condition;
		const live = await g.save.backend.read(g.save.defaultSlot, "live");
		return {
			credits: g.commander.credits,
			dead: g.dead,
			whole: c.hull === c.hullMax && c.fore > 0 && c.aft > 0,
			liveCredits: live?.commander?.state?.credits ?? null,
			standing: g.legalStanding(),
		};
	});
}
check(
	// **Which commander boots, not where the ship is.** The fixture writes the
	// dock record from flight with `saveFlush("dock")`, so the ship it restores
	// is in flight too; this row proves the reload loads `lastDocked`'s
	// commander (sage round 1 on #324). A boot parked at a station is
	// `probe-save.mjs`'s.
	"the reload boots the last dock's commander: the leg's credits are gone",
	after?.credits === DOCK_CREDITS && after?.liveCredits === DOCK_CREDITS,
	JSON.stringify(after),
);
check(
	// #654: the world half is the one the death happened in. The heat the leg
	// earned is still on the pilot after the reload, as the ruling says.
	"the world keeps the leg: the heat earned before the death stands",
	after?.standing === "wanted",
	JSON.stringify(after),
);
check(
	"the restored ship is alive and whole",
	after !== null && after.dead === false && after.whole,
	JSON.stringify(after),
);
await page.close();

// ---------------------------------------------------------------------------
// Arm 1b: a death with a docked `lastDocked` re-docks on reload (node #658).
// ---------------------------------------------------------------------------
// The fixture above writes the dock record from flight, so `dockedAt` is null.
// A real dock sets `dockedAt` in `commanderRecord()`, and `restoreDockedAt`
// picks it up on reload. This arm seeds a `lastDocked` with `dockedAt` set by
// modifying the record directly, then kills the ship and checks the reload
// comes back docked.

const dockPage = await browser.newPage({
	viewport: { width: 900, height: 620 },
});
watch(dockPage, "docked-death");
await dockPage.goto(gameUrl(origin, { seed: 42 }));
await bootedGame(dockPage);

const dockArmed = await dockPage.evaluate(
	async ({ dock }) => {
		const g = window.__seelite;
		if (!g.saveStore) return { store: false };
		// Find the trade station's carrier key.
		const station = g.world.system.contents.stations.find(
			(s) => s.type === "trade",
		);
		if (!station) return { store: true, station: false };
		const key = `${g.world.system.record.index}:${station.localCarrierId}`;
		// Write a dock checkpoint with `dockedAt` set, as a real dock flush would.
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			credits: dock,
		});
		const env = g.saveEnvelope();
		const record = { ...env.commander, dockedAt: key };
		const blob = g.save.serialize({ world: env.world, commander: record });
		await g.save.backend.write(g.save.defaultSlot, "lastDocked", blob);
		// Move credits on for the leg, then flush `live`.
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			credits: dock + 1000,
		});
		g.saveStore.markDirty();
		g.saveFlush("jump");
		await g.saveStore.settled();
		return { store: true, station: station.id, key };
	},
	{ dock: DOCK_CREDITS },
);

check(
	"arm 1b fixture: a docked lastDocked is seeded",
	dockArmed.store && dockArmed.station,
	JSON.stringify(dockArmed),
);

if (dockArmed.store && dockArmed.station) {
	const inspectReload = await inspectDeathReload(dockPage, check, "heat-death");
	const dockReloaded = dockPage.waitForEvent("load", { timeout: 20000 });
	const heatStar = await dockPage.evaluate(() => {
		const g = window.__seelite;
		const star = g.world.system.bodies.find((b) => b.kind === "star");
		g.world.ship.pos = {
			x: star.pos.x + star.radiusKm * 1.2,
			y: star.pos.y,
			z: star.pos.z,
		};
		g.world.ship.vel = { x: 0, y: 0, z: 0 };
		g.condition = { ...g.condition, hull: 0.6, hullTemp: 3 };
		g.clockHeld = false;
		setTimeout(() => g.step(g.units.MAX_DT), 0);
		return star.name;
	});
	await inspectReload([
		`Burned up near ${heatStar}.`,
		"Your beacon is transmitting.",
	]);
	let dockReloadSeen = false;
	try {
		await dockReloaded;
		dockReloadSeen = true;
	} catch {
		dockReloadSeen = false;
	}
	check("a docked death reloads the page", dockReloadSeen);

	if (dockReloadSeen) {
		await bootedGame(dockPage);
		await inspectDockHandoff(dockPage, check, "heat-death");
		const dockAfter = await dockPage.evaluate(async () => {
			const g = window.__seelite;
			return {
				credits: g.commander.credits,
				dockPhase: g.dock.phase,
				dockedAt: g.dockedAt,
				dead: g.dead,
				destruction: g.wakeShown?.destruction,
				message: document.querySelector("[data-live-station-message]")
					?.textContent,
				whole:
					g.condition.hull === g.condition.hullMax &&
					g.condition.fore > 0 &&
					g.condition.aft > 0,
			};
		});
		check(
			"a death with a docked lastDocked re-enters the station",
			dockAfter.dockPhase === "docked" &&
				dockAfter.dockedAt === dockArmed.station,
			JSON.stringify({
				dockPhase: dockAfter.dockPhase,
				dockedAt: dockAfter.dockedAt,
				want: dockArmed.station,
			}),
		);
		check(
			"and the restored commander has the dock's credits, not the leg's",
			dockAfter.credits === DOCK_CREDITS,
			JSON.stringify({ credits: dockAfter.credits, want: DOCK_CREDITS }),
		);
		check(
			"heat death names the star first on the docked wake notice after reload",
			dockAfter.destruction?.kind === "heat" &&
				dockAfter.destruction.name === heatStar &&
				dockAfter.message?.startsWith(`Burned up near ${heatStar}.`),
			JSON.stringify(dockAfter),
		);
		check(
			"and the restored ship is alive",
			!dockAfter.dead && dockAfter.whole,
			JSON.stringify(dockAfter),
		);
		await inspectMinimumTime(dockPage, check, [
			`Burned up near ${heatStar}.`,
			"Your beacon is transmitting.",
		]);
		await dockPage.reload();
		await bootedGame(dockPage);
		check(
			"a manual reload after wake shows no death frame",
			!(await dockPage.$("[data-death-frame]")) &&
				(await dockPage.evaluate(
					() => window.__deathFrameHistory.insertions === 0,
				)),
		);
	}
}
await dockPage.close();

const killAndReload = (p) =>
	awaitReload(p, async () => {
		await p.evaluate(() => {
			setTimeout(() => window.__seelite.takeDamage(1e6, "fore", "probe"), 0);
		});
		return true;
	});

const gunfireAndReload = (p, arm) =>
	awaitReload(p, () =>
		p.evaluate((arm) => {
			const g = window.__seelite;
			g.resetFlightToStart();
			let killer;
			if (arm === "carrier") {
				const actor = g.trafficActors[0];
				if (!actor) throw new Error("No carrier for the death arm");
				killer = {
					name: g.drawnName(actor),
					kill: () =>
						g.applyCarrierConsequence(
							{ kind: "return-fire", amount: 1e6, side: "fore" },
							actor,
							{},
							{},
						),
				};
			} else {
				const ship = g.world.ship.pos;
				const far = g.world.system.bodies
					.filter((b) => b.kind !== "star")
					.sort(
						(a, b) =>
							Math.hypot(b.pos.x - ship.x, b.pos.y - ship.y, b.pos.z - ship.z) -
							Math.hypot(a.pos.x - ship.x, a.pos.y - ship.y, a.pos.z - ship.z),
					)[0];
				g.targetId = far.id;
				g.faceTarget();
				g.engageCruise();
				for (let i = 0; i < 100 && g.regime !== "cruise"; i++)
					g.step(g.units.MAX_DT);
				g.forceRaider("behind", 0, 5);
				for (let i = 0; i < 100 && g.encounter?.phase !== "duel"; i++)
					g.step(g.units.MAX_DT);
				killer = {
					name: g.encounter?.name,
					kill: () => {
						for (let i = 0; i < 1200 && !g.dead; i++) g.step(g.units.MAX_DT);
					},
				};
			}
			g.condition = {
				...g.condition,
				fore: 0,
				aft: 0,
				hull: 2,
				sinceStruckS: 0,
			};
			g.takeDamage(1, "fore", "earlier hit", {
				kind: "gunfire",
				name: "Earlier attacker",
			});
			setTimeout(killer.kill, 0);
			return killer.name;
		}, arm),
	);

/** A fresh page on seed 42, booted: how arms 3 and 4 open. Arms 1 and 2
 *  predate it and open theirs inline. */
const openArm = async (label) => {
	const p = await browser.newPage({ viewport: { width: 900, height: 620 } });
	watch(p, label);
	await p.goto(gameUrl(origin, { seed: 42 }));
	await bootedGame(p);
	return p;
};

// ---------------------------------------------------------------------------
// Arms 3 and 5: a death restores the commander as it launched (#660 D1, node
// #702), at the cost of how it ended (#660 D2, D6, node #704).
// ---------------------------------------------------------------------------

const POD_FUNDS = 2777;
const FITTED = ["Docking Computer", "Escape Pod"];

/** Dock at the start trade station, buy the pod, a computer and Food, and
 *  launch: the commander a death will restore, at its cost. */
const dockBuyLaunch = async (p, label) => {
	await p.waitForFunction(() => !window.__seelite.clockHeld);
	await marketInService(p);
	const docked = await p.evaluate(
		async ({ funds, fitted }) => {
			const { freeSlot, legacyModule, moduleRow, equipmentNames } =
				await import("/src/loadout.ts");

			const g = window.__seelite;
			if (!g.saveStore) return { store: false };
			if (!g.startDockedAtHome()) return { store: true, docked: false };
			await g.saveStore.settled();
			const arrival = await g.save.backend.read(
				g.save.defaultSlot,
				"lastDocked",
			);
			// The real dock banked its station before the dock flush wrote: the
			// witness `hasDocked` reads after a reload (`death-checkpoint.ts`).
			const station = g.stationKey(
				g.world.system.contents.stations.find((s) => s.id === g.dockedAt),
			);
			const galaxy = String(g.world.system.record.galaxy);
			const visitedAtDock =
				arrival?.commander?.ladders?.visited?.[galaxy]?.stations?.includes(
					station,
				) ?? false;
			const funded =
				funds +
				fitted.reduce(
					(sum, name) =>
						sum + moduleRow(legacyModule(g.commander.hull, name)).priceCr,
					0,
				);
			(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(
				g,
				{ credits: funded },
			);
			const { outfittingScreen } = await import("/src/outfitting.ts");
			const { moduleKey } = await import("/src/module-stock.ts");
			const bought = [];
			for (const equipment of fitted) {
				const { hull, loadout } = g.commander;
				const module = legacyModule(hull, equipment);
				const slot = freeSlot(loadout, hull, module);
				const input = g.consoleInput(g.dockedStationContext());
				const { action, offer } = outfittingScreen(
					input,
					slot.key,
					"stock:" + moduleKey(moduleRow(module)),
				);
				if (!offer?.accepted)
					throw Error(equipment + " refused: " + offer?.reason);
				bought.push(g.transactStation(action));
				while (g.stationCommits.isSaving("yard"))
					await new Promise(requestAnimationFrame);
				if (g.commander.loadout[slot.key]?.module !== module.module)
					throw Error(g.stationConsoleMessage);
			}
			bought.push(
				g.transactStation({
					type: "buy-commodity",
					commodity: "Food",
					quantity: 2,
				}),
			);
			const credits = g.commander.credits;
			await new Promise((resolve) =>
				setTimeout(resolve, g.save.debounceMs + 200),
			);
			await g.saveStore.settled();
			const live = await g.save.backend.read(g.save.defaultSlot, "live");
			return {
				store: true,
				docked: true,
				station: g.dockedAt,
				bought,
				funded,
				credits,
				food: g.commander.cargo.Food ?? 0,
				liveCredits: live?.commander?.state?.credits ?? null,
				arrivalPod:
					equipmentNames(arrival?.commander?.state.loadout ?? {})?.includes(
						"Escape Pod",
					) ?? null,
				visitedAtDock,
			};
		},
		{ funds: POD_FUNDS, fitted: FITTED },
	);
	check(
		`${label} fixture: docked at the start trade station by the protocol`,
		docked.store && docked.docked && docked.arrivalPod === false,
		JSON.stringify(docked),
	);
	check(
		`${label}: the real dock banked its station into the record the dock flush wrote`,
		docked.visitedAtDock === true,
		JSON.stringify(docked),
	);
	check(
		`${label}: the pod, a computer and Food are bought at the till and reach live`,
		docked.bought?.every(Boolean) &&
			docked.food === 2 &&
			docked.credits < docked.funded &&
			docked.liveCredits === docked.credits,
		JSON.stringify(docked),
	);
	if (!docked.docked) return null;
	// A launch the lane holds is retried, as `stepHeldLaunch` retries it.
	await p.waitForFunction(
		() => {
			const g = window.__seelite;
			return g.dockPhase !== "docked" || g.launch();
		},
		null,
		{ timeout: 20000, polling: 250 },
	);
	await p.waitForFunction(() => window.__seelite.dockPhase === "flying", null, {
		timeout: 30000,
	});
	const launched = await p.evaluate(async (leg) => {
		const { migrateEquipment, equipmentNames } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		await g.saveStore.settled();
		const record = await g.save.backend.read(g.save.defaultSlot, "lastDocked");
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			credits: leg,
		});
		g.saveStore.markDirty();
		g.saveFlush("jump");
		await g.saveStore.settled();
		return {
			credits: record?.commander?.state?.credits ?? null,
			pod:
				equipmentNames(record?.commander?.state.loadout ?? {})?.includes(
					"Escape Pod",
				) ?? false,
			food: record?.commander?.state?.cargo?.Food ?? 0,
			dockedAt: record?.commander?.dockedAt ?? null,
		};
	}, LEG_CREDITS);
	check(
		`${label}: the undock flush writes lastDocked: the commander as it launched, at that station`,
		launched.credits === docked.credits &&
			launched.pod &&
			launched.food === 2 &&
			launched.dockedAt !== null,
		JSON.stringify(launched),
	);
	return { station: docked.station, credits: docked.credits };
};

/** What the reload woke to: where, with what, and what it was told. */
const wokeTo = (p) =>
	p.evaluate(async () => {
		const { migrateEquipment, equipmentNames } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		const hull = await import("/src/hull.ts");
		g.updateCockpit();
		const message = document.querySelector("[data-live-station-message]");
		const text = message?.textContent ?? null;
		g.leftTab = "Communications";
		g.commsPage.press("view", "Events");
		g.updateCockpit();
		const log = document.querySelector("[data-live-raider-log]")?.textContent;
		return {
			phase: g.dockPhase,
			dockedAt: g.dockedAt,
			credits: g.commander.credits,
			hull: g.commander.hull,
			baseline: hull.PLAYER_BASELINE_HULL,
			fuelFull: g.commander.fuelLy === hull.HULL_SPECS[g.commander.hull].tankLy,
			equipment: [...equipmentNames(g.commander.loadout ?? {})].sort(),
			cargo: Object.keys(g.commander.cargo).length,
			wake: g.wakeShown,
			message: text,
			logged: Boolean(text && log?.includes(text)),
			dead: g.dead,
		};
	});

// Arm 3: a death without ejecting, a pod fitted (#660 D4, D6). The ship goes.
for (const arm of ["raider", "carrier"]) {
	const launchPage = await openArm(`${arm}-death`);
	const launchedForDeath = await dockBuyLaunch(launchPage, `arm 3 ${arm}`);
	if (launchedForDeath) {
		const seen = await gunfireAndReload(launchPage, arm);
		check(`${arm}: a death after the launch reloads the page`, seen);
		if (seen) {
			await bootedGame(launchPage);
			const woke = await wokeTo(launchPage);
			check(
				`${arm}: the fatal gunfire replaces the earlier attacker and opens the wake notice after reload`,
				woke.wake?.destruction?.kind === "gunfire" &&
					woke.wake.destruction.name === seen &&
					woke.message?.startsWith(`Shot down by ${seen}.`) &&
					!woke.message.includes("Earlier attacker"),
				JSON.stringify({
					wake: woke.wake,
					message: woke.message,
					attacker: seen,
				}),
			);
			check(
				`${arm}: a death without ejecting wakes docked at the launch station with the launch credits`,
				woke.phase === "docked" &&
					woke.dockedAt === launchedForDeath.station &&
					woke.credits === launchedForDeath.credits &&
					!woke.dead,
				JSON.stringify({ ...woke, want: launchedForDeath }),
			);
			check(
				`${arm}: in a stock courier with a full tank: no pod, no computer, an empty hold`,
				woke.hull === woke.baseline &&
					woke.fuelFull &&
					woke.equipment.length === 1 &&
					woke.equipment[0] === "Extra Pulse Laser" &&
					woke.cargo === 0,
				JSON.stringify(woke),
			);
			check(
				`${arm}: and the console says the ship was lost`,
				woke.wake?.cause === "destroyed" &&
					woke.message?.includes("tug answered your beacon.") &&
					woke.message.includes("Lost: your courier") &&
					woke.message.includes("issued a stock courier with a full tank") &&
					woke.message.includes(
						`${LEG_CREDITS - launchedForDeath.credits} Cr earned since launch was lost.`,
					) &&
					woke.logged,
				JSON.stringify({ wake: woke.wake, message: woke.message }),
			);
		}
	}
	await launchPage.close();
}

// Arm 5: the pod, ejected by the pilot's own held key (#660 D2, node #704).
// The hold and the pod go; the computer, the hull and the credits stay.
const ejectPage = await openArm("pod-eject");
const launchedForEject = await dockBuyLaunch(ejectPage, "arm 5");
if (launchedForEject) {
	const inspectReload = await inspectDeathReload(ejectPage, check, "eject");
	const law = await ejectPage.evaluate(async () => {
		const eject = await import("/src/eject.ts");
		const g = window.__seelite;
		g.view = "cockpit";
		g.setHeadLook("forward");
		return { holdMs: eject.EJECT_HOLD_S * 1000 };
	});
	const reloaded = ejectPage.waitForEvent("load", { timeout: 20000 });
	await ejectPage.keyboard.down("Backspace");
	await inspectReload(["You ejected.", "Your beacon is transmitting."]);
	let seen = false;
	try {
		await reloaded;
		seen = true;
	} catch {
		seen = false;
	}
	await ejectPage.keyboard.up("Backspace");
	check(
		`a held Backspace with a pod in flight ejects, and the page reloads (hold ${law.holdMs} ms)`,
		seen,
	);
	if (seen) {
		await bootedGame(ejectPage);
		await inspectDockHandoff(ejectPage, check, "eject");
		const woke = await wokeTo(ejectPage);
		check(
			"an eject wakes docked at the launch station with the launch credits",
			woke.phase === "docked" &&
				woke.dockedAt === launchedForEject.station &&
				woke.credits === launchedForEject.credits &&
				!woke.dead,
			JSON.stringify({ ...woke, want: launchedForEject }),
		);
		check(
			"with the launch hull and the computer kept, the pod spent and the hold empty",
			woke.hull === woke.baseline &&
				woke.equipment.join() === "Docking Computer,Extra Pulse Laser" &&
				woke.cargo === 0,
			JSON.stringify(woke),
		);
		check(
			"and the console says the pod brought them back and what it cost",
			woke.wake?.cause === "eject" &&
				woke.wake?.destruction === undefined &&
				woke.wake?.holdT === 2 &&
				woke.message?.startsWith("You ejected in your escape pod.") === true &&
				woke.message.includes(
					"insurer replaced your courier with its fittings",
				) &&
				woke.logged,
			JSON.stringify({ wake: woke.wake, message: woke.message }),
		);
	}
}
await ejectPage.close();

// ---------------------------------------------------------------------------
// Arm 4: a pilot who never docked wakes as a new commander at the start
// system's trade station (#660 D10, node #702).
// ---------------------------------------------------------------------------

const firstPage = await openArm("first-death");

const flown = await firstPage.evaluate(async (leg) => {
	const g = window.__seelite;
	if (!g.saveStore) return { store: false };
	const ws = await import("/src/world-state.ts");
	const trade = g.world.system.contents.stations.find(
		(s) => s.type === "trade",
	);
	// A leg the death keeps in the world: a system marked visited that the
	// start is not.
	const galaxy = g.world.system.record.galaxy;
	const elsewhere = (g.world.system.record.index + 1) % 256;
	g.commerceWorld = ws.visit(g.commerceWorld, galaxy, elsewhere);
	(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
		credits: leg,
	});
	(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
		cargo: { ...g.commander.cargo, Food: 2 },
	});
	g.saveStore.markDirty();
	g.saveFlush("jump");
	await g.saveStore.settled();
	return {
		store: true,
		trade: trade?.id ?? null,
		// `station-trade` is every system's id; the index says which one.
		system: g.world.system.record.index,
		elsewhere,
		lastDocked:
			(await g.save.backend.read(g.save.defaultSlot, "lastDocked")) !== null,
		phase: g.dockPhase,
	};
}, LEG_CREDITS);
check(
	"arm 4 fixture: a free start in flight with no lastDocked",
	flown.store &&
		flown.trade !== null &&
		!flown.lastDocked &&
		flown.phase === "flying",
	JSON.stringify(flown),
);

if (flown.store && flown.trade) {
	const seen = await killAndReload(firstPage);
	check("a death before the first dock reloads the page", seen);
	if (seen) {
		await bootedGame(firstPage);
		const woke = {
			...(await wokeTo(firstPage)),
			...(await firstPage.evaluate(async (elsewhere) => {
				const g = window.__seelite;
				const commerce = await import("/src/station-commerce.ts");
				return {
					system: g.world.system.record.index,
					startingCredits: commerce.STARTING_CREDITS,
					visitedKept:
						g.commerceWorld.galaxies[
							g.world.system.record.galaxy
						].visited.includes(elsewhere),
					overlayOpen: g.commanderOverlay?.isOpen() ?? null,
				};
			}, flown.elsewhere)),
		};
		check(
			"the reload wakes a new commander docked at the start trade station",
			woke.phase === "docked" &&
				woke.dockedAt === flown.trade &&
				woke.system === flown.system &&
				woke.credits === woke.startingCredits &&
				woke.hull === woke.baseline &&
				woke.cargo === 0 &&
				!woke.dead &&
				woke.overlayOpen !== true,
			JSON.stringify({ ...woke, want: flown.trade, wantSystem: flown.system }),
		);
		check(
			"and the world keeps the leg flown before the death",
			woke.visitedKept,
			JSON.stringify(woke),
		);
		check(
			"and the console names the rescue station without calling the pilot new",
			woke.wake?.holdT === 2 &&
				Boolean(woke.wake?.rescue) &&
				woke.message?.includes(
					`${woke.wake.rescue.station}'s tug answered your beacon.`,
				) === true &&
				!woke.message.includes("new commander") &&
				!woke.message?.includes("where you launched"),
			JSON.stringify({ wake: woke.wake, message: woke.message }),
		);
	}
}
await firstPage.close();

// ---------------------------------------------------------------------------
// Arm 6: the eject warning on the glass (#660 D12, node #704).
// ---------------------------------------------------------------------------
// Under `?no-save`, since nothing here dies. The pod and the hull are
// fixtures; what is read is the page's answer to them: the sentence the draw
// recorded, the pixels it moved against a same-page control with the hull
// whole — and a null control, two shots with nothing changed, for what the
// frame moves on its own — and how many times the voice was asked for.

const warnPage = await browser.newPage({
	viewport: { width: 1280, height: 760 },
});
watch(warnPage, "eject-warning");
await installFlightFixtureHooks(warnPage);
await warnPage.goto(gameUrl(origin, { seed: 42, "no-save": true }));
await bootedGame(warnPage);
await warnPage.waitForFunction(() => !window.__seelite.clockHeld);
const resetNoSaveFlight = await rememberFlightFixture(warnPage);
const law = await warnPage.evaluate(async () => {
	const { migrateEquipment } = await import("/src/loadout.ts");
	const g = window.__seelite;
	const cost = await import("/src/death-cost.ts");
	const names = await import("/src/key-names.ts");
	const market = await import("/src/market.ts");
	g.view = "cockpit";
	g.setHeadLook("forward");
	const frames = (n) =>
		new Promise((resolve) => {
			let k = 0;
			const tick = () => (++k >= n ? resolve() : requestAnimationFrame(tick));
			requestAnimationFrame(tick);
		});
	const want = cost.ejectWarningText(names.ejectPrompt(g.layoutInForce()));
	const write = g.cockpit.text.write;
	window.__warning = {
		frames,
		async hull(hull) {
			g.condition = { ...g.condition, hull };
			await frames(4);
		},
		async pod(on) {
			g.commander = {
				...g.commander,
				loadout: migrateEquipment(
					g.commander.hull,
					on ? [market.ESCAPE_POD] : [],
				).loadout,
			};
			await frames(4);
		},
		read: () => ({
			due: g.ejectWarningDue,
			render: g.ejectWarningRender,
			alarm: g.leg.hullAlarmRender?.text ?? null,
		}),
		async intercept(fill) {
			const seen = { count: 0 };
			g.cockpit.text.write = function (source, lines) {
				if (source === "notices")
					lines = lines.flatMap((line) => {
						if (line.text !== want) return [line];
						seen.count += 1;
						return fill === null ? [] : [{ ...line, fill }];
					});
				return write.call(this, source, lines);
			};
			await frames(4);
			return seen.count;
		},
		async restore() {
			g.cockpit.text.write = write;
			await frames(4);
		},
	};
	return {
		want,
		threshold: cost.EJECT_WARNING_HULL,
		full: g.condition.hullMax,
	};
});
const inWarningPage = (method, arg) =>
	warnPage.evaluate(
		([method, arg]) => window.__warning[method](arg),
		[method, arg],
	);
const said = () => warnPage.evaluate(() => window.__seelite.ejectWarningsSaid);
await inWarningPage("pod", true);
await inWarningPage("hull", law.full);
const saidBefore = await said();
await inWarningPage("hull", law.threshold - 1);
const clip = await warningClip(warnPage);
const warning = await shootClip(warnPage, clip);
await inWarningPage("frames", 1);
const jitter = warningPaintDiff(warning, await shootClip(warnPage, clip));
const render = (await inWarningPage("read")).render;
const saidOnce = (await said()) - saidBefore;
await inWarningPage("frames", 10);
const saidStill = (await said()) - saidBefore;
await inWarningPage("pod", false);
const noPod = await inWarningPage("read");
await inWarningPage("pod", true);
const saidAgain = (await said()) - saidBefore;
await inWarningPage("hull", law.full);
const healed = await inWarningPage("read");
const control = await shootClip(warnPage, clip);
const painted = warningPaintDiff(control, warning);
const controls = [];
await inWarningPage("hull", law.threshold - 1);
for (const fill of [null, "rgba(255, 110, 96, 0.97)"]) {
	const intercepted = await inWarningPage("intercept", fill);
	controls.push({
		fill,
		intercepted,
		painted: warningPaintDiff(control, await shootClip(warnPage, clip)),
	});
	await inWarningPage("restore");
}
const restored = warningPaintDiff(control, await shootClip(warnPage, clip));
const warned = {
	...law,
	clip,
	render,
	jitter,
	painted,
	controls,
	restored,
	saidOnce,
	saidStill,
	noPod,
	saidAgain,
	healed,
};
check(
	"below the threshold with a pod, the glass says to eject and names the key",
	warned.render?.text === warned.want && warned.want.includes("BACKSPACE"),
	JSON.stringify({ render: warned.render, want: warned.want }),
);
check(
	"and the sentence is painted: amber pixels move against the whole-hull control",
	warningIsPainted(warned.painted, warned.jitter),
	JSON.stringify({
		painted: warned.painted,
		jitter: warned.jitter,
		clip: warned.clip,
	}),
);
check(
	"removing the warning fails the paint gate on the same face",
	warned.controls[0].intercepted > 0 &&
		!warningIsPainted(warned.controls[0].painted, warned.jitter),
	JSON.stringify(warned.controls[0]),
);
check(
	"refusal-red warning strokes fail the paint gate; restoring amber passes",
	warned.controls[1].intercepted > 0 &&
		warned.controls[1].painted.moved > 200 &&
		!warningIsPainted(warned.controls[1].painted, warned.jitter) &&
		warningIsPainted(warned.restored, warned.jitter),
	JSON.stringify({ red: warned.controls[1], restored: warned.restored }),
);
check(
	"the voice says it once per crossing, and again after the warning lapsed",
	warned.saidOnce === 1 && warned.saidStill === 1 && warned.saidAgain === 2,
	JSON.stringify(warned),
);
check(
	"no pod, no warning; a whole hull, no warning",
	warned.noPod.due === false &&
		warned.noPod.render === null &&
		warned.healed.due === false &&
		warned.healed.render === null,
	JSON.stringify({ noPod: warned.noPod, healed: warned.healed }),
);
check(
	"a low hull is named on the glass without a pod, and the line goes when the hull is whole",
	/^HULL DAMAGED · \d+%$/.test(warned.noPod.alarm ?? "") &&
		warned.healed.alarm === null,
	JSON.stringify({ noPod: warned.noPod, healed: warned.healed }),
);

// ---------------------------------------------------------------------------
// Arm 2: ?no-save. Nothing to restore: destroyed, held, overlay open.
// ---------------------------------------------------------------------------

const bare = warnPage;
await bare.setViewportSize({ width: 900, height: 620 });
await resetNoSaveFlight();
check(
	"the no-save death starts from a whole, living flight fixture",
	await bare.evaluate(async () => {
		const g = window.__seelite;
		return (
			!g.dead &&
			!g.clockHeld &&
			g.dockPhase === "flying" &&
			g.condition.hull === g.condition.hullMax &&
			g.collisionImpacts === 0
		);
	}),
);
const ended = await bare.evaluate(async () => {
	const g = window.__seelite;
	const before = g.commanderOverlay?.isOpen() ?? null;
	g.takeDamage(1e6, "fore", "probe");
	// `onDeath` is async; the overlay opens once its promise settles.
	await new Promise((resolve) => setTimeout(resolve, 50));
	return {
		store: g.saveStore !== null,
		overlayBefore: before,
		dead: g.dead,
		clockHeld: g.clockHeld,
		lastExit: g.lastExit,
		overlayOpen: g.commanderOverlay?.isOpen() ?? null,
	};
});
check(
	"under ?no-save a death holds the clock and says the ship is destroyed",
	!ended.store &&
		ended.dead &&
		ended.clockHeld &&
		ended.lastExit === "ship destroyed",
	JSON.stringify(ended),
);
await bare.waitForSelector("[data-death-frame]");
check(
	"and the death frame waits before opening Commander",
	ended.overlayBefore === false &&
		ended.overlayOpen === false &&
		JSON.stringify((await bare.evaluate(readDeathFrame)).lines) ===
			JSON.stringify(["Your ship was destroyed."]),
	JSON.stringify(ended),
);
const shortcuts = await bare.evaluate(() => {
	let leaked = 0;
	const listener = () => leaked++;
	window.addEventListener("keydown", listener);
	const allowed = [
		{ code: "KeyR", key: "r", metaKey: true },
		{ code: "KeyR", key: "r", ctrlKey: true },
		{ code: "F5", key: "F5" },
	].map((options) => {
		const event = new KeyboardEvent("keydown", {
			...options,
			cancelable: true,
		});
		window.dispatchEvent(event);
		window.dispatchEvent(new KeyboardEvent("keyup", options));
		return !event.defaultPrevented;
	});
	window.removeEventListener("keydown", listener);
	return {
		allowed,
		leaked,
		overlay: window.__seelite.commanderOverlay.isOpen(),
	};
});
check(
	"browser reload shortcuts keep their default without reaching the game or dismissing the frame",
	shortcuts.allowed.every(Boolean) &&
		shortcuts.leaked === 0 &&
		!shortcuts.overlay &&
		(await bare.evaluate(readDeathFrame)).onTop,
	JSON.stringify(shortcuts),
);
await bare.keyboard.press("Space");
check(
	"a new key opens Commander and removes the no-save death frame",
	await bare.evaluate(
		() =>
			window.__seelite.commanderOverlay.isOpen() &&
			!document.querySelector("[data-death-frame]"),
	),
);
await bare.close();

function observeRecoverySurface(failure) {
	let failed = false;
	const shown = () => {
		if (failure === "import") return failed;
		return failure === "overlay"
			? !!document.querySelector("[data-commander-overlay]")
			: [...document.querySelectorAll("button")].some(
					(button) =>
						button.textContent === "Retry" && button.checkVisibility(),
				);
	};
	const record = () => {
		if (!shown()) return;
		window.__recoverySurface ??= { covered: false };
		window.__recoverySurface.covered ||=
			!!document.querySelector("[data-death-frame]");
	};
	if (failure === "import") {
		const fail = () => {
			failed = true;
			record();
		};
		window.addEventListener("error", fail);
		window.addEventListener("unhandledrejection", fail);
	}
	new MutationObserver(record).observe(document, {
		childList: true,
		subtree: true,
		attributes: true,
	});
}

for (const failure of ["import", "models", "overlay"]) {
	const failedBoot = await browser.newPage();
	watchShaders(failedBoot, `failed-${failure}`);
	failedBoot.on("pageerror", (error) => {
		if (
			failure !== "import" ||
			!error.message.includes("Intentional failed boot")
		)
			check(`${failure}: unexpected page error`, false, error.message);
	});
	await failedBoot.addInitScript(installDeathFrameObserver);
	await failedBoot.addInitScript(({ key }) => {
		sessionStorage.setItem(
			key,
			JSON.stringify({
				lines: ["Flew into Sol.", "Your beacon is transmitting."],
				startedAt: Date.now(),
			}),
		);
	}, deathLaw);
	await failedBoot.addInitScript(observeRecoverySurface, failure);
	if (failure === "import")
		await failedBoot.route("**/src/main.ts*", (route) =>
			route.fulfill({
				contentType: "text/javascript",
				body: 'throw Error("Intentional failed boot");',
			}),
		);
	if (failure === "models")
		await failedBoot.route("**/*.glb*", (route) => route.abort());
	await failedBoot.goto(
		gameUrl(
			origin,
			{ seed: 42 },
			{ boot: failure === "overlay" ? null : "direct" },
		),
	);
	await failedBoot.waitForFunction(
		() => window.__recoverySurface !== undefined,
		null,
		{ timeout: 20000 },
	);
	const recovery = await failedBoot.evaluate(() => ({
		...window.__recoverySurface,
		insertions: window.__deathFrameHistory.insertions,
	}));
	check(
		`${failure}: a failed boot or Commander overlay is never covered by carried text`,
		recovery.insertions > 0 && !recovery.covered,
		JSON.stringify(recovery),
	);
	if (failure === "models")
		check(
			"the failed model boot exposes Retry",
			await failedBoot.getByRole("button", { name: "Retry" }).isVisible(),
		);
	await failedBoot.close();
}

for (const mode of ["missing", "refused"]) {
	const noSession = await browser.newPage();
	watch(noSession, `session-${mode}`);
	await noSession.goto(gameUrl(origin, { seed: 42 }));
	await bootedGame(noSession, undefined, { sky: false });
	const denySession = (mode) => {
		Object.defineProperty(window, "sessionStorage", {
			configurable: true,
			get: () => {
				if (mode === "refused") throw Error("session storage refused");
				return null;
			},
		});
	};
	await noSession.evaluate(denySession, mode);
	await noSession.addInitScript(denySession, mode);
	await noSession.addInitScript(installDeathFrameObserver);
	const seen = await killAndReload(noSession);
	if (seen) await bootedGame(noSession, undefined, { sky: false });
	check(
		`session storage ${mode}: death still restores and reloads without a carried frame`,
		seen &&
			(await noSession.evaluate(
				() =>
					!window.__seelite.dead &&
					window.__seelite.dockPhase === "docked" &&
					window.__deathFrameHistory.insertions === 0,
			)),
	);
	await noSession.close();
}

async function checkNextOverlayClick(page, check, press) {
	const clicked = await page.evaluate(() => {
		let clicks = 0;
		const target = document.createElement("button");
		target.textContent = "Click control";
		target.style.cssText = "position:fixed;left:0;top:0;z-index:20000";
		target.addEventListener("click", () => clicks++);
		document.body.append(target);
		window.__endingClickCount = () => clicks;
		return { x: target.offsetWidth / 2, y: target.offsetHeight / 2 };
	});
	await page.mouse.click(clicked.x, clicked.y);
	check(
		`after a ${press} dismissal the next overlay click works`,
		await page.evaluate(() => window.__endingClickCount() === 1),
	);
}

for (const { label, flags, press, expectedLines, fault, dismiss } of [
	{
		label: "permadeath",
		flags: { permadeath: true },
		press: "right-click",
		expectedLines: ["Your ship was destroyed.", "No one answers your beacon."],
		fault: null,
		dismiss: async (page) => {
			await page.mouse.click(450, 310, { button: "right" });
			await checkNextOverlayClick(page, check, "right-click");
		},
	},
	{
		label: "no-save-click",
		flags: { "no-save": true },
		press: "left-click",
		expectedLines: ["Your ship was destroyed."],
		fault: null,
		dismiss: async (page) => {
			await page.mouse.click(450, 310);
			await checkNextOverlayClick(page, check, "left-click");
		},
	},
	{
		label: "pinned-system",
		flags: { system: 0 },
		press: "pad",
		expectedLines: ["Your ship was destroyed."],
		fault: null,
		dismiss: async (page) => {
			await page.evaluate(
				(button) => window.__pad.hold(button),
				STANDARD_INDEX.a,
			);
			await page.evaluate(() => window.__frames(3));
		},
	},
	{
		label: "restore-error",
		flags: {},
		press: "key",
		expectedLines: [
			"Your ship was destroyed.",
			"Storage is full. Your commander could not be restored.",
		],
		fault: "Storage is full. Your commander could not be restored.",
		dismiss: (page) => page.keyboard.press("q"),
	},
]) {
	const ending = await browser.newPage({
		viewport: { width: 900, height: 620 },
	});
	watch(ending, label);
	await ending.addInitScript(installFakePad);
	await ending.goto(gameUrl(origin, { seed: 42, ...flags }));
	await bootedGame(ending, undefined, { sky: false });
	await ending.keyboard.down("q");
	await ending.mouse.down();
	await ending.evaluate(
		(button) => window.__pad.hold(button),
		STANDARD_INDEX.home,
	);
	await ending.evaluate(() => window.__frames(3));
	const dying = await ending.evaluate(async (fault) => {
		const g = window.__seelite;
		if (fault)
			g.saveStore.revertToLastDocked = async () => {
				throw Error(fault);
			};
		g.takeDamage(1e6, "fore", "probe");
		await new Promise((done) => setTimeout(done, 100));
		return { permadeath: g.permadeath, dead: g.dead, fault: g.saveFaultText() };
	}, fault);
	await ending.waitForSelector("[data-death-frame]");
	await ending.evaluate(() => {
		window.dispatchEvent(new Event("blur"));
		window.dispatchEvent(new Event("focus"));
	});
	await ending.keyboard.down("q");
	await ending.evaluate(() => window.__frames(3));
	const frame = await ending.evaluate(readDeathFrame);

	check(
		`${label}: held input does not dismiss the cause`,
		dying.dead &&
			frame.onTop &&
			JSON.stringify(frame.lines) === JSON.stringify(expectedLines) &&
			!(await ending.evaluate(() =>
				window.__seelite.commanderOverlay.isOpen(),
			)),
		JSON.stringify({ dying, frame }),
	);
	await ending.keyboard.up("q");
	await ending.mouse.up();
	await ending.evaluate(() => window.__pad.rest());
	await ending.evaluate(() => window.__frames(3));
	check(
		`${label}: releasing old input leaves the frame up`,
		(await ending.evaluate(readDeathFrame)).onTop,
	);
	await ending.evaluate(() => window.dispatchEvent(new Event("error")));
	check(
		`${label}: an unrelated error does not dismiss a no-rescue frame`,
		(await ending.evaluate(readDeathFrame)).onTop,
	);
	await dismiss(ending);
	const opened = await ending.evaluate(() => ({
		open: window.__seelite.commanderOverlay.isOpen(),
		frame: !!document.querySelector("[data-death-frame]"),
		text: document.querySelector("[data-commander-overlay]")?.textContent,
	}));
	check(
		`${label}: a fresh ${press} opens Commander`,
		opened.open && !opened.frame,
		JSON.stringify(opened),
	);

	if (fault)
		check(
			"the Commander overlay keeps the restore fault",
			dying.fault === fault && opened.text?.includes(fault),
			JSON.stringify(opened),
		);
	await ending.close();
}

await browser.close();
exit();
