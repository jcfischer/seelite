import { chromium } from "playwright";
import { gameUrl } from "../../scripts/lib/game-url.mjs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
	args: [
		"--disable-gpu",
		"--use-angle=swiftshader",
		"--enable-unsafe-swiftshader",
	],
});
const page = await browser.newPage({ viewport: { width: 1120, height: 700 } });
const errors = [];
page.setDefaultTimeout(25000);
page.on("pageerror", (e) => {
	errors.push(e.message);
	console.log(e.stack?.slice(0, 420));
});
page.on("console", (msg) => {
	if (msg.type() === "error") console.log(msg.text().slice(0, 210));
});
const snap = async (name) => {
	await page.waitForTimeout(650);
	if (process.argv.includes("--canopy") && name !== "error") {
		await page.waitForFunction(() => {
			const game = window.__seelite;
			const deck = document.querySelector("#mfd-deck");
			if (deck.getAnimations().length) return false;
			const m = game.mfd.dashboard.mesh;
			const cam = game.cabinCamera;
			const projected = m.position
				.clone()
				.set(0, 0, -1)
				.applyMatrix4(m.matrixWorld)
				.project(cam);
			const rect = deck.getBoundingClientRect();
			return (
				Math.abs(
					((projected.x + 1) * innerWidth) / 2 - rect.x - rect.width / 2,
				) < 1 &&
				Math.abs(
					((1 - projected.y) * innerHeight) / 2 - rect.y - rect.height / 2,
				) < 1
			);
		});
	}
	console.log(
		name,
		await page.evaluate(() => [
			window.__seelite?.frames,
			window.__seelite?.flownHull,
			window.__seelite?.headLook,
			document.body.dataset.mfd,
			document.querySelector("#mfd-ui strong")?.textContent,
			document.querySelector("#speed")?.textContent,
		]),
	);
	await page.screenshot({
		path: "/tmp/built-courier-" + name + ".png",
		timeout: 20000,
	});
};
try {
	await page.goto(
		gameUrl("http://127.0.0.1:5267", {
			seed: 42,
			system: 4,
			"no-save": true,
			"coriolis-start": "approach",
			"models-full": false,
		}),
		{ waitUntil: "domcontentloaded" },
	);
	await page.waitForFunction(
		() =>
			window.__seelite?.frames > 1 &&
			document.querySelector("#mfd-frame:not([hidden])"),
		null,
		{ timeout: 95000 },
	);
	if (process.argv.includes("--pan")) {
		if (process.env.COURIER_STUDY) {
			await page.addStyleTag({
				content:
					"#mfd-deck{transform:scale(2) !important;left:-220px;top:-1160px} #port,#starboard{transform:none!important} #mfd-frame{background:black} #mfd-alerts{display:none}",
			});
			for (const [id, x] of [
				["port", 143],
				["scope", 608],
				["starboard", 1080],
			]) {
				await page.evaluate(
					(x) =>
						(document.querySelector("#mfd-deck").style.left =
							-2 * x + 5 + "px"),
					x,
				);
				await page
					.locator("#" + id)
					.screenshot({
						path: process.env.COURIER_STUDY + "/" + id + ".png",
						timeout: 35000,
					});
			}
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector("#mfd-frame:not([hidden])", {
				timeout: 95000,
			});
		}
		for (const [i, key] of ["1", "3", "2", "1", "2"].entries()) {
			await page.keyboard.press(key);
			await page.waitForFunction((k) => {
				const g = window.__seelite;
				const active = document.body.dataset.mfd ?? "";
				return (
					g.mfd.motion.from === undefined &&
					active === { 1: "left", 3: "right", 2: "" }[k]
				);
			}, key);
			if (i < 2) await snap("switch-" + key);
		}
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.keyboard.press("3");
		assert.ok(await page.evaluate(() => !window.__seelite.mfd.motion.from));
	} else if (process.argv.includes("--canopy")) {
		await page.waitForFunction(
			() =>
				window.__seelite.cockpit.mesh.getObjectByName("courier-canopy")
					?.visible,
		);
		const sizes = () =>
			page.evaluate(() => ({
				lens: window.__seelite.cabinCamera.projectionMatrix.elements[5],
				displays: ["port", "scope", "starboard"].map((id) => {
					const { x, y, width, height } = document
						.getElementById(id)
						.getBoundingClientRect();
					return [
						x + width / 2 - innerWidth / 2,
						y + height / 2 - innerHeight / 2,
						width,
						height,
					];
				}),
			}));
		await snap("canopy");
		const normal = await sizes();
		await page.evaluate(() =>
			window.__seelite.settings.set("cockpitFov", "wide"),
		);
		await snap("wide");
		const wide = await sizes();
		const ratio = wide.lens / normal.lens;
		assert.ok(ratio < 1);
		for (const [i, rect] of normal.displays.entries()) {
			for (const [j, value] of rect.entries())
				assert.ok(Math.abs(value * ratio - wide.displays[i][j]) < 1);
		}
		console.log(
			"display widths",
			normal.displays.map((r) => r[2]),
			wide.displays.map((r) => r[2]),
		);
		await page.keyboard.press("1");
		await page.locator("#mfd-ui article").waitFor();
		await page.keyboard.press("2");
		await page.waitForFunction(
			() =>
				window.__seelite.headLook === "forward" &&
				window.__seelite.cockpit.mesh.getObjectByName("courier-canopy").visible,
		);
	} else if (process.argv.includes("--status")) {
		await page.keyboard.press("1");
		await page.keyboard.press("ArrowRight");
		await page.locator("#ship-condition").waitFor();
		await snap("systems");
		assert.match(await page.locator("#ship-status").innerText(), /CHARGE/);
		await page.keyboard.press("3");
		await page.locator('[data-command="dock.clearance"]').click();
		await snap("clearance");
		assert.match(await page.locator("#mfd-alerts").innerText(), /CLEARED/);
		const berth = await page.evaluate(
			() => window.__seelite.dockingSnapshot().berthId,
		);
		assert.ok(berth);
		assert.equal(await page.locator("#clearance").textContent(), berth);
		assert.ok(
			(await page.locator("#mfd-ui article").textContent()).includes(berth),
		);
		console.log("Reserved berth", berth);
		await page.evaluate(async () => {
			const { migrateEquipment, equipmentNames } = await import(
				"/src/loadout.ts"
			);
			const { LONG_RANGE_SCANNER } = await import("/src/market.ts");
			const g = window.__seelite;
			g.commander.loadout = migrateEquipment(g.commander.hull, [
				...equipmentNames(g.commander.loadout),
				LONG_RANGE_SCANNER,
			]).loadout;
		});
		await page.locator("#mfd-ui nav button").nth(3).click();
		await page.locator("[data-live-sweep-action]").click();
		await snap("sweep");
	} else {
		await snap("forward");
		await page.keyboard.press("1");
		await snap("flight");
		for (const i of [1, 2, 3, 4, 5, 6]) {
			await page.locator("#mfd-ui nav button").nth(i).click();
			await snap("port" + i);
			if (i === 1) assert.ok(await page.locator("#ship-status").innerText());
			if (i === 3) {
				const out = page.locator("#mfd-ui output").first();
				const before = await out.innerText();
				await page.locator('[data-command="tune.exponentUp"]').click();
				await page.waitForFunction(
					(value) => document.querySelector("#mfd-ui output").value !== value,
					before,
				);
				await page.locator('[data-command="tune.reset"]').click();
			}
		}
		await page.keyboard.press("3");
		await snap("target");
		await page.locator("#mfd-ui nav button").nth(1).click();
		await snap("contacts");
		for (const i of [2, 3, 4, 5, 6]) {
			const btn = page.locator("#mfd-ui nav button").nth(i);
			if (await btn.isDisabled()) {
				console.log("unfitted", i);
				continue;
			}
			await btn.click();
			await snap("stbd" + i);
		}
	}
	await page.keyboard.press("2");
	await page.keyboard.down("Shift");
	await page.waitForTimeout(1050);
	await page.keyboard.up("Shift");
	await snap("return");
	assert.equal(await page.evaluate(() => window.__seelite.headLook), "forward");
	assert.deepEqual(errors, []);
} catch (e) {
	console.log(String(e));
	await snap("error");
	throw e;
} finally {
	await browser.close();
}
