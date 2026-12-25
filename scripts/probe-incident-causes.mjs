/**
 * What a lost freighter leaves for each cause, and helping a disabled one by
 * radio, on the running page. A
 * default-layout probe (#381 D11), because it presses keys by name.
 * https://github.com/jcfischer/seelite/issues/1443
 */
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
const SHOTS = process.env.CAUSES_SHOTS;

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await page.addInitScript(installFakePad);
	await page.goto(gameUrl(origin, { seed: 47, system: 4, raider: "off" }), {
		waitUntil: "load",
	});
	await bootedGame(page);
	await courierDeckDrawn(page);
	const frames = (n = 6) => page.evaluate((count) => window.__frames(count), n);
	const press = async (key) => {
		await page.keyboard.press(key);
		await frames();
	};
	const shot = async (name) => {
		if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
	};
	const talk = async () => {
		await press("o");
		return page.evaluate(() => {
			const { state, line, rows } = window.__seelite.comms.screen() ?? {};
			return { state, line: line?.text, rows: rows?.map((r) => r.say) ?? [] };
		});
	};

	const cases = await page.evaluate(async () => {
		const g = window.__seelite;
		const ws = await import("/src/world-state.ts");
		const { causeOf } = await import("/src/incident-cause.ts");
		const { advanceSystem } = await import("/src/sim.ts");
		const { frameAcross } = await import("/src/vec3.ts");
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
		const found = {};
		for (let n = 0; n < 60 && Object.keys(found).length < 3; n++) {
			const at = heard.gameTime + n * 300;
			const armed = ws.reserveMissingShipment(
				ws.advanceTo(heard, at),
				record,
				g.trafficActors,
			);
			const row = armed.galaxies[record.galaxy].missingShipments[0];
			if (row) found[causeOf(row)] ??= armed;
		}
		window.__causes = {
			found,
			stand(world, at) {
				g.world.gameTime = at;
				advanceSystem(g.world.system, at);
				g.adoptWorld(ws.advanceTo(world, at));
			},
			hull: () =>
				g.wreckReadings().find((w) => w.key.endsWith("missing-freighter")),
			beside(km, turn = 0) {
				const { pose } = window.__causes.hull();
				const far = Math.hypot(pose.pos.x, pose.pos.y, pose.pos.z);
				const sun = {
					x: -pose.pos.x / far,
					y: -pose.pos.y / far,
					z: -pose.pos.z / far,
				};
				const side = frameAcross(sun);
				const c = Math.cos(turn);
				const s = Math.sin(turn);
				const away = {
					x: sun.x * c + side.x * s,
					y: sun.y * c + side.y * s,
					z: sun.z * c + side.z * s,
				};
				g.world.ship.pos = {
					x: pose.pos.x + away.x * km,
					y: pose.pos.y + away.y * km,
					z: pose.pos.z + away.z * km,
				};
				g.world.ship.vel = { ...pose.vel };
				g.proximityFrameBodyId = pose.bodyId;
				g.assist = true;
				g.leg.throttle = 0;
				g.rates = { pitch: 0, yaw: 0, roll: 0 };
				g.setAttitude({ x: -away.x, y: -away.y, z: -away.z }, g.shipUp());
			},
		};
		return Object.keys(found).sort();
	});
	check(
		"voyages of one system are lost to all three causes",
		JSON.stringify(cases) === '["accident","failure","piracy"]',
		JSON.stringify(cases),
	);

	const meet = async (cause) => {
		await page.evaluate(() => {
			const { pos } = window.__seelite.world.ship;
			for (const axis of ["x", "y", "z"]) pos[axis] *= 1.5;
		});
		await frames(4);
		await page.evaluate((c) => {
			const { found, stand, beside } = window.__causes;
			const g = window.__seelite;
			const { binding } =
				found[c].galaxies[g.world.system.record.galaxy].missingShipments[0];
			stand(found[c], binding.lossAtS + 5);
			beside(1);
		}, cause);
		await frames(20);
		await page.evaluate(() => {
			window.__causes.beside(0.085, 0.4);
			window.__seelite.targetId = window.__causes.hull().key;
		});
		await frames(20);
		const seen = await page.evaluate(() => {
			const g = window.__seelite;
			const hull = window.__causes.hull();
			const drawn = g.derelictMeshes.get(
				`${hull.key}:${hull.row.instanceOrdinal}`,
			);
			const { traces, torn } = drawn.root.userData;
			return {
				damage: hull.damage,
				contact: g.targetBody()?.name ?? null,
				containers: drawn.containers.size,
				traces: traces?.kind ?? null,
				missed: Object.entries(traces?.splices ?? {}).filter(([, ok]) => !ok),
				landed: Object.keys(traces?.splices ?? {}).length,
				torn: !!torn,
				ships: [...g.trafficContacts.keys()].filter(
					(key) =>
						key ===
						g.commerceWorld.galaxies[g.world.system.record.galaxy]
							.missingShipments[0].binding.key,
				).length,
			};
		});
		await shot(`${cause}-cockpit`);
		if (SHOTS)
			for (const [i, turnS] of [0, 60, 120, 180].entries()) {
				await page.evaluate(
					({ c, later }) => {
						const { found, stand, beside } = window.__causes;
						const g = window.__seelite;
						const { binding } =
							found[c].galaxies[g.world.system.record.galaxy]
								.missingShipments[0];
						g.view = "cockpit";
						stand(g.commerceWorld, binding.lossAtS + 10 + later);
						beside(0.075, 0.4);
					},
					{ c: cause, later: turnS },
				);
				await frames(6);
				await shot(`${cause}-close-${i + 1}`);
			}
		await page.evaluate(() => window.__causes.beside(0.085, 0.5));
		await frames(10);
		return seen;
	};

	const shotUp = await meet("piracy");
	check(
		"piracy leaves a derelict with shot marks and three containers",
		shotUp.traces === "attack" &&
			shotUp.landed === 4 &&
			shotUp.missed.length === 0 &&
			shotUp.containers === 3 &&
			shotUp.contact === "Derelict freighter",
		JSON.stringify(shotUp),
	);
	const crushed = await meet("accident");
	check(
		"an accident leaves a derelict with collision marks and three containers",
		crushed.traces === "collision" &&
			crushed.landed === 4 &&
			crushed.missed.length === 0 &&
			crushed.containers === 3,
		JSON.stringify(crushed),
	);
	const wreckCall = await talk();
	check(
		"nobody answers a hail from a wreck",
		wreckCall.state === undefined,
		JSON.stringify(wreckCall),
	);
	const stopped = await meet("failure");
	check(
		"a failure leaves one whole, unmarked ship with nothing to take",
		stopped.traces === null &&
			!stopped.torn &&
			stopped.containers === 0 &&
			stopped.ships === 0 &&
			stopped.contact === "Disabled freighter",
		JSON.stringify(stopped),
	);

	const { OFFER_AID, AID_ANSWERS } = await page.evaluate(async () => {
		const lines = await import("/src/pilot-lines.ts");
		return {
			OFFER_AID: { say: lines.OFFER_AID.say },
			AID_ANSWERS: lines.AID_ANSWERS,
		};
	});
	await page.evaluate(() => window.__causes.beside(5));
	await talk();
	const far = await talk();
	check(
		"out of scoop range the crew talks and the offer is absent",
		far.state === "talk" && !far.rows.includes(OFFER_AID.say),
		JSON.stringify(far),
	);
	await page.evaluate(() => window.__causes.beside(0.085, 0.5));
	await frames();
	const near = await page.evaluate(() =>
		window.__seelite.comms.screen()?.rows.map((r) => r.say),
	);
	check(
		"alongside, the offer is on the glass",
		near?.[0] === OFFER_AID.say,
		JSON.stringify(near),
	);
	await shot("aid-offer");
	const thanked = await talk();
	const row = () =>
		page.evaluate(() => {
			const g = window.__seelite;
			return structuredClone(
				g.commerceWorld.galaxies[g.world.system.record.galaxy]
					.missingShipments[0],
			);
		});
	const helped = await row();
	check(
		"choosing it starts the repair, once, and the crew says so",
		thanked.line === AID_ANSWERS.accepted &&
			!thanked.rows.includes(OFFER_AID.say) &&
			helped.timeline.intervention === "aid" &&
			helped.timeline.aidAtS > helped.binding.lossAtS,
		JSON.stringify({ thanked, timeline: helped.timeline }),
	);
	await shot("aid-accepted");

	const moving = await page.evaluate(async () => {
		const g = window.__seelite;
		const { underWayAtS } = await import("/src/incident-time.ts");
		const env = g.commerceWorld.galaxies[g.world.system.record.galaxy];
		const at = underWayAtS(env.missingShipments[0]) + 4;
		g.comms.leaveFlight();
		window.__causes.stand(g.commerceWorld, at);
		window.__causes.beside(0.12, 0.5);
		await window.__frames(6);
		const hull = window.__causes.hull();
		return {
			damage: hull.damage,
			contact: g.targetBody()?.name ?? null,
			lit: [...g.derelictMeshes.values()].some((d) => d.damage === "under-way"),
		};
	});
	check(
		"after the repair the same ship is lit and under way",
		moving.damage === "under-way" &&
			moving.lit &&
			moving.contact === "Repaired freighter",
		JSON.stringify(moving),
	);
	await shot("under-way");

	const arrived = await page.evaluate(async () => {
		const g = window.__seelite;
		const { deliveryDueS } = await import("/src/incident-time.ts");
		const { shipmentHandoffs } = await import(
			"/src/missing-shipment-handoff.ts"
		);
		const env = g.commerceWorld.galaxies[g.world.system.record.galaxy];
		const at = deliveryDueS(env.missingShipments[0]) + 1;
		window.__causes.stand(g.commerceWorld, at);
		await window.__frames(4);
		return {
			hull: !!window.__causes.hull(),
			lines: shipmentHandoffs(g.commerceWorld, null, at).flatMap(
				(h) => h.lines,
			),
		};
	});
	const done = await row();
	check(
		"it arrives, leaves the sky, and the Journal dates the delivery",
		!arrived.hull &&
			done.timeline.outcome === "recovered" &&
			arrived.lines.length === 1 &&
			arrived.lines[0].startsWith("Arrived at"),
		JSON.stringify({ arrived, timeline: done.timeline }),
	);
} finally {
	await browser.close();
}
exit();
