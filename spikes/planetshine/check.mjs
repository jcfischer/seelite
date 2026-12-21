import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { launchChromium } from "../../scripts/probe-guard.mjs";

const url = new URL(
	"/spikes/planetshine/",
	process.argv[2] ?? "http://127.0.0.1:5173",
);
const browser = await launchChromium();
try {
	const page = await browser.newPage({
		viewport: { width: 1160, height: 740 },
	});
	const errors = [];
	page.on("pageerror", (error) => errors.push(String(error)));
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	await page.goto(url.href);
	await page.waitForSelector("#status[hidden]", { state: "attached" });
	const click = (name) =>
		page.getByRole("button", { name, exact: true }).click();
	const snapshot = async () =>
		PNG.sync.read(await page.locator("canvas").screenshot());
	function delta(a, b) {
		const channels = [0, 0, 0];
		let pixels = 0;
		for (let i = 0; i < a.data.length; i += 4) {
			let changed = false;
			for (let c = 0; c < 3; c++) {
				const diff = b.data[i + c] - a.data[i + c];
				channels[c] += diff;
				if (Math.abs(diff) > 2) changed = true;
			}
			if (changed) pixels++;
		}
		return { pixels, channels };
	}
	async function compare(name) {
		await click("Off");
		const base = await snapshot();
		await click("On");
		const on = await snapshot();
		const diff = delta(base, on);
		console.log(name, diff);
		return diff;
	}
	const ocean = await compare("Ocean");
	assert(ocean.pixels > 1000 && ocean.channels[2] > ocean.channels[0]);
	await click("Desert");
	const desert = await compare("Desert");
	assert(desert.channels[0] > desert.channels[2]);
	await click("Ocean");
	await click("Far");
	assert((await compare("Far")).channels[2] < ocean.channels[2] / 10);
	await click("Night");
	assert.equal((await compare("Night")).pixels, 0);
	await click("Reset");
	await click("Split");
	assert(await page.locator("#edge").isVisible());
	await page.keyboard.down("b");
	assert(await page.locator("#edge").isHidden());
	await page.keyboard.up("b");
	assert(await page.locator("#edge").isVisible());
	await click("On");
	for (const name of [
		"Detail",
		"Limb",
		"Rear",
		"Ice",
		"Half",
		"Spin station",
		"Reset",
	])
		await click(name);
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
