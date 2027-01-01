/** Node 411. The live request board, flown end to end in a normal Game.
 *
 * It was node 343's fixture probe: two authored offers behind
 * `?requests-prototype`, with buttons that simulated each stage. There is no
 * flag and no simulated stage now — the board is bound from world state
 * (`jobs.ts`), the objective is satisfied by flying the cargo to the delivery
 * station, and the reward and the market mark land on Report.
 *
 * Dock setup uses the project's shared canonical berth fixture. Mouse, real
 * KeyboardEvents and a fake W3C device exercise the public cockpit
 * click/focus dispatch; HEADED=1 captures the same flow.
 */
// A default-layout probe (#381 D11): it presses keys by name, as the shipped
// layout binds them, and a moved default turns it red for that reason.
import { mkdirSync, writeFileSync } from "node:fs";
import {
	guardedOrigin,
	launchChromium,
	bootedGame,
	installViewPlacement,
	tally,
} from "./probe-guard.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import { installFakePad, STANDARD_INDEX as B } from "./lib/fake-pad.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { crossIncident } from "./lib/incident-crossing.mjs";
import { marketInService } from "./lib/market-in-service.mjs";

const origin = process.env.PROBE_ORIGIN ?? "http://127.0.0.1:5343";
const out = process.env.REQUESTS_EVIDENCE ?? "/tmp/seelite-411-evidence";
const headed = process.env.HEADED === "1";
mkdirSync(out, { recursive: true });
await guardedOrigin(origin);
const browser = await launchChromium({ headless: !headed });
// Only for the shader listener: this probe keeps its own throwing `check` and
// `pageerror` handler, and takes the one thing `tally()` adds that they do not
// — a shader that fails to link is a `console.error`, not a page error.
const t = tally();
const checks = [];
const check = (name, ok, detail = "", { assert = false } = {}) => {
	checks.push({ name, ok: !!ok, detail });
	const failMark = assert ? " FAIL" : "FAIL";
	console.log(
		`${ok ? "PASS" : failMark} ${name}${detail ? ` · ${detail}` : ""}`,
	);
	if (!ok && !assert) throw new Error(name);
};
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(page, "requests");
	page.on("pageerror", (e) => {
		throw e;
	});
	await page.addInitScript(installFakePad);
	await installViewPlacement(page);
	await installViewFraming(page);
	// **No query flag**, because there is none left: #411 retired
	// `?requests-prototype` with the fixtures it gated. Note what this run is
	// and is not — a vite dev server, where `import.meta.env.DEV` is true. It
	// shows that the board needs no flag; the claim that a *production build*
	// reaches it rests on the flag being gone from the source, which is a grep
	// rather than a frame. #437's production arm is deleted with the flag it
	// checked for.
	await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
	await bootedGame(page);
	console.log("BOOTED");

	const dockAt = (target, stationId) =>
		target.evaluate(async (wanted) => {
			const g = window.__seelite;
			const id =
				wanted ??
				g.world.system.bodies.find(
					(b) => b.kind === "station" && b.stationType === "trade",
				)?.id ??
				g.world.system.bodies.find((b) => b.kind === "station")?.id;
			if (!id) throw Error("no station");
			await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
			g.setHeadLook("forward");
			g.updateCockpit();
			return id;
		}, stationId);
	// Launch, clear the berth and face forward: node #690's two flight checks
	// enter flight the same way, so they share it.
	const launchToForwardFlight = (target) =>
		target.evaluate(async () => {
			const g = window.__seelite;
			g.launch();
			g.skipDockTraversal();
			for (let i = 0; i < 120; i++) g.step(1 / 60);
			g.setHeadLook("forward");
			g.updateCockpit();
		});

	// **The surface is two screens** (node #1392). The station console's Board
	// posts offers; the left console's Journal holds what the pilot took on and
	// is reached by looking left, docked or in flight.
	const LEFT = '[data-live-panel="left"]';
	const STATION = "[data-live-station-console]";
	const look = (target, where) =>
		target.evaluate((w) => {
			window.__seelite.setHeadLook(w);
			window.__seelite.updateCockpit();
		}, where);
	const openJournal = async (target = page) => {
		await look(target, "left");
		await target.locator('[data-live-left-tab="Journal"]').click();
		return LEFT;
	};
	const journalRow = (rowId, target = page) =>
		target.locator(
			`${LEFT} [data-live-request-action="details"][data-live-request-id="${rowId}"]`,
		);
	const journalClick = (action, target = page) =>
		target.locator(`${LEFT} [data-live-request-action="${action}"]`).click();

	await marketInService(page);
	const station = await dockAt(page);
	check(
		"a normal docked Game has a Board beside Market and Equipment",
		await page.locator('[data-live-station-tab="Board"]').isVisible(),
	);
	await page.screenshot({ path: `${out}/00-before-market.png` });
	await page.keyboard.down("ArrowUp");
	await page.locator('[data-live-station-tab="Board"]').click();
	await page.keyboard.up("ArrowUp");
	check(
		"Board key release clears a flight key held before opening",
		await page.evaluate(() => !window.__seelite.keys.down.has("arrowup")),
	);

	const rows = page.locator(
		'[data-live-station-console] [data-live-request-action="details"]',
	);
	check(
		"D8's courier floor means the board is not empty",
		(await rows.count()) >= 1,
		`${await rows.count()} offer(s)`,
	);
	const id = await rows.first().getAttribute("data-live-request-id");
	// **By id, not by position** (node #690): keeping the offer moves it from
	// the posted section to the kept one, so the first row stops being it.
	const offerRow = page.locator(
		`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${id}"]`,
	);
	const offer = await page.evaluate(
		(i) => window.__seelite.requestsView().offers.find((o) => o.id === i),
		id,
	);
	check(
		"the offer carries live operands, not authored placeholders",
		typeof offer.operand.goodName === "string" &&
			offer.operand.goodName.length > 0 &&
			offer.operand.tonnes > 0 &&
			offer.rewardCr > 0 &&
			offer.reportAt.carrierKey !== offer.requester.carrierKey,
		`${offer.operand.tonnes} t ${offer.operand.goodName} → ${offer.reportName} (${offer.distanceLy.toFixed(1)} LY)`,
	);

	const count = () =>
		page.evaluate(
			() =>
				Object.keys(window.__seelite.commanderRecord().requests.byId).length,
		);
	await rows.first().click();
	check("mouse opens details without accepting", (await count()) === 0);
	check(
		"each term and the Accept control are reachable and visible before acceptance",
		await page
			.locator("[data-live-station-console] [data-live-request-details]")
			.evaluate(async (el) => {
				const visible = (field) => {
					const r = field.getBoundingClientRect();
					const style = getComputedStyle(field);
					if (
						!r.width ||
						!r.height ||
						style.display === "none" ||
						style.visibility !== "visible" ||
						r.left < 0 ||
						r.top < 0 ||
						r.right > innerWidth ||
						r.bottom > innerHeight
					)
						return false;
					for (
						let parent = field.parentElement;
						parent;
						parent = parent.parentElement
					) {
						const p = parent.getBoundingClientRect(),
							s = getComputedStyle(parent);
						if (
							s.overflowX !== "visible" &&
							(r.left < p.left || r.right > p.right)
						)
							return false;
						if (
							s.overflowY !== "visible" &&
							(r.top < p.top || r.bottom > p.bottom)
						)
							return false;
					}
					return true;
				};
				const userScrolls = (node, value) =>
					value === "auto" ||
					value === "scroll" ||
					(node === document.documentElement && value === "visible");
				const shown = (field) => {
					const chain = [];
					for (let p = field.parentElement; p; p = p.parentElement)
						chain.push([p, p.scrollTop, p.scrollLeft]);
					field.scrollIntoView({ block: "center", inline: "nearest" });
					return (
						chain.every(([p, top, left]) => {
							const s = getComputedStyle(p);
							return (
								(p.scrollTop === top || userScrolls(p, s.overflowY)) &&
								(p.scrollLeft === left || userScrolls(p, s.overflowX))
							);
						}) && visible(field)
					);
				};
				const accept = el.querySelector('[data-live-request-action="accept"]');
				return (
					[
						"requester",
						"report at",
						"purpose",
						"action",
						"intelligence",
						"danger",
						"cargo",
						"equipment",
						"payment",
						"consequence",
						"terms",
					].every((name) =>
						[...el.querySelectorAll("dt")].some(
							(dt) =>
								dt.textContent.toLowerCase() === name &&
								shown(dt) &&
								dt.nextElementSibling?.tagName === "DD" &&
								dt.nextElementSibling.textContent.trim().length > 0 &&
								shown(dt.nextElementSibling),
						),
					) &&
					!!accept &&
					shown(accept)
				);
			}),
	);
	check(
		"the cargo line says whose goods these are",
		(
			await page
				.locator("[data-live-station-console] [data-live-request-details]")
				.innerText()
		)
			// The owner in a plain sentence (#508 wording): the glass no longer
			// says "entrusted", it says who the goods belong to.
			.includes(
				offer.operand.entrusted
					? "The requester owns it"
					: "You buy it yourself",
			),
	);
	const ageBefore = await page
		.locator("[data-live-station-console] [data-live-request-age]")
		.innerText();
	await page.evaluate(async () => {
		window.__seelite.step(2);
		window.__seelite.updateCockpit();
	});
	check(
		"the offer's age advances on the game clock without another action",
		(await page
			.locator("[data-live-station-console] [data-live-request-age]")
			.innerText()) !== ageBefore,
	);
	await page.screenshot({ path: `${out}/01-details.png` });

	await offerRow.focus();
	const shortage = await page.evaluate(async () => {
		const g = window.__seelite;
		const { recordTrade } = await import("/src/deficits.ts");
		const board = () => document.querySelector("[data-live-board]");
		const held = () => ({
			native: document.activeElement?.dataset.liveRequestId,
			ring: g.liveCockpit.focusedElement()?.dataset.liveRequestId,
		});
		const revisions = () => [g.stationConsoleRevision, g.requestRevision];
		const was = g.commerceWorld;
		const { stationKey, gameTimeMin } = g.dockedStationContext();
		const { galaxy } = g.world.system.record;
		const good = g
			.stationConsoleState()
			.market.find(
				({ listed, commodity }) =>
					listed && commodity.unit === "t" && !commodity.illegal,
			).commodity.name;
		const squeeze = document.createElement("style");
		squeeze.textContent = ".lc-requests { max-height: 120px; }";
		document.head.append(squeeze);
		board().scrollTop = 40;
		const before = {
			page: board(),
			text: board().innerText,
			held: held(),
			scroll: board().scrollTop,
		};
		const counted = revisions();
		g.updateCockpit();
		const still = board() === before.page;
		const env = was.galaxies[galaxy];
		const deficits = recordTrade(env.deficits, stationKey, {
			goodName: good,
			units: 12,
			gameTimeMin,
			holdT: 20,
		});
		g.commerceWorld = {
			...was,
			galaxies: was.galaxies.map((e, i) =>
				i === galaxy ? { ...e, deficits } : e,
			),
		};
		g.updateCockpit();
		const after = {
			text: board().innerText,
			held: held(),
			scroll: board().scrollTop,
		};
		squeeze.remove();
		const quiet = revisions().join() === counted.join();
		g.commerceWorld = was;
		g.updateCockpit();
		return {
			still,
			quiet,
			redrawn: after.text !== before.text,
			before: before.held,
			after: after.held,
			scroll: [before.scroll, after.scroll],
		};
	});
	check(
		"a shortage that arrives on its own redraws the Board, and an unchanged Board is not rebuilt (#1644)",
		shortage.still && shortage.quiet && shortage.redrawn,
		JSON.stringify(shortage),
	);
	check(
		"that redraw keeps the keyboard and the ring on the same row, and the page where it was scrolled (#1644)",
		shortage.before.native === id &&
			shortage.after.native === id &&
			shortage.after.ring === id &&
			shortage.scroll[0] > 0 &&
			shortage.scroll[1] === shortage.scroll[0],
		JSON.stringify(shortage),
	);

	const click = (action) =>
		page
			.locator(
				`[data-live-station-console] [data-live-request-action="${action}"]`,
			)
			.click();
	await click("retain");
	// **Kept, and not accepted** — both halves (#485). A refused retain also
	// accepts nothing, so a count alone passes on a refusal. The accept below
	// was refused by the same gate, so this row could have been too.
	check(
		"retain keeps the offer and does not accept it",
		(await count()) === 0 &&
			(await page.evaluate(
				(i) => i in window.__seelite.commanderRecord().requests.leadsById,
				id,
			)),
	);

	// **Real key events, on the public dispatch.** `Enter` on a focused row
	// opens its details and nothing else; the walk below is what accepts.
	await offerRow.focus();
	await page.keyboard.press("Enter");
	check(
		"native Enter opens the focused offer without accepting",
		(await count()) === 0 &&
			(await page.evaluate(
				(i) => window.__seelite.requestSelectedId === i,
				id,
			)),
	);
	const focused = () =>
		page.evaluate(
			() =>
				window.__seelite.liveCockpit.focusedElement()?.dataset
					.liveRequestAction,
		);
	const walk = async (action, press) => {
		for (let i = 0; i < 30; i++) {
			if ((await focused()) === action) return;
			await press();
		}
		throw Error(`focus never reached ${action}`);
	};
	await walk("accept", () => page.keyboard.press("ArrowDown"));
	await page.keyboard.press("Enter");
	check(
		"the keyboard accepts, and acceptance starts no tracking",
		(await count()) === 1 &&
			(await page.evaluate(
				() =>
					window.__seelite.commanderRecord().requests.trackedRequestId === null,
			)),
	);
	// **The accepted job left the Board** (node #1392): it is the Journal's now.
	check(
		"the accepted job is no longer on the Board",
		(await page
			.locator(
				`${STATION} [data-live-request-action="details"][data-live-request-id="${id}"]`,
			)
			.count()) === 0,
	);
	await openJournal();
	const detailsTitle = (scope = LEFT) =>
		page.locator(`${scope} [data-live-request-details] h3`).innerText();
	await journalRow(id).click();
	await journalClick("cancel");
	await journalClick("return-entrusted");
	await page.locator(`${LEFT} [data-live-request-action="accept"]`).dblclick();
	check(
		"double-click acceptance cannot also select the new Track action",
		await page.evaluate(
			() =>
				window.__seelite.commanderRecord().requests.trackedRequestId === null,
		),
	);
	// Coarse on purpose (#627 D8): the tonnes aboard and the hold they cost
	// are `tests/holdings.test.ts`'s. This row shows the accept reached the
	// module in a running game.
	check(
		"an entrusted consignment is aboard, and it costs hold",
		await page.evaluate(async () => {
			const g = window.__seelite;
			const lots = Object.values(g.commanderRecord().requests.entrustedByLotId);
			return (
				lots.length === 1 &&
				lots[0].aboardT > 0 &&
				// It is the requester's, so it is not in the pilot's cargo.
				!(lots[0].goodName in g.commanderRecord().state.cargo)
			);
		}),
	);
	check(
		"no Deliver action at the requester — delivery is at the other end",
		(await page
			.locator(`${LEFT} [data-live-request-action="deliver"]`)
			.count()) === 0,
	);

	await journalClick("cancel");
	check(
		"Cancel moves the job to the Journal's Past, and its details and Return go with it",
		(await page
			.locator(
				`${LEFT} [data-live-request-section="past"] [data-live-request-id="${id}"]`,
			)
			.count()) === 1 &&
			(await detailsTitle()) === offer.title &&
			(await page
				.locator(`${LEFT} [data-live-request-action="return-entrusted"]`)
				.isVisible()),
	);
	await page.screenshot({ path: `${out}/01b-cancelled-past.png` });
	check(
		"cancelling keeps the obligation it created",
		await page.evaluate(
			() =>
				Object.values(
					window.__seelite.commanderRecord().requests.entrustedByLotId,
				).length === 1,
		),
	);
	await journalClick("return-entrusted");
	check(
		"returning the consignment at the requester clears the hold",
		await page.evaluate(
			() =>
				Object.values(
					window.__seelite.commanderRecord().requests.entrustedByLotId,
				).length === 0,
		),
	);
	const ordinalBefore = await page.evaluate(
		(i) =>
			window.__seelite.commanderRecord().requests.byId[i].acceptanceOrdinal,
		id,
	);
	await page.locator(`${LEFT} [data-live-request-action="accept"]`).focus();
	await page.keyboard.press("Space");
	check(
		"native Space reaccepts a focused request without changing tracking",
		await page.evaluate(
			async ([i, was]) => {
				const s = window.__seelite.commanderRecord().requests;
				return (
					s.byId[i].status === "accepted" &&
					// The same identity, one issuance further on — not a clone.
					s.byId[i].acceptanceOrdinal === was + 1 &&
					s.trackedRequestId === null
				);
			},
			[id, ordinalBefore],
		),
	);
	check(
		"Accept again brings the job back to In progress, where Track is",
		(await page
			.locator(
				`${LEFT} [data-live-request-section="ongoing"] [data-live-request-id="${id}"]`,
			)
			.count()) === 1 &&
			(await detailsTitle()) === offer.title &&
			(await page
				.locator(`${LEFT} [data-live-request-action="track"]`)
				.isVisible()),
	);
	const target = await page.evaluate(() => window.__seelite.targetId);
	await journalClick("track");
	check(
		"tracking changes no flight target",
		await page.evaluate((t) => window.__seelite.targetId === t, target),
	);
	// Back to the forward wall for the market: the console is the forward view's.
	await look(page, "forward");

	// -----------------------------------------------------------------------
	// #443 — the hold, and what the till says when it says no.
	//
	// The node was reported as a bug in the till: 228 Cr, 28 t of Food on the
	// shelf, and the console sold eleven tonnes. Every figure was right — a
	// 20 t hull, an 8 t consignment and 1 t of Radioactives — and **nothing on
	// the glass said any of it**. So these read the *rendered* text and not a
	// state object, which is #411 round 3's lesson: a probe that asks the game
	// what it would have drawn agrees with any build.
	//
	// The state is set up through `__seelite` and then restored, the way this
	// probe already parks a ship and `probe-death` already sets credits. What
	// is being measured is the screen after a real DOM click, not the setup.
	// -----------------------------------------------------------------------
	const holdText = () => page.locator("[data-live-station-hold]").innerText();
	const messageText = () =>
		page.locator("[data-live-station-message]").innerText();

	// **A control, not a build assertion, and it was measured as one.** It is
	// the before-reading of the before/after pair the refusal check completes,
	// so the sentence that appears there is attributable to the click. Seeding
	// `stationConsoleMessage` at construction leaves it green either side of
	// the Market click, because the Board tab was already opened further up
	// and a tab change retires a refusal — there is no build this row can go
	// red on. Read before the Market click anyway: that is the tightest the
	// control gets.
	check(
		"nothing has been refused yet, so the live region is empty",
		(await messageText()) === "",
	);
	await page.locator('[data-live-station-tab="Market"]').click();

	const entrustedT = await page.evaluate(() =>
		Object.values(
			window.__seelite.commanderRecord().requests.entrustedByLotId,
		).reduce((sum, lot) => sum + lot.aboardT, 0),
	);
	// One read per check, reported with the same read. Three separate
	// `innerText()` calls let the assertion and its failure message describe
	// different frames.
	let line = await holdText();
	check(
		"the trade screen says what the hold holds, and that a job is in it",
		line.includes(`${entrustedT} t entrusted`) &&
			/HOLD \d+ \/ \d+ t · -?\d+ t free/.test(line),
		`${entrustedT} t entrusted · ${line}`,
	);
	await page.screenshot({ path: `${out}/40-hold-line.png` });

	/**
	 * Write the commander's purse and manifest, then make the console notice.
	 *
	 * The revision bump is the non-obvious step and it is here once: the
	 * console memoises on a key the *game* moves whenever it replaces the
	 * displayed state, and a probe's write is not the game. Without it the
	 * cached screen comes back and the setup measures the build's caching
	 * rather than its arithmetic, which is how the first run of this block
	 * failed.
	 */
	const setCommander = (credits, cargo) =>
		page.evaluate(
			async ([c, m]) => {
				const g = window.__seelite;
				(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(
					g,
					{ credits: c },
				);
				(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(
					g,
					{ cargo: m },
				);
				g.stationConsoleRevision += 1;
				g.updateCockpit();
			},
			[credits, cargo],
		);

	// Fill the pilot's half of the hold to the brim, leaving the consignment
	// where it is. The till buys one tonne per press, so **through the till**
	// this refusal is met at zero free — which is the sentence a pilot actually
	// sees, and the one the node says must name the consignment. The sentence
	// itself carries whatever `freeT` is, negative included, and
	// `tests/station-console.test.ts` pins that arm.
	const filled = await page.evaluate(async () => {
		const g = window.__seelite;
		const was = {
			credits: g.commander.credits,
			cargo: { ...g.commander.cargo },
		};
		const row = [...document.querySelectorAll("[data-live-market-row]")].find(
			(el) =>
				el.getAttribute("data-live-listed") === "true" &&
				el.querySelector('[data-live-station-action="buy-commodity"]') &&
				// **A positive shelf, not merely a tonne unit.** `0 t` matched,
				// and buying from an empty shelf earns `insufficient-shelf` —
				// a refusal, so the message check would pass on the wrong
				// sentence entirely.
				/^[1-9]\d*\s*t\b/.test(
					el.querySelector("[data-live-shelf]")?.textContent ?? "",
				),
		);
		// **One shape on every arm.** Three different ones let the step after
		// this read `filled.cargo` off an object that never carried it — safe
		// only because `check` throws, which is a guarantee living in another
		// function.
		const fail = (why) => ({ was, good: null, cargo: was.cargo, why });
		const good = row?.getAttribute("data-live-market-row") ?? null;
		if (!good) return fail("no listed tonne good with a buy control");
		// **The free tonnage is read off the glass, and that does not make the
		// check below adversarial.** A hold line understating free by a constant
		// is filled with the understated amount and re-read through the same
		// derivation, so `0 t free` comes out on the wrong build exactly as it
		// does on the right one. The row is self-consistent by construction; the
		// arithmetic itself is `tests/hold.test.ts`'s, and what this measures is
		// that the till's refusal reaches the glass after a real click.
		const holdLineText =
			document.querySelector("[data-live-station-hold]")?.textContent ?? "";
		const freeWas = Number(
			/(-?\d+) t free/.exec(holdLineText)?.[1] ?? Number.NaN,
		);
		if (!Number.isFinite(freeWas))
			return fail(`no free tonnage in the hold line: ${holdLineText}`);
		return {
			was,
			good,
			freeWas,
			why: null,
			// Top up rather than replace: the pilot may already hold this good,
			// and overwriting it would land the hold short of full and redden
			// the next check for a reason that has nothing to do with the build.
			cargo: { ...was.cargo, [good]: (was.cargo[good] ?? 0) + freeWas },
		};
	});
	check(
		"a tonne good with a shelf is on the board to fill the hold with",
		filled.good !== null,
		JSON.stringify(filled),
	);
	await setCommander(100_000, filled.cargo);
	line = await holdText();
	check(
		"a full hold reads as full before anything is pressed",
		/ 0 t free/.test(line),
		line,
	);
	await page
		.locator(
			`[data-live-station-action="buy-commodity"][data-live-station-name="${filled.good}"]`,
		)
		.click();
	const refusal = await messageText();
	check(
		"a refused purchase says so, names the room and names the consignment",
		refusal.startsWith("No room") &&
			refusal.includes(`${entrustedT} t entrusted to a job`) &&
			// Anchored on the whole figure. Unanchored, `0 t free of 20`
			// matches inside `10 t free of 20` and `-10 t free of 20`, so the
			// row titled "names the room" passed on a build reporting the
			// wrong room.
			/(^|[^\d-])0 t free of \d+/.test(refusal),
		refusal,
	);
	await page.screenshot({ path: `${out}/41-refusal.png` });
	check(
		"the refusal is visible, not merely present in the markup",
		await page.locator("[data-live-station-message]").isVisible(),
	);
	// A refusal is about the press that earned it. Leaving the tab retires it.
	await page.locator('[data-live-station-tab="Equipment"]').click();
	await page.locator('[data-live-station-tab="Market"]').click();
	check("a tab change retires the refusal", (await messageText()) === "");
	await setCommander(filled.was.credits, filled.was.cargo);
	line = await holdText();
	check(
		"the hold is back where the rest of this probe left it",
		line.includes(`${entrustedT} t entrusted`) && !/ 0 t free/.test(line),
		line,
	);
	await page.locator('[data-live-station-tab="Board"]').click();

	// The board is a function of the world, not of how often the pilot docks.
	const termsOfBoard = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			const { StationBoard } = await import("/src/station-board.ts");
			const { station } = g.dockedStationContext();
			const facts = g.boardFacts(station, g.requestsView().hold.capacityT);
			const freshlyBound = new StationBoard().read(facts).offers;
			return freshlyBound.map((o) => ({
				id: o.id,
				operand: JSON.stringify(o.operand),
				rewardCr: o.rewardCr,
				reportAt: o.reportAt,
				episode: o.episode,
				rowId: o.rowId,
			}));
		});
	const before = await termsOfBoard();
	await page.evaluate(async () => {
		const g = window.__seelite;
		g.launch();
		g.skipDockTraversal();
		for (let i = 0; i < 60; i++) g.step(1 / 60);
	});
	await dockAt(page, station);
	await page.locator('[data-live-station-tab="Board"]').click();
	check(
		"undocking and docking again rerolls nothing",
		JSON.stringify(await termsOfBoard()) === JSON.stringify(before),
	);

	// A fake W3C device drives the same dispatch as the mouse.
	const tap = async (index) => {
		if (!Number.isInteger(index)) throw Error("invalid W3C button index");
		await page.evaluate((i) => window.__pad.hold(i), index);
		await page.evaluate(() => window.__frames(3));
		await page.evaluate((i) => window.__pad.release(i), index);
		await page.evaluate(() => window.__frames(3));
	};
	await tap(B.r1);
	check(
		"controller shoulder switches station tab",
		(await page
			.locator('[data-live-station-tab="Market"]')
			.getAttribute("aria-selected")) === "true",
	);
	await tap(B.l1);
	await openJournal();
	const acceptedBeforePad = await count();
	for (let i = 0; i < 30; i++) {
		const data = await page.evaluate(
			() => window.__seelite.liveCockpit.focusedElement()?.dataset,
		);
		if (data?.liveRequestAction === "details" && data.liveRequestId === id)
			break;
		await tap(B.down);
	}
	await tap(B.a);
	check(
		"controller activation opens a Journal row's details without a second acceptance",
		(await count()) === acceptedBeforePad &&
			(await page.evaluate(
				(i) => window.__seelite.requestSelectedId === i,
				id,
			)),
	);

	// Fly it. The delivery station may be in this system or one jump away; the
	// binder decides, so the probe reads the offer rather than assuming.
	await page.evaluate(async () => {
		const g = window.__seelite;
		g.launch();
		g.skipDockTraversal();
		for (let i = 0; i < 180; i++) g.step(1 / 60);
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	check(
		"the in-flight cue names the cargo and where it goes",
		(await page.locator("[data-live-request-cue]").innerText()).includes(
			offer.reportName,
		),
	);
	const journal = () =>
		page.evaluate(() =>
			JSON.stringify(window.__seelite.commanderRecord().requests),
		);
	const cueText = () => page.locator("[data-live-request-cue]").textContent();
	const beforeJournalOpened = {
		journal: await journal(),
		cue: await cueText(),
	};
	// The left console reviews commitments in flight, and cannot settle one.
	await openJournal();
	check(
		"the Journal lists the commitment and offers no Report",
		(await page
			.locator(`${LEFT} [data-live-request-action="details"]`)
			.count()) >= 1 &&
			(await page
				.locator(`${LEFT} [data-live-request-action="report"]`)
				.count()) === 0,
	);
	await page.screenshot({ path: `${out}/02b-flight-requests.png` });
	check(
		"the flight Journal lists the job under way in its own section",
		(await page
			.locator(
				`${LEFT} [data-live-request-section="ongoing"] [data-live-request-id="${id}"]`,
			)
			.count()) === 1,
	);
	check(
		"opening the Journal changed no request, no tracking and not the cue",
		(await journal()) === beforeJournalOpened.journal &&
			(await cueText()) === beforeJournalOpened.cue &&
			beforeJournalOpened.cue.length > 0,
	);
	await page.keyboard.press("Alt+ArrowUp");
	await page.screenshot({ path: `${out}/02-tracked-flight.png` });

	// One jump, used by both legs of the flight. The second copy of this block
	// had dropped the missing-system guard, which is what a copy does.
	const jumpToSystemOf = (carrierKey) =>
		page.evaluate(async (key) => {
			const g = window.__seelite;
			const systemIndex = Number(key.split(":")[0]);
			if (systemIndex === g.world.system.record.index) return "same system";
			const to = g.world.galaxy.systems.find((s) => s.index === systemIndex);
			if (!to) throw Error(`system ${systemIndex} is not in this galaxy`);
			// A pilot tops the tank up at the board's own station; this probe is
			// not measuring what that costs.
			g.commander = { ...g.commander, fuelLy: 7 };
			g.performJump(to);
			for (let i = 0; i < 60; i++) g.step(1 / 60);
			return g.world.system.record.index === systemIndex
				? "jumped"
				: `jump failed: ${g.jumpNotice ?? "no notice"}`;
		}, carrierKey);
	const jumped = await jumpToSystemOf(offer.reportAt.carrierKey);
	check(
		"the delivery station is reachable on one jump or already here",
		jumped === "same system" || jumped === "jumped",
		jumped,
	);

	const destination = offer.reportAt.carrierKey.split(":").slice(1).join(":");
	await dockAt(page, destination);
	// The delivery station does not post this job: it is the pilot's, and the
	// Journal is where a taken job is read (node #1392).
	await openJournal();
	await journalRow(id).click();
	const creditsBefore = await page.evaluate(
		() => window.__seelite.commanderRecord().state.credits,
	);
	// **Off the glass, not off the state object.** The row is named for what a
	// pilot reads, so it reads the rendered market cell; a state read would
	// pass with the screen showing anything at all.
	const priceOnGlass = async () => {
		await look(page, "forward");
		await page.locator('[data-live-station-tab="Market"]').click();
		const text = await page
			.locator(
				`[data-live-station-console] [data-live-market-row="${offer.operand.goodName}"] [data-live-buy]`,
			)
			.innerText();
		const value = Number.parseFloat(text.replace(/[^0-9.]/g, ""));
		if (!Number.isFinite(value))
			throw new Error(
				`no buy price on the glass for ${offer.operand.goodName}`,
			);
		await openJournal();
		await journalRow(id).click();
		return value;
	};
	const priceBefore = await priceOnGlass();
	// -----------------------------------------------------------------------
	// #446 — the control says whose goods it moves.
	//
	// The principal bought 8 t of Food to fulfil a consignment already aboard
	// and reported a bug in the finishing of the job. Run through the shipped
	// modules, the double-charge that symptom suggests is not in these paths —
	// the session itself was never replayed, so that is what is known and not
	// more. What this node changes is the wording: the label read
	// `Deliver 8 t Food` for a courier and for a procurement job alike, so a
	// consignment read as a shopping list. The details pane said
	// *entrusted* the whole time, which is the trap — a fact present somewhere
	// is not the control a pilot presses saying what it does.
	//
	// The **two families' labels differ** is a headless row
	// (`tests/requests-view.test.ts`), because a live procurement offer needs a
	// deficit at the posting station and binding one here would be checking
	// `bindProcurement` rather than these words. What the browser owns is that
	// the entrusted wording reaches the glass.
	// -----------------------------------------------------------------------
	const deliverButton = page.locator(
		`${LEFT} [data-live-request-action="deliver"]`,
	);
	const deliverLabel = await deliverButton.innerText();
	check(
		"an entrusted consignment is handed over, never delivered-as-in-supplied",
		deliverLabel.includes(
			`Hand over ${offer.operand.tonnes} t of ${offer.operand.goodName}`,
		) && !/deliver/i.test(deliverLabel),
		deliverLabel,
	);
	// The hint is a **sibling** of the button now, not a child: a disabled
	// button is not focusable and browsers suppress its title, so a hint nested
	// in one is least reachable exactly when it is most needed.
	const deliverHint = await page
		.locator(`${LEFT} [data-live-request-hint][data-live-request-id="${id}"]`)
		.innerText();
	check(
		"and the control itself says the goods are aboard and not the pilot's",
		/aboard/i.test(deliverHint) && /requester/i.test(deliverHint),
		deliverHint,
	);
	await page.screenshot({ path: `${out}/02b-hand-over.png` });

	await journalClick("deliver");
	const handOver = await page
		.locator(`${LEFT} .lc-request-message`)
		.innerText();
	check(
		"the hand-over says the goods were the requester's, not a sale",
		/handed over/i.test(handOver),
		handOver,
	);
	check(
		"delivering at the report station satisfies the objective",
		await page.evaluate(
			(i) =>
				window.__seelite.commanderRecord().requests.byId[i].status ===
					"ready-to-report" &&
				Object.values(
					window.__seelite.commanderRecord().requests.entrustedByLotId,
				).length === 0,
			id,
		),
	);
	await journalClick("report");
	// **What the settlement moved.** The report paid and the manifest never
	// appeared, so a delivery and a sale looked identical from the cockpit.
	const settled = await page.locator(`${LEFT} .lc-request-message`).innerText();
	check(
		"the settlement names the tonnes and the pay, and claims nothing about a hold the pilot never had",
		settled ===
			`Paid ${offer.rewardCr} Cr. You handed over ${offer.operand.tonnes} t of ${offer.operand.goodName}.` &&
			// **Nothing of the pilot's was ever bought in this run**, so after a
			// hand-over the remainder sentence is absent rather than zeroed — and
			// `You have no Food left` would be a claim about the pilot's own
			// Food going, which is the ownership confusion this node removes.
			!/You still have|You have no/.test(settled),
		settled,
	);
	check(
		"Report moves the job to the Journal's Past, and its details go with it",
		(await page
			.locator(
				`${LEFT} [data-live-request-section="past"] [data-live-request-id="${id}"]`,
			)
			.count()) === 1 &&
			(await page
				.locator(`${LEFT} [data-live-request-action="report"]`)
				.count()) === 0,
	);
	await page.screenshot({ path: `${out}/03b-settled.png` });
	check(
		"Report pays the pinned reward once",
		await page.evaluate(
			([c, r]) => window.__seelite.commanderRecord().state.credits === c + r,
			[creditsBefore, offer.rewardCr],
		),
		`${creditsBefore} → ${creditsBefore + offer.rewardCr} Cr`,
	);
	check(
		"a settled job offers no repeat Report or Accept",
		(await page
			.locator(
				`${LEFT} [data-live-request-action="report"], ${LEFT} [data-live-request-action="accept"]`,
			)
			.count()) === 0,
	);
	const marked = await page.evaluate(async (o) => {
		const g = window.__seelite;
		const gi = g.world.system.record.galaxy;
		const row = g.commerceWorld.galaxies[gi].deficits[o.reportAt.carrierKey];
		return row ? (row.goods[o.operand.goodName] ?? 0) : 0;
	}, offer);
	check(
		"the delivery leaves a mark on the destination's market",
		marked < 0,
		`deficit ${marked.toFixed(2)} units`,
	);
	const priceAfter = await priceOnGlass();
	check(
		"and the price a pilot reads on the glass has moved with it",
		priceAfter < priceBefore,
		`${priceBefore} → ${priceAfter} Cr`,
	);
	await page.screenshot({ path: `${out}/03-delivered.png` });

	// Back to the requester: the episode counter lives on its board, and the
	// row this replaced read the pinned terms of the job just settled — which
	// cannot fail for the reason its name gives.
	const home = offer.requester.carrierKey.split(":").slice(1).join(":");
	await jumpToSystemOf(offer.requester.carrierKey);
	await dockAt(page, home);
	await page.locator('[data-live-station-tab="Board"]').click();
	const nextEpisode = await page.evaluate(
		(o) =>
			window.__seelite
				.requestsView()
				.offers.filter((row) => row.family === "courier")
				.map((row) => ({ id: row.id, episode: row.episode }))
				.find((row) => row.id !== o.id) ?? null,
		offer,
	);
	check(
		"the settled job lets this requester post its next episode",
		nextEpisode !== null && nextEpisode.episode === 2,
		nextEpisode ? `${nextEpisode.id} · episode ${nextEpisode.episode}` : "none",
	);

	// Flush the complete live envelope and boot a new Game from IndexedDB.
	await page.evaluate(async () => {
		if (!window.__seelite.saveStore) throw Error("save store not attached");
		await window.__seelite.saveStore.flush("quit");
	});
	check(
		"the journal lands in the one Commander catalog at one schema version",
		await page.evaluate(async () => {
			const { indexedDbSaveBackend } = await import("/src/save-store.ts");
			const { SAVE_SCHEMA_VERSION } = await import("/src/save-envelope.ts");
			const normal = indexedDbSaveBackend();
			const records = await Promise.all(
				(await normal.slots()).map((slot) => normal.read(slot, "live")),
			);
			const carrying = records.filter(
				(r) => Object.keys(r?.commander?.requests?.byId ?? {}).length > 0,
			);
			const versions = new Set(carrying.map((r) => r.saveSchemaVersion));
			return (
				carrying.length > 0 &&
				versions.size === 1 &&
				versions.has(SAVE_SCHEMA_VERSION) &&
				!(await indexedDB.databases()).some(
					(d) => d.name === "seelite-requests-prototype-saves",
				)
			);
		}),
	);
	await page.goto(gameUrl(origin, {}), { waitUntil: "load" });
	await bootedGame(page);
	check(
		"a restored envelope carries the settlement rather than repaying it",
		await page.evaluate(
			async ([i, c, r]) => {
				const g = window.__seelite;
				const row = g.commanderRecord().requests.byId[i];
				return (
					row?.status === "completed" &&
					row.settledAt !== null &&
					g.commanderRecord().state.credits === c + r
				);
			},
			[id, creditsBefore, offer.rewardCr],
		),
	);
	// -----------------------------------------------------------------------
	// A long history on the Journal (#690's screen, node #1392's home).
	//
	// The history is **injected**, after the save checks above so no envelope
	// carries it: thirty outcomes and three jobs under way is a screen, not a
	// run of jobs, and flying thirty jobs would be measuring the flight rather
	// than the list. Nothing is saved after this point.
	// -----------------------------------------------------------------------
	await dockAt(page, home);
	await openJournal();
	check(
		"a reloaded game's Journal lists the settled job under Past",
		(await page
			.locator(
				`${LEFT} [data-live-request-section="past"] [data-live-request-id="${id}"]`,
			)
			.count()) === 1,
	);
	const PAST_N = 30;
	const NOW_N = 3;
	await page.evaluate(
		async ([i, pastN, nowN]) => {
			const g = window.__seelite;
			const done = g.requests.byId[i];
			const byId = { ...g.requests.byId };
			const add = (suffix, status) => {
				const rowId = `${i}~${suffix}`;
				byId[rowId] = {
					...structuredClone(done),
					offerId: rowId,
					terms: {
						...structuredClone(done.terms),
						id: rowId,
						title: `${done.terms.title} (${suffix})`,
					},
					status,
					settledAt: status === "completed" ? done.settledAt : null,
					outcomeReason:
						status === "failed" ? "The requester withdrew the job." : null,
				};
			};
			const outcomes = ["completed", "cancelled", "failed"];
			for (let n = 0; n < pastN; n++) add(`past-${n}`, outcomes[n % 3]);
			for (let n = 0; n < nowN; n++) add(`now-${n}`, "accepted");
			g.requests = { ...g.requests, byId, trackedRequestId: `${i}~now-1` };
			// The cockpit redraws on the board's revision; a write it was not
			// told about is a frame it does not draw.
			g.requestRevision += 1;
			g.updateCockpit();
		},
		[id, PAST_N, NOW_N],
	);
	const sectionRows = (scope, section) =>
		page
			.locator(
				`${scope} [data-live-request-section="${section}"] [data-live-request-action="details"]`,
			)
			.count();
	const historyBefore = await journal();
	check(
		"with a long history, the Journal's In progress lists only the jobs under way",
		(await sectionRows(LEFT, "ongoing")) === NOW_N &&
			(await sectionRows(LEFT, "past")) === PAST_N + 1,
		`${await sectionRows(LEFT, "ongoing")} under way · ${await sectionRows(LEFT, "past")} outcomes`,
	);
	await page.screenshot({ path: `${out}/04-long-history-journal.png` });
	const cancelledId = `${id}~past-1`;
	await journalRow(cancelledId).click();
	check(
		"a cancelled job's details are readable under Past, with Accept again",
		(await detailsTitle(LEFT)).endsWith("(past-1)") &&
			(await page
				.locator(
					`${LEFT} [data-live-request-action="accept"][data-live-request-id="${cancelledId}"]`,
				)
				.isVisible()),
	);
	await page.screenshot({ path: `${out}/05-long-history-past.png` });
	// The row is on the focus walk like every other request action, so the
	// gamepad reaches it and A opens its details.
	const walkTo = async (wantAction, wantId) => {
		for (let i = 0; i < 80; i++) {
			const data = await page.evaluate(
				() => window.__seelite.liveCockpit.focusedElement()?.dataset,
			);
			if (
				data?.liveRequestAction === wantAction &&
				data.liveRequestId === wantId
			)
				return true;
			await tap(B.up);
		}
		return false;
	};
	await page.evaluate((i) => {
		window.__seelite.requestSelectedId = null;
		window.__seelite.requestRevision += 1;
		window.__seelite.updateCockpit();
	}, id);
	check(
		"the gamepad cursor reaches a Journal row",
		await walkTo("details", cancelledId),
	);
	await tap(B.a);
	check(
		"controller A opens that row's details, and the selection survives",
		(await detailsTitle(LEFT)).endsWith("(past-1)"),
	);
	check(
		"reading the Journal docked changed no request and no tracking",
		(await journal()) === historyBefore,
	);

	// In flight, the same Journal on the left console.
	await launchToForwardFlight(page);
	const cueLong = await cueText();
	await openJournal();
	check(
		"the flight Journal lists every job under way and every outcome",
		(await sectionRows(LEFT, "ongoing")) === NOW_N &&
			(await sectionRows(LEFT, "past")) === PAST_N + 1,
	);
	await page.screenshot({ path: `${out}/06-flight-long-journal.png` });
	check(
		"reading the Journal in flight leaves the tracked job and its cue alone",
		(await cueText()) === cueLong &&
			cueLong.includes("(now-1)") &&
			(await page.evaluate(
				(i) =>
					window.__seelite.commanderRecord().requests.trackedRequestId ===
					`${i}~now-1`,
				id,
			)),
	);
	await page.screenshot({ path: `${out}/07-flight-long-past.png` });
	check("no shader failed to compile or link", t.failures === 0);

	// Node #734: a non-cargo operand on the real board. Seed one persisted
	// loss; acceptance, proximity scoop and Deliver all use the shipped verbs.
	const salvagePage = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(salvagePage, "salvage requests");
	await installViewPlacement(salvagePage);
	await installViewFraming(salvagePage);
	await salvagePage.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
	await bootedGame(salvagePage);
	const salvageFixture = await salvagePage.evaluate(async () => {
		const { migrateEquipment, equipmentNames, makeModule } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		const { derelictSlots } = await import("/src/derelict-slots.ts");
		const { salvageTargetsOf } = await import("/src/salvage-jobs.ts");
		const record = g.world.system.record;
		const key = derelictSlots(record.index, record.government)[0].key;
		g.commerceWorld.galaxies[record.galaxy].derelicts[key] = {
			instanceOrdinal: 1,
			lostAt: g.world.gameTime,
			containers: [
				{ kind: "good", id: "Food", tonnes: 4, left: 4 },
				{ kind: "fitting", id: "Docking Computer", tonnes: 1, left: 1 },
			],
		};
		g.commander.loadout = {
			...migrateEquipment(g.commander.hull, []).loadout,
			i1: makeModule("cargo-scoop", 1),
		};
		const target = salvageTargetsOf(
			g.commerceWorld,
			g.world.system,
			g.world.gameTime,
		).find((t) => t.slotKey === key);
		const station = g.world.system.contents.stations.find(
			(s) => `${record.index}:${s.localCarrierId}` === target.homeStationKey,
		);
		return { key, stationId: station.id };
	});
	await dockAt(salvagePage, salvageFixture.stationId);
	await salvagePage.locator('[data-live-station-tab="Board"]').click();
	const salvageOffer = await salvagePage.evaluate(() =>
		window.__seelite.requestsView().offers.find((o) => o.family === "salvage"),
	);
	check(
		"the home board lists an unlocked Salvage operand with named tonnes",
		salvageOffer?.operand.kind === "salvage" &&
			salvageOffer.operand.item.tonnes === 1 &&
			!(await salvagePage
				.locator(
					`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${salvageOffer.id}"]`,
				)
				.evaluate((row) => row.hasAttribute("data-live-request-locked"))),
	);
	await salvagePage
		.locator(
			`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${salvageOffer.id}"]`,
		)
		.click();
	const salvageDetails = salvagePage.locator(
		"[data-live-station-console] [data-live-request-details]",
	);
	const salvageText = await salvageDetails.innerText();
	check(
		"Salvage details paint its named fitting, source, age and hand-over payment",
		salvageText.includes("1 t of Docking Computer") &&
			salvageText.includes(salvageOffer.source) &&
			/\d+s old/.test(salvageText) &&
			/hand over/i.test(salvageText),
		salvageText,
	);
	await salvagePage
		.locator('[data-live-station-console] [data-live-request-action="accept"]')
		.click();
	check(
		"no scanner locks Salvage and acceptance loads no phantom cargo",
		await salvagePage.evaluate(async (id) => {
			const s = window.__seelite.commanderRecord().requests;
			return (
				s.byId[id]?.status === "accepted" &&
				Object.values(s.entrustedByLotId).length === 0
			);
		}, salvageOffer.id),
	);
	check(
		"acceptance states the payment pinned in the Salvage journal",
		await salvagePage.evaluate(async (id) => {
			const g = window.__seelite;
			return g.requestMessage.includes(
				`Payment: ${g.requests.byId[id].terms.rewardCr} Cr`,
			);
		}, salvageOffer.id),
	);
	await salvagePage.screenshot({ path: `${out}/08-salvage-accepted.png` });
	await launchToForwardFlight(salvagePage);
	await salvagePage.evaluate(async (key) => {
		const g = window.__seelite;
		const { tetherPose } = await import("/src/derelict.ts");
		const wreck = g.derelictsAt().find((w) => w.key === key);
		const tether = tetherPose(wreck.pose, 1);
		g.world.ship.pos = { ...tether.pos };
		g.world.ship.vel = { ...tether.vel };
		g.stepDerelictScoops();
	}, salvageFixture.key);
	await dockAt(salvagePage, salvageFixture.stationId);
	// Accepted, the salvage job is the Journal's (node #1392).
	await openJournal(salvagePage);
	await journalRow(salvageOffer.id, salvagePage).click();
	const salvageDeliver = salvagePage.locator(
		`${LEFT} [data-live-request-action="deliver"]`,
	);
	check(
		"the recovered fitting enables a hand-over labelled for requester cargo",
		(await salvageDeliver.isEnabled()) &&
			(await salvageDeliver.innerText()) ===
				"Hand over 1 t of Docking Computer",
	);
	const salvageCredits = await salvagePage.evaluate(
		() => window.__seelite.commander.credits,
	);
	await salvageDeliver.click();
	check(
		"Deliver pays the accepted snapshot once and moves Salvage to Past",
		await salvagePage.evaluate(
			async ({ id, credits }) => {
				const g = window.__seelite,
					r = g.requests.byId[id];
				return (
					r.status === "completed" &&
					g.commander.credits === credits + r.terms.rewardCr &&
					Object.values(g.requests.entrustedByLotId).length === 0
				);
			},
			{ id: salvageOffer.id, credits: salvageCredits },
		),
	);
	check(
		"the settled Salvage row is under Past, with no second Deliver or Report",
		(await salvagePage
			.locator(
				`${LEFT} [data-live-request-section="past"] [data-live-request-id="${salvageOffer.id}"]`,
			)
			.count()) === 1 &&
			(await salvagePage
				.locator(
					`${LEFT} [data-live-request-action="deliver"], ${LEFT} [data-live-request-action="report"]`,
				)
				.count()) === 0,
	);
	await salvagePage.screenshot({ path: `${out}/09-salvage-delivered.png` });
	check(
		"Journal reads preserve the journal; the game clock fails an unscooped Salvage job",
		await salvagePage.evaluate(async (id) => {
			const g = window.__seelite;
			const { DERELICT_SALVAGER_S } = await import("/src/derelict-slots.ts");
			const ended = g.requests.byId[id];
			// An unscooped acceptance of the fixture's loss, after the prior delivery proof.
			g.requests = {
				...g.requests,
				byId: {
					...g.requests.byId,
					[id]: { ...ended, status: "accepted", evidence: [], settledAt: null },
				},
			};
			g.world.gameTime = ended.terms.observedAt + DERELICT_SALVAGER_S;
			const before = g.requests;
			g.requestsView();
			const pure = g.requests === before;
			g.step(0);
			return (
				pure &&
				g.requests.byId[id].status === "failed" &&
				g.requests.byId[id].outcomeReason.includes("taken by salvagers")
			);
		}, salvageOffer.id),
	);
	await salvagePage.close();
	const lostPage = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(lostPage, "requests-shipment");
	lostPage.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(lostPage);
	await installViewFraming(lostPage);
	await lostPage.goto(gameUrl(origin, { seed: 1 }), { waitUntil: "load" });
	await bootedGame(lostPage);
	await lostPage.waitForFunction(() => !window.__seelite.shipmentSelection);
	await marketInService(lostPage);
	await lostPage.evaluate(async () => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const ws = await import("/src/world-state.ts");
		const { causeOf } = await import("/src/incident-cause.ts");
		const { drawTrap } = await import("/src/false-beacon.ts");
		const { INCIDENT_ATTACK_S } = await import("/src/incident-attack.ts");
		const env = g.commerceWorld.galaxies[g.world.system.record.galaxy];
		const row = env.missingShipments[0];
		if (!row) throw new Error("no scheduled voyage for overdue arrival");
		const from = ws.shortageDueAtS(row.binding) + 61;
		const { record } = g.world.system;
		let arriving = null;
		for (let n = 0; n < 120 && !arriving; n++) {
			const at = from + n * 60;
			const departed = ws.recordShipmentDeparture(
				ws.advanceTo(
					ws.newWorld(g.commerceWorld.seed),
					Math.max(0, at - 2 * INCIDENT_ATTACK_S),
				),
				record.galaxy,
				record.index,
			);
			const candidate = ws.advanceTo(departed, at);
			candidate.galaxies[record.galaxy].shipmentCadence = {
				heard: 1,
				jumpsLeft: 0,
			};
			const reserved = ws.reserveMissingShipment(
				candidate,
				record,
				g.trafficActors,
				g.industryPolicy,
			);
			const loss = reserved.galaxies[record.galaxy].missingShipments[0];
			if (
				loss?.phase === "lost" &&
				causeOf(loss) !== "failure" &&
				loss.binding.arrivalAtS < loss.boundAtS &&
				!drawTrap(candidate.seed, loss.binding, candidate.gameTime)
			)
				arriving = candidate;
		}
		if (!arriving) throw new Error("no overdue wreck for the recovery fixture");
		g.world.gameTime = arriving.gameTime;
		g.adoptWorld(arriving);
		g.arriveShipmentSystem();
	});
	await lostPage.waitForFunction(() => !window.__seelite.shipmentSelection);
	const binding = await lostPage.evaluate(async () => {
		const g = window.__seelite;
		const ws = await import("/src/world-state.ts");
		const { causeOf } = await import("/src/incident-cause.ts");
		const row =
			g.commerceWorld.galaxies[g.world.system.record.galaxy]
				.missingShipments[0];
		if (
			!row ||
			row.phase !== "lost" ||
			row.binding.arrivalAtS >= row.boundAtS ||
			causeOf(row) === "failure"
		)
			return null;
		g.step(g.units.MAX_DT);
		return {
			...row.binding,
			dueAtS: ws.shortageDueAtS(row.binding),
			boundAtS: row.boundAtS,
		};
	});
	check("arrival binds a real freighter already overdue and lost", !!binding);
	const lead = () =>
		lostPage.locator(`${LEFT} [data-live-shipment-lead]`).innerText();
	await openJournal(lostPage);
	check(
		"nothing is reported before the pilot reaches a source",
		(await lostPage.locator("[data-live-shipment-lead]").count()) === 0,
	);
	await dockAt(lostPage, binding.to);
	await lostPage.evaluate(() => {
		const g = window.__seelite;
		delete g.traffic.advance;
		delete g.updateTrafficPresentation;
		g.trafficSystemIndex = undefined;
		g.step(g.units.MAX_DT);
		g.updateCockpit();
	});
	await lostPage.locator('[data-live-station-tab="Board"]').click();
	const notice = await lostPage
		.locator(`${STATION} [data-live-shipment-report]`)
		.innerText();
	check(
		"the destination's Board reports the overdue good and its last route",
		notice.includes(binding.good) &&
			notice.includes("Last route") &&
			notice.includes(`short of ${binding.good}`),
		notice,
	);
	const heard = await lostPage.evaluate(() => {
		const g = window.__seelite;
		const row =
			g.commerceWorld.galaxies[g.world.system.record.galaxy]
				.missingShipments[0];
		const report = row.observations.find((o) => o.channel === "report");
		return { atS: report?.atS, heardAtS: report?.heardAtS };
	});
	check(
		"docking records the report at once, dated from the scheduled arrival",
		heard.atS === binding.dueAtS && heard.heardAtS >= binding.boundAtS,
		JSON.stringify(heard),
		{ assert: true },
	);
	await lostPage.screenshot({ path: `${out}/10-shipment-report.png` });
	await openJournal(lostPage);
	const corridor = await lead();
	check(
		"the Journal shows the route corridor with its source and age",
		corridor.includes("Route corridor") &&
			corridor.includes("refinery report") &&
			corridor.includes("s old") &&
			binding.dueAtS < binding.boundAtS,
		corridor,
	);
	const painted = await lostPage.evaluate((dueAtS) => {
		const text = document.querySelector(
			"[data-live-shipment-source] [data-live-request-age]",
		)?.textContent;
		const now = window.__seelite.requestsView().now;
		return { text, want: `${Math.floor(now - dueAtS)}s old` };
	}, binding.dueAtS);
	check(
		"the docked Journal paints the report's age since the scheduled arrival",
		painted.text === painted.want && painted.want !== "0s old",
		JSON.stringify(painted),
		{ assert: true },
	);
	await launchToForwardFlight(lostPage);
	const relayed = await lostPage.evaluate(() => {
		const g = window.__seelite;
		const lostKey =
			g.commerceWorld.galaxies[g.world.system.record.galaxy].missingShipments[0]
				.binding.key;
		for (let i = 0; i < 600; i++) g.step(g.units.MAX_DT);
		for (const route of g.trafficRoutes) {
			const actor = g.trafficActors.find((a) => a.key === route.key);
			if (actor?.vocation !== "local" || actor.key === lostKey) continue;
			const at = g.trafficRouteByKey(actor.key)?.pos;
			if (!at || route.present === false) continue;
			Object.assign(g.world.ship.pos, { x: at.x, y: at.y, z: at.z + 100 });
			g.updateTrafficPresentation(g.world.ship.pos);
			if (!g.trafficContacts.has(actor.key)) continue;
			const firstContact = g.trafficActors.find(
				(a) =>
					a.vocation === "local" &&
					a.key !== lostKey &&
					g.trafficContacts.has(a.key),
			);
			g.step(g.units.MAX_DT);
			g.updateCockpit();
			return firstContact ? g.trafficContacts.get(firstContact.key).name : null;
		}
		return null;
	});
	check("a local carrier is in contact", !!relayed);
	await openJournal(lostPage);
	const segment = await lead();
	check(
		"the relay narrows the region and keeps the report's own time",
		segment.includes("Route segment") &&
			segment.includes(`relayed by ${relayed}`) &&
			(await lostPage
				.locator(
					`${LEFT} [data-live-shipment-source] [data-live-request-age="${binding.dueAtS}"]`,
				)
				.count()) === 2,
		segment,
		{ assert: true },
	);
	await lostPage.screenshot({ path: `${out}/11-shipment-relay.png` });
	await lostPage.locator('[data-live-left-tab="Communications"]').click();
	await lostPage.locator(`${LEFT} [data-live-comms-view="Events"]`).click();
	await lostPage.evaluate(() => window.__seelite.updateCockpit());
	await lostPage
		.waitForFunction(
			([left, text]) => {
				window.__seelite.updateCockpit();
				return (
					document
						.querySelector(`${left} [data-live-raider-log]`)
						?.innerText.includes(text) ?? false
				);
			},
			[LEFT, `relayed by ${relayed}`],
			{ timeout: 10000 },
		)
		.catch(() => {});
	check(
		"Communications carries the relayed report",
		(
			await lostPage.locator(`${LEFT} [data-live-raider-log]`).innerText()
		).includes(`relayed by ${relayed}`),
		"",
		{ assert: true },
	);
	check(
		"no job was taken, and the ship shows only as a beacon that is not the target",
		await lostPage.evaluate(() => {
			const g = window.__seelite;
			g.updateDerelictPresentation(g.world.ship.pos);
			const freighter = g
				.selectable()
				.filter((c) => c.id.endsWith(":missing-freighter"));
			return (
				Object.keys(g.requests.byId).length === 0 &&
				freighter.length > 0 &&
				freighter.every((c) => c.kind === "beacon") &&
				!g.targetId?.endsWith(":missing-freighter")
			);
		}),
		"",
		{ assert: true },
	);
	const scoopItems = (indices) =>
		lostPage.evaluate(async (wanted) => {
			const g = window.__seelite;
			const holdings = await import("/src/holdings.ts");
			const wreck = await import("/src/missing-shipment-wreck.ts");
			const derelict = await import("/src/derelict.ts");
			const scoop = await import("/src/raider-wreck.ts");
			const memory = await import("/src/missing-shipment-rows.ts");
			const galaxyIndex = g.world.system.record.galaxy;
			const at = g.world.gameTime;
			for (const containerIndex of wanted) {
				const row = g.commerceWorld.galaxies[galaxyIndex].missingShipments[0];
				if (row.identifiedAtS === undefined) {
					const ws = await import("/src/world-state.ts");
					g.adoptWorld(
						ws.identifyMissingShipment(
							g.commerceWorld,
							galaxyIndex,
							memory.memoryIncidentId(row),
							at,
							"visual identification",
						),
					);
				}
				const found = wreck.missingShipmentWreck(
					g.commerceWorld,
					g.world.system,
					at,
				);
				const container = derelict.tetherPose(found.pose, containerIndex);
				g.adoptHoldings(
					holdings.applyHoldEvent(g.holdings(), g.commerceWorld, {
						kind: "wreck-scoop",
						key: found.key,
						galaxyIndex,
						instanceOrdinal: found.row.instanceOrdinal,
						containerIndex,
						at,
						container,
						ship: container,
						gear: scoop.STOCK_SCOOP,
						bankE: 100,
					}),
				);
			}
		}, indices);
	const settleDock = async (target = lostPage) => {
		await target.evaluate(async () => {
			const g = window.__seelite;
			g.step(g.units.MAX_DT);
			await g.saveStore.settled();
			await new Promise((resolve) => setTimeout(resolve, 0));
			g.step(g.units.MAX_DT);
			g.updateCockpit();
		});
		await target.waitForFunction(
			() => !window.__seelite.freighterIncident.saving,
		);
	};
	const outcomes = async () => {
		await openJournal(lostPage);
		return lostPage
			.locator(`${LEFT} [data-live-shipment-outcome]`)
			.allInnerTexts();
	};
	const boardShows = async (name, target = lostPage) => {
		await look(target, "forward");
		await target.locator('[data-live-station-tab="Board"]').click();
		await target.screenshot({ path: `${out}/${name}.png` });
		return {
			blocks: await target
				.locator(`${STATION} [data-live-shipment-handoff]`)
				.allInnerTexts(),
			buttons: await target
				.locator(`${STATION} [data-live-request-action^="handoff-"]`)
				.allInnerTexts(),
		};
	};
	const pastRescues = async (target = lostPage) => {
		await openJournal(target);
		return {
			blocks: await target
				.locator(`${LEFT} [data-live-shipment-handoff]`)
				.count(),
			past: await target
				.locator(
					`${LEFT} [data-live-request-section="past"] [data-live-shipment-past]`,
				)
				.allInnerTexts(),
		};
	};
	const isOnePastLine = ({ blocks, past }) =>
		blocks === 0 &&
		past.length === 1 &&
		/^Closed \d+ (minute|hour|day)s? ago: /.test(past[0]);
	const withoutAge = ({ past }) => past[0].replace(/^Closed .*? ago: /, "");
	const handOverItem = async (item) => {
		await openJournal(lostPage);
		await journalClick(`handoff-${item}`, lostPage);
		await settleDock();
	};
	const reload = async (target = lostPage) => {
		await target.evaluate(async () => {
			const g = window.__seelite;
			g.saveStore.markDirty();
			g.saveFlush("quit");
			await g.saveStore.settled();
		});
		await target.reload({ waitUntil: "load" });
		await bootedGame(target);
		await marketInService(target);
		await target.evaluate(() => {
			cancelAnimationFrame(window.__seelite.animationFrame);
		});
		await settleDock(target);
	};
	const credits = () =>
		lostPage.evaluate(() => window.__seelite.commander.credits);

	await scoopItems([1, 2]);
	await dockAt(lostPage, binding.to);
	await settleDock();
	const recordingState = () =>
		lostPage.evaluate(() => {
			const g = window.__seelite;
			const row =
				g.commerceWorld.galaxies[g.world.system.record.galaxy]
					.missingShipments[0];
			return { memory: row.memory, credits: g.commander.credits };
		});
	const beforeSale = await credits();
	await handOverItem("recording-copy");
	const merchantId = await lostPage
		.locator(`${LEFT} [data-live-request-action="handoff-recording-merchant"]`)
		.getAttribute("data-live-request-id");
	await lostPage.screenshot({ path: `${out}/recording-offers.png` });
	await handOverItem("recording-merchant");
	await handOverItem("recording-authority");
	const sold = await recordingState();
	const [merchant, authority] = sold.memory.receipts;
	const retry = await lostPage.evaluate(
		(id) => window.__seelite.actOnRequest("handoff-recording-merchant", id),
		merchantId,
	);
	await settleDock();
	check(
		"two independent buyers pay once each and refuse a stale merchant action",
		merchant?.buyer === "merchant" &&
			authority?.buyer === "authority" &&
			merchant.paidCr > 0 &&
			authority.paidCr > 0 &&
			merchant.fact === authority.fact &&
			Math.abs(sold.credits - beforeSale - merchant.paidCr - authority.paidCr) <
				1e-8 &&
			!retry &&
			(await credits()) === sold.credits,
		JSON.stringify(sold),
		{ assert: true },
	);
	await handOverItem("recording-destroy");
	await reload();
	const restored = await recordingState();
	const received = (await outcomes()).join(" ");
	check(
		"destroying the local copy preserves buyer knowledge and credits after reload",
		restored.memory.copies.length === 0 &&
			JSON.stringify(restored.memory.receipts) ===
				JSON.stringify(sold.memory.receipts) &&
			restored.credits === sold.credits &&
			received.includes("Merchant received") &&
			received.includes("Authority received"),
		received,
		{ assert: true },
	);
	const beforeReturn = await credits();
	await handOverItem("recorder");
	await handOverItem("cargo");
	const partial = await outcomes();
	const paid = (await credits()) - beforeReturn;
	check(
		"the refinery takes the tonne and the recorder while the pod stays at the wreck",
		partial.join(" ").includes("Still at the wreck: pod") &&
			partial.join(" ").includes("returned to") &&
			partial.join(" ").includes("Flight recorder submitted") &&
			paid > 0,
		`${paid.toFixed(2)} Cr; ${partial.join(" | ")}`,
		{ assert: true },
	);
	await reload();
	const partialAgain = await outcomes();
	check(
		"the partial recovery reads the same after a reload",
		partialAgain.join("|") === partial.join("|"),
		partialAgain.join(" | "),
		{ assert: true },
	);
	await launchToForwardFlight(lostPage);
	await scoopItems([0]);
	await lostPage.evaluate(async () => {
		const ws = await import("/src/world-state.ts");
		sessionStorage.setItem(
			"pod-aboard",
			JSON.stringify(ws.serializeWorld(window.__seelite.commerceWorld)),
		);
	});
	await dockAt(lostPage, binding.to);
	await settleDock();
	const complete = await outcomes();
	check(
		"the survivor left behind is landed by docking, and only the passage request stays",
		complete.length === 1 && complete[0].includes("asks for passage home"),
		complete.join(" | "),
		{ assert: true },
	);
	const closedCredits = await credits();
	await lostPage.screenshot({ path: `${out}/12-shipment-handoff.png` });
	await reload();
	const completeAgain = await outcomes();
	check(
		"the lone request survives a reload, with no item left to press or pay",
		completeAgain.join("|") === complete.join("|") &&
			(await lostPage
				.locator(
					'[data-live-request-action="handoff-pod"], [data-live-request-action="handoff-cargo"], [data-live-request-action="handoff-recorder"]',
				)
				.count()) === 0 &&
			(await credits()) === closedCredits,
		completeAgain.join(" | "),
		{ assert: true },
	);
	const passage = () =>
		lostPage.evaluate(async (voyage) => {
			const g = window.__seelite;
			const hold = await import("/src/missing-shipment-hold.ts");
			const row = g.commerceWorld.galaxies[
				g.world.system.record.galaxy
			].missingShipments.find(
				(row) =>
					row.binding.key === voyage.key &&
					row.binding.instance === voyage.instance &&
					row.binding.voyage === voyage.voyage,
			);
			return {
				aboardT: hold.custodyTonnesAboard(g.requests, g.commerceWorld),
				status: row.memory?.promises[0]?.status ?? null,
				introductions: (row.memory?.facts ?? []).filter(
					(f) => f.id === "introduction",
				).length,
			};
		}, binding);
	const passageButtons = async () => {
		await openJournal(lostPage);
		return lostPage
			.locator(`${LEFT} [data-live-request-action^="handoff-passage-"]`)
			.allInnerTexts();
	};
	const offer1 = await passageButtons();
	const offeredState = await passage();
	await lostPage.screenshot({ path: `${out}/13-passage-offer.png` });
	const requestBoard = await boardShows("13b-passage-offer-board");
	check(
		"the Board shows only the passage request, with its two answers",
		requestBoard.blocks.length === 1 &&
			requestBoard.blocks[0].includes("asks for passage home") &&
			!requestBoard.blocks[0].includes("returned to") &&
			requestBoard.buttons.length === 2,
		JSON.stringify(requestBoard),
		{ assert: true },
	);
	await handOverItem("passage-accept");
	const accepted = await passage();
	check(
		"the onward passage is offered after the rescue and takes one tonne only once accepted",
		offer1.length === 2 &&
			offeredState.aboardT === 0 &&
			accepted.aboardT === 1 &&
			accepted.status === "pending",
		JSON.stringify({ offer1, offeredState, accepted }),
		{ assert: true },
	);
	await reload();
	await launchToForwardFlight(lostPage);
	await settleDock();
	await dockAt(lostPage, binding.from);
	await settleDock();
	await reload();
	const arrived = await passage();
	check(
		"arriving home after a save frees the tonne and earns one introduction",
		arrived.aboardT === 0 &&
			arrived.status === "settled" &&
			arrived.introductions === 1,
		JSON.stringify(arrived),
		{ assert: true },
	);
	const homePast = await pastRescues();
	check(
		"the rescue is one line among the past jobs once the survivor is home",
		isOnePastLine(homePast),
		JSON.stringify(homePast),
		{ assert: true },
	);
	await lostPage.screenshot({ path: `${out}/14-passage-home.png` });
	await launchToForwardFlight(lostPage);
	await settleDock();
	await lostPage.evaluate(async () => {
		const g = window.__seelite;
		const ws = await import("/src/world-state.ts");
		const saved = ws.parseWorld(
			JSON.parse(sessionStorage.getItem("pod-aboard")),
		);
		g.adoptWorld(ws.advanceTo(saved, g.world.gameTime));
	});
	await dockAt(lostPage, binding.to);
	await settleDock();
	await handOverItem("passage-decline");
	const declined = await passage();
	const offer2 = await passageButtons();
	check(
		"the same rescue declined carries nobody and is not offered again",
		declined.aboardT === 0 && declined.status === null && offer2.length === 0,
		JSON.stringify({ declined, offer2 }),
		{ assert: true },
	);
	const finished = await pastRescues();
	await lostPage
		.locator(`${LEFT} [data-live-shipment-past]`)
		.scrollIntoViewIfNeeded();
	await lostPage.screenshot({ path: `${out}/15-finished-journal.png` });
	const finishedBoard = await boardShows("16-finished-board");
	check(
		"a finished rescue leaves the Board and is one past line in the Journal",
		isOnePastLine(finished) && finishedBoard.blocks.length === 0,
		JSON.stringify({ finished, finishedBoard }),
		{ assert: true },
	);
	await reload();
	const finishedAgain = await pastRescues();
	check(
		"the past line keeps its words after a reload",
		isOnePastLine(finishedAgain) &&
			withoutAge(finishedAgain) === withoutAge(finished),
		JSON.stringify(finishedAgain),
		{ assert: true },
	);
	await lostPage.close();
	const savedPage = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(savedPage, "requests-saved-freighter");
	savedPage.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(savedPage);
	await installViewFraming(savedPage);
	await savedPage.goto(gameUrl(origin, { seed: 3 }), { waitUntil: "load" });
	await bootedGame(savedPage);
	await savedPage.waitForFunction(() => !window.__seelite.shipmentSelection);
	await savedPage.evaluate(() => {
		cancelAnimationFrame(window.__seelite.animationFrame);
	});
	const crossing = await savedPage.evaluate(crossIncident, "freed");
	const incidentAt = (laterS) =>
		savedPage.evaluate(async (wait) => {
			const g = window.__seelite;
			const ws = await import("/src/world-state.ts");
			const { advanceSystem } = await import("/src/sim.ts");
			const row = () =>
				g.commerceWorld.galaxies[g.world.system.record.galaxy]
					.missingShipments[0];
			if (wait !== null) {
				g.world.gameTime = row().attack.arrivesAtS + wait;
				advanceSystem(g.world.system, g.world.gameTime);
				g.adoptWorld(ws.advanceTo(g.commerceWorld, g.world.gameTime));
			}
			g.updateCockpit();
			const { phase, resolvedAtS, attack } = row();
			return { phase, resolvedAtS, struck: attack.scene.struck };
		}, laterS);
	const underWay = {
		...(await incidentAt(null)),
		...(await pastRescues(savedPage)),
	};
	check(
		"a freighter saved from an attack has no line while it is still on its way",
		crossing !== null &&
			underWay.phase === "freed" &&
			underWay.struck === true &&
			underWay.resolvedAtS === undefined &&
			underWay.blocks === 0 &&
			underWay.past.length === 0,
		JSON.stringify(underWay),
		{ assert: true },
	);
	const arrivedAt = await incidentAt(3 * 3600);
	const savedPast = await pastRescues(savedPage);
	await savedPage
		.locator(`${LEFT} [data-live-shipment-past]`)
		.scrollIntoViewIfNeeded();
	await savedPage.screenshot({ path: `${out}/17-saved-freighter-journal.png` });
	check(
		"once it has arrived it is one past line that credits the pilot",
		isOnePastLine(savedPast) &&
			withoutAge(savedPast).includes("You fought off its attacker."),
		JSON.stringify({ arrivedAt, savedPast }),
		{ assert: true },
	);
	await dockAt(savedPage);
	await settleDock(savedPage);
	const savedBoard = await boardShows("18-saved-freighter-board", savedPage);
	check(
		"the Board shows nothing of the freighter that was saved",
		savedBoard.blocks.length === 0 && savedBoard.buttons.length === 0,
		JSON.stringify(savedBoard),
		{ assert: true },
	);
	await reload(savedPage);
	const savedAgain = await pastRescues(savedPage);
	check(
		"its line keeps its words after a reload",
		isOnePastLine(savedAgain) &&
			withoutAge(savedAgain) === withoutAge(savedPast),
		JSON.stringify(savedAgain),
		{ assert: true },
	);
	await savedPage.close();
	const newsPage = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(newsPage, "requests-incident-reports");
	newsPage.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(newsPage);
	await installViewFraming(newsPage);
	await newsPage.goto(gameUrl(origin, { seed: 47, system: 1 }), {
		waitUntil: "load",
	});
	await bootedGame(newsPage);
	await newsPage.waitForFunction(() => !window.__seelite.shipmentSelection);
	await marketInService(newsPage);
	const attack = await newsPage.evaluate(async () => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const ws = await import("/src/world-state.ts");
		const reserved = ws.reserveMissingShipment(
			ws.newWorld(g.commerceWorld.seed),
			g.world.system.record,
			g.trafficActors,
		);
		const { binding } = reserved.galaxies[0].missingShipments[0];
		g.world.gameTime = binding.lossAtS + 600;
		g.adoptWorld(ws.advanceTo(reserved, g.world.gameTime));
		g.step(g.units.MAX_DT);
		const station = (type) =>
			g.world.system.contents.stations.find((s) => s.type === type).id;
		return {
			lossAtS: binding.lossAtS,
			hearing: station("refinery"),
			far: station("trade"),
		};
	});
	const boardReports = async (stationId) => {
		await dockAt(newsPage, stationId);
		await newsPage.evaluate(() => {
			const g = window.__seelite;
			g.step(g.units.MAX_DT);
			g.updateCockpit();
		});
		await newsPage.locator('[data-live-station-tab="Board"]').click();
		const lines = await newsPage
			.locator(`${STATION} [data-live-station-report]`)
			.allInnerTexts();
		await launchToForwardFlight(newsPage);
		return lines;
	};
	const farBefore = await boardReports(attack.far);
	const heardThere = await boardReports(attack.hearing);
	const farAfter = await boardReports(attack.far);
	const incidentFacts = JSON.stringify({
		seed: 47,
		system: 1,
		...attack,
		farBefore,
		heardThere,
		farAfter,
	});
	check(
		"the station in radio range posts the unanswered Mayday and the far one nothing",
		farBefore.length === 0 &&
			heardThere.length === 1 &&
			heardThere[0].includes("went silent, unanswered") &&
			!heardThere[0].includes("carried here"),
		incidentFacts,
		{ assert: true },
	);
	check(
		"the pilot's visit carries it to the far station with its source and age",
		farAfter.length === 1 &&
			farAfter[0].includes("carried here by your ship") &&
			/\d+s old/.test(farAfter[0]),
		farAfter.join(" | "),
		{ assert: true },
	);
	await dockAt(newsPage, attack.far);
	await newsPage.screenshot({ path: `${out}/15-incident-report.png` });
	await newsPage.close();
	const dealPage = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(dealPage, "requests-exclusive-recording");
	dealPage.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(dealPage);
	await installViewFraming(dealPage);
	await dealPage.goto(gameUrl(origin, { seed: 1 }), { waitUntil: "load" });
	await bootedGame(dealPage);
	await dealPage.waitForFunction(() => !window.__seelite.shipmentSelection);
	await marketInService(dealPage);
	const deal = await dealPage.evaluate(async () => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const ws = await import("/src/world-state.ts");
		const rows = await import("/src/missing-shipment-rows.ts");
		const { EXCLUSIVE_WINDOW_S } = await import("/src/recording-promise.ts");
		const { record, contents } = g.world.system;
		const reserved = ws.reserveMissingShipment(
			ws.newWorld(g.commerceWorld.seed),
			record,
			g.trafficActors,
		);
		const { binding } = reserved.galaxies[record.galaxy].missingShipments[0];
		g.world.gameTime = binding.lossAtS + 60;
		const lost = ws.advanceTo(reserved, g.world.gameTime);
		const incidentId = rows.memoryIncidentId({ binding });
		const found = structuredClone(
			ws.identifyMissingShipment(
				lost,
				record.galaxy,
				incidentId,
				g.world.gameTime,
				"visual identification",
			),
		);
		found.galaxies[record.galaxy].missingShipments[0].items.recorder.state =
			"held";
		g.adoptWorld(found);
		g.step(g.units.MAX_DT);
		return {
			incidentId,
			refinery: binding.to,
			elsewhere: contents.stations.find(
				(s) => s.type !== "outpost" && s.id !== binding.to,
			).id,
			windowS: EXCLUSIVE_WINDOW_S,
		};
	});
	const dealDock = async (stationId) => {
		await dockAt(dealPage, stationId);
		await settleDock(dealPage);
	};
	const dealFlight = () => launchToForwardFlight(dealPage);
	const dealPress = async (action) => {
		await openJournal(dealPage);
		await journalClick(`handoff-${action}`, dealPage);
		await settleDock(dealPage);
	};
	const dealText = async () => {
		await openJournal(dealPage);
		return dealPage
			.locator(`${LEFT} [data-live-shipment-handoff="${deal.incidentId}"]`)
			.innerText();
	};
	const dealState = () =>
		dealPage.evaluate((id) => {
			const g = window.__seelite;
			const row = g.commerceWorld.galaxies[
				g.world.system.record.galaxy
			].missingShipments.find((r) => r.memory?.incidentId === id);
			return {
				credits: g.commander.credits,
				copies: row.memory.copies,
				promise: row.memory.promises[0],
				receipts: row.memory.receipts,
			};
		}, deal.incidentId);
	const dealBoard = async () => {
		await look(dealPage, "forward");
		await dealPage.locator('[data-live-station-tab="Board"]').click();
		return dealPage
			.locator(`${STATION} [data-live-station-report]`)
			.allInnerTexts();
	};
	const keepDeal = () =>
		dealPage.evaluate(async () => {
			const { serializeSave } = await import("/src/save-envelope.ts");
			return serializeSave(window.__seelite.saveEnvelope());
		});
	const resumeDeal = (kept, laterS = 0) =>
		dealPage.evaluate(
			async ([saved, wait]) => {
				const g = window.__seelite;
				const ws = await import("/src/world-state.ts");
				const { advanceSystem } = await import("/src/sim.ts");
				const { parseSave } = await import("/src/save-envelope.ts");
				const { world, commander } = parseSave(saved);
				g.commander = commander.state;
				g.world.gameTime = world.gameTime + wait;
				advanceSystem(g.world.system, g.world.gameTime);
				g.commerceWorld = world;
				g.adoptWorld(ws.advanceTo(world, g.world.gameTime));
				g.updateCockpit();
			},
			[kept, laterS],
		);
	const nextOverdue = () =>
		dealPage.evaluate(async (refinery) => {
			const g = window.__seelite;
			const ws = await import("/src/world-state.ts");
			const { generateGalaxy } = await import("/src/galaxy.ts");
			const { generateContents } = await import("/src/system.ts");
			const { buildHaulerPlans } = await import("/src/inter-system-traffic.ts");
			const { advanceSystem } = await import("/src/sim.ts");
			const { record } = g.world.system;
			const live = structuredClone(g.worldAtClock());
			const env = live.galaxies[record.galaxy];
			for (const row of env.missingShipments) {
				for (const item of Object.values(row.items)) item.state = "handed-over";
				row.resolvedAtS ??= live.gameTime;
				row.marketAppliedAtS ??= live.gameTime;
			}
			env.shipmentCadence = { heard: 1, jumpsLeft: 0 };
			const galaxy = generateGalaxy(live.seed, record.galaxy);
			const homes = buildHaulerPlans(galaxy, record.index, (index) =>
				generateContents(galaxy.systems[index]),
			).map((plan) => plan.actor);
			const quiet = ws.advanceTo(ws.newWorld(live.seed), live.gameTime);
			quiet.galaxies[record.galaxy] = {
				...quiet.galaxies[record.galaxy],
				missingShipments: env.missingShipments,
				shipmentCadence: env.shipmentCadence,
			};
			for (let n = 1; n < 60; n++) {
				const next = ws.reserveMissingShipment(
					ws.recordShipmentDeparture(
						ws.advanceTo(quiet, live.gameTime + n * 60),
						record.galaxy,
						record.index,
					),
					record,
					homes,
				);
				const row = next.galaxies[record.galaxy].missingShipments.at(-1);
				if (row.resolvedAtS !== undefined || row.attack) continue;
				if (row.binding.to !== refinery) continue;
				env.missingShipments.push(row);
				g.world.gameTime = ws.shortageDueAtS(row.binding) + 1;
				advanceSystem(g.world.system, g.world.gameTime);
				g.adoptWorld(
					ws.advanceTo(ws.advanceTo(live, next.gameTime), g.world.gameTime),
				);
				return true;
			}
			return false;
		}, deal.refinery);
	const tipAtRefinery = async () => {
		const armed = await nextOverdue();
		await dealDock(deal.refinery);
		const notices = await dealBoard();
		const tips = await dealPage
			.locator(`${STATION} [data-live-shipment-report]`)
			.allInnerTexts();
		return { armed, notices, tips };
	};
	await dealDock(deal.refinery);
	await dealPress("recording-copy");
	const beforeDeal = await dealState();
	await dealPress("ask-recording-exclusive");
	const terms = await dealText();
	await dealPage.screenshot({ path: `${out}/19-exclusive-terms.png` });
	const asking = await dealState();
	const ordinary = Number(/Ordinary sale: ([\d.]+) Cr/.exec(terms)?.[1]);
	const exclusive = Number(/Exclusive sale: ([\d.]+) Cr/.exec(terms)?.[1]);
	check(
		"both prices, the duration and the recipient are on screen before the pilot confirms",
		ordinary > 0 &&
			Math.abs(exclusive - 2 * ordinary) < 1e-8 &&
			terms.includes("only the merchant at") &&
			terms.includes(`for ${deal.windowS / 3600} h`) &&
			asking.credits === beforeDeal.credits &&
			asking.receipts.length === 0,
		terms,
		{ assert: true },
	);
	await dealPress("recording-exclusive");
	const promisedDeal = await dealState();
	check(
		"the exclusive sale pays double, keeps the copy and records the promise",
		Math.abs(promisedDeal.credits - beforeDeal.credits - exclusive) < 1e-8 &&
			promisedDeal.copies.includes("recording") &&
			promisedDeal.promise.status === "pending",
		JSON.stringify(promisedDeal),
		{ assert: true },
	);
	const promiseSave = await keepDeal();
	await dealPress("ask-recording-breach");
	const warning = await dealText();
	await dealPage.screenshot({ path: `${out}/20-breach-warning.png` });
	await dealPress("recording-breach");
	const broken = await dealState();
	const breachPaid = broken.receipts[1]?.paidCr;
	check(
		"reselling warns first, then pays the authority's price and stores the breach",
		warning.includes("This breaks your promise") &&
			breachPaid > 0 &&
			Math.abs(broken.credits - promisedDeal.credits - breachPaid) < 1e-8 &&
			broken.promise.status === "broken" &&
			broken.promise.breach.heardAtS === undefined,
		JSON.stringify(broken),
		{ assert: true },
	);
	const breachSave = await keepDeal();
	await dealFlight();
	const secretArm = await tipAtRefinery();
	const secretState = await dealState();
	check(
		"a breach nobody has reported leaves the merchant's tips and the cash alone",
		secretArm.armed &&
			secretArm.tips.length === 1 &&
			!secretArm.notices.some((n) => n.includes("exclusive deal")) &&
			secretState.promise.breach.heardAtS === undefined &&
			secretState.credits === broken.credits,
		JSON.stringify({ ...secretArm, credits: secretState.credits }),
		{ assert: true },
	);
	await dealFlight();
	await resumeDeal(breachSave);
	await dealDock(deal.elsewhere);
	const posted = await dealBoard();
	await dealPage.screenshot({ path: `${out}/21-breach-carried.png` });
	await reload(dealPage);
	await dealFlight();
	const relayedArm = await tipAtRefinery();
	await dealPage.screenshot({ path: `${out}/22-tips-withheld.png` });
	await reload(dealPage);
	const relayedState = await dealState();
	check(
		"the authority's record, carried out and back, costs the pilot the merchant's tips and no cash",
		posted.some((n) => n.includes("carried here by your ship")) &&
			relayedArm.armed &&
			relayedArm.tips.length === 0 &&
			relayedArm.notices.some((n) => n.includes("No private tips for you")) &&
			relayedState.promise.breach.heardAtS >
				relayedState.promise.breach.via.atS &&
			relayedState.credits === broken.credits,
		JSON.stringify({ posted, ...relayedArm, state: relayedState }),
		{ assert: true },
	);
	await dealFlight();
	await resumeDeal(promiseSave, deal.windowS);
	await dealDock(deal.refinery);
	const beforeOrdinary = await dealState();
	await dealPress("recording-authority");
	const ended = await dealState();
	await dealFlight();
	await dealDock(deal.elsewhere);
	await dealFlight();
	const endedArm = await tipAtRefinery();
	const endedState = await dealState();
	check(
		"once the promise has ended the same sale is ordinary and the tips stay",
		ended.receipts[1]?.paidCr > 0 &&
			Math.abs(
				ended.credits - beforeOrdinary.credits - ended.receipts[1].paidCr,
			) < 1e-8 &&
			ended.promise.status === "pending" &&
			endedState.promise.breach === undefined &&
			endedArm.armed &&
			endedArm.tips.length === 1 &&
			endedState.credits === ended.credits,
		JSON.stringify({ ...endedArm, state: endedState }),
		{ assert: true },
	);
	await dealPage.close();
	check("Salvage shaders also compiled", t.failures === 0, "", {
		assert: true,
	});
	writeFileSync(
		`${out}/checks.json`,
		JSON.stringify(
			{
				headed,
				viewport: { width: 1440, height: 900 },
				fixtures:
					"Dock berth placement only. The offer, its operands, the delivery and the market mark are live; no stage is simulated.",
				offer: {
					id: offer.id,
					family: offer.family,
					goodName: offer.operand.goodName,
					tonnes: offer.operand.tonnes,
					rewardCr: offer.rewardCr,
					distanceLy: offer.distanceLy,
				},
				checks,
			},
			null,
			2,
		),
	);
} finally {
	await browser.close();
}
const passed = checks.filter((c) => c.ok).length;
console.log(`\n${passed}/${checks.length} checks passed`);
if (passed < checks.length) process.exitCode = 1;
