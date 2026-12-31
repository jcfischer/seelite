// default-layout probe (#381 D11) — it presses Enter and ArrowDown as shipped: https://github.com/jcfischer/seelite/issues/381
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	guardedOrigin,
	launchChromium,
	bootedGame,
	installViewPlacement,
	tally,
} from "./probe-guard.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import { bootGuidedNewGame } from "./lib/destination-run.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { marketInService } from "./lib/market-in-service.mjs";
import { courierDeckDrawn, pressDeckKey } from "./lib/courier-deck-probe.mjs";

const FOLLOW_UP_SEED = 1;
const origin = process.env.PROBE_ORIGIN ?? "http://127.0.0.1:5343";
const out =
	process.env.ARCS_EVIDENCE ?? mkdtempSync(join(tmpdir(), "seelite-1343-"));
const SEED = Number(process.env.ARCS_SEED ?? 12);
mkdirSync(out, { recursive: true });
await guardedOrigin(origin);
const browser = await launchChromium({ headless: process.env.HEADED !== "1" });
const t = tally();
const check = (name, ok, detail = "") => {
	console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` · ${detail}` : ""}`);
	if (!ok) throw new Error(name);
};
const countedUp = ({ since, fromS, toS, before, after }) => {
	const age = (at) => Math.floor(at - since);
	return (
		age(toS) - age(fromS) === 2 &&
		before === `${age(fromS)}s old` &&
		after === `${age(toS)}s old`
	);
};

async function personalFollowUp() {
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	const page = await context.newPage();
	t.watchShaders(page, "follow-up");
	page.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(page);
	await installViewFraming(page);
	await bootGuidedNewGame(page, origin, {
		seed: FOLLOW_UP_SEED,
		name: "Follow-up",
	});
	await courierDeckDrawn(page);
	await page.waitForFunction(() => !window.__seelite.shipmentSelection);

	const fixture = await page.evaluate(async () => {
		const g = window.__seelite;
		const { advanceWorldClock } = await import("/src/sim.ts");
		const world = await import("/src/world-state.ts");
		const rows = await import("/src/missing-shipment-rows.ts");
		const { recordTrade } = await import("/src/deficits.ts");
		const { reachable } = await import("/src/galaxy-route.ts");
		const { generateContents } = await import("/src/system.ts");
		const { canPostJobs } = await import("/src/jobs.ts");
		const row = () => g.commerceWorld.galaxies[0].missingShipments[0];
		advanceWorldClock(
			g.world,
			Math.max(0, world.shortageDueAtS(row().binding) - g.world.gameTime) +
				g.units.MAX_DT,
		);
		g.advanceShipmentClock();
		g.step(g.units.MAX_DT);
		const id = rows.memoryIncidentId(row());
		const found = world.identifyMissingShipment(
			g.commerceWorld,
			0,
			id,
			g.world.gameTime,
			"visual",
		);
		const lost = found.galaxies[0].missingShipments[0];
		const record = g.world.system.record;
		const remote = reachable(g.world.galaxy.systems, record, g.jumpRangeLy)
			.flatMap((r) =>
				generateContents(r)
					.stations.filter(canPostJobs)
					.map((st) => ({ r, st })),
			)
			.at(0);
		const key = `${remote.r.index}:${remote.st.localCarrierId}`;
		const galaxies = [...found.galaxies];
		galaxies[0] = {
			...galaxies[0],
			deficits: recordTrade(galaxies[0].deficits, key, {
				goodName: "Food",
				units: 30,
				gameTimeMin: g.world.gameTime / 60,
				holdT: 20,
			}),
		};
		g.commerceWorld = { ...found, galaxies };
		return { incident: id, ...lost.binding };
	});
	console.log(
		`HOOK seed ${FOLLOW_UP_SEED}: ${fixture.key} lost, pod and recorder aboard, Food shortage set one jump out`,
	);
	const captain = `followup:${fixture.incident}:captain`;
	const buyer = `followup:${fixture.incident}:buyer`;
	const LEFT = '[data-live-panel="left"]';
	const settle = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			await g.saveStore.settled();
			g.updateCockpit();
		});
	const park = (stationId) =>
		page.evaluate(async (id) => {
			const g = window.__seelite;
			await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
			g.setHeadLook("forward");
			g.updateCockpit();
		}, stationId);
	const journal = () => pressDeckKey(page, "Journal");
	const handover = async (item) => {
		await journal();
		await page.locator(`[data-live-request-action="handoff-${item}"]`).click();
		await settle();
	};
	const arc = (id) =>
		page.evaluate(
			(i) => window.__seelite.commanderRecord().requests.arcsById[i] ?? null,
			id,
		);
	const reload = async () => {
		await page.evaluate(async () => {
			const g = window.__seelite;
			g.saveStore.markDirty();
			g.saveFlush("quit");
			await g.saveStore.settled();
		});
		await page.reload({ waitUntil: "load" });
		await bootedGame(page);
		if (
			await page.evaluate(() =>
				window.__seelite.commanderBoot?.overlay.isOpen(),
			)
		)
			await page.locator('#seelite-commander [data-kind="continue"]').click();
		await courierDeckDrawn(page);
		await page.waitForFunction(
			() => !window.__seelite.shipmentSelection && !window.__seelite.clockHeld,
			null,
			{ timeout: 60000 },
		);
	};

	await park(fixture.to);
	await page.evaluate(async () => {
		const g = window.__seelite;
		const { withShipment } = await import("/src/missing-shipment-rows.ts");
		const lost = g.commerceWorld.galaxies[0].missingShipments[0];
		g.commerceWorld = withShipment(g.commerceWorld, 0, {
			...lost,
			items: {
				...lost.items,
				pod: { ...lost.items.pod, state: "held" },
				recorder: { ...lost.items.recorder, state: "held" },
			},
		});
		g.updateCockpit();
	});
	await page.waitForFunction(
		() =>
			!!window.__seelite.commerceWorld.galaxies[0].missingShipments[0].rescue,
		null,
		{ timeout: 60000 },
	);
	await handover("recording-copy");
	await handover("recording-merchant");
	await handover("passage-accept");
	await park(fixture.from);
	await page.waitForFunction(
		(id) => !!window.__seelite.commanderRecord().requests.arcsById[id],
		captain,
		{ timeout: 60000 },
	);
	await park(fixture.to);
	await journal();
	const offered = await page
		.locator(`${LEFT} [data-live-pursuits]`)
		.innerText();
	const threads = await page.locator(`${LEFT} [data-live-arc]`).allInnerTexts();
	check(
		"the rescued captain and the recording buyer each leave one sourced, dated tip",
		threads.length === 2 &&
			threads.every((x) => /A tip from [\s\S]*Lead from [\s\S]*s old/.test(x)),
		`${offered} · ${threads.join(" | ")}`,
	);
	await page.screenshot({ path: `${out}/06-personal-tips.png` });
	const declined = (await arc(buyer)).question;
	await page
		.locator(
			`${LEFT} [data-live-request-action="drop-arc"][data-live-request-id="${buyer}"]`,
		)
		.click();
	await settle();
	await reload();
	check(
		"the declined tip stays declined and the other stays open across a reload",
		(await arc(buyer))?.status === "dropped" &&
			(await arc(captain))?.status === "open",
	);

	const target = (await arc(captain)).current.requester.carrierKey;
	const system = Number(target.split(":")[0]);
	const flown = await page.evaluate((index) => {
		const g = window.__seelite;
		for (let i = 0; i < 60000 && g.dockPhase !== "flying"; i++) {
			if (g.dockPhase === "docked") g.launch();
			g.skipDockTraversal();
			g.step(g.units.MAX_DT);
		}
		if (g.dockPhase !== "flying")
			throw new Error(`Launch ended ${g.dockPhase}`);
		g.commander = { ...g.commander, fuelLy: 7 };
		g.performJump(g.world.galaxy.systems.find((s) => s.index === index));
		for (let i = 0; i < 60; i++) g.step(1 / 60);
		return g.world.system.record.index;
	}, system);
	check("flies to the system the tip names", flown === system, `${flown}`);
	await park(target.split(":").slice(1).join(":"));
	const step = await page.evaluate(() => {
		const g = window.__seelite;
		const { offers, arcOffers } = g.requestsView();
		return offers.find((o) => arcOffers[o.id]) ?? null;
	});
	check(
		"the named station posts the job, in a second family",
		step?.family === "procurement",
		step?.id ?? "none",
	);
	const press = async (action, surface) => {
		await page
			.locator(
				`${surface} [data-live-request-action="${action}"][data-live-request-id="${step.id}"]`,
			)
			.click();
		await settle();
	};
	const STATION = "[data-live-station-console]";
	await page.locator('[data-live-station-tab="Board"]').click();
	await press("details", STATION);
	await press("accept", STATION);
	await page.evaluate(async (operand) => {
		const g = window.__seelite;
		const { scoopCargo } = await import("/src/station-commerce.ts");
		g.commander = scoopCargo(
			g.commander,
			operand.goodName,
			operand.tonnes,
			0,
		).commander;
	}, step.operand);
	await journal();
	await press("details", LEFT);
	await press("deliver", LEFT);
	const before = await page.evaluate(() => window.__seelite.commander.credits);
	await press("report", LEFT);
	const paid = await page.evaluate(
		(b) => window.__seelite.commander.credits - b,
		before,
	);
	check(
		"the report pays the job's own reward once and concludes the tip",
		Math.abs(paid - step.rewardCr) < 0.01 &&
			(await arc(captain))?.status === "answered",
		`${paid} of ${step.rewardCr} Cr`,
	);
	await reload();
	await journal();
	const past = await page
		.locator(`${LEFT} [data-live-request-section="past"]`)
		.innerText();
	const declinedRow = await page
		.locator(`${LEFT} [data-live-arc-past][data-live-arc-outcome="dropped"]`)
		.allInnerTexts();
	check(
		"the conclusion and the declined tip both read in Past after a reload",
		past.includes("Concluded: you reported") &&
			declinedRow.length === 1 &&
			declinedRow[0].includes(declined) &&
			(await page.locator(`${LEFT} [data-live-arc]`).count()) === 0,
		past,
	);
	await page.screenshot({ path: `${out}/07-personal-conclusion.png` });
	await context.close();
}

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(page, "arcs");
	page.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: SEED }), { waitUntil: "load" });
	await bootedGame(page);
	await courierDeckDrawn(page);
	await marketInService(page);

	const dockAt = (key) =>
		page.evaluate(async (k) => {
			const g = window.__seelite;
			const wanted = k.split(":").slice(1).join(":");
			if (!g.world.system.contents.stations.some((s) => s.id === wanted))
				throw new Error(
					`${k}: system ${g.world.system.record.index} has ${g.world.system.contents.stations.map((s) => s.id)}`,
				);
			try {
				await window.__parkInBerth(wanted, g.berthIdsOfStation(wanted)[0]);
			} catch (e) {
				throw new Error(String(e.stack).slice(0, 900));
			}
			g.setHeadLook("forward");
			g.updateCockpit();
		}, key);
	const goTo = async (key) => {
		const result = await jump(key);
		check(`flies to ${key}`, !result.startsWith("failed"), result);
	};
	const jump = (key) =>
		page.evaluate((k) => {
			const g = window.__seelite;
			const index = Number(k.split(":")[0]);
			if (index === g.world.system.record.index) return "same";
			if (g.dockPhase !== "flying") {
				g.launch();
				g.skipDockTraversal();
				for (let i = 0; i < 120; i++) g.step(1 / 60);
			}
			const to = g.world.galaxy.systems.find((s) => s.index === index);
			g.commander = { ...g.commander, fuelLy: 7 };
			g.performJump(to);
			for (let i = 0; i < 60; i++) g.step(1 / 60);
			return g.world.system.record.index === index
				? "jumped"
				: `failed: ${g.jumpNotice ?? "no notice"}`;
		}, key);
	const credits = () =>
		page.evaluate(() => window.__seelite.commanderRecord().state.credits);
	const arcOf = (id) =>
		page.evaluate(
			(i) => window.__seelite.commanderRecord().requests.arcsById[i] ?? null,
			id,
		);
	const requestOf = (id) =>
		page.evaluate(
			(i) => window.__seelite.commanderRecord().requests.byId[i] ?? null,
			id,
		);
	const LEFT = '[data-live-panel="left"]';
	const STATION = "[data-live-station-console]";
	const forward = () =>
		page.evaluate(() => {
			window.__seelite.setHeadLook("forward");
			window.__seelite.updateCockpit();
		});
	const openBoard = async (id) => {
		await forward();
		await page.locator('[data-live-station-tab="Board"]').click();
		await page
			.locator(
				`${STATION} [data-live-request-action="details"][data-live-request-id="${id}"]`,
			)
			.click();
	};
	const openJournal = () => pressDeckKey(page, "Journal");
	const journalRow = (id) =>
		page.locator(
			`${LEFT} [data-live-request-action="details"][data-live-request-id="${id}"]`,
		);
	const pressBoard = (action, id) =>
		page
			.locator(
				`${STATION} [data-live-request-action="${action}"][data-live-request-id="${id}"]`,
			)
			.click();
	const pressJournal = (action, id) =>
		page
			.locator(
				`${LEFT} [data-live-request-action="${action}"][data-live-request-id="${id}"]`,
			)
			.click();
	const message = () =>
		page.evaluate(() => window.__seelite.requestsView().message);
	await page.evaluate(async () => {
		const { migrateEquipment } = await import("/src/loadout.ts");
		const market = await import("/src/market.ts");
		window.__arcsProbe = {
			fitScanner() {
				const g = window.__seelite;
				g.commander = {
					...g.commander,
					loadout: migrateEquipment(g.commander.hull, [
						market.LONG_RANGE_SCANNER,
					]).loadout,
				};
				g.updateCockpit();
			},
			kill(key) {
				const g = window.__seelite;
				g.applyCarrierTransition(
					key,
					{
						kind: "destroy",
						occurredAt: g.world.gameTime,
						cause: {
							causeKind: "player-weapons",
							actorId: "player",
							playerRole: "direct",
						},
					},
					null,
				);
			},
		};
	});

	const startId = await page.evaluate(
		() =>
			window.__seelite.world.system.contents.stations.find(
				(s) => s.type === "trade",
			).id,
	);
	await dockAt(
		`${await page.evaluate(() => window.__seelite.world.system.record.index)}:${startId}`,
	);
	const opening = await page.evaluate(async () => {
		const g = window.__seelite;
		const { openArc } = await import("/src/arcs.ts");
		const { generateContents } = await import("/src/system.ts");
		const play = g.arcPlay(g.world.system.contents.stations[0], 40);
		for (const o of g.requestsView().offers) {
			const idx = Number(o.reportAt.carrierKey.split(":")[0]);
			const rec = g.world.galaxy.systems.find((s) => s.index === idx);
			const st = generateContents(rec).stations.find(
				(s) => `${rec.index}:${s.localCarrierId}` === o.reportAt.carrierKey,
			);
			if (openArc(play.world, rec, st).ok) return o;
		}
		return null;
	});
	await openJournal();
	await page.screenshot({ path: `${out}/00-journal-empty.png` });
	check(
		"an untouched Journal says where work comes from",
		await page
			.locator(
				'[data-live-empty="journal"], [data-live-request-empty="journal"]',
			)
			.isVisible(),
	);
	await page.evaluate(() => {
		window.__seelite.setHeadLook("forward");
		window.__seelite.updateCockpit();
	});
	check(
		"the start board has a job whose report station can ask a question",
		opening !== null,
		opening ? `${opening.id} → ${opening.reportAt.carrierKey}` : "none",
	);

	await openBoard(opening.id);
	await pressBoard("accept", opening.id);
	check(
		"the opening job is accepted",
		(await requestOf(opening.id))?.status === "accepted",
	);
	await goTo(opening.reportAt.carrierKey);
	await dockAt(opening.reportAt.carrierKey);
	await openJournal();
	await journalRow(opening.id).click();
	await pressJournal("deliver", opening.id);
	const beforeReport = await credits();
	await pressJournal("report", opening.id);
	const afterReport = await credits();
	const lead = await arcOf(opening.id);
	check(
		"the report pays the job and offers one arc lead beside the payment",
		afterReport - beforeReport === opening.rewardCr &&
			lead?.status === "open" &&
			lead.current.kind === "lead" &&
			(await message()).includes(lead.question),
		`${afterReport - beforeReport} Cr · ${lead?.question}`,
	);
	check(
		"the lead carries a source and an age",
		lead.current.source.length > 0 && lead.current.observedAt > 0,
		`${lead.current.source} @ ${lead.current.observedAt}`,
	);
	check(
		"the Board is gone from this station's list of taken work, and the Journal holds it",
		(await page
			.locator(`${STATION} [data-live-request-id="${opening.id}"]`)
			.count()) === 0 &&
			(await page
				.locator(
					`${LEFT} [data-live-request-section="past"] [data-live-request-id="${opening.id}"]`,
				)
				.count()) === 1,
	);

	const threads = page.locator(`${LEFT} [data-live-arc]`);
	const threadCount = await threads.count();
	const threadText = await threads.first().innerText();
	const nowS = await page.evaluate(() => window.__seelite.requestsView().now);
	const sourcePrefix = `Lead from ${lead.current.source}, `;
	const sourceAt = threadText.indexOf(sourcePrefix);
	const shown =
		sourceAt < 0
			? null
			: threadText.slice(sourceAt + sourcePrefix.length).match(/^(\d+)s old/);
	const pursuitsHeading = await page
		.locator(`${LEFT} [data-live-pursuits]`)
		.innerText();
	check(
		"the Journal docked shows one pursuit: the heading, the question and the lead's source and age",
		threadCount === 1 &&
			threadText.includes(lead.question) &&
			/^\d+\/\d+$/.test(pursuitsHeading) &&
			shown !== null &&
			Math.abs(Number(shown[1]) - (nowS - lead.current.observedAt)) <= 3,
		`${pursuitsHeading} · ${threadCount} thread(s): ${threadText}`,
	);
	check(
		"the pursuit offers to be given up, and names no arc",
		(await page
			.locator(`${LEFT} [data-live-request-action="drop-arc"]`)
			.count()) === 1 &&
			(await page
				.locator(`${LEFT} [data-live-request-action="drop-arc"]`)
				.innerText()) === "Give up pursuit" &&
			!(await threads.first().innerText()).includes("arc"),
	);
	await page.screenshot({ path: `${out}/01-lead.png` });
	const journalTick = await page.evaluate((left) => {
		const g = window.__seelite;
		const squeeze = document.createElement("style");
		squeeze.textContent = ".lc-requests { max-height: 120px; }";
		document.head.append(squeeze);
		const find = (selector) => document.querySelector(`${left} ${selector}`);
		const journal = find("[data-live-journal]");
		const age = find("[data-live-arc-now] [data-live-request-age]");
		find('[data-live-request-action="drop-arc"]').focus();
		journal.scrollTop = 40;
		g.updateCockpit();
		const before = {
			at: g.world.gameTime,
			text: age?.textContent,
			scroll: journal.scrollTop,
			focused: document.activeElement,
		};
		g.step(2);
		g.updateCockpit();
		const after = {
			tick: {
				since: Number(age?.dataset.liveRequestAge),
				fromS: before.at,
				toS: g.world.gameTime,
				before: before.text,
				after: age?.textContent,
			},
			kept:
				find("[data-live-journal]") === journal &&
				age?.isConnected === true &&
				document.activeElement === before.focused,
			scroll: journal.scrollTop,
		};
		squeeze.remove();
		return {
			...after,
			held: before.scroll > 0 && after.scroll === before.scroll,
		};
	}, LEFT);
	check(
		"the lead's age counts up in place, keeping focus and scroll",
		countedUp(journalTick.tick) && journalTick.kept && journalTick.held,
		JSON.stringify(journalTick),
	);
	const bonus = lead.answerPayoutCr;

	let finalPaid = null;
	let lastStepId = null;
	let carriedOnce = false;
	for (let guard = 0; guard < 8; guard++) {
		const arc = await arcOf(opening.id);
		if (arc.status !== "open" || arc.current.kind !== "lead") break;
		const at = arc.current.requester.carrierKey;
		await goTo(at);
		await dockAt(at);
		const after = await arcOf(opening.id);
		if (after.status !== "open") break;
		if (
			after.current.kind === "lead" &&
			after.current.requester.carrierKey !== at
		) {
			check(
				"a lead that no longer fits is replaced with its own source and age",
				after.current.observedAt > arc.current.observedAt ||
					after.current.source !== arc.current.source,
				`${after.current.source} @ ${after.current.observedAt}`,
			);
			continue;
		}
		const step = await page.evaluate(() => {
			const g = window.__seelite;
			const { offers, arcOffers } = g.requestsView();
			return offers.find((o) => arcOffers[o.id]) ?? null;
		});
		check(
			"docking at the named requester binds the step",
			step !== null,
			step ? `${step.family} ${step.id}` : "none",
		);
		await page.evaluate(() => window.__seelite.updateCockpit());
		const pursuitLine = await page
			.locator(
				`${STATION} [data-live-request-id="${step.id}"] [data-live-request-pursuit]`,
			)
			.innerText();
		check(
			"the Board's step row carries one line naming the pursuit",
			pursuitLine === `Pursuit: ${lead.question}`,
			pursuitLine,
		);
		await page.screenshot({ path: `${out}/01b-board-pursuit-step.png` });
		await openBoard(step.id);
		check(
			"the bound step is a row on this station's Board",
			(await page
				.locator(
					`${STATION} [data-live-request-action="details"][data-live-request-id="${step.id}"]`,
				)
				.count()) === 1,
		);
		if (step.family === "bounty")
			await page.evaluate(() => window.__arcsProbe.fitScanner());
		await openBoard(step.id);
		await pressBoard("accept", step.id);
		const taken = await arcOf(opening.id);
		check(
			"accepting the step moves the arc from lead to step",
			taken.current.kind === "step" && taken.current.offerId === step.id,
		);
		await openJournal();
		await journalRow(step.id).click();
		await pressJournal("cancel", step.id);
		const dormantArc = await arcOf(opening.id);
		check(
			"cancelling the step puts the pursuit to sleep, drawn grey with Reaccept",
			dormantArc.status === "dormant" &&
				(await page
					.locator(`${LEFT} [data-live-arc-status="dormant"]`)
					.count()) === 1 &&
				(await page
					.locator(
						`${LEFT} [data-live-arc] [data-live-request-action="accept"][data-live-request-id="${step.id}"]`,
					)
					.isVisible()),
		);
		await page.screenshot({ path: `${out}/01c-dormant-pursuit.png` });
		const giveBack = page.locator(
			`${LEFT} [data-live-request-action="return-entrusted"][data-live-request-id="${step.id}"]`,
		);
		if ((await giveBack.count()) > 0) {
			await giveBack.click();
			await journalRow(step.id).click();
		}
		await page
			.locator(
				`${LEFT} [data-live-arc] [data-live-request-action="accept"][data-live-request-id="${step.id}"]`,
			)
			.click();
		const woke = await arcOf(opening.id);
		check(
			"Reaccept wakes the pursuit and binds the same step again",
			woke.status === "open",
			`${woke.status} · ${await message()}`,
		);

		await page.evaluate(() => {
			const g = window.__seelite;
			if (g.dockPhase !== "flying") {
				g.launch();
				g.skipDockTraversal();
				for (let i = 0; i < 120; i++) g.step(1 / 60);
			}
			g.updateCockpit();
		});
		await openJournal();
		check(
			"the flying Journal draws the step under its pursuit",
			(await page
				.locator(
					`${LEFT} [data-live-arc="${opening.id}"] [data-live-request-id="${step.id}"]`,
				)
				.count()) === 1,
		);
		await journalRow(step.id).click();
		const stopTracking = page.locator(
			`${LEFT} [data-live-request-action="untrack"][data-live-request-id="${step.id}"]`,
		);
		if (carriedOnce)
			check(
				"the step the cue carried to offers Stop tracking, not Track",
				(await stopTracking.count()) === 1,
			);
		if ((await stopTracking.count()) > 0) {
			await stopTracking.click();
			await journalRow(step.id).click();
		}
		await pressJournal("track", step.id);
		const cue = await page.evaluate(() => ({
			label: document.querySelector("[data-live-request-cue] small")
				?.textContent,
			question: document.querySelector("[data-live-request-cue-arc]")
				?.textContent,
		}));
		check(
			"a mouse click on the step row opens its details, and Track puts the question on the cue",
			cue.label === "TRACKING" && cue.question === lead.question,
			`${cue.label} · ${cue.question}`,
		);
		await pressJournal("untrack", step.id);
		await journalRow(step.id).focus();
		await page.keyboard.press("Enter");
		check(
			"native Enter opens the step row's details",
			await page.evaluate(
				(i) => window.__seelite.requestSelectedId === i,
				step.id,
			),
		);
		for (let i = 0; i < 30; i++) {
			const action = await page.evaluate(
				() =>
					window.__seelite.liveCockpit.focusedElement()?.dataset
						.liveRequestAction,
			);
			if (action === "track") break;
			await page.keyboard.press("ArrowDown");
		}
		await page.keyboard.press("Enter");
		const keyboardCue = await page.evaluate(() => ({
			label: document.querySelector("[data-live-request-cue] small")
				?.textContent,
			question: document.querySelector("[data-live-request-cue-arc]")
				?.textContent,
		}));
		check(
			"the keyboard tracks the step, and the cue keeps the pursuit's question",
			keyboardCue.label === "TRACKING" &&
				keyboardCue.question === lead.question,
			`${keyboardCue.label} · ${keyboardCue.question}`,
		);
		await page.screenshot({ path: `${out}/02-step-tracked.png` });
		const cargo = step.operand.kind !== "target";
		if (!cargo)
			await page.evaluate(
				(key) => window.__arcsProbe.kill(key),
				step.operand.carrierKey,
			);
		else await goTo(step.reportAt.carrierKey);
		await dockAt(step.reportAt.carrierKey);
		await openJournal();
		await journalRow(step.id).click();
		if (cargo) await pressJournal("deliver", step.id);
		const cash = await credits();
		await pressJournal("report", step.id);
		const paid = (await credits()) - cash;
		lastStepId = step.id;
		const now = await arcOf(opening.id);
		if (now.status === "answered") {
			finalPaid = { paid, reward: step.rewardCr };
			break;
		}
		check(
			"a mid-arc report pays the step alone and offers the next lead",
			paid === step.rewardCr && now.current.kind === "lead",
			`${paid} Cr`,
		);
		await page.evaluate(() => {
			const g = window.__seelite;
			if (g.dockPhase !== "flying") {
				g.launch();
				g.skipDockTraversal();
				for (let i = 0; i < 120; i++) g.step(1 / 60);
			}
			g.setHeadLook("forward");
			g.updateCockpit();
		});
		const carried = await page.evaluate(() => ({
			pursuit: !!document.querySelector("[data-live-request-cue-pursuit]"),
			lead: document.querySelector("[data-live-request-cue-lead]")?.textContent,
			label: document.querySelector("[data-live-request-cue] small")
				?.textContent,
		}));
		await page.screenshot({ path: `${out}/02b-cue-tracks-lead.png` });
		const cueTick = await page.evaluate(() => {
			const g = window.__seelite;
			const age = document.querySelector(
				"[data-live-request-cue-lead] [data-live-request-age]",
			);
			g.updateCockpit();
			const fromS = g.world.gameTime;
			const before = age?.textContent;
			g.step(2);
			g.updateCockpit();
			return {
				tick: {
					since: Number(age?.dataset.liveRequestAge),
					fromS,
					toS: g.world.gameTime,
					before,
					after: age?.textContent,
				},
				kept: age?.isConnected === true,
			};
		});
		check(
			"the cue's lead age counts up in place",
			countedUp(cueTick.tick) && cueTick.kept,
			JSON.stringify(cueTick),
		);
		check(
			"the cue carried to the pursuit and shows its lead line",
			carried.pursuit &&
				carried.label === "TRACKING" &&
				typeof carried.lead === "string" &&
				carried.lead.startsWith("Lead from "),
			`${carried.label} · ${carried.lead}`,
		);
		carriedOnce = true;
	}
	check(
		"the final report pays the step and the pinned answer bonus together",
		finalPaid !== null && finalPaid.paid === finalPaid.reward + bonus,
		finalPaid
			? `${finalPaid.paid} = ${finalPaid.reward} + ${bonus}`
			: "never answered",
	);
	const receipt = await arcOf(opening.id);
	check("the arc is a receipt", receipt.status === "answered");
	await openJournal();
	const pastText = await page
		.locator(`${LEFT} [data-live-request-section="past"]`)
		.innerText();
	check(
		"the answered pursuit reads in Past with its question, answer and step count",
		pastText.includes(receipt.question) &&
			pastText.includes(receipt.answer) &&
			!pastText.includes("Answered: Answered:") &&
			/\d+ steps?/.test(pastText) &&
			!(await page.locator(`${LEFT} [data-live-arc]`).count()),
		pastText,
	);
	const cashAfter = await credits();
	const again = await page.evaluate(
		(id) => window.__seelite.actOnRequest("report", id),
		lastStepId,
	);
	check(
		"reporting again pays nothing",
		!again && (await credits()) === cashAfter,
	);
	await page.evaluate(async () => {
		const g = window.__seelite;
		const first = Object.keys(g.requests.arcsById)[0];
		g.requests = {
			...g.requests,
			arcsById: {
				...g.requests.arcsById,
				[`${first}~given-up`]: {
					status: "dropped",
					question: "Who is selling the relay's cipher?",
					answer: "dropped",
					stepCount: 2,
				},
			},
		};
		g.requestRevision += 1;
		g.updateCockpit();
	});
	await page.screenshot({ path: `${out}/03b-past-answered-and-given-up.png` });
	await page.evaluate(async () => {
		const g = window.__seelite;
		const rows = Object.values(g.requests.byId);
		const base = rows[0].terms;
		const at = (status) => ({
			...rows[0],
			status,
			settledAt: status === "completed" ? rows[0].settledAt : null,
			outcomeReason: null,
			evidence: [],
		});
		const step = (suffix, status, title) => {
			const id = `${base.id}~${suffix}`;
			return [
				id,
				{ ...at(status), offerId: id, terms: { ...base, id, title } },
			];
		};
		const [openId, openRow] = step("open-step", "accepted", "Urgent delivery");
		const [dormantId, dormantRow] = step(
			"dormant-step",
			"cancelled",
			"Pirate relay bounty",
		);
		const lead = {
			kind: "lead",
			requester: base.requester,
			requesterName: base.requesterName,
			source: "Control East",
			observedAt: g.world.gameTime - 40,
		};
		g.requests = {
			...g.requests,
			byId: {
				...g.requests.byId,
				[openId]: openRow,
				[dormantId]: dormantRow,
			},
			arcsById: {
				[`${base.id}~open`]: {
					status: "open",
					question: "Who is sending raiders down the cruise lanes?",
					answerPayoutCr: 250,
					finishedStepOfferIds: [],
					current: { kind: "step", offerId: openId },
				},
				[`${base.id}~dormant`]: {
					status: "dormant",
					question: "Where did the relay's tender go?",
					answerPayoutCr: 250,
					finishedStepOfferIds: [],
					current: { kind: "step", offerId: dormantId },
				},
				[`${base.id}~lead`]: {
					status: "open",
					question: "Why is this system short of Food?",
					answerPayoutCr: 250,
					finishedStepOfferIds: [],
					current: lead,
				},
			},
			trackedRequestId: openId,
		};
		g.requestRevision += 1;
		g.updateCockpit();
	});
	await openJournal();
	await page.screenshot({
		path: `${out}/04-journal-docked-three-pursuits.png`,
	});
	await page.evaluate(() => {
		const g = window.__seelite;
		g.launch();
		g.skipDockTraversal();
		for (let i = 0; i < 120; i++) g.step(1 / 60);
		g.updateCockpit();
	});
	await openJournal();
	await page.screenshot({
		path: `${out}/05-journal-flight-three-pursuits.png`,
	});
	await personalFollowUp();
} finally {
	await browser.close();
}
console.log("DONE");
process.exit(0);
