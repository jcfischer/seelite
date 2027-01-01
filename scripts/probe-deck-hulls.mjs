/**
 * The three-screen deck on every hull that flies it, and the Longwall without it.
 * A default-layout probe (#381 D11): it presses keys by name, as the shipped
 * layout binds them. https://github.com/jcfischer/seelite/issues/1716
 */
import { mkdir } from "node:fs/promises";
import {
	courierDeckAtRest,
	courierDeckDrawn,
	pressDeckKey,
} from "./lib/courier-deck-probe.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import {
	bootBudgetMs,
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const SHOTS = process.env.DECK_HULLS_SHOTS;
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const { check, watch, exit } = tally();
const browser = await launchChromium();

const boot = async (hull) => {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.addInitScript(() => {
		window.__frames = async (count) => {
			for (let i = 0; i < count; i++)
				await new Promise((done) => requestAnimationFrame(done));
		};
	});
	await page.goto(
		gameUrl(origin, { seed: 2, hull, "no-save": true, raider: "off" }),
		{ waitUntil: "load" },
	);
	await bootedGame(page);
	await page.waitForFunction(
		() => window.__seelite.deckSettled && window.__seelite.modelsSettled(),
		null,
		{ timeout: bootBudgetMs(page) },
	);
	return page;
};
const frames = (page, n = 6) =>
	page.evaluate((count) => window.__frames(count), n);
const shot = async (page, name) => {
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const cockpit = (page) =>
	page.evaluate(() => {
		const g = window.__seelite;
		const seen = (id) =>
			!!document.getElementById(id)?.checkVisibility({ opacityProperty: true });
		return {
			hull: g.flownHull,
			mesh: g.shipMesh.userData.hullId,
			cabin: g.cabinId,
			phase: g.dock.phase,
			deck: g.mfd.dashboard.mesh.visible,
			oldCabin: !!g.cockpitSeat.visible,
			frame: seen("mfd-frame"),
			zoom: g.cabinCamera.zoom,
		};
	});
const hail = async (page) => {
	await page.evaluate(() => {
		const g = window.__seelite;
		const { id } = g.stationsByRange()[0];
		const { pos, velocity } = g.bodyFor(id);
		g.world.ship.pos = { ...pos, z: pos.z + 40 };
		g.world.ship.vel = { ...(velocity ?? g.world.ship.vel) };
		g.setAttitude({ x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
		g.targetId = id;
	});
	await frames(page);
	await page.keyboard.press("o");
	await frames(page, 12);
	return page.evaluate(() => {
		const g = window.__seelite;
		const face = document.querySelector("#radio");
		return {
			shown: !face.hidden && face.checkVisibility(),
			name: face.querySelector(".name")?.textContent ?? null,
			station: g.nameOfStation(g.targetId),
			conversation: g.comms.screen()?.state ?? null,
		};
	});
};

const roster = await (async () => {
	const page = await boot("courier");
	const hulls = await page.evaluate(async () => {
		const { PURCHASABLE_HULL_IDS } = await import("/src/hull.ts");
		const { hullHasDeck } = await import("/src/cockpit-eye.ts");
		return {
			deck: PURCHASABLE_HULL_IDS.filter(hullHasDeck),
			own: PURCHASABLE_HULL_IDS.filter((hull) => !hullHasDeck(hull)),
		};
	});
	await page.close();
	return hulls;
})();
check(
	"the Longwall is the one hull a pilot can buy that has no deck",
	roster.own.join() === "miner" && roster.deck.includes("courier"),
	JSON.stringify(roster),
);

for (const hull of roster.deck) {
	const page = await boot(hull);
	await courierDeckDrawn(page);
	await courierDeckAtRest(page);
	const flown = await cockpit(page);
	check(
		`${hull}: the deck is drawn in place of the old cabin`,
		flown.hull === hull &&
			flown.mesh === hull &&
			flown.deck &&
			flown.frame &&
			!flown.oldCabin,
		JSON.stringify(flown),
	);
	await shot(page, `${hull}-forward`);

	const readings = await page.evaluate(async () => {
		const g = window.__seelite;
		const { commanderHold } = await import("/src/station-commerce.ts");
		const { HULL_SPECS } = await import("/src/hull.ts");
		g.condition = { ...g.condition, hull: g.condition.hullMax / 2 };
		g.commander = { ...g.commander, fuelLy: HULL_SPECS[g.flownHull].tankLy };
		g.mfd.last = 0;
		await window.__frames(4);
		const text = (id) => document.getElementById(id).textContent;
		const { usedT, capacityT } = commanderHold(g.commander, 0);
		return {
			read: [text("hull"), text("fuel"), text("cargo"), text("weapon")],
			want: [
				"50%",
				`FUEL ${g.commander.fuelLy.toFixed(1)} LY`,
				`HOLD ${usedT} / ${capacityT} t`,
				g.armedFireGroup.label(g.fireGroups),
			],
		};
	});
	check(
		`${hull}: the displays read this ship's hull, tank, hold and weapons`,
		JSON.stringify(readings.read) === JSON.stringify(readings.want),
		JSON.stringify(readings),
	);

	const fit = await page.evaluate(async () => {
		const g = window.__seelite;
		const { commanderHold } = await import("/src/station-commerce.ts");
		const { HULL_SPECS } = await import("/src/hull.ts");
		const { makeModule } = await import("/src/loadout.ts");
		const stock = g.commander;
		const loadout = { ...stock.loadout };
		for (const slot of HULL_SPECS[g.flownHull].slots) {
			if (slot.kind === "hardpoint")
				loadout[slot.key] = makeModule("military-laser", slot.size);
			if (slot.key === "u1") loadout.u1 = makeModule("identity-scanner", 1);
		}
		const kept = { ...stock, loadout };
		const aimed = g.targetId;
		g.targetId = g.world.system.bodies
			.filter((b) => b.kind !== "star")
			.reduce((a, b) => (b.name.length > a.name.length ? b : a)).id;
		const { usedT, capacityT } = commanderHold(kept, 0);
		g.commander = {
			...kept,
			cargo: {
				...kept.cargo,
				Food: (kept.cargo.Food ?? 0) + capacityT - usedT,
			},
		};
		const seen = [];
		const clashes = [];
		for (let i = 0; i < g.fireGroups.length; i++) {
			g.mfd.last = 0;
			await window.__frames(4);
			seen.push(document.getElementById("weapon").textContent);
			for (const row of document.querySelectorAll(
				"#port > span, #starboard > span",
			)) {
				const cells = [...row.children].filter((c) => c.textContent);
				const spans = cells.map((c) => [c.offsetLeft, c.offsetWidth]);
				const clash = cells.some((c, n) =>
					c.scrollWidth > c.clientWidth + 1 && c.clientWidth > 0
						? true
						: n > 0 && spans[n][0] < spans[n - 1][0] + spans[n - 1][1],
				);
				if (clash || row.scrollWidth > row.clientWidth + 1)
					clashes.push(row.textContent);
			}
			g.armedFireGroup.cycle(g.fireGroups);
		}
		const text = (id) => document.getElementById(id).textContent;
		return {
			cargo: text("cargo"),
			target: text("destination"),
			seen,
			clashes,
			restore: { loadout: stock.loadout, aimed },
		};
	});
	check(
		`${hull}: a full hold and every weapon group fit the outer displays`,
		fit.seen.length > 0 && fit.clashes.length === 0,
		JSON.stringify(fit),
	);
	await shot(page, `${hull}-full-hold`);
	await page.evaluate(({ loadout, aimed }) => {
		const g = window.__seelite;
		g.commander = { ...g.commander, loadout };
		g.targetId = aimed;
		g.armedFireGroup.reset();
	}, fit.restore);
	await frames(page);

	const keys = await page.evaluate(() =>
		[
			...document.querySelectorAll(
				'#mfd-keys button:enabled:not([id^="radar"])',
			),
		].map((key) => key.getAttribute("aria-label")),
	);
	const pages = [];
	for (const title of keys) {
		await pressDeckKey(page, title);
		await courierDeckAtRest(page);
		await frames(page);
		await page.evaluate(() =>
			document.getElementById("mfd-frame").scrollTo(0, 0),
		);
		pages.push(
			await page.evaluate((asked) => {
				const words = ["mfd-frame", "mfd-ui", "live-cockpit"]
					.map((id) => document.getElementById(id))
					.filter((el) => el?.checkVisibility())
					.map(
						(el) =>
							el.innerText +
							[...el.querySelectorAll("[aria-label]")]
								.map((e) => e.getAttribute("aria-label"))
								.join(),
					)
					.join();
				return {
					asked,
					opened: window.__seelite.mfd.title,
					side: window.__seelite.mfd.side,
					courier: /courier/i
						.exec(words)
						?.input.match(/.{0,30}courier.{0,30}/i)[0],
				};
			}, title),
		);
		if (["Flight", "Systems", "Controls", "Target", "Hold"].includes(title))
			await shot(page, `${hull}-${title.toLowerCase()}`);
	}
	check(
		`${hull}: every softkey opens its page, on both sides`,
		pages.length > 0 &&
			pages.every((p) => p.opened === p.asked) &&
			new Set(pages.map((p) => p.side)).size === 2,
		pages.map((p) => `${p.side}:${p.opened}`).join(" "),
	);
	if (hull !== "courier")
		check(
			`${hull}: no page names the Courier`,
			pages.every((p) => !p.courier),
			JSON.stringify(pages.filter((p) => p.courier)),
		);
	await pressDeckKey(page, "Systems");
	await frames(page);
	const systems = await page.evaluate(() => ({
		caption: document.querySelector("#mfd-ui article small").textContent,
		label: document
			.querySelector("#mfd-ui article svg")
			.getAttribute("aria-label"),
		faces: document.querySelectorAll("#mfd-ui article svg polygon").length,
	}));
	check(
		`${hull}: Systems is captioned with this ship and draws it`,
		systems.caption.toLowerCase().startsWith(`${hull} `) &&
			systems.label.toLowerCase().startsWith(`${hull} `) &&
			systems.faces > 0,
		JSON.stringify(systems),
	);

	const sides = [];
	for (const key of ["2", "1", "2", "3", "2", "8", "2", "5", "2"]) {
		await page.keyboard.press(key);
		await courierDeckAtRest(page);
		sides.push(
			await page.evaluate(() => {
				const { side, scoped, lowered } = window.__seelite.mfd;
				if (side) return side;
				if (scoped) return "radar";
				return lowered ? "controls" : "forward";
			}),
		);
	}
	check(
		`${hull}: the head keys reach both sides, the radar and the flight controls`,
		sides.join() ===
			"forward,left,forward,right,forward,radar,forward,controls,forward",
		sides.join(),
	);

	const call = await hail(page);
	check(
		`${hull}: a hail is answered on the right screen`,
		call.shown && call.conversation === "talk" && call.name === call.station,
		JSON.stringify(call),
	);
	await shot(page, `${hull}-radio`);
	await page.close();
}

const longwall = await boot("miner");
const bridge = await cockpit(longwall);
await shot(longwall, "miner-forward");
const silent = await hail(longwall);
check(
	"miner: the Longwall keeps its own cabin, with no deck and no radio",
	bridge.cabin === "miner" &&
		bridge.oldCabin &&
		!bridge.deck &&
		!bridge.frame &&
		!silent.shown &&
		silent.conversation === null,
	JSON.stringify({ bridge, silent }),
);
for (const [key, side] of [
	["1", "port"],
	["3", "starboard"],
]) {
	await longwall.keyboard.press(key);
	await longwall.waitForTimeout(700);
	await shot(longwall, `miner-${side}`);
}
await longwall.close();

const yard = await boot("explorer");
await yard.evaluate(async () => {
	const g = window.__seelite;
	const { id } = g.world.system.bodies.find(
		(b) => b.kind === "station" && b.stationType === "shipyard",
	);
	await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
});
const swapAndLaunch = async (hull) => {
	await yard.evaluate(async (next) => {
		const g = window.__seelite;
		const { stockLoadout } = await import("/src/loadout.ts");
		const { HULL_SPECS } = await import("/src/hull.ts");
		g.commander = {
			...g.commander,
			hull: next,
			loadout: stockLoadout(next),
			fuelLy: Math.min(g.commander.fuelLy, HULL_SPECS[next].tankLy),
		};
		g.receiveHull(next);
	}, hull);
	await yard.waitForFunction(() => window.__seelite.modelsSettled(), null, {
		timeout: bootBudgetMs(yard),
	});
	await frames(yard);
	const docked = await cockpit(yard);
	await shot(yard, `docked-${hull}`);
	await yard.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		if (!g.launch()) throw new Error("the launch was refused");
		for (let i = 0; i < 600 && g.dockPhase !== "flying"; i++) {
			g.skipDockTraversal();
			g.step(1 / 60);
		}
	});
	await frames(yard);
	return { docked, flying: await cockpit(yard) };
};
const toLongwall = await swapAndLaunch("miner");
await shot(yard, "swap-explorer-to-miner");
check(
	"a deck hull traded for the Longwall in dock launches on the Longwall's bridge",
	toLongwall.docked.phase === "docked" &&
		toLongwall.flying.phase === "flying" &&
		toLongwall.flying.cabin === "miner" &&
		!toLongwall.flying.deck &&
		!toLongwall.flying.frame &&
		toLongwall.flying.zoom === 1,
	JSON.stringify(toLongwall),
);
await yard.evaluate(async () => {
	const g = window.__seelite;
	const { id } = g.world.system.bodies.find(
		(b) => b.kind === "station" && b.stationType === "shipyard",
	);
	await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
});
const toTug = await swapAndLaunch("tug");
await courierDeckDrawn(yard);
await shot(yard, "swap-miner-to-tug");
check(
	"the Longwall traded for a deck hull in dock launches on the deck",
	toTug.docked.phase === "docked" &&
		toTug.flying.phase === "flying" &&
		toTug.flying.hull === "tug" &&
		toTug.flying.deck &&
		toTug.flying.frame &&
		!toTug.flying.oldCabin,
	JSON.stringify(toTug),
);
await yard.close();
await browser.close();
exit();
