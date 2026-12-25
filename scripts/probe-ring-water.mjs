// A default-layout probe (#381 D11): B cycles and Space fires. Ring ice to water, sold: https://github.com/jcfischer/seelite/issues/1619
import { mkdir } from "node:fs/promises";
import { gameUrl } from "./lib/game-url.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const browser = await launchChromium();
const { check, watch, exit } = tally();
const shots = process.env.RING_WATER_EVIDENCE ?? "/tmp/seelite-1619-ring-water";
await mkdir(shots, { recursive: true });
const saved = gameUrl(origin, { seed: 0x5ee11e, raider: "off" });
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(
		gameUrl(origin, {
			seed: 0x5ee11e,
			system: 9,
			hull: "courier",
			raider: "off",
		}),
	);
	await bootedGame(page, 90000);
	await page.evaluate(async () => {
		const { makeModule, freeSlot } = await import("/src/loadout.ts");
		const g = window.__seelite;
		if (
			!Object.values(g.commander.loadout).some(
				(m) => m.module === "cargo-scoop",
			)
		) {
			const module = makeModule("cargo-scoop", 1);
			const slot = freeSlot(g.commander.hull, g.commander.loadout, module);
			if (!slot) throw Error("no slot for a scoop");
			g.commander = {
				...g.commander,
				loadout: { ...g.commander.loadout, [slot]: module },
			};
		}
		g.fitPrototypeMiningLaser(true);
		const empty = g.save.serialize(g.saveEnvelope());
		await g.save.backend.writeMany(
			g.save.defaultSlot,
			["live", "lastDocked"],
			empty,
		);
	});
	await page.goto(saved);
	await bootedGame(page, 90000);
	const setup = await page.evaluate(async () => {
		const { rockPose } = await import("/src/asteroid-field.ts");
		const { rockDirectionNow } = await import("/src/rock-target.ts");
		const { beamHit } = await import("/src/rock-extraction.ts");
		const { add, scale } = await import("/src/vec3.ts");
		const g = window.__seelite;
		g.clockHeld = true;
		const { liveFields } = await import("/src/live-fields.ts");
		const { fieldCentre } = await import("/src/asteroid-field.ts");
		const { generateContents } = await import("/src/system.ts");
		const { record } = g.world.system;
		const plan = liveFields(record, generateContents(record)).find(
			(p) => p.kind === "ring-ice",
		);
		if (!plan) throw Error("no ringed giant here");
		await window.__placeShipAt(fieldCentre(plan, g.world.gameTime), {
			x: 0,
			y: 0,
			z: 0,
		});
		const mounted = () => g.fields.find((f) => f.plan.id === plan.id);
		for (let i = 0; i < 600 && !mounted()?.rocks?.length; i++) {
			g.step(g.units.MAX_DT);
			await new Promise((r) => requestAnimationFrame(r));
		}
		const draw = mounted();
		const rock = draw?.rocks
			.filter(
				(r) =>
					g.rockContentsOf({ plan: draw.plan, rock: r }).family === "silicate",
			)
			.sort((a, b) => b.radiusKm - a.radiusKm)[0];
		if (!rock) throw Error("no ice fragment");
		const ref = {
			id: `rock:${draw.plan.id}:${rock.slot}`,
			plan: draw.plan,
			rock,
			...rockPose(draw.plan, rock, g.world.gameTime),
			distKm: 0,
		};
		const out = rockDirectionNow(ref, { x: 0, y: 1, z: 0 }, g.world.gameTime);
		const hit = beamHit(
			add(ref.pos, scale(out, rock.radiusKm * 2)),
			scale(out, -1),
			g.rockTargets([ref]),
			rock.radiusKm * 3,
		);
		if (!hit) throw Error("no surface");
		await window.__placeShipAt(add(hit.point, scale(out, 0.12)), ref.vel);
		const up =
			Math.abs(out.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
		g.setAttitude(scale(out, -1), up);
		g.throttle = 0;
		g.targetId = ref.id;
		for (let t = 0; t < 8; t += g.units.MAX_DT) g.step(g.units.MAX_DT);
		g.updateCockpit();
		await new Promise((r) =>
			requestAnimationFrame(() => requestAnimationFrame(r)),
		);
		return {
			rock: ref.id,
			designation: g.surveyState().designation,
			surfaceT: g.rockContentsOf(ref).surfaceT,
			groups: g.fireGroups.length,
		};
	});
	check(
		"the survey of a ring ice fragment shows the ice and its expected water",
		setup.designation?.startsWith(
			`ICE ${setup.surfaceT} T → WATER ${Math.floor((setup.surfaceT * 4) / 5)} T · CORE SILICATE`,
		),
		JSON.stringify(setup),
	);
	await page.screenshot({ path: `${shots}/survey.png` });
	const before = await page.evaluate(async () => {
		const { flownMassT } = await import("/src/station-commerce.ts");
		const g = window.__seelite;
		return {
			water: g.commander.cargo.Water ?? 0,
			credits: g.commander.credits,
			massT: flownMassT(g.commander.hull, g.commander, 0),
		};
	});
	for (let i = 0; i < setup.groups; i++) {
		const armed = await page.evaluate(
			() => window.__seelite.miningRays().length > 0,
		);
		if (armed) break;
		await page.keyboard.press("b");
	}
	await page.keyboard.down("Space");
	await page.evaluate(async (id) => {
		const { rockPose } = await import("/src/asteroid-field.ts");
		const { sub, add } = await import("/src/vec3.ts");
		const g = window.__seelite;
		const ref = g.rockRef(id);
		const off = sub(g.world.ship.pos, ref.pos);
		for (let second = 0; second < 100; second++) {
			const rock = rockPose(ref.plan, ref.rock, g.world.gameTime);
			await window.__placeShipAt(add(rock.pos, off), rock.vel);
			for (let t = 0; t < 1; t += g.units.MAX_DT) g.step(g.units.MAX_DT);
		}
	}, setup.rock);
	await page.keyboard.up("Space");
	const mined = await page.evaluate(async (rock) => {
		const { flownMassT } = await import("/src/station-commerce.ts");
		const g = window.__seelite;
		for (let t = 0; t < 20; t += g.units.MAX_DT) g.step(g.units.MAX_DT);
		g.rightTab = "Hold";
		g.setHeadLook("right");
		g.updateCockpit();
		await new Promise((r) =>
			requestAnimationFrame(() => requestAnimationFrame(r)),
		);
		const row = g.rockDepositRow(g.rockRef(rock));
		return {
			water: g.commander.cargo.Water ?? 0,
			cargo: Object.keys(g.commander.cargo),
			debit: row?.water ?? 0,
			surface: row?.surface ?? null,
			massT: flownMassT(g.commander.hull, g.commander, 0),
			credits: g.commander.credits,
			line: g.oreLine(),
			hold: document.querySelector('[data-live-hold-row="Water"]')?.textContent,
		};
	}, setup.rock);
	check(
		"the laser releases water that is scooped as whole tonnes and nothing else",
		mined.water > 0 &&
			Number.isInteger(mined.water) &&
			mined.water <= mined.debit &&
			mined.surface === null &&
			mined.cargo.join() === "Water",
		JSON.stringify(mined),
	);
	check(
		"the mining readout and the Hold show the recovered water",
		mined.line.includes(`WATER ${mined.water} T`) &&
			mined.hold?.includes(`${mined.water} t`),
		JSON.stringify(mined),
	);
	check(
		"mass rises by the water aboard and no credits move",
		Math.abs(mined.massT - before.massT - mined.water) < 1e-9 &&
			mined.credits === before.credits,
		JSON.stringify({ before, mined }),
	);
	await page.screenshot({ path: `${shots}/hold.png` });
	const docked = await page.evaluate(async () => {
		const g = window.__seelite;
		const station = g.world.system.bodies.find(
			(b) => b.kind === "station" && b.stationType === "refinery",
		);
		if (!station) throw Error("no refinery");
		await window.__parkInBerth(station.id, g.berthIdsOfStation(station.id)[0]);
		g.setHeadLook("forward");
		g.stationConsoleTab = "Market";
		g.updateCockpit();
		return g.dock.phase;
	});
	check("the ship docks at the refinery", docked === "docked", docked);
	const row = page.locator('[data-live-market-row="Water"]');
	await row.waitFor();
	await row.scrollIntoViewIfNeeded();
	const dockedMass = await page.evaluate(async () => {
		const { flownMassT } = await import("/src/station-commerce.ts");
		const g = window.__seelite;
		return flownMassT(g.commander.hull, g.commander, 0);
	});
	const commander = page.locator("[data-live-commander]");
	const paidBefore = Number.parseFloat(await commander.innerText());
	const bid = Number.parseFloat(
		await row.locator("[data-live-sell]").innerText(),
	);
	await page.screenshot({ path: `${shots}/market.png` });
	await row.locator('[data-live-station-action="sell-commodity"]').click();
	await page.waitForFunction(
		(paid) =>
			Number.parseFloat(
				document.querySelector("[data-live-commander]")?.textContent ?? "",
			) > paid,
		paidBefore,
	);
	const paidAfter = Number.parseFloat(await commander.innerText());
	const sale = await page.evaluate(async () => {
		const { flownMassT } = await import("/src/station-commerce.ts");
		const g = window.__seelite;
		g.saveFlush("quit");
		await g.saveStore.settled();
		return {
			water: g.commander.cargo.Water ?? 0,
			massT: flownMassT(g.commander.hull, g.commander, 0),
		};
	});
	check(
		"one sale pays the bid and takes one tonne and its mass",
		Math.abs(paidAfter - paidBefore - bid) < 1e-8 &&
			sale.water === mined.water - 1 &&
			Math.abs(dockedMass - sale.massT - 1) < 1e-9,
		JSON.stringify({ paidBefore, bid, paidAfter, dockedMass, sale }),
	);
	await page.screenshot({ path: `${shots}/sold.png` });
	await page.goto(saved);
	await bootedGame(page, 90000);
	const reloaded = await page.evaluate(() => {
		const g = window.__seelite;
		return {
			water: g.commander.cargo.Water ?? 0,
			credits: g.commander.credits,
		};
	});
	check(
		"a reload keeps the sale and the remaining water, with neither repeated",
		reloaded.water === sale.water && reloaded.credits === paidAfter,
		JSON.stringify(reloaded),
	);
} finally {
	await browser.close();
}
exit();
