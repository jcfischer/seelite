import { gameUrl } from "./lib/game-url.mjs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = process.env.PROBE_ORIGIN ?? "http://localhost:5173";
await guardedOrigin(origin);
const browser = await launchChromium();
const { check, watch, exit } = tally();
try {
	const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
	watch(page);
	await page.goto(gameUrl(origin, { seed: 42, system: 4, "no-save": true }));
	await bootedGame(page);
	const facts = await page.evaluate(async () => {
		const g = window.__seelite;
		const { dot, frameAcross, normalizeOr, scale, sub, add, v3 } = await import(
			"/src/vec3.ts"
		);
		const { markShipPlaced } = await import("/src/sim.ts");
		const station = g.world.system.contents.stations.find(
			(item) => item.type === "trade" && item.formId === "a",
		);
		const parent = g.world.system.byId.get(station.parentId);
		const star = g.world.system.bodies.find(({ kind }) => kind === "star");
		const normalize = (value) => normalizeOr(value, v3());
		const sunward = normalize(sub(star.pos, parent.pos));
		const planetward = scale(sunward, -1);
		const side = frameAcross(planetward);
		const nose = normalize(add(planetward, scale(side, 2)));
		const up = normalize(sub(planetward, scale(nose, dot(planetward, nose))));
		const place = (axis, radius) => {
			g.world.ship.pos = add(parent.pos, scale(axis, parent.radiusKm * radius));
			markShipPlaced(g.world);
		};
		const read = () => {
			g.render();
			return g.cabinPlanetshineReading();
		};
		const power = ({ rays }) =>
			rays.reduce((sum, ray) => sum + Math.hypot(...ray), 0);
		g.clockHeld = true;
		g.view = "cockpit";
		g.resetDock();
		place(sunward, 1.35);
		g.setAttitude(nose, up);
		const open = read();
		g.setHeadLook("right");
		const turned = read();
		g.setHeadLook("forward");
		g.setAttitude(nose, scale(up, -1));
		const sill = read();
		g.cabinPlanetshineMask = false;
		const unmasked = read();
		g.cabinPlanetshineMask = true;
		g.setAttitude(scale(planetward, -1), up);
		const rear = read();
		g.cabinPlanetshineMask = false;
		place(planetward, 1.35);
		const night = read();
		place(sunward, 200);
		const distant = read();
		g.cabinPlanetshineMask = true;

		place(sunward, 1.35);
		g.setAttitude(nose, up);
		const restored = read();
		const dock = g.dock;
		g.dock = { ...dock, phase: "docked", stationId: station.id };
		g.updateCabinPlanetshine();
		const enclosed = g.cabinPlanetshineReading();
		g.dock = dock;
		const from = g.world.system.record.index;
		const to = g.world.galaxy.systems.find(
			(system) => g.jumpDecision(system).ok,
		);
		if (!to) throw new Error("No reachable jump for the fixture");
		g.performJump(to);
		const arrived = read();
		return {
			open: power(open),
			headAnchored: JSON.stringify(turned) === JSON.stringify(open),
			sill: power(sill),
			unmasked: power(unmasked),
			rear: power(rear),
			night: power(night),
			distant: power(distant),
			restored: power(restored),
			enclosed: power(enclosed),
			jumped: g.world.system.record.index !== from,
			arrived: power(arrived),
		};
	});
	check(
		"opposite roll puts the parent below the sill",
		facts.open > 0 && facts.sill === 0,
		JSON.stringify(facts),
	);
	check("head turn preserves the world light", facts.headAnchored);
	check("the opening mask can be evaluated separately", facts.unmasked > 0);
	check(
		"rear bulkhead, night and distance clear the light",
		facts.rear === 0 && facts.night === 0 && facts.distant === 0,
	);
	check(
		"blocked berth clears prior illumination",
		facts.restored > 0 && facts.enclosed === 0,
	);
	check(
		"a jump clears the departed system's light",
		facts.jumped && facts.arrived === 0,
	);
} finally {
	await browser.close();
}
exit();
