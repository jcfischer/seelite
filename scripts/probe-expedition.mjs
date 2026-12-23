/** Boots the expedition flag and flies the trail through the live step. A default-layout probe (#381 D11): https://github.com/jcfischer/seelite/issues/1568 */
import { mkdirSync } from "node:fs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const out = process.env.EXPEDITION_SHOTS ?? null;
if (out) mkdirSync(out, { recursive: true });
const { check, watch, exit } = tally();
const browser = await launchChromium();
const context = await browser.newContext({
	viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
watch(page);
await page.addInitScript(() => {
	window.addEventListener("error", (e) =>
		console.error(`uncaught ${e.error?.stack}`),
	);
	window.addEventListener("unhandledrejection", (e) =>
		console.error(`unhandled ${e.reason?.stack}`),
	);
});
const errors = [];
page.on("console", (m) => {
	if (m.type() === "error") errors.push(m.text().slice(0, 1200));
});

const shoot = async (name) => {
	if (!out) return;
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 160; i++) g.render(1 / 20);
		g.updateCockpit();
	});
	await page.waitForTimeout(150);
	await page.screenshot({ path: `${out}/${name}.png` });
	console.log(`shot ${out}/${name}.png`);
};

const url = gameUrl(origin, { expedition: "FISCHER", fresh: "1" });
await page.goto(url);
await bootedGame(page);
await page.waitForFunction(() => window.__seelite.mfd, null, {
	timeout: 60000,
});

const boot = await page.evaluate(() => {
	const g = window.__seelite;
	return {
		phase: g.dockPhase,
		system: g.world.system.record.name,
		stations: g.world.system.contents.stations.length,
		fuel: [g.fuelLy, g.fuelCapacityLy],
		store: g.saveStore,
		stops: g.expedition.trail.stops,
		path: g.expedition.trail.path.map((s) => s.name),
	};
});
console.log(JSON.stringify(boot));
check(
	"the flag boots docked at an inhabited station with a full enlarged tank",
	boot.phase === "docked" &&
		boot.stations > 0 &&
		boot.fuel[0] === boot.fuel[1] &&
		boot.fuel[1] > 7,
	boot.fuel.join("/"),
);
check("no Commander store is attached", boot.store === null);
await page.waitForTimeout(1500);
await shoot("01-docked");

await page.evaluate(() => {
	const g = window.__seelite;
	cancelAnimationFrame(g.animationFrame);
	g.animate = () => {};
	const DT = 1 / 30;
	const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
	const len = (a) => Math.hypot(a.x, a.y, a.z);
	const unit = (a) => {
		const l = len(a);
		return { x: a.x / l, y: a.y / l, z: a.z / l };
	};
	const pilot = {
		s: 0,
		turns: 0,
		step(n = 1) {
			for (let i = 0; i < n; i++) {
				g.step(DT);
				pilot.s += DT;
			}
		},
		wait(s) {
			pilot.step(Math.ceil(s / DT));
		},
		face(d) {
			g.face(d);
			pilot.turns++;
			pilot.s += 6;
		},
		press(code) {
			window.dispatchEvent(
				new KeyboardEvent("keydown", { code, key: code.slice(-1) }),
			);
			window.dispatchEvent(
				new KeyboardEvent("keyup", { code, key: code.slice(-1) }),
			);
		},
		scene: () => g.contacts.find((c) => c.id.startsWith("expedition-")) ?? null,
		range: () => len(sub(pilot.scene().pos, g.world.ship.pos)),
		cruise() {
			g.leg.throttle = 1;
			g.engageCruise();
			let n = 0;
			while (g.leg.regime !== "cruise" && n++ < 400) pilot.step();
			return g.leg.regime === "cruise";
		},
		launch() {
			g.launch();
			let n = 0;
			while (g.dockPhase !== "flying" && n++ < 9000) pilot.step();
			return g.dockPhase;
		},
		jump() {
			const from = g.world.system.record.index;
			if (g.leg.regime === "cruise") g.dropOut("pilot");
			if (!g.chargeJump()) return g.jumpNotice;
			let n = 0;
			while (g.world.system.record.index === from && n++ < 600) pilot.step();
			return g.world.system.record.index === from ? "never left" : null;
		},
		goTo(stopKm) {
			g.targetId = pilot.scene().id;
			pilot.face(unit(sub(pilot.scene().pos, g.world.ship.pos)));
			if (pilot.range() > 100) {
				if (!pilot.cruise()) return `no cruise: ${g.leg.lastExit}`;
				let n = 0;
				while (g.leg.regime === "cruise" && n++ < 9000) pilot.step();
			}
			g.faceTarget();
			g.leg.throttle = 1;
			let n = 0;
			while (pilot.range() > stopKm + 1.2 && n++ < 9000) {
				if (n % 30 === 0) g.faceTarget();
				pilot.step();
			}
			g.leg.throttle = 0;
			for (let i = 0; i < 300 && len(g.world.ship.vel) > 0.01; i++)
				pilot.step();
			g.faceTarget();
			return null;
		},
		scoop() {
			let passes = 0;
			const star = g.world.system.bodies.find((b) => b.kind === "star");
			const before = g.fuelLy;
			while (g.fuelLy < g.fuelCapacityLy - 0.05 && passes < 14) {
				const to = sub(star.pos, g.world.ship.pos);
				const d = len(to);
				const u = unit(to);
				const side = unit({ x: -u.z, y: 0, z: u.x });
				const miss = Math.asin(Math.min(1, (1.25 * star.radiusKm) / d));
				g.targetId = null;
				pilot.face(
					unit({
						x: u.x * Math.cos(miss) + side.x * Math.sin(miss),
						y: u.y * Math.cos(miss),
						z: u.z * Math.cos(miss) + side.z * Math.sin(miss),
					}),
				);
				if (!pilot.cruise()) return { error: g.leg.lastExit, passes };
				let near = false;
				let n = 0;
				while (n++ < 9000 && g.leg.regime === "cruise") {
					pilot.step();
					const r = len(sub(star.pos, g.world.ship.pos)) / star.radiusKm;
					if (r < 2) near = true;
					if (near && r > 2.3) break;
				}
				if (g.leg.regime === "cruise") g.dropOut("pilot");
				passes++;
				if (g.dead) return { error: "dead", passes };
			}
			return { from: before, to: g.fuelLy, passes, charge: g.chargeAu };
		},
	};
	window.__pilot = pilot;
});

const launched = await page.evaluate(() => {
	const p = window.__pilot;
	const g = window.__seelite;
	const phase = p.launch();
	p.wait(1);
	const caption = g.expedition.run.caption();
	return { phase, caption, s: p.s, prompt: g.expedition.prompt() };
});
check(
	"the harbour is on the radio once the ship is out",
	launched.phase === "flying" && launched.caption?.who === "HARBOUR",
	JSON.stringify(launched),
);
await shoot("02-launched");
await page.evaluate(() => window.__pilot.press("Digit9"));
const course = await page.evaluate(() => window.__seelite.nextHop()?.name);
check("the key sets a course to the first stop", !!course, course);

const seen = {};
let died = false;
for (let hop = 0; hop < 30; hop++) {
	const state = await page.evaluate(() => {
		const g = window.__seelite;
		const p = window.__pilot;
		const why = p.jump();
		p.wait(7);
		return {
			why,
			name: g.world.system.record.name,
			jumps: g.expedition.run.state.jumps,
			fuel: g.fuelLy,
			next: g.expedition.run.nextStop(),
			scene: g.expedition.run.currentScene(),
			bound: g.expedition.run.state.bound,
			stations: g.world.system.contents.stations.length,
			dead: g.dead,
		};
	});
	console.log(JSON.stringify(state));
	if (state.why || state.dead) {
		check(`jump ${hop + 1} is flown`, false, state.why ?? "dead");
		died = true;
		break;
	}
	if (hop === 0) {
		check(
			"the first jump reaches a wild system with no station",
			state.stations === 0,
		);
		await shoot("03-wild-system");
		await page.evaluate(() => {
			window.__pilot.press("Digit9");
			window.__pilot.wait(11);
		});
		const name = await page.evaluate(
			() => window.__seelite.world.system.record.name,
		);
		check("charting puts the pilot's name on it", name === "FISCHER 1", name);
		await shoot("04-charted");
	}
	if (!state.scene && state.bound) {
		const heard = await page.evaluate(() => {
			const g = window.__seelite;
			const p = window.__pilot;
			if (g.expedition.run.state.bound.index !== g.world.system.record.index)
				return null;
			g.targetId = null;
			p.cruise();
			let n = 0;
			while (!p.scene() && n++ < 600) p.step();
			p.wait(2);
			return {
				caption: g.expedition.run.caption(),
				prompt: g.expedition.prompt(),
				km: p.scene() ? p.range() : null,
			};
		});
		if (heard) {
			console.log(`radio ${JSON.stringify(heard)}`);
			await shoot(`radio-${hop + 1}`);
		}
	}
	const scene = await page.evaluate(() =>
		window.__seelite.expedition.run.currentScene(),
	);
	if (scene) {
		const near = await page.evaluate(() => {
			const p = window.__pilot;
			window.__seelite.dropOut("pilot");
			const why = p.goTo(0.25);
			return { why, km: p.range() };
		});
		await shoot(`scene-${scene}`);
		const after = await page.evaluate(() => {
			const g = window.__seelite;
			const p = window.__pilot;
			const run = g.expedition.run;
			for (let i = 0; i < 160 && run.stage !== "asked"; i++) {
				p.wait(0.5);
				if (run.stage === "over" && !run.caption()) break;
			}
			return { stage: run.stage, prompt: g.expedition.prompt() };
		});
		if (after.stage === "asked") {
			await shoot(`asked-${scene}`);
			await page.evaluate(() => {
				window.__pilot.press("Digit9");
				window.__pilot.wait(3);
			});
			await shoot(`answered-${scene}`);
			await page.evaluate(() => window.__pilot.wait(16));
		}
		const done = await page.evaluate(() => {
			const { state } = window.__seelite.expedition.run;
			return { read: state.read, met: state.met, finished: state.finished };
		});
		seen[scene] = done.read.includes(scene) || done.met[scene] === 0;
		check(
			`${scene} is reached and heard out`,
			seen[scene],
			JSON.stringify({ near, after }),
		);
		if (done.finished) break;
	}
	const fuel = await page.evaluate(() => {
		const g = window.__seelite;
		const p = window.__pilot;
		const cold = g.world.system.record.name.startsWith("KX");
		const next = g.nextHop();
		if (cold) return { cold, fuel: g.fuelLy, next: next?.name };
		return { ...p.scoop(), next: next?.name };
	});
	console.log(`fuel ${JSON.stringify(fuel)}`);
	if (fuel.error) {
		check("the scoop pass is survived", false, JSON.stringify(fuel));
		died = true;
		break;
	}
}
const end = await page.evaluate(() => {
	const g = window.__seelite;
	const { state } = g.expedition.run;
	return {
		finished: state.finished,
		jumps: state.jumps,
		mule: state.muleCalls,
		met: state.met,
		minutes: window.__pilot.s / 60,
		name: g.world.system.record.name,
	};
});
console.log(`end ${JSON.stringify(end)}`);
check(
	"the trail is flown to its ending without the tender",
	!died && end.finished && end.mule === 0,
	`${end.jumps} jumps, ${end.minutes.toFixed(1)} minutes of flight`,
);
check("all five encounters were met", Object.keys(end.met).length === 5);

await page.evaluate(() => {
	const g = window.__seelite;
	g.mfd.openPage("right", "Expedition");
	g.updateCockpit();
});
await page.waitForTimeout(1200);
await shoot("20-console");
check(
	"the console page holds the logs",
	(await page.locator("[data-live-expedition]").innerText()).includes(
		"SECOND OPINION",
	),
);
await page.evaluate(() => window.__seelite.mfd.openPage("right", "Galaxy Map"));
await page.waitForTimeout(3000);
await shoot("21-chart");
const chart = await page.evaluate(() => {
	const g = window.__seelite;
	const map = g.chart.handle;
	const { width, height } = map.viewport();
	const here = map
		.projected()
		.find((s) => s.index === g.world.system.record.index);
	return { x: here.x / width, y: here.y / height };
});
check(
	"the map is centred on the pilot's star",
	Math.abs(chart.x - 0.5) < 0.1 && Math.abs(chart.y - 0.5) < 0.1,
	JSON.stringify(chart),
);

const kept = await page.evaluate(async () => ({
	keys: Object.keys(localStorage),
	databases: (await indexedDB.databases()).map((d) => d.name),
}));
check(
	"only the prototype's own checkpoint was written, and no save database exists",
	kept.keys.includes("seelite:expedition-a1") && kept.databases.length === 0,
	JSON.stringify(kept),
);

await page.goto(gameUrl(origin, { expedition: "FISCHER" }));
await bootedGame(page);
const resumed = await page.evaluate(() => ({
	name: window.__seelite.world.system.record.name,
	jumps: window.__seelite.expedition.run.state.jumps,
	fuel: window.__seelite.fuelLy,
	phase: window.__seelite.dockPhase,
}));
check(
	"a reload resumes the run where it was",
	resumed.name === end.name && resumed.jumps === end.jumps,
	JSON.stringify(resumed),
);

await page.evaluate(() => {
	const g = window.__seelite;
	g.fuelLy = 0.1;
});
const mule = await page.evaluate(() => {
	const g = window.__seelite;
	const e = g.expedition;
	const prompt = e.prompt();
	window.dispatchEvent(
		new KeyboardEvent("keydown", { code: "Digit9", key: "9" }),
	);
	for (let i = 0; i < 30 * 95; i++) g.step(1 / 30);
	return { prompt, fuel: g.fuelLy, calls: e.run.state.muleCalls };
});
check(
	"a dry tank is answered with one jump of fuel",
	mule.fuel > 7,
	JSON.stringify(mule),
);
await shoot("22-mule");

await page.goto(gameUrl(origin, { seed: 2 }));
await bootedGame(page);
const plain = await page.evaluate(() => ({
	expedition: window.__seelite.expedition,
	wild: window.__seelite.world.galaxy.systems.filter((s) => s.population === 0)
		.length,
	name: window.__seelite.world.system.record.name,
}));
check(
	"without the flag there is no expedition and no wild system",
	plain.expedition === null && plain.wild === 0,
	JSON.stringify(plain),
);
if (errors.length) console.log(`console errors:\n${errors.join("\n")}`);
await browser.close();
exit();
