// A default-layout probe (#381 D11): held roll and fresh command keys must not reach flight during death. https://github.com/jcfischer/seelite/issues/381
import { mkdir } from "node:fs/promises";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { SEED } from "./lib/view-set.mjs";
import { installFakePad, STANDARD_INDEX } from "./lib/fake-pad.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const browser = await launchChromium();
const { check, watch, exit } = tally();
const captures =
	process.env.DEATH_SEQUENCE_CAPTURE_DIR ?? "/tmp/seelite-node-1413";
await mkdir(captures, { recursive: true });

const read = () => {
	const g = window.__seelite;
	const run = g.deathSequence;
	return {
		beat: run?.beat,
		started: window.__deathStarted,
		elapsed: run?.elapsedS,
		outside: run?.outsideS,
		hull: g.shipMesh.visible,
		exploding: run?.exploding,
		points: g.deathExplosions.object.children.length,
		attached: g.deathExplosions.object.parent !== null,
		time: g.world.gameTime,
		pos: g.world.ship.pos,
		condition: g.condition,
		camera: run?.camera,
		collision: g.lastCollisionImpact,
		panels: g.cockpitSeat.children
			.filter((c) => c.name !== "cockpit-model")
			.every((c) => !c.visible),
		dark: !!document.querySelector("[data-death-frame]"),
		veil: document
			.querySelector("[data-death-sequence]")
			?.getAttribute("style"),
		cue: window.__deathCue,
		silent: !g.audio.audible("combat") && !g.audio.audible("music"),
		contacts: [...g.trafficContacts.values()].map((c) => ({
			id: c.id,
			pos: c.pos,
		})),
		raider: g.duelRaider()
			? {
					pos: g.duelRaider().flight.ship.pos,
					condition: g.duelRaider().condition,
				}
			: null,
		lines: [...document.querySelectorAll("[data-death-frame] > div")].map(
			(line) => line.textContent,
		),
	};
};

async function open(flags = {}) {
	const p = await browser.newPage({ viewport: { width: 1100, height: 720 } });
	watch(p);
	await p.addInitScript(installFakePad);
	await p.addInitScript(() => {
		new MutationObserver((records) => {
			for (const record of records)
				for (const node of record.addedNodes) {
					if (
						node instanceof HTMLElement &&
						node.hasAttribute("data-death-frame")
					)
						window.__deathReadingStarted = Number(node.dataset.startedAt);
				}
		}).observe(document, { childList: true, subtree: true });
	});
	await p.goto(gameUrl(origin, { seed: SEED, ...flags }));
	await bootedGame(p);
	await p.evaluate(() => {
		const g = window.__seelite;
		const begin = g.beginDeathSequence.bind(g);
		g.beginDeathSequence = (...args) => {
			const result = begin(...args);
			window.__deathStarted = {
				time: g.world.gameTime,
				pos: { ...g.world.ship.pos },
			};
			return result;
		};
		const play = g.play.bind(g);
		g.play = (cue) => {
			if (cue.kind === "explosion")
				window.__deathCue = {
					beat: g.deathSequence?.beat,
					age: g.deathSequence?.explosionAgeS,
					time: g.world.gameTime,
				};
			play(cue);
		};
		const history = [];
		window.__deathBeats = history;
		const render = g.render.bind(g);
		g.render = (dt) => {
			render(dt);
			const run = g.deathSequence;
			if (run && history.at(-1)?.beat !== run.beat)
				history.push({
					beat: run.beat,
					at: performance.now(),
					elapsed: run.elapsedS,
					outside: run.outsideS,
					hull: g.shipMesh.visible,
					exploding: run.exploding,
					camera: run.camera,
				});
		};
	});
	return p;
}

async function kill(p, mode) {
	return p.evaluate(async (mode) => {
		const g = window.__seelite;
		const { add, scale, sub, dot, cross, normalizeOr } = await import(
			"/src/vec3.ts"
		);
		g.condition = { ...g.condition, fore: 0, aft: 0, hull: 0.01 };
		if (mode === "station") {
			const station = g.world.system.contents.stations.find(
				(s) => s.type === "trade",
			);
			const id = station.id;
			const snap = g.dockingSnapshot(id);
			const across = normalizeOr(
				sub(snap.reference, scale(snap.axis, dot(snap.reference, snap.axis))),
				cross(snap.axis, { x: 0, y: 1, z: 0 }),
			);
			const off = g.interiorOf(id).halfAcrossKm * 1.5;
			const body = g.world.system.byId.get(id);
			g.resetDock();
			g.assist = false;
			g.regime = "normal";
			g.setThrottle(0);
			g.rates = { pitch: 0, yaw: 0, roll: 0 };
			g.setAttitude(scale(snap.axis, -1), snap.basis.up);
			g.world.ship.pos = add(
				body.pos,
				add(scale(snap.axis, snap.planeKm + 0.5), scale(across, off)),
			);
			g.world.ship.vel = add(g.stationVelocity(id), scale(snap.axis, -1));
			for (let i = 0; i < 40 && !g.dead; i++) g.step(g.units.MAX_DT);
			return {
				dead: g.dead,
				station: id,
				body: { ...g.world.system.byId.get(id).pos },
			};
		}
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
		for (let i = 0; i < 1200 && !g.dead; i++) g.step(g.units.MAX_DT);
		return { dead: g.dead, name: g.encounter?.name };
	}, mode);
}

const watched = await open({ "no-save": true });
await watched.keyboard.down("q");
await watched.mouse.down();
await watched.evaluate(
	(button) => window.__pad.hold(button),
	STANDARD_INDEX.home,
);
await watched.evaluate(() => window.__frames(3));
const gunfire = await kill(watched, "gunfire");
check(
	"real raider gunfire destroys the pilot",
	gunfire.dead,
	JSON.stringify(gunfire),
);
const power = await watched.evaluate(read);
check(
	"the fatal step finishes before the sequence freezes its camera and clock",
	power.time === power.started.time &&
		JSON.stringify(power.pos) === JSON.stringify(power.started.pos),
	JSON.stringify({
		atStart: power.started,
		afterStep: { time: power.time, pos: power.pos },
	}),
);
check(
	"power loss starts with the panel faces off and the glass flash",
	power.beat === "power-loss" && power.panels && power.veil?.includes("white"),
	JSON.stringify(power),
);
await watched.keyboard.press("e");
check(
	"a press during the blackout cannot skip",
	(await watched.evaluate(read)).beat === "power-loss",
);
await watched.waitForFunction(() =>
	window.__deathBeats.some((entry) => entry.beat === "outside"),
);
const hull = await watched.evaluate(() =>
	window.__deathBeats.find((entry) => entry.beat === "outside"),
);
check(
	"outside view starts with the lost hull drawn",
	hull.hull && !hull.exploding && hull.camera !== null,
	JSON.stringify(hull),
);
await watched.waitForFunction(() => window.__seelite.deathSequence?.exploding);
const explosion = await watched.evaluate(read);
check(
	"the hull disappears under the explosion and its cue shares the frame",
	!explosion.hull &&
		explosion.points === 1 &&
		explosion.cue?.beat === "outside" &&
		explosion.cue.age < 0.12,
	JSON.stringify(explosion),
);
await watched.screenshot({ path: `${captures}/lost-ship-explosion.png` });
await watched.waitForFunction(
	() => window.__seelite.deathSequence?.beat === "fade",
);
await watched.screenshot({ path: `${captures}/lost-ship-fade.png` });
await watched.waitForSelector("[data-death-frame]");
const dark = await watched.evaluate(read);
const timings = await watched.evaluate(() => window.__deathBeats);
check(
	"the world and contacts remain frozen through every beat",
	dark.time === power.time &&
		JSON.stringify(dark.pos) === JSON.stringify(power.pos) &&
		JSON.stringify(dark.condition) === JSON.stringify(power.condition) &&
		JSON.stringify(dark.contacts) === JSON.stringify(power.contacts) &&
		power.raider !== null &&
		JSON.stringify(dark.raider) === JSON.stringify(power.raider),
	JSON.stringify({ power: power.time, dark: dark.time }),
);
check(
	"a held input never skips and the played sequence ends silent with no scene object",
	dark.dark && dark.silent && dark.points === 0 && !dark.attached,
	JSON.stringify(dark),
);
const timing = await watched.evaluate(
	async () => (await import("/src/death-sequence.ts")).DEATH_TIMING,
);
const beat = (name) => timings.find((b) => b.beat === name);
check(
	"the watched beats keep their specified wall durations",
	beat("outside")?.elapsed >= timing.powerLossS &&
		Math.abs((beat("fade").at - beat("outside").at) / 1000 - timing.outsideS) <
			0.3 &&
		Math.abs((beat("dark").at - beat("fade").at) / 1000 - timing.fadeS) < 0.3,
	JSON.stringify(timings),
);
await watched.keyboard.up("q");
await watched.close();

const collision = await open({ "no-save": true });
const struck = await kill(collision, "station");
check(
	"a real station impact destroys the ship",
	struck.dead,
	JSON.stringify(struck),
);
await collision.waitForFunction(
	() => window.__seelite.deathSequence?.beat === "outside",
);
const outside = await collision.evaluate(read);
const away = await collision.evaluate((body) => {
	const g = window.__seelite;
	const a = g.deathSequence.camera.pos;
	const b = g.world.ship.pos;
	return (
		(a.x - b.x) * (b.x - body.x) +
			(a.y - b.y) * (b.y - body.y) +
			(a.z - b.z) * (b.z - body.z) >
		0
	);
}, struck.body);
check(
	"the station collision camera is away from the struck body",
	away && outside.camera !== null,
	JSON.stringify(outside.camera),
);
await collision.screenshot({
	path: `${captures}/station-collision-outside.png`,
});
await collision.mouse.click(50, 50);
await collision.waitForSelector("[data-death-frame]");
check(
	"a fresh click skips straight to a silent clean dark frame",
	(await collision.evaluate(read)).silent &&
		!(await collision.evaluate(read)).attached,
);
await collision.close();

const saved = await open();
await saved.evaluate(async () => {
	const g = window.__seelite;
	window.__deathFlightStart = structuredClone(g.world.ship);
	if (!g.startDockedAtHome()) throw Error("death fixture could not dock");
	await g.saveStore.settled();
	const { setCommanderFixture } = await import(
		"/scripts/lib/commander-fixture.ts"
	);
	setCommanderFixture(g, { credits: 4242, cargo: { Food: 2 } });
	g.saveFlush("dock");
	await g.saveStore.settled();
});
await saved.waitForFunction(
	() => {
		const g = window.__seelite;
		return g.dockPhase !== "docked" || g.launch();
	},
	null,
	{ timeout: 20000, polling: 250 },
);
await saved.waitForFunction(
	() => window.__seelite.dockPhase === "flying",
	null,
	{ timeout: 30000 },
);
await saved.evaluate(async () => {
	const g = window.__seelite;
	await g.saveStore.settled();
	g.world.ship.pos = { ...window.__deathFlightStart.pos };
	g.world.ship.vel = { ...window.__deathFlightStart.vel };
	g.setLocalFrame(null);
	const { setCommanderFixture } = await import(
		"/scripts/lib/commander-fixture.ts"
	);
	setCommanderFixture(g, { credits: 9999 });
	const revert = g.saveStore.revertToLastDocked.bind(g.saveStore);
	g.saveStore.revertToLastDocked = (...args) =>
		new Promise((resolve) => {
			window.__releaseDeathWrite = () => resolve(revert(...args));
		});
});
await kill(saved, "gunfire");
await saved.waitForFunction(() => window.__seelite.deathSequence?.elapsedS > 1);
check(
	"a pending restore extends the dark panels past 0.7 seconds",
	(await saved.evaluate(read)).beat === "power-loss",
);
await saved.evaluate(() => window.__releaseDeathWrite());
await saved.waitForFunction(
	() => window.__seelite.deathSequence?.beat === "outside",
);
const reloadAt = await saved.evaluate(() => Date.now());
await saved.reload();
await bootedGame(saved);
await saved.waitForSelector("[data-death-frame]", { state: "detached" });
const woke = await saved.evaluate(() => ({
	docked: window.__seelite.dockPhase,
	wake: window.__seelite.wakeShown,
	hull: window.__seelite.flownHull,
	credits: window.__seelite.commander.credits,
	cargo: window.__seelite.commander.cargo,
	readingStarted: window.__deathReadingStarted,
}));
check(
	"reload during the outside shot wakes docked with the lost ship's cost committed",
	woke.docked === "docked" &&
		woke.hull === "courier" &&
		woke.wake?.cause === "destroyed" &&
		woke.wake.holdT === 2 &&
		woke.credits === 4242 &&
		Object.keys(woke.cargo).length === 0,
	JSON.stringify(woke),
);
check(
	"an outside-shot reload starts the dark frame's reading clock when it is shown",
	woke.readingStarted >= reloadAt,
	JSON.stringify({ reloadAt, readingStarted: woke.readingStarted }),
);
await saved.close();

for (const {
	label,
	flags,
	setup,
	kill: destroy = (p) => kill(p, "gunfire"),
	beat = "outside",
	press = (p) => p.keyboard.press("x"),
	expect = () => true,
} of [
	{
		label: "key",
		flags: { "no-save": true },
		setup: (p) =>
			p.evaluate(() => {
				window.__seelite.view = "chase";
			}),
		kill: async (p) => {
			await kill(p, "gunfire");
			check(
				"a death from chase first shows the failed cockpit panels",
				await p.evaluate(
					() =>
						window.__seelite.view === "cockpit" &&
						window.__seelite.deathSequence.beat === "power-loss",
				),
			);
		},
	},
	{
		label: "pad",
		flags: { "no-save": true },
		press: (p) =>
			p.evaluate((button) => window.__pad.hold(button), STANDARD_INDEX.home),
	},
	{
		label: "failed",
		flags: { "no-save": false },
		setup: (p) =>
			p.evaluate(() => {
				window.__seelite.saveStore.revertToLastDocked = async () => {
					throw Error("Intentional restore failure");
				};
			}),
		expect: (end) => end.lines.includes("Intentional restore failure"),
	},
	{
		label: "permadeath",
		flags: { permadeath: true },
		expect: (end) => end.lines.includes("No one answers your beacon."),
	},
	{
		label: "enclosed",
		flags: { "no-save": true },
		kill: (p) =>
			p.evaluate(() => {
				const g = window.__seelite;
				const star = g.world.system.bodies.find((body) => body.kind === "star");
				g.world.ship.pos = { ...star.pos };
				g.takeDamage(1e6, "fore", "heat", { kind: "heat", name: star.name });
			}),
		beat: "fade",
		expect: (end) => end.camera === null,
	},
]) {
	const p = await open(flags);
	await setup?.(p);
	await destroy(p);
	await p.waitForFunction(
		(beat) => window.__seelite.deathSequence?.beat === beat,
		beat,
	);
	await press(p);
	await p.waitForSelector("[data-death-frame]");
	const end = await p.evaluate(read);
	check(
		`${label}: the same sequence skips to its clean silent ending`,
		end.dark && end.silent && !end.attached && expect(end),
		JSON.stringify(end),
	);
	await p.close();
}
await browser.close();
exit();
