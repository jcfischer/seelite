import { chromium } from "playwright";
import { gameUrl } from "../../scripts/lib/game-url.mjs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
	channel: process.argv.includes("--lock") ? "chromium" : undefined,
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
	if (msg.type() === "error")
		console.log(msg.text().slice(0, 210), msg.location().url.slice(-110));
});
const snap = async (name) => {
	await page.waitForTimeout(650);
	await page.waitForFunction(() => !window.__seelite.mfd?.motion.from, null, {
		timeout: 60000,
	});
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
		gameUrl(process.env.COURIER_URL ?? "http://127.0.0.1:5278", {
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
	if (process.argv.includes("--lock")) {
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.mouse.move(560, 230);
		await page.mouse.down();
		assert.equal(
			await page.evaluate(() => window.__seelite.mouseFiring),
			false,
		);
		await page.mouse.up();
		await page.waitForFunction(() => !!document.pointerLockElement);
		await page.mouse.down();
		assert.equal(await page.evaluate(() => window.__seelite.mouseFiring), true);
		await page.mouse.up();
		console.log("capture safe, second click fires");
		await page.mouse.click(560, 230, { button: "right" });
		await page.waitForFunction(
			() =>
				window.__seelite.mfd.scoped &&
				!document.pointerLockElement &&
				!window.__seelite.mfd.motion.from,
		);
		console.log("radar releases lock");
		await page.locator("#radar3").click();
		await page.waitForFunction(() => window.__seelite.mfd.radar.tracking);
		const selected = await page.evaluate(() => window.__seelite.targetId);
		const b = await page.evaluate(() => {
			const g = window.__seelite;
			const i = g.mfd.radar.points.findIndex((p) => p.id !== g.targetId);
			return document
				.querySelectorAll("#tracks rect")
				[i].getBoundingClientRect()
				.toJSON();
		});
		await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
		await page.waitForFunction(
			(id) => window.__seelite.targetId !== id,
			selected,
		);
		console.log(
			"contact selected",
			await page.evaluate(() => window.__seelite.targetId),
		);
		await page.locator("#radar5").click();
		await snap("plan");
		await page.keyboard.press("2");
		await page.waitForFunction(() => !window.__seelite.mfd.scoped);
	} else if (process.argv.includes("--radar")) {
		await page.emulateMedia({ reducedMotion: "reduce" });
		const scoped = () =>
			page.waitForFunction(
				() =>
					window.__seelite.mfd.scoped &&
					!document.pointerLockElement &&
					!window.__seelite.mfd.motion.from,
			);
		const idle = () =>
			page.waitForFunction(
				() => !window.__seelite.mfd.scoped && !window.__seelite.mfd.motion.from,
			);
		await page.mouse.move(560, 230);
		await page.mouse.down();
		assert.equal(
			await page.evaluate(() => window.__seelite.mouseFiring),
			false,
		);
		await page.mouse.up();
		console.log(
			"capture",
			await page.evaluate(() => [
				document.elementFromPoint(560, 230)?.outerHTML.slice(0, 120),
				!!document.pointerLockElement,
				window.__seelite.readPadContext(),
			]),
		);
		await page.mouse.click(560, 230, { button: "right" });
		await scoped();
		await snap("radar");
		const key = async (i) => {
			const b = page.locator("#radar" + i);
			await b.click({ timeout: 35000 });
			console.log(
				"radar key",
				i,
				await page.evaluate(() => [
					document.querySelector("#scopeRange").textContent,
					window.__seelite.mouseFiring,
				]),
			);
			assert.equal(
				await page.evaluate(() => window.__seelite.mouseFiring),
				false,
			);
		};
		await key(1);
		await page.waitForFunction(
			() => !document.querySelector("#radar2").disabled,
		);
		await key(2);
		await key(3);
		await key(4);
		await key(5);
		await page.waitForFunction(
			() => document.querySelector("#phase").textContent === "PLAN · SHIPS",
		);
		await snap("radar-detail");
		await key(6);
		await page.waitForFunction(
			() => document.querySelector("#phase").textContent === "3D · ALL",
		);
		await key(0);
		await idle();
		await page.keyboard.press("8");
		await scoped();
		await page.mouse.click(560, 230, { button: "right" });
		await idle();
		await page.keyboard.press("Alt+ArrowDown");
		await scoped();
		await page.keyboard.press("2");
		await idle();
		await page.keyboard.press("5");
		await page.waitForFunction(() => window.__seelite.mfd.lowered);
		await snap("single-throttle");
	} else if (process.argv.includes("--fit")) {
		await page.emulateMedia({ reducedMotion: "reduce" });
		await snap("fit-front");
		const turn = async (key) => {
			await page.keyboard.press(key);
			await page.waitForFunction(
				(k) => document.body.dataset.mfd === k,
				key === "1" ? "left" : "right",
			);
		};
		await turn("1");
		await snap("fit-left");
		for (const id of [
			"left3",
			"left4",
			"left5",
			"right1",
			"right2",
			"right5",
			"right6",
			"right4",
		]) {
			if (id === "right1") await turn("3");
			await page.evaluate((id) => document.getElementById(id).click(), id);
			await page.waitForFunction(
				(id) =>
					document.getElementById(id).getAttribute("aria-current") === "true",
				id,
			);
			console.log(
				id,
				await page.evaluate(() => {
					const panel = document.querySelector(".lc-panel[data-active=true]");
					const el = panel?.querySelector(
						".lc-nav-row,.lc-controls-row,.lc-hold,.lc-nav-empty,.lc-request-section h4,.lc-readout,#galaxy-map",
					);
					return [
						document.querySelector("#mfd-ui strong").textContent,
						el?.className,
						el && getComputedStyle(el).fontSize,
					];
				}),
			);
			if (["left5", "right1", "right4"].includes(id)) await snap("fit-" + id);
		}
		await page.waitForSelector("#galaxy-map");
		const fill = await page.evaluate(() => {
			const map = document.getElementById("galaxy-map").getBoundingClientRect(),
				footer = document
					.querySelector("#mfd-ui footer")
					.getBoundingClientRect();
			return footer.y - map.bottom;
		});
		console.log("map footer gap", fill);
		assert.ok(Math.abs(fill) < 10);
		await page.keyboard.press("2");
		await page.keyboard.press("5");
		await snap("fit-controls");
	} else if (process.argv.includes("--hands")) {
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.keyboard.press("5");
		await page.waitForFunction(() => window.__seelite.mfd.lowered);
		await snap("control-test");
		for (const [name, action] of [
			["lever", "trim"],
			["lever", "brake"],
			["stick", "roll"],
			["pedalR", "yaw"],
		]) {
			const [x, y] = await page.evaluate((name) => {
				const g = window.__seelite;
				const m = g.mfd.dashboard.mesh.getObjectByName(name);
				const pos = m.position.clone();

				if (name === "stick") pos.y += 0.17;
				pos.applyMatrix4(m.parent.matrixWorld).project(g.cabinCamera);
				return [
					((1 + pos.x) * innerWidth) / 2,
					((1 - pos.y) * innerHeight) / 2,
				];
			}, name);
			await page.mouse.move(x, y);
			await page.mouse.down();
			console.log(
				"grip",
				name,
				x,
				y,
				await page.evaluate(() => window.__seelite.mfd.hands.drag?.part),
			);
			const reverse = action === "brake";
			const axis = reverse ? "trim" : action;
			await page.mouse.move(x + 50, y + (reverse ? 45 : -45));
			await page.waitForFunction(
				(axis) => window.__seelite.mfd.hands.input[axis] !== 0,
				axis,
				{ timeout: 35000 },
			);
			console.log(
				name,
				await page.evaluate(() => [
					window.__seelite.mfd.hands.input,
					window.__seelite.leg.throttle,
				]),
			);
			if (axis === "trim")
				await page.waitForFunction(
					(reverse) =>
						reverse
							? window.__seelite.leg.throttle === 0
							: window.__seelite.leg.throttle > 0.35,
					reverse,
					{ timeout: 15000 },
				);
			await page.mouse.up();
			await page.waitForFunction(
				(axis) => window.__seelite.mfd.hands.input[axis] === 0,
				axis,
			);
		}
		assert.ok(await page.evaluate(() => window.__seelite.leg.throttle === 0));
		await page.keyboard.press("2");
		await page.waitForFunction(() => !window.__seelite.mfd.lowered);
		await page.keyboard.press("1");
		await snap("new-flight");
		for (const side of ["left", "right"]) {
			await page.keyboard.press(side === "left" ? "1" : "3");
			await page.waitForFunction(
				(side) =>
					document.body.dataset.mfd === side &&
					!window.__seelite.mfd.motion.from,
				side,
			);
			for (let i = 0; i < 7; i++) {
				const key = page.locator("#" + side + i);
				if (await key.isDisabled()) continue;
				const box = await key.boundingBox();
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
				await page.waitForFunction(
					(id) =>
						document.getElementById(id).getAttribute("aria-current") === "true",
					side + i,
				);
				console.log(
					"key",
					side,
					i,
					await page.locator("#mfd-ui strong").textContent(),
				);
			}
		}
	} else if (process.argv.includes("--flight")) {
		await snap("forward");
		await page.keyboard.press("1");
		await snap("port");
		await page.locator("#left1").click({ timeout: 50000 });
		await page.locator("#ship-condition").waitFor();
		await snap("physical");
		await page.keyboard.press("3");
		await snap("starboard");
		await page.locator("#right1").click({ timeout: 50000 });
		await page.locator(".lc-nav-list").first().waitFor();
		await snap("list");
		await page.keyboard.press("2");
		await page.waitForFunction(() => !window.__seelite.mfd.motion.from);
		await page.keyboard.press("5");
		await snap("hands");
		await page.keyboard.press("2");
	} else if (process.argv.includes("--pan")) {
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
			() => window.__seelite.mfd.dashboard.mesh.visible,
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
				window.__seelite.mfd.dashboard.mesh.visible,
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
		await page.locator("#mfd-keys button:not([hidden])").nth(3).click();
		await page.locator("[data-live-sweep-action]").click();
		await snap("sweep");
	} else {
		await snap("forward");
		await page.keyboard.press("1");
		await snap("flight");
		for (const i of [1, 2, 3, 4, 5, 6]) {
			await page.locator("#mfd-keys button:not([hidden])").nth(i).click();
			await snap("port" + i);
			if (i === 1) assert.ok(await page.locator("#ship-status").innerText());
			if (i === 4) {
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
		await page.locator("#mfd-keys button:not([hidden])").nth(1).click();
		await snap("contacts");
		for (const i of [2, 3, 4, 5, 6]) {
			const btn = page.locator("#mfd-keys button:not([hidden])").nth(i);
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
