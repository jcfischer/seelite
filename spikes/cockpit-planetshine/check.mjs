import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { launchChromium } from "../../scripts/probe-guard.mjs";

const url = new URL(
	"/spikes/cockpit-planetshine/",
	process.argv[2] ?? "http://127.0.0.1:5173",
);
const browser = await launchChromium();
try {
	const page = await browser.newPage({
		viewport: { width: 1536, height: 880 },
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
	function compare(a, b) {
		let changed = 0,
			red = 0,
			blue = 0;
		for (let i = 0; i < a.data.length; i += 4) {
			red += b.data[i] - a.data[i];
			blue += b.data[i + 2] - a.data[i + 2];
			if (
				Math.abs(b.data[i] - a.data[i]) > 2 ||
				Math.abs(b.data[i + 2] - a.data[i + 2]) > 2
			)
				changed++;
		}
		return { changed, red, blue };
	}
	async function pair(label) {
		await click("Off");
		const base = await snapshot();
		await click("On");
		const lit = await snapshot();
		const diff = compare(base, lit);
		console.log(label, diff);
		return { base, lit, diff };
	}
	const { base, lit, diff } = await pair("Ocean");
	assert(diff.changed > 1000 && diff.blue > diff.red);
	const regions = [
		["flight", 0.14, 0.76, 0.27, 0.84],
		["scanner", 0.38, 0.75, 0.62, 0.93],
		["target", 0.71, 0.76, 0.84, 0.88],
	];
	for (const [name, x0, y0, x1, y1] of regions) {
		let bright = 0;
		for (let y = Math.floor(base.height * y0); y < base.height * y1; y++) {
			for (let x = Math.floor(base.width * x0); x < base.width * x1; x++) {
				const i = (y * base.width + x) * 4;
				if (base.data[i + 1] > 85) bright++;
				assert.equal(
					base.data.readUInt32LE(i),
					lit.data.readUInt32LE(i),
					name + " pixels changed",
				);
			}
		}
		assert(bright > 100, name + " missing");
		console.log(name, bright, "bright pixels, region unchanged");
	}
	await click("Desert");
	const desert = await pair("Desert");
	assert(desert.diff.red > desert.diff.blue);
	await click("Below sill");
	const blocked = await pair("Blocked");
	assert(blocked.base.data.equals(blocked.lit.data));
	await click("Reset");
	await click("Night");
	const night = await pair("Night");
	assert(night.base.data.equals(night.lit.data));
	await click("Reset");
	await click("Split");
	await page.keyboard.down("b");
	assert(await page.locator("#edge").isHidden());
	await page.keyboard.up("b");
	assert(await page.locator("#edge").isVisible());
	await click("On");
	await click("Auto roll");
	await page.waitForFunction(() => {
		const roll = document.querySelector("#roll");
		return roll.valueAsNumber > Number(roll.defaultValue) + 1;
	});
	await click("Auto roll");
	for (const name of ["Ice", "Wide", "Port", "Dash", "Day", "Reset"])
		await click(name);
	await page.keyboard.press("h");
	assert(await page.locator("aside").isHidden());
	await page.keyboard.press("h");
	assert(await page.locator("aside").isVisible());
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
