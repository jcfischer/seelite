/**
 * The distress beacon of a lost freighter on the running page: not listed until
 * the pilot hears of the loss, then a row on the Navigation list that can be
 * selected, cruised to and identified, for a wreck and for a disabled ship.
 * https://github.com/jcfischer/seelite/issues/1661
 */
import { flyToFreighter } from "./lib/beacon-flight.mjs";
import { courierDeckDrawn } from "./lib/courier-deck-probe.mjs";
import { installFakePad } from "./lib/fake-pad.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const { check, watch, exit } = tally();
const browser = await launchChromium();
const SHOTS = process.env.BEACON_SHOTS;
const CASES = [
	["piracy", "report", "Derelict freighter"],
	["failure", "relay", null],
];

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
watch(page);
await page.addInitScript(installFakePad);
const frames = (n = 8) => page.evaluate((count) => window.__frames(count), n);
const shot = async (name) => {
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const look = async (side) => {
	await page.evaluate((s) => window.__seelite.setHeadLook(s), side);
	await page.waitForFunction(
		(s) =>
			document
				.querySelector("[data-live-cockpit]")
				?.getAttribute("data-live-head-look") === s,
		side,
	);
	await frames();
};
const rowSelector = '[data-live-nav-target$=":missing-freighter"]';
const listed = () =>
	page.evaluate((selector) => {
		const row = document.querySelector(selector);
		return (
			row && {
				name: row.querySelector("span").textContent,
				kind: row.querySelector("i").textContent,
				range: row.querySelector("em").textContent,
				text: row.textContent,
				current: row.getAttribute("aria-current") === "true",
			}
		);
	}, rowSelector);

try {
	for (const [cause, channel, name] of CASES) {
		await page.goto(gameUrl(origin, { seed: 47, system: 4, raider: "off" }), {
			waitUntil: "load",
		});
		await bootedGame(page);
		await courierDeckDrawn(page);
		const armed = await page.evaluate(async (wanted) => {
			const g = window.__seelite;
			const ws = await import("/src/world-state.ts");
			const { causeOf } = await import("/src/incident-cause.ts");
			const { advanceSystem } = await import("/src/sim.ts");
			g.launch();
			for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++)
				g.step(g.units.MAX_DT);
			g.shipmentSelection?.close();
			g.shipmentSelection = null;
			const { record } = g.world.system;
			const heard = {
				...g.commerceWorld,
				galaxies: g.commerceWorld.galaxies.map((env) =>
					env.galaxyIndex === record.galaxy
						? {
								...env,
								missingShipments: [],
								shipmentCadence: { heard: 1, jumpsLeft: 0 },
							}
						: env,
				),
			};
			let world = null;
			for (let n = 0; n < 60 && !world; n++) {
				const next = ws.reserveMissingShipment(
					ws.advanceTo(heard, heard.gameTime + n * 300),
					record,
					g.trafficActors,
				);
				const row = next.galaxies[record.galaxy].missingShipments[0];
				if (row && causeOf(row) === wanted) world = next;
			}
			if (!world) return null;
			const rowOf = (w) => w.galaxies[record.galaxy].missingShipments[0];
			const { binding } = rowOf(world);
			const stand = (w, at) => {
				g.world.gameTime = at;
				advanceSystem(g.world.system, at);
				g.adoptWorld(ws.advanceTo(w, at));
			};
			window.__beacon = { stand, row: () => rowOf(g.commerceWorld) };
			const at = ws.shortageDueAtS(binding) + 1;
			const station = g.world.system.byId.get(binding.from);
			const before = { ...station.pos };
			stand(world, at);
			const after = g.world.system.byId.get(binding.from).pos;
			for (const axis of ["x", "y", "z"])
				g.world.ship.pos[axis] += after[axis] - before[axis];
			const lossPos = window.__beacon.row().loss.pos;
			const toStations = g.world.system.bodies
				.filter((b) => b.kind === "station")
				.map((b) =>
					Math.hypot(
						b.pos.x - lossPos.x,
						b.pos.y - lossPos.y,
						b.pos.z - lossPos.z,
					),
				);
			return {
				enRoute: binding.enRoute === true,
				nearestStationKm: Math.min(...toStations),
			};
		}, cause);
		check(
			`${cause}: the ship is lost far from every station`,
			armed?.enRoute === true && armed.nearestStationKm > 90_000,
			JSON.stringify(armed),
		);
		await look("left");
		await page.waitForFunction(
			() => document.querySelectorAll("[data-live-nav-target]").length > 0,
		);
		check(
			`${cause}: no beacon is listed before the pilot hears of the loss`,
			(await listed()) === null,
		);
		await page.evaluate(async (by) => {
			const g = window.__seelite;
			const clues = await import("/src/missing-shipment-clues.ts");
			const { binding } = window.__beacon.row();
			const at = g.world.gameTime;
			const { galaxy, system } = binding;
			g.adoptWorld(
				by === "report"
					? clues.recordDestinationReport(
							g.commerceWorld,
							{ galaxy, system, stationId: binding.to },
							at,
						)
					: clues.recordCarrierRelay(
							g.commerceWorld,
							{
								galaxy,
								system,
								carriers: [{ key: "probe", callSign: "AD-77" }],
							},
							at,
						),
			);
		}, channel);
		await frames();
		const row = await listed();
		check(
			`${cause}: heard by ${channel}, a beacon is on the Navigation list and names nothing else`,
			row?.name === "Distress beacon" &&
				row.kind === "BEACON" &&
				row.text === `${row.name}${row.kind}${row.range}`,
			JSON.stringify(row),
		);
		await page.locator(rowSelector).click();
		await frames();
		const picked = await page.evaluate(() => ({
			target: window.__seelite.targetId,
			name: window.__seelite.targetBody()?.name,
		}));
		check(
			`${cause}: a press on its row selects it`,
			picked.target?.endsWith(":missing-freighter") &&
				picked.name === "Distress beacon" &&
				(await listed()).current,
			JSON.stringify(picked),
		);
		await shot(`${cause}-1-list`);
		await look("forward");
		await page.evaluate(() => {
			const g = window.__seelite;
			const { pos } = g.targetBody();
			const ship = g.world.ship.pos;
			g.setAttitude(
				{ x: pos.x - ship.x, y: pos.y - ship.y, z: pos.z - ship.z },
				g.shipUp(),
			);
		});
		await frames(20);
		await shot(`${cause}-2-glass`);
		const flown = await flyToFreighter(page);
		await frames(20);
		check(
			`${cause}: cruise reaches it and the approach identifies the ship`,
			flown.found &&
				flown.cruiseS > 10 &&
				flown.droppedKm < flown.startKm / 100 &&
				flown.identifiedKm <= flown.identifyRangeKm,
			JSON.stringify(flown),
		);
		check(
			`${cause}: the selection carries over from the beacon to the ship`,
			flown.target === picked.target &&
				flown.kind === "wreck" &&
				flown.name !== "Distress beacon" &&
				(name === null || flown.name === name),
			JSON.stringify(flown),
		);
		await shot(`${cause}-3-identified`);
		await page.evaluate(async () => {
			const g = window.__seelite;
			const hull = g
				.wreckReadings()
				.find((w) => w.key.endsWith(":missing-freighter"));
			const { pos, vel } = hull.pose;
			const far = Math.hypot(pos.x, pos.y, pos.z);
			const { frameAcross } = await import("/src/vec3.ts");
			const sun = { x: -pos.x / far, y: -pos.y / far, z: -pos.z / far };
			const side = frameAcross(sun);
			const from = {
				x: sun.x * 0.9 + side.x * 0.44,
				y: sun.y * 0.9 + side.y * 0.44,
				z: sun.z * 0.9 + side.z * 0.44,
			};
			g.world.ship.pos = {
				x: pos.x + from.x * 0.085,
				y: pos.y + from.y * 0.085,
				z: pos.z + from.z * 0.085,
			};
			g.world.ship.vel = { ...vel };
			g.assist = true;
			g.setThrottle(0);
			g.rates = { pitch: 0, yaw: 0, roll: 0 };
			g.setAttitude({ x: -from.x, y: -from.y, z: -from.z }, g.shipUp());
		});
		await frames(30);
		const still = await page.evaluate(async () => {
			const g = window.__seelite;
			const away = () => {
				const { pos } = g
					.wreckReadings()
					.find((w) => w.key.endsWith(":missing-freighter")).pose;
				const ship = g.world.ship.pos;
				return Math.hypot(pos.x - ship.x, pos.y - ship.y, pos.z - ship.z);
			};
			const from = away();
			for (let t = 0; t < 30; t += g.units.MAX_DT) g.step(g.units.MAX_DT);
			return { from, to: away() };
		});
		check(
			`${cause}: it holds still beside a pilot at rest`,
			Math.abs(still.to - still.from) < 0.001,
			JSON.stringify(still),
		);
		await shot(`${cause}-4-alongside`);
		const after = await page.evaluate(async () => {
			const g = window.__seelite;
			const { row, stand } = window.__beacon;
			const { INCIDENT_WRECK_S } = await import("/src/incident-time.ts");
			stand(g.commerceWorld, row().binding.lossAtS + INCIDENT_WRECK_S + 1);
			g.step(g.units.MAX_DT);
			g.updateCockpit();
			return {
				target: g.targetId,
				body: g.targetBody()?.name ?? null,
				listed: g
					.selectableIds()
					.some((id) => id.endsWith(":missing-freighter")),
			};
		});
		check(
			`${cause}: once it is taken away, no contact and no target are left`,
			after.body === null && !after.listed,
			JSON.stringify(after),
		);
	}
} finally {
	await browser.close();
}
exit();
