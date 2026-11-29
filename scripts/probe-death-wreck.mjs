/** Node #705: real death/reload, a drawn own-loss wreck, then the live scoop.
 * Return uses controlled placement; this does not measure the approach flight. */
import { mkdirSync } from "node:fs";
import { PNG } from "pngjs";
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
const browser = await launchChromium();
const { check, watch, exit } = tally();
const inventory = (items) =>
	JSON.stringify(
		items.map((c) => [
			c.kind,
			c.id,
			c.tonnes,
			c.left,
			c.unit,
			c.fitting?.module,
			c.fitting?.size,
			c.fitting?.grade,
			c.fitting?.variant,
			c.fitting?.ammo,
		]),
	);
const fittingInventory = (items) =>
	JSON.stringify(
		items.map((c) => [
			c.id,
			c.tonnes,
			c.module,
			c.size,
			c.grade,
			c.variant,
			c.ammo,
		]),
	);
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await page.goto(gameUrl(origin, { seed: 47 }));
	await bootedGame(page);
	const fixture = await page.evaluate(async () => {
		const { migrateEquipment, equipmentNames, makeModule } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		g.clockHeld = true;
		g.resetFlightToStart();
		g.saveStore.markDirty();
		await g.saveStore.flush("dock");
		const { deathWreckContents } = await import("/src/death-wreck.ts");
		const { advanceTo } = await import("/src/world-state.ts");
		const { advanceSystem } = await import("/src/sim.ts");
		g.commander = {
			...g.commander,
			cargo: { Food: 8, Gold: 12 },
			loadout: {
				...migrateEquipment(g.commander.hull, [
					"Escape Pod",
					"Docking Computer",
				]).loadout,
				i1: makeModule("cargo-scoop", 1),
			},
		};
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			cargo: g.commander.cargo,
		});
		let at = Math.ceil(g.world.gameTime);
		for (; at < 10000; at++) {
			const items = deathWreckContents(
				g.commerceWorld.seed,
				at,
				g.commander,
				"destroyed",
			);
			if (
				["Food", "Gold", "Docking Computer"].every((id) =>
					items.some((c) => c.id === id),
				)
			)
				break;
		}
		g.world.gameTime = at;
		advanceSystem(g.world.system, at);
		g.commerceWorld = advanceTo(g.commerceWorld, at);
		g.world.ship.pos.x += 200;
		g.updateLocalFrameBody();
		return {
			pos: { ...g.world.ship.pos },
			at,
			frame: g.deathFrameId(),
			expected: deathWreckContents(
				g.commerceWorld.seed,
				at,
				g.commander,
				"destroyed",
			),
		};
	});
	const reloaded = page.waitForEvent("load", { timeout: 20000 });
	await page.evaluate(() => {
		setTimeout(
			() => window.__seelite.takeDamage(1e6, "fore", "death wreck probe"),
			0,
		);
	});
	await reloaded;
	await bootedGame(page);
	const after = await page.evaluate(async () => {
		const { migrateEquipment, equipmentNames } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		g.clockHeld = true;
		g.render(0);
		const row = g.commerceWorld.galaxies[g.world.galaxy.index].deathWreck;
		const wreck = g.derelictsAt().find((w) => w.key === row?.key);
		return {
			row,
			pos: wreck?.pose.pos,
			contact: g.contacts.find((c) => c.id === row?.key),
			equipment: equipmentNames(g.commander.loadout ?? {}),
			cargo: g.commander.cargo,
		};
	});
	check(
		"death reload leaves the fixed inventory at the death point",
		!!after.row &&
			Math.hypot(...["x", "y", "z"].map((k) => after.pos[k] - fixture.pos[k])) <
				0.01 &&
			after.row.bodyId === fixture.frame &&
			after.row.lostAt === fixture.at &&
			inventory(after.row.containers) === inventory(fixture.expected),
		JSON.stringify(after.row),
	);
	check(
		"death reload preserves explicit units for cargo and fittings",
		[
			["Food", "t"],
			["Gold", "kg"],
			["Docking Computer", "t"],
		].every(([id, unit]) =>
			after.row?.containers.some((c) => c.id === id && c.unit === unit),
		),
		JSON.stringify(after.row?.containers),
	);
	check(
		"own loss is already a contact without a scanner and the pilot wakes with an empty hold and stock fit",
		after.contact?.name.includes("Own wreck") &&
			after.equipment.length === 1 &&
			after.equipment[0] === "Extra Pulse Laser" &&
			Object.keys(after.cargo).length === 0,
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		const row = g.commerceWorld.galaxies[g.world.galaxy.index].deathWreck;
		const w = g.derelictsAt().find((w) => w.key === row.key);
		g.world.ship.pos = {
			x: w.pose.pos.x + 0.5,
			y: w.pose.pos.y + 0.15,
			z: w.pose.pos.z + 0.7,
		};
		g.world.ship.vel = { ...w.pose.vel };
		g.orientation.copy(
			g.shotRotation({
				forward: { x: -0.5, y: -0.15, z: -0.7 },
				up: { x: 0, y: 1, z: 0 },
			}),
		);
		g.setHeadLook("forward");
		g.render(0);
	});
	mkdirSync("view-set/node-705", { recursive: true });
	const shown = PNG.sync.read(
		await page.screenshot({ path: "view-set/node-705/death-wreck.png" }),
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		const row = g.commerceWorld.galaxies[g.world.galaxy.index].deathWreck;
		g.derelictMeshes.get(row.key + ":" + row.instanceOrdinal).root.visible =
			false;
		g.render(0);
	});
	const hidden = PNG.sync.read(await page.screenshot());
	let changed = 0;
	for (let i = 0; i < shown.data.length; i += 4)
		if (
			Math.abs(shown.data[i] - hidden.data[i]) +
				Math.abs(shown.data[i + 1] - hidden.data[i + 1]) +
				Math.abs(shown.data[i + 2] - hidden.data[i + 2]) >
			20
		)
			changed++;
	check(
		"death wreck (hull, tethers and containers together) paints visible pixels through the shared wreck drawing",
		changed > 50,
		String(changed),
	);
	const scooped = await page.evaluate(async () => {
		const { migrateEquipment, equipmentNames } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		const { tetherPose } = await import("/src/derelict.ts");
		const row = g.commerceWorld.galaxies[g.world.galaxy.index].deathWreck;
		g.derelictMeshes.get(row.key + ":" + row.instanceOrdinal).root.visible =
			true;
		g.assist = true;
		g.throttle = 0;
		g.keys.clearAll();
		for (let i = 0; i < row.containers.length; i++) {
			const w = g.derelictsAt().find((w) => w.key === row.key);
			if (!w) break;
			const c = tetherPose(w.pose, i);
			g.world.ship.pos = { ...c.pos };
			g.world.ship.vel = { ...c.vel };
			g.step(1 / 60);
		}
		g.render(0);
		g.saveFlush("jump");
		await g.saveStore.settled();
		return {
			dead: g.dead,
			galaxyIndex: g.world.galaxy.index,
			cargo: g.commander.cargo,
			fittings: g.commander.recoveredFittings,
			equipment: equipmentNames(g.commander.loadout ?? {}),
			wreck: g.commerceWorld.galaxies[g.world.galaxy.index].deathWreck,
			drawn: g.derelictMeshes.has(row.key + ":" + row.instanceOrdinal),
			saved: await g.save.backend.read(g.save.defaultSlot, "live"),
			notice: g.scoop.text,
		};
	});
	const expectedFittings = fixture.expected
		.filter((c) => c.kind === "fitting")
		.map((c) => ({ id: c.id, tonnes: c.tonnes, ...c.fitting }));
	check(
		"the live proximity scoop recovers cargo and carries the fitting without fitting it",
		!scooped.dead &&
			scooped.cargo.Food === 8 &&
			scooped.cargo.Gold === 12 &&
			fittingInventory(scooped.fittings ?? []) ===
				fittingInventory(expectedFittings) &&
			scooped.equipment.length === 1 &&
			scooped.equipment[0] === "Extra Pulse Laser",
		JSON.stringify(scooped.fittings),
	);
	check(
		"stripping removes the row and drawing and the same save records the recovered hold",
		!scooped.wreck &&
			!scooped.drawn &&
			scooped.saved.commander.state.cargo.Food === 8 &&
			scooped.saved.commander.state.cargo.Gold === 12 &&
			fittingInventory(
				scooped.saved.commander.state.recoveredFittings ?? [],
			) === fittingInventory(expectedFittings) &&
			Object.keys(scooped.saved.commander.state.loadout).length === 3 &&
			!scooped.saved.world.galaxies[scooped.galaxyIndex].deathWreck,
	);
} finally {
	await browser.close();
}
exit();
