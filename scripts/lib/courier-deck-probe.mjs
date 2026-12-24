import { bootBudgetMs } from "../probe-guard.mjs";

/**
 * Wait until the Courier A deck has loaded and is drawn, so a probe measures the
 * cabin a Courier pilot sees rather than the cabin shown while the model loads
 * (https://github.com/jcfischer/seelite/issues/1547).
 */
export async function courierDeckDrawn(page) {
	await page.waitForFunction(
		() => {
			const g = window.__seelite;
			return (
				!!g.mfd?.dashboard.mesh.visible &&
				!document.getElementById("mfd-frame")?.hidden
			);
		},
		null,
		{ timeout: bootBudgetMs(page) },
	);
}

/**
 * Wait until the Courier deck's model has loaded, so a reading taken in
 * Courier flight is the deck's rather than the loading cabin's.
 */
export async function courierDeckLoaded(page) {
	await page.waitForFunction(() => !!window.__seelite.mfd, null, {
		timeout: bootBudgetMs(page),
	});
}

/**
 * A stopgap: keep every page this browser opens on the cabin the Courier shows
 * while its deck loads, by holding the deck's model request unanswered. A probe
 * that still drives the old two-console head-look calls this until it is
 * retargeted to the deck; the principal's ruling is to move to the deck
 * (https://github.com/jcfischer/seelite/issues/1582). Do not add callers.
 */
export function temporarilyPinOldCourierCabin(browser) {
	const hold = (target) =>
		target.route("**/courier-deck.glb*", () => new Promise(() => {}));
	const newPage = browser.newPage.bind(browser);
	browser.newPage = async (...args) => {
		const page = await newPage(...args);
		await hold(page);
		return page;
	};
	const newContext = browser.newContext.bind(browser);
	browser.newContext = async (...args) => {
		const context = await newContext(...args);
		await hold(context);
		return context;
	};
	return browser;
}

/**
 * Expose `window.__deckStatus`, the Courier deck's status surfaces read the way
 * a pilot sees them: a reading is shown when its element is rendered, inside the
 * viewport and the topmost thing at its centre. The deck carries the strip
 * sources in `#mfd-alerts` rows, the armed group in `#weapon`, and the flight
 * floor in the port display and the radar header.
 */
export async function installDeckStatusProbe(page) {
	await page.evaluate(() => {
		const FLOOR = {
			MODE: "phase",
			THR: "throttle",
			ASSIST: "assist",
			CHARGE: "charge",
		};
		const rgb = (css) => {
			const m = css.match(/rgba?\(([^)]+)\)/);
			if (!m) return null;
			const [r, g, b] = m[1].split(",").map(Number);
			return { r, g, b };
		};
		const shown = (el) => {
			if (!el?.checkVisibility({ opacityProperty: true })) return false;
			const box = el.getBoundingClientRect();
			if (
				box.width <= 0 ||
				box.height <= 0 ||
				box.left < 0 ||
				box.top < 0 ||
				box.right > innerWidth ||
				box.bottom > innerHeight
			)
				return false;
			const kept = el.style.pointerEvents;
			el.style.pointerEvents = "auto";
			const hit = document.elementFromPoint(
				box.left + box.width / 2,
				box.top + box.height / 2,
			);
			el.style.pointerEvents = kept;
			return !!hit && (el === hit || el.contains(hit));
		};
		const element = (id) => document.getElementById(id);
		window.__deckStatus = {
			drawn() {
				const g = window.__seelite;
				return !!g.mfd?.dashboard.mesh.visible && !element("mfd-frame")?.hidden;
			},
			shown,
			rows(source) {
				return [
					...document.querySelectorAll(
						`#mfd-alerts > [data-source="${source}"]`,
					),
				].map((row) => ({
					text: row.textContent,
					shown: shown(row),
					colours: [...row.querySelectorAll("span")].map((span) =>
						rgb(getComputedStyle(span).color),
					),
				}));
			},
			surfaces(source) {
				if (source === "lasers") return [element("weapon")];
				if (source === "status")
					return window.__seelite
						.floorCells()
						.map((cell) => element(FLOOR[cell.label]))
						.filter(Boolean);
				return [
					...document.querySelectorAll(
						`#mfd-alerts > [data-source="${source}"]`,
					),
				];
			},
			painted(source) {
				const g = window.__seelite;
				const lines = g.cockpit.text.readings.get(source) ?? [];
				if (!lines.some((line) => line.text)) return false;
				if (source === "lasers")
					return (
						shown(element("weapon")) &&
						element("weapon").textContent === lines[0].text
					);
				if (source === "status")
					return g.floorCells().every((cell) => {
						const el = element(FLOOR[cell.label]);
						return (
							!!el && shown(el) && el.textContent.includes(cell.value ?? "")
						);
					});
				const rows = window.__deckStatus.rows(source);
				return (
					rows.length === lines.length &&
					rows.every((row, i) => row.shown && row.text === lines[i].text)
				);
			},
			rowsInk(source) {
				const rows = [];
				for (const row of document.querySelectorAll(
					`#mfd-alerts > [data-source="${source}"]`,
				)) {
					if (!shown(row)) continue;
					const ink = { text: row.textContent, lit: 0, red: 0, green: 0 };
					ink.r = ink.g = ink.b = 0;
					for (const span of row.querySelectorAll("span")) {
						const c = rgb(getComputedStyle(span).color);
						const box = span.getBoundingClientRect();
						const area = Math.round(box.width * box.height);
						if (!c || !span.textContent.trim() || area <= 0) continue;
						if (c.r > 150 || c.g > 150) ink.lit += area;
						if (c.r > 150 && c.g < 140) ink.red += area;
						else if (c.g > 150 && c.r < 200) ink.green += area;
						ink.r += c.r * area;
						ink.g += c.g * area;
						ink.b += c.b * area;
					}
					rows.push(ink);
				}
				return rows;
			},
			ink(source) {
				const sum = { lit: 0, red: 0, green: 0, r: 0, g: 0, b: 0 };
				for (const row of window.__deckStatus.rowsInk(source))
					for (const key of Object.keys(sum)) sum[key] += row[key];
				return sum;
			},
			red(source) {
				return window.__deckStatus
					.rows(source)
					.flatMap((row) => row.colours)
					.filter((c) => c && c.r > 120 && c.g < 0.6 * c.r && c.b < 0.6 * c.r)
					.length;
			},
		};
	});
}
