/**
 * The eject control, in the page (node #703, on #660 D4 and D5).
 *
 * `tests/eject.test.ts` holds the law — the binding row, the hold, the refusal
 * table. `main.ts` cannot load headless, so this holds the wiring: a real held
 * Backspace in flight fires the eject event once and no sooner than the hold,
 * a tap fires nothing, a hold with the head turned to a side console fires
 * nothing, a spent hold kept down through the Settings screen stays spent, a
 * hold cut by a lost window focus or a held clock does not finish what it
 * had, a pad's `home` held through a lost window focus arms nothing until // glossary-ignore: pad
 * focus returns, a spent hold let go under the Postcard screen is let go, and
 * the same key on the rails of an arrival, docked and
 * on the rails of a launch is refused where a pilot in the cockpit reads it —
 * the glass on the rails, the station console's message line docked.
 *
 * **The event, not what it costs.** An eject counts itself on `ejectCount`; the
 * pod, the empty hold and the wake are node #704's and `probe-death.mjs` flies
 * them. Since node #704 an eject is a death — the clock holds and the page
 * reloads into the launch station — so this probe swaps `onDeath`, the
 * boot's public hook, for one that stands the ship back up (`fitPod`): every
 * row here reads the control, and a row after an eject needs a ship to hold
 * it in.
 */
// A default-layout probe (#381 D11): it presses keys by name, as the shipped
// layout binds them, and a moved default turns it red for that reason.
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
	waitForSettingsPanel,
} from "./probe-guard.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import { STANDARD_INDEX, installFakePad } from "./lib/fake-pad.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import {
	inspectDeathReload,
	inspectDockHandoff,
} from "./lib/death-frame-probe.mjs";

const ORIGIN =
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
const origin = await guardedOrigin(ORIGIN);
const { check, watch, exit } = tally();

const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
watch(page);
await installViewPlacement(page);
await installViewFraming(page);
// A pad at rest until the focus rows hold its `home` (sage round 9). // glossary-ignore: pad
await page.addInitScript(installFakePad);
await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
await bootedGame(page);
await page.evaluate(() => {
	window.__ejectDeath = window.__seelite.onDeath;
});

// The figures and the words off the page, never restated here.
const law = await page.evaluate(async () => {
	const eject = await import("/src/eject.ts");
	const market = await import("/src/market.ts");
	const units = await import("/src/units.ts");
	const { DEATH_TIMING } = await import("/src/death-sequence.ts");
	return {
		holdMs: eject.EJECT_HOLD_S * 1000,
		timing: DEATH_TIMING,
		maxDtMs: units.MAX_DT * 1000,
		pod: market.ESCAPE_POD,
		refused: eject.EJECT_REFUSED_TEXT,
		dockedSentence: eject.EJECT_DOCKED_SENTENCE,
	};
});

const read = () =>
	page.evaluate(() => {
		const g = window.__seelite;
		return {
			phase: g.dockPhase,
			ejects: g.ejectCount,
			render: g.ejectRender,
		};
	});

/**
 * Wait out half a hold past a whole one with the control as it is, and read
 * (sage round 9). Every row that asks "did this hold fire" reads it here and
 * checks the count against its own start, so a row added above does not
 * renumber the rows below it.
 */
const holdAndRead = async () => {
	await page.waitForTimeout(law.holdMs * 1.5);
	return read();
};

/** Wait for the eject row on the glass to satisfy `test`, the key down. */
const glassSays = (text, timeout = 3000) =>
	page
		.waitForFunction(
			(want) => window.__seelite.ejectRender?.text === want,
			text,
			{ timeout },
		)
		.then(
			() => true,
			() => false,
		);

const refusalInk = async (box) => {
	const png = (await page.screenshot()).toString("base64");
	return page.evaluate(
		async ({ png, box }) => {
			const live = [...document.querySelectorAll("#mfd-alerts > *")].map(
				(alert) => alert.getBoundingClientRect(),
			);
			const image = new Image();
			image.src = `data:image/png;base64,${png}`;
			await image.decode();
			const canvas = document.createElement("canvas");
			canvas.width = image.width;
			canvas.height = image.height;
			const ctx = canvas.getContext("2d");
			ctx.drawImage(image, 0, 0);
			const { data, width, height } = ctx.getImageData(
				0,
				0,
				canvas.width,
				canvas.height,
			);
			const area = box ?? {
				left: width * 0.25,
				top: height * 0.55,
				right: width * 0.75,
				bottom: height * 0.7,
			};
			let count = 0;
			const found = { left: width, top: height, right: 0, bottom: 0 };
			for (let y = Math.floor(area.top); y < Math.ceil(area.bottom); y++)
				for (let x = Math.floor(area.left); x < Math.ceil(area.right); x++) {
					const i = (y * width + x) * 4;
					const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
					if (r <= 150 || r <= 1.6 * g || r <= 1.6 * b) continue;
					if (
						box &&
						live.some(
							(alert) =>
								x >= alert.left &&
								x < alert.right &&
								y >= alert.top &&
								y < alert.bottom,
						)
					)
						continue;
					count++;
					found.left = Math.min(found.left, x);
					found.top = Math.min(found.top, y);
					found.right = Math.max(found.right, x + 1);
					found.bottom = Math.max(found.bottom, y + 1);
				}
			return { count, box: count ? found : null };
		},
		{ png, box },
	);
};

/**
 * Wait for the eject count to pass `base`, the count the row started at, and
 * read how long after `startedAtMs` — a page clock — the last eject recorded
 * itself. One reading for every row that times a hold (sage round 6).
 */
const waitForEject = async (base, startedAtMs) => {
	const count = base + 1;
	const fired = await page
		.waitForFunction((want) => window.__seelite.ejectCount >= want, count, {
			timeout: law.holdMs * 6,
		})
		.then(
			() => true,
			() => false,
		);
	const elapsedMs = await page.evaluate(
		(at) => (window.__seelite.lastEject?.atMs ?? Number.NaN) - at,
		startedAtMs,
	);
	return { fired, elapsedMs };
};

/** An eject is a death since node #704; this probe reads the control, not
 *  the death, so the boot's hook is swapped for one that stands the ship back
 *  up in the frame it went down. Installed by every `fitPod`, after the boot
 *  has set its own. */
const fitPod = (fitted) =>
	page.evaluate(
		async ({ pod, fitted }) => {
			const { migrateEquipment, equipmentNames } = await import(
				"/src/loadout.ts"
			);

			const g = window.__seelite;
			g.onDeath = async () => {
				g.dead = false;
				g.clockHeld = false;
			};
			const rest = equipmentNames(g.commander.loadout ?? {}).filter(
				(n) => n !== pod,
			);
			g.commander = {
				...g.commander,
				loadout: migrateEquipment(
					g.commander.hull,
					fitted ? [...rest, pod] : rest,
				).loadout,
			};
			g.view = "cockpit";
			g.setHeadLook("forward");
		},
		{ pod: law.pod, fitted },
	);

// ---------------------------------------------------------------------------
// In flight, with no pod: refused, and said on the glass.
// ---------------------------------------------------------------------------
await fitPod(false);
const start = await read();
check("the probe starts in flight", start.phase === "flying", start.phase);
await page.keyboard.down("Backspace");
const noPodSaid = await glassSays(law.refused["no-pod"]);
if (process.env.EJECT_EVIDENCE)
	await page.screenshot({ path: `${process.env.EJECT_EVIDENCE}/refused.png` });
const noPod = await holdAndRead();
await page.keyboard.up("Backspace");
check(
	"without a pod a held Backspace is refused on the glass, and fires nothing",
	noPodSaid && noPod.ejects === start.ejects,
	`said ${noPodSaid}, ejects ${noPod.ejects} from ${start.ejects}`,
);

// ---------------------------------------------------------------------------
// With a pod: a tap does nothing, a hold fires once and no sooner.
// ---------------------------------------------------------------------------
await fitPod(true);
await page.keyboard.down("Backspace");
await page.waitForTimeout(Math.min(120, law.holdMs / 4));
await page.keyboard.up("Backspace");
await page.waitForTimeout(law.holdMs);
const tap = await read();
check(
	"a tap of Backspace fires no eject — the hold is the confirm",
	tap.ejects === start.ejects,
	`ejects ${tap.ejects} from ${start.ejects}`,
);

await page.keyboard.down("Backspace");
// The page's clock, read after the key is down: the eject records the same
// clock as it fires, so the interval is the page's own and no polling or
// transport delay can lengthen it — and a start read late can only shorten
// it, which errs toward red (sage round 1).
const downAtMs = await page.evaluate(() => performance.now());
const arming = await page
	.waitForFunction(
		() => window.__seelite.ejectRender?.text?.startsWith("HOLD TO EJECT"),
		null,
		{ timeout: 3000 },
	)
	.then(
		() => read(),
		() => null,
	);
// The row's look is the principal's (CLAUDE.md's third tier), so a run can
// leave a frame of it beside the prompt line for a person to read. Off by
// default: a screenshot inside the hold would slow the very window it times.
if (process.env.EJECT_EVIDENCE)
	await page.screenshot({ path: `${process.env.EJECT_EVIDENCE}/arming.png` });
const { fired, elapsedMs: firedAfterMs } = await waitForEject(
	tap.ejects,
	downAtMs,
);
// Held on past the eject: a second one would be a held key firing per frame.
const held = await holdAndRead();
await page.keyboard.up("Backspace");
check(
	"while held, the glass shows the hold filling, and nothing has fired yet",
	arming?.render?.refused === false && arming.ejects === tap.ejects,
	JSON.stringify(arming),
);
check(
	"held in flight, the eject event fires exactly once",
	fired && held.ejects === tap.ejects + 1,
	`fired ${fired}, ejects ${held.ejects} from ${tap.ejects}`,
);
// **Less one step**, and that is the hold's arithmetic rather than slack: the
// first step after the keydown adds that frame's whole `dt`, part of which
// passed before the key went down, so the sim's hold may complete up to one
// step of wall time early. The frame loop clamps a step at `MAX_DT`, which is
// therefore the bound — not a frame rate guessed for a loaded machine, which
// a 20 Hz frame would have exceeded (sage round 2).
check(
	"and no sooner than the hold the page itself declares, less one step",
	firedAfterMs >= law.holdMs - law.maxDtMs,
	`${Math.round(firedAfterMs)} ms against a ${law.holdMs} ms hold, ${law.maxDtMs} ms step`,
);

// ---------------------------------------------------------------------------
// Head turned to a side console: idle, because there is no glass to show the
// hold filling on, and a hold that cannot be seen is not a confirm (sage
// round 2). The pod is still fitted, so a fire here would be a second eject.
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__seelite.setHeadLook("right"));
await page.keyboard.down("Backspace");
const turned = await holdAndRead();
await page.keyboard.up("Backspace");
await page.evaluate(() => window.__seelite.setHeadLook("forward"));
// The eject count is the whole check. `ejectRender` is not in it: a turned
// head draws no glass at all, so the row reads null with the gate or without.
check(
	"with the head turned to a side console a held Backspace fires nothing",
	turned.phase === "flying" && turned.ejects === held.ejects,
	`${JSON.stringify(turned)} from ${held.ejects}`,
);

// ---------------------------------------------------------------------------
// The controls help names it, so the first-day lesson and the warning can.
// ---------------------------------------------------------------------------
const row = await page.evaluate(() => {
	const g = window.__seelite;
	g.setHeadLook("right");
	g.updateCockpit();
	const tab = document.querySelector('[data-live-right-tab="Controls"]');
	if (tab instanceof HTMLElement) tab.click();
	const text =
		document.querySelector('[data-live-controls-row="fly.eject"]')
			?.textContent ?? null;
	g.setHeadLook("forward");
	g.updateCockpit();
	return text;
});
check(
	"the Controls tab has an eject row naming the held key and the held pad button", // glossary-ignore: pad
	row !== null && row.includes("hold Backspace") && row.includes("hold Home"),
	`${row}`,
);

// ---------------------------------------------------------------------------
// On the rails of an arrival: refused on the glass, the one line it carries.
// ---------------------------------------------------------------------------
const station = await page.evaluate(async () => {
	const g = window.__seelite;
	const id =
		g.world.system.bodies.find(
			(b) => b.kind === "station" && b.stationType === "trade",
		)?.id ?? g.world.system.bodies.find((b) => b.kind === "station")?.id;
	if (!id) throw Error("no station");
	await window.__parkInBerth(id, g.berthIdsOfStation(id)[0], {
		stopAtArrivalFraction: 0.4,
	});
	g.view = "cockpit";
	g.setHeadLook("forward");
	return id;
});
const arriving = await read();
// Every refusal below is checked against this: none of them fires.
const beforeRefusals = arriving.ejects;
await page.keyboard.down("Backspace");
const arrivalSaid = await glassSays(law.refused.arriving);
const arrivalInk = await refusalInk();
await page.keyboard.up("Backspace");
check(
	"on the arrival's rails a press is refused on the glass",
	arriving.phase === "arriving" && arrivalSaid,
	`${station} · ${arriving.phase}, said ${arrivalSaid}`,
);

// ---------------------------------------------------------------------------
// Docked: refused on the station console, which is the docked glass.
// ---------------------------------------------------------------------------
const docked = await page.evaluate(() => {
	const g = window.__seelite;
	for (let i = 0; i < 60 * 60 && g.dockPhase !== "docked"; i++) {
		g.skipDockTraversal();
		g.step(1 / 60);
	}
	g.setHeadLook("forward");
	g.updateCockpit();
	return {
		phase: g.dockPhase,
		console:
			document.querySelector("[data-live-station-console]") instanceof
			HTMLElement,
	};
});
check(
	"the ship is docked with the station console up",
	docked.phase === "docked" && docked.console,
	JSON.stringify(docked),
);
await page.keyboard.down("Backspace");
const dockedSaid = await page
	.waitForFunction(
		(want) =>
			document.querySelector("[data-live-station-message]")?.textContent ===
			want,
		law.dockedSentence,
		{ timeout: 3000 },
	)
	.then(
		() => true,
		() => false,
	);
const dockedHeld = await holdAndRead();
await page.keyboard.up("Backspace");
check(
	"docked, a held Backspace is refused on the station console's message line",
	dockedSaid,
	await page.evaluate(
		() =>
			document.querySelector("[data-live-station-message]")?.textContent ??
			null,
	),
);
// Not `ejectRender`: a docked cockpit facing the console renders no scene at
// all (`sceneRenderEligible`), so the record holds whatever the last drawn
// frame left and says nothing about this one.
check(
	"and fires nothing, however long it is held",
	dockedHeld.ejects === beforeRefusals,
	`${JSON.stringify(dockedHeld)} from ${beforeRefusals}`,
);
// **What the glass left is under the console, not over it.** The last arrival
// frame carried the arrival's refusal, pressed seconds before the dock. The
// full-screen console covers the whole overlay. The Courier's docked console
// sits above its deck and covers only part of the frame, so the Courier draws
// one last frame without the glass readouts on docking instead (node #1583).
const covered = await page.evaluate(async () => {
	await new Promise((done) => requestAnimationFrame(() => done()));
	const g = window.__seelite;
	const overlay = document.getElementById("overlay")?.getBoundingClientRect();
	const panel = document
		.querySelector("[data-live-station-console]")
		?.getBoundingClientRect();
	if (!overlay || !panel) return { overlay: !!overlay, panel: !!panel };
	const spans =
		panel.left <= overlay.left &&
		panel.top <= overlay.top &&
		panel.right >= overlay.right &&
		panel.bottom >= overlay.bottom;
	// Below the middle, where the glass's notice rows are, and at the centre.
	const points = [0.5, 0.6].map((f) =>
		document
			.elementFromPoint(overlay.width / 2, overlay.height * f)
			?.closest("[data-live-station-console]"),
	);
	return {
		courier: g.courierDeckActive,
		spans,
		onTop: points.every((p) => p != null),
		readouts: {
			eject: g.leg.ejectRender,
			hull: g.leg.hullAlarmRender,
			warning: g.leg.ejectWarningRender,
		},
		alerts: [...document.querySelectorAll("#mfd-alerts > *")].map(
			(alert) => alert.textContent,
		),
	};
});
if (covered.courier) {
	const dockedInk = await refusalInk(arrivalInk.box);
	check(
		"and the Courier's last docked frame drops the glass readouts, so the arrival's refusal is gone from around its console",
		covered.onTop === true &&
			Object.values(covered.readouts).every((r) => r === null) &&
			!covered.alerts.some((text) => text.includes(law.refused.arriving)) &&
			arrivalInk.count > 0 &&
			dockedInk.count === 0,
		JSON.stringify({ ...covered, arrivalInk, dockedInk }),
	);
} else
	check(
		"and the overlay's last flight frame is under the docked console, which spans it",
		covered.spans === true && covered.onTop === true,
		JSON.stringify(covered),
	);

// ---------------------------------------------------------------------------
// On the rails of a launch: refused on the glass.
// ---------------------------------------------------------------------------
const launching = await page.evaluate(() => {
	const g = window.__seelite;
	g.launch();
	g.step(1 / 60);
	g.setHeadLook("forward");
	return g.dockPhase;
});
// Within the docked refusal's time on the glass, before any press here: the
// refusal belongs to the phase it was said in, so the rails carry nothing.
const railsBefore = await page.evaluate(
	() =>
		new Promise((done) =>
			requestAnimationFrame(() =>
				requestAnimationFrame(() => done(window.__seelite.ejectRender)),
			),
		),
);
check(
	"the docked refusal does not follow the ship onto the launch's rails",
	launching === "launching" && railsBefore === null,
	JSON.stringify(railsBefore),
);
await page.keyboard.down("Backspace");
const launchSaid = await glassSays(law.refused.launching);
check(
	"on the launch's rails a press is refused on the glass",
	launching === "launching" && launchSaid,
	`${launching}, said ${launchSaid}`,
);
// **Still held**, through a head turn, while the launch completes, and then
// forward again: the turn idles the control but must not un-spend the refused
// hold, or turning forward would arm it fresh in flight and eject a pilot who
// was told no. Only letting go clears it.
await page.evaluate(() => window.__seelite.setHeadLook("right"));
const clear = await page
	.waitForFunction(() => window.__seelite.dockPhase === "flying", null, {
		timeout: 60_000,
	})
	.then(
		() => true,
		() => false,
	);
await page.evaluate(() => window.__seelite.setHeadLook("forward"));
const turnedThrough = await holdAndRead();
check(
	"a refused hold kept down through a head turn and the launch's end fires nothing on turning forward",
	clear &&
		turnedThrough.phase === "flying" &&
		turnedThrough.ejects === beforeRefusals,
	`cleared ${clear}, ${JSON.stringify(turnedThrough)} from ${beforeRefusals}`,
);
const after = await read();
check(
	"and across all three refusals the count has not moved",
	after.ejects === beforeRefusals,
	`ejects ${after.ejects} from ${beforeRefusals}`,
);
// The same spent hold, **let go at a side console** and pressed again there
// (sage round 3): a release is a release wherever the head is, so the fresh
// hold arms on turning forward. Keeping `spent` through a turned-head release
// left it dead until a second release made facing forward.
await page.evaluate(() => window.__seelite.setHeadLook("right"));
await page.waitForTimeout(100);
await page.keyboard.up("Backspace");
await page.waitForTimeout(100);
await page.keyboard.down("Backspace");
await page.waitForTimeout(100);
await page.evaluate(() => window.__seelite.setHeadLook("forward"));
const repressed = await holdAndRead();
await page.keyboard.up("Backspace");
check(
	"a hold let go and pressed again at a side console fires on turning forward",
	repressed.phase === "flying" && repressed.ejects === after.ejects + 1,
	`${JSON.stringify(repressed)} from ${after.ejects}`,
);

// A spent hold **kept down through the Settings screen** (sage round 4): the
// screen empties the game's held keys as it opens, and that is not a release.
// The OS repeat puts the key back once the screen has closed — Playwright's
// second `down` on a held key is that repeat — and the hold must still be
// spent. The first hold completes an eject in flight, which is the simplest
// spent hold there is. The wait first: the last row let go of the key, and
// a release no frame saw is not one.
await page.waitForTimeout(100);
await page.keyboard.down("Backspace");
const spentByEject = await holdAndRead();
// The screen mounts from a deferred import; long since landed by now, but a
// screen that never arrived is reported as that, not as a key that did nothing.
const settingsMounted = await waitForSettingsPanel(page);
await page.keyboard.press("z");
const settingsOpened = await page
	.waitForSelector("[data-settings-panel]", { timeout: 5000 })
	.then(
		() => true,
		() => false,
	);
const keysWhileOpen = await page.evaluate(() => window.__seelite.heldKeyCount);
await page.keyboard.press("Escape");
const settingsClosed = !(await page.$("[data-settings-panel]"));
await page.keyboard.down("Backspace");
// The repeat must have landed, or the row below passes on a key the game
// never saw again and says nothing about a release.
const repeatLanded = await page.evaluate(() => window.__seelite.heldKeyCount);
const throughSettings = await holdAndRead();
await page.keyboard.up("Backspace");
check(
	"a spent hold kept down through the Settings screen fires nothing when the key repeats after it",
	spentByEject.ejects === repressed.ejects + 1 &&
		settingsMounted &&
		settingsOpened &&
		keysWhileOpen === 0 &&
		settingsClosed &&
		repeatLanded > 0 &&
		throughSettings.phase === "flying" &&
		throughSettings.ejects === spentByEject.ejects,
	`spent ${JSON.stringify(spentByEject)}, mounted ${settingsMounted}, opened ${settingsOpened}, keys while open ${keysWhileOpen}, closed ${settingsClosed}, repeat landed ${repeatLanded}, after ${JSON.stringify(throughSettings)}`,
);

/** Wait until the glass shows a hold filling, the key down. */
const armingShown = () =>
	page
		.waitForFunction(
			() => window.__seelite.ejectRender?.text?.startsWith("HOLD TO EJECT"),
			null,
			{ timeout: 3000 },
		)
		.then(
			() => true,
			() => false,
		);

// A hold part-filled **when the window loses focus** (sage round 5). The
// window never sees a release made elsewhere, and Playwright's key stays down
// with no repeat — which is that release's shape as the game sees it: no
// further keydown, no keyup. The game must stop counting the key, or the
// fill goes on and the pod goes with nothing down.
await page.waitForTimeout(100);
await page.keyboard.down("Backspace");
const blurArming = await armingShown();
await page.waitForTimeout(law.holdMs * 0.3);
await page.evaluate(() => window.dispatchEvent(new Event("blur")));
const blurred = await holdAndRead();
await page.keyboard.up("Backspace");
// Focus back, or every row below runs in a window the game holds idle.
await page.evaluate(() => window.dispatchEvent(new Event("focus")));
check(
	"a hold part-filled when the window loses focus fires nothing after it",
	blurArming &&
		blurred.phase === "flying" &&
		blurred.ejects === throughSettings.ejects,
	`arming ${blurArming}, ${JSON.stringify(blurred)} from ${throughSettings.ejects}`,
);

// A hold part-filled **when the clock is held** (sage round 5): the frame loop
// skips the step, which is where the control is stepped. The clock is held
// here directly, which is what the Postcard screen does as it opens; the
// screen also empties the held keys, and this leaves Backspace held so the
// row isolates the stopped step. On the clock's release the hold must start
// over and take a whole hold, not finish what it had.
await page.waitForTimeout(100);
await page.keyboard.down("Backspace");
const clockArming = await armingShown();
await page.waitForTimeout(law.holdMs * 0.6);
await page.evaluate(() => {
	window.__seelite.clockHeld = true;
});
await page.waitForTimeout(200);
const whileHeld = await read();
const resumedAtMs = await page.evaluate(() => {
	window.__seelite.clockHeld = false;
	return performance.now();
});
const { fired: firedAfterResume, elapsedMs: resumeFiredAfterMs } =
	await waitForEject(blurred.ejects, resumedAtMs);
await page.keyboard.up("Backspace");
check(
	"a hold part-filled when the clock is held takes a whole hold after the clock runs again",
	clockArming &&
		whileHeld.ejects === blurred.ejects &&
		firedAfterResume &&
		resumeFiredAfterMs >= law.holdMs - law.maxDtMs,
	`arming ${clockArming}, ejects while held ${whileHeld.ejects}, fired ${firedAfterResume} ${Math.round(resumeFiredAfterMs)} ms after the release against a ${law.holdMs} ms hold`,
);

// A spent hold **let go while the Postcard screen is up** (sage round 6). The
// screen stops every keyup in the capture phase, so the game's own handler
// never hears it; the release is heard in the capture phase too, or the key
// stays physically down for good and the first real hold after the screen
// closes is dead. A spent hold is the subject: an eject in flight makes one.
await page.waitForTimeout(100);
const beforePostcard = await read();
await page.keyboard.down("Backspace");
const spentBeforePostcard = await holdAndRead();
await page.keyboard.press("6");
const postcardOpened = await page
	.waitForFunction(() => window.__seelite.postcardPanel.isOpen(), null, {
		timeout: 5000,
	})
	.then(
		() => true,
		() => false,
	);
await page.keyboard.up("Backspace");
await page.waitForTimeout(100);
await page.keyboard.press("Escape");
const postcardClosed = await page
	.waitForFunction(() => !window.__seelite.postcardPanel.isOpen(), null, {
		timeout: 5000,
	})
	.then(
		() => true,
		() => false,
	);
await page.waitForTimeout(100);
await page.keyboard.down("Backspace");
const freshAtMs = await page.evaluate(() => performance.now());
const fresh = await waitForEject(spentBeforePostcard.ejects, freshAtMs);
await page.keyboard.up("Backspace");
check(
	"a spent hold let go under the Postcard screen arms afresh on the next hold after it closes",
	spentBeforePostcard.ejects === beforePostcard.ejects + 1 &&
		postcardOpened &&
		postcardClosed &&
		fresh.fired &&
		fresh.elapsedMs >= law.holdMs - law.maxDtMs,
	`spent ${JSON.stringify(spentBeforePostcard)}, opened ${postcardOpened}, closed ${postcardClosed}, fired ${fresh.fired} ${Math.round(fresh.elapsedMs)} ms after the press against a ${law.holdMs} ms hold`,
);

// The release edge itself cancels, even if a new press arrives before the
// frame loop can observe it (sage round 7). Real DOM input handlers and bounded
// Game control steps run in one browser task to guarantee that ordering. This
// checks the input edge, not wall-clock timing; the rows above hold that timing.
const interFrame = await page.evaluate((law) => {
	const g = window.__seelite;
	const holdS = law.holdMs / 1000;
	const maxStepS = law.maxDtMs / 1000;
	const key = (type) =>
		window.dispatchEvent(
			new KeyboardEvent(type, {
				key: "Backspace",
				code: "Backspace",
				bubbles: true,
				cancelable: true,
			}),
		);
	const stepFor = (seconds) => {
		let left = seconds;
		while (left > 1e-9) {
			const dt = Math.min(left, maxStepS);
			g.stepEject(dt);
			left -= dt;
		}
	};
	const before = g.ejectCount;
	key("keydown");
	stepFor(holdS * 0.95);
	key("keyup");
	key("keydown");
	stepFor(holdS * 0.1);
	const afterShort = g.ejectCount;
	const shortHeldS = g.ejectHold.heldS;
	stepFor(holdS + maxStepS);
	const afterFull = g.ejectCount;
	key("keyup");
	key("keydown");
	stepFor(holdS + maxStepS);
	const afterFresh = g.ejectCount;
	key("keyup");
	return {
		before,
		afterShort,
		shortHeldS,
		afterFull,
		afterFresh,
		phase: g.dock.phase,
	};
}, law);
check(
	"release and repress between frames starts confirmation from zero",
	interFrame.phase === "flying" &&
		interFrame.afterShort === interFrame.before &&
		Math.abs(interFrame.shortHeldS - (law.holdMs / 1000) * 0.1) < 1e-6,
	JSON.stringify(interFrame),
);
check(
	"a spent hold released and repressed between frames can fire a fresh full hold",
	interFrame.afterFull === interFrame.before + 1 &&
		interFrame.afterFresh === interFrame.before + 2,
	JSON.stringify(interFrame),
);

// The pad's `home` held **through a lost window focus** (sage round 9). The // glossary-ignore: pad
// browser goes on reporting a held button to a window without focus, so
// nothing a blur clears reaches it: the window's focus is what idles the
// control. Part-filled at the blur, it fires nothing while the window is
// elsewhere; still down when focus returns, it starts over and takes a whole
// hold. Then, spent and still down, a second blur and focus fire nothing.
const padStart = await read();
await page.evaluate((i) => window.__pad.hold(i), STANDARD_INDEX.home);
const padArming = await armingShown();
await page.waitForTimeout(law.holdMs * 0.3);
await page.evaluate(() => window.dispatchEvent(new Event("blur")));
const padBlurred = await holdAndRead();
const refocusedAtMs = await page.evaluate(() => {
	window.dispatchEvent(new Event("focus"));
	return performance.now();
});
const padFresh = await waitForEject(padBlurred.ejects, refocusedAtMs);
await page.evaluate(() => window.dispatchEvent(new Event("blur")));
await page.waitForTimeout(100);
await page.evaluate(() => window.dispatchEvent(new Event("focus")));
const padSpent = await holdAndRead();
await page.evaluate(() => window.__pad.rest());
check(
	"a held Home part-filled when the window loses focus fires nothing while it is gone",
	padArming &&
		padBlurred.phase === "flying" &&
		padBlurred.ejects === padStart.ejects,
	`arming ${padArming}, ${JSON.stringify(padBlurred)} from ${padStart.ejects}`,
);
check(
	"and still held when focus returns, it takes a whole hold from the return",
	padFresh.fired && padFresh.elapsedMs >= law.holdMs - law.maxDtMs,
	`fired ${padFresh.fired} ${Math.round(padFresh.elapsedMs)} ms after focus against a ${law.holdMs} ms hold`,
);
check(
	"and once spent, kept down through a second lost focus, it fires nothing more",
	padSpent.phase === "flying" && padSpent.ejects === padBlurred.ejects + 1,
	JSON.stringify(padSpent),
);

await fitPod(true);
await page.evaluate(() => {
	window.__seelite.onDeath = window.__ejectDeath;
});
const inspectReload = await inspectDeathReload(page, check, "held-eject");
await page.waitForFunction(() => !window.__seelite.ejectHold.spent);
await page.evaluate(async () => {
	const { isShipLight } = await import("/src/ship-mesh.ts");
	const g = window.__seelite;
	window.__ejectSequenceSamples = [];
	window.__ejectExplosionCues = 0;
	const play = g.play.bind(g);
	g.play = (cue) => {
		if (cue.kind === "explosion") window.__ejectExplosionCues++;
		return play(cue);
	};
	const sample = () => {
		const run = g.deathSequence;
		if (run) {
			const lights = [];
			g.shipMesh.traverse((o) => {
				if (isShipLight(o)) lights.push(o.visible);
			});
			window.__ejectSequenceSamples.push({
				beat: run.beat,
				elapsed: run.elapsedS,
				outside: run.outsideS,
				fade: run.fade,
				hull: g.shipMesh.visible,
				exploding: run.exploding,
				exploded: g.death.exploded,
				lights,
				camera: run.camera?.pos,
				clip: g.shipMesh.position.clone().project(g.nearCamera),
				panels: [...g.cockpit.text.faces.values()].every(
					(f) => !f.mount.visible,
				),
			});
		}
		if (run?.beat !== "dark") requestAnimationFrame(sample);
	};
	requestAnimationFrame(sample);
	g.condition.hull = g.condition.hullMax;
	g.fuelLy = 0;
});
const finalReload = page.waitForEvent("load", { timeout: 20000 });
await page.keyboard.down("Backspace");
await page.waitForFunction(
	() => window.__seelite.deathSequence?.outsideS > 0.8,
);
await page.screenshot({ path: "/tmp/node-1414-eject-receding.png" });
await page.waitForFunction(
	() => window.__seelite.deathSequence?.beat === "dark",
);
const sequence = await page.evaluate(() => ({
	samples: window.__ejectSequenceSamples,
	cues: window.__ejectExplosionCues,
}));
const power = sequence.samples.filter((s) => s.beat === "power-loss");
const outside = sequence.samples.filter(
	(s) => s.beat === "outside" && s.outside > 0.1,
);
const fading = sequence.samples.filter((s) => s.beat === "fade");
check(
	"eject samples unlit panels, whole receding hull, fade and dark",
	power.length > 0 &&
		power.every((s) => s.panels) &&
		outside.length > 2 &&
		outside.every(
			(s) => s.hull && s.lights.length > 0 && s.lights.every((v) => !v),
		) &&
		fading.some((s) => s.fade > 0) &&
		sequence.samples.some((s) => s.beat === "dark"),
	JSON.stringify({
		power: power.length,
		outside: outside.length,
		fading: fading.length,
	}),
);
check(
	"the outside hull stays in the camera frame",
	outside.every(
		(s) =>
			Math.abs(s.clip.x) < 0.05 &&
			Math.abs(s.clip.y) < 0.05 &&
			s.clip.z > -1 &&
			s.clip.z < 1,
	),
	JSON.stringify(outside.at(-1)?.clip),
);
const firstEye = outside[0]?.camera;
const lastEye = outside.at(-1)?.camera;
check(
	"the pod camera travels away from the hull",
	firstEye &&
		lastEye &&
		Math.hypot(
			lastEye.x - firstEye.x,
			lastEye.y - firstEye.y,
			lastEye.z - firstEye.z,
		) > 0,
	JSON.stringify({ firstEye, lastEye }),
);
check(
	"no frame starts an explosion and no explosion cue plays",
	sequence.cues === 0 &&
		sequence.samples.every((s) => !s.exploding && s.exploded === false),
	JSON.stringify({ cues: sequence.cues }),
);
await inspectReload(["You ejected.", "Your beacon is transmitting."]);
await finalReload;
await page.keyboard.up("Backspace");
await bootedGame(page);
await inspectDockHandoff(page, check, "held-eject");

await page.close();
const rescueContext = await browser.newContext({
	viewport: { width: 1280, height: 760 },
});
const rescuePage = await rescueContext.newPage();
watch(rescuePage, "eject-rescue");
await rescuePage.goto(gameUrl(origin, { seed: 42 }));
await bootedGame(rescuePage);
await rescuePage.evaluate(async () => {
	const g = window.__seelite;
	const { migrateEquipment } = await import("/src/loadout.ts");
	const { setCommanderFixture } = await import(
		"/scripts/lib/commander-fixture.ts"
	);
	if (!g.startDockedAtHome()) throw new Error("rescue fixture could not dock");
	await g.saveStore.settled();
	const loadout = migrateEquipment(g.commander.hull, ["Escape Pod"]).loadout;
	for (const module of Object.values(loadout)) {
		if (module.module === "escape-pod") module.grade = "A";
	}
	setCommanderFixture(g, { credits: 100, cargo: { Food: 4 }, loadout });
});
await rescuePage.waitForFunction(
	() => {
		const g = window.__seelite;
		return g.dockPhase !== "docked" || g.launch();
	},
	null,
	{ timeout: 20000, polling: 250 },
);
await rescuePage.waitForFunction(
	() => window.__seelite.dockPhase === "flying",
	null,
	{ timeout: 30000 },
);
await rescuePage.evaluate(async () => {
	const g = window.__seelite;
	await g.saveStore.settled();
	g.setHeadLook("forward");
	g.view = "cockpit";
});
const rescueReload = rescuePage.waitForEvent("load", { timeout: 20000 });
await rescuePage.evaluate(() => {
	const g = window.__seelite;
	const revert = g.saveStore.revertToLastDocked.bind(g.saveStore);
	g.saveStore.revertToLastDocked = (...args) =>
		new Promise((resolve) => {
			window.__releaseEjectWrite = () => resolve(revert(...args));
		});
});
await rescuePage.keyboard.down("Backspace");
await rescuePage.waitForFunction(
	() => window.__seelite.deathSequence?.elapsedS > 1,
);
check(
	"a slow eject write holds the dark panels",
	await rescuePage.evaluate(
		() => window.__seelite.deathSequence.beat === "power-loss",
	),
);
await rescuePage.keyboard.press("x");
check(
	"a fresh press skips while an eject write is pending",
	await rescuePage.evaluate(
		() =>
			window.__seelite.deathSequence.beat === "dark" &&
			!window.__seelite.deathWriteSettled,
	),
);
await rescuePage.evaluate(() => window.__releaseEjectWrite());
await rescueReload;
await rescuePage.keyboard.up("Backspace");
await bootedGame(rescuePage);
const report = await rescuePage.evaluate(() => {
	const g = window.__seelite;
	g.setHeadLook("forward");
	g.updateCockpit();
	const message = document.querySelector("[data-live-station-message]");
	const text = message?.textContent;
	const box = message?.getBoundingClientRect();
	g.leftTab = "Communications";
	g.commsPage.press("view", "Events");
	g.updateCockpit();
	return {
		phase: g.dockPhase,
		text,
		fits:
			box &&
			box.width > 0 &&
			box.height > 0 &&
			box.top >= 0 &&
			box.bottom <= innerHeight &&
			box.left >= 0 &&
			box.right <= innerWidth,
		logged: Boolean(
			text &&
				document
					.querySelector("[data-live-raider-log]")
					?.textContent.includes(text),
		),
		credits: g.commander.credits,
		food: g.commander.cargo.Food,
	};
});
check(
	"a real eject reload shows the insured rescue, pod cargo and losses on the console and log",
	report.phase === "docked" &&
		report.text?.startsWith("You ejected in your escape pod.") &&
		report.text.includes("tug answered your beacon.") &&
		report.text.includes("insurer replaced your courier with its fittings") &&
		report.text.includes("The pod brought back 2 t Food.") &&
		report.text.includes("Lost: the rest of the hold and the pod.") &&
		!report.text.includes("earned since launch") &&
		report.logged &&
		report.fits &&
		report.credits === 100 &&
		report.food === 2,
	JSON.stringify(report),
);
await rescuePage.screenshot({ path: "/tmp/node-1411-eject-rescue.png" });
await rescueContext.close();
async function ejectInFreshContext(mode) {
	const context = await browser.newContext();
	const p = await context.newPage();
	watch(p, mode);
	await p.goto(
		gameUrl(origin, {
			seed: 42,
			permadeath: mode === "permadeath",
			"no-save": mode === "enclosed",
		}),
	);
	await bootedGame(p);
	await p.evaluate(async (mode) => {
		const g = window.__seelite;
		const { migrateEquipment } = await import("/src/loadout.ts");
		const { setCommanderFixture } = await import(
			"/scripts/lib/commander-fixture.ts"
		);
		setCommanderFixture(g, {
			loadout: migrateEquipment(g.commander.hull, ["Escape Pod"]).loadout,
		});
		if (mode === "failed")
			g.saveStore.revertToLastDocked = async () => {
				throw Error("Intentional eject restore failure");
			};
		if (mode === "enclosed") {
			const star = g.world.system.bodies.find((b) => b.kind === "star");
			g.world.ship.pos = { ...star.pos };
		}
		g.eject();
	}, mode);
	await p.waitForFunction(
		(powerLossS) => window.__seelite.deathSequence?.elapsedS >= powerLossS,
		law.timing.powerLossS,
	);
	return { context, p };
}

{
	const { context, p } = await ejectInFreshContext("quit");
	await p.waitForFunction(
		() => window.__seelite.deathSequence?.beat === "outside",
	);
	await p.close();
	const resumed = await context.newPage();
	watch(resumed, "quit-resumed");
	await resumed.goto(gameUrl(origin, { seed: 42 }));
	await bootedGame(resumed);
	check(
		"closing the tab outside keeps the committed eject and wakes at the dock",
		await resumed.evaluate(
			() =>
				window.__seelite.dockPhase === "docked" &&
				window.__seelite.wakeShown?.cause === "eject",
		),
	);
	await context.close();
}

for (const mode of ["failed", "permadeath", "enclosed"]) {
	const { context, p } = await ejectInFreshContext(mode);
	const camera = await p.evaluate(() => window.__seelite.deathSequence.camera);
	if (mode === "enclosed")
		check(
			"an enclosed pod fades the panels without an outside shot",
			camera === null,
		);
	await p.keyboard.press("x");
	await p.waitForSelector("[data-death-frame]");
	const text = await p.locator("[data-death-frame]").textContent();
	check(
		mode + ": eject reaches its dark frame without an explosion",
		text.includes("You ejected.") &&
			(await p.evaluate(() => window.__seelite.death.exploded === false)),
	);
	if (mode === "failed")
		check(
			"a failed eject write names the fault",
			text.includes("Intentional eject restore failure"),
		);
	if (mode === "permadeath") {
		check(
			"a permadeath eject gets no beacon answer",
			text.includes("No one answers your beacon."),
		);
		await p.keyboard.press("x");
		await p.waitForFunction(() => window.__seelite.commanderOverlay.isOpen());
		check("permadeath eject opens Commander after the dark frame", true);
	}
	await context.close();
}
await browser.close();
exit();
