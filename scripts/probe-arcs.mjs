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
import { gameUrl } from "./lib/game-url.mjs";
import { marketInService } from "./lib/market-in-service.mjs";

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
	const openRequests = async (id) => {
		await page.locator('[data-live-station-tab="Requests"]').click();
		await page
			.locator(
				`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${id}"]`,
			)
			.click();
	};
	const press = (action, id) =>
		page
			.locator(
				`[data-live-station-console] [data-live-request-action="${action}"][data-live-request-id="${id}"]`,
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
	check(
		"the start board has a job whose report station can ask a question",
		opening !== null,
		opening ? `${opening.id} → ${opening.reportAt.carrierKey}` : "none",
	);

	await openRequests(opening.id);
	await press("accept", opening.id);
	check(
		"the opening job is accepted",
		(await requestOf(opening.id))?.status === "accepted",
	);
	await goTo(opening.reportAt.carrierKey);
	await dockAt(opening.reportAt.carrierKey);
	await openRequests(opening.id);
	await press("deliver", opening.id);
	const beforeReport = await credits();
	await press("report", opening.id);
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
	await page.locator('[data-live-station-tab="Requests"]').click();
	await page
		.locator(
			'[data-live-station-console] [data-live-request-action="tab"][data-live-request-id="current"]',
		)
		.click();
	const threads = page.locator(`[data-live-station-console] [data-live-arc]`);
	const threadCount = await threads.count();
	const threadText = await threads.first().innerText();
	const nowS = await page.evaluate(() => window.__seelite.requestsView().now);
	const sourcePrefix = `Lead from ${lead.current.source}, `;
	const sourceAt = threadText.indexOf(sourcePrefix);
	const shown =
		sourceAt < 0
			? null
			: threadText.slice(sourceAt + sourcePrefix.length).match(/^(\d+)s old/);
	check(
		"the Requests tab shows one thread: the question and the lead's source and age",
		threadCount === 1 &&
			threadText.includes(lead.question) &&
			shown !== null &&
			Math.abs(Number(shown[1]) - (nowS - lead.current.observedAt)) <= 3,
		`${threadCount} thread(s): ${threadText}`,
	);
	await page.screenshot({ path: `${out}/01-lead.png` });
	const bonus = lead.answerPayoutCr;

	let finalPaid = null;
	let lastStepId = null;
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
			const found = g.arcStepOffers(g.dockedStationContext(), 40)[0];
			return found ? found.offer : null;
		});
		check(
			"docking at the named requester binds the step",
			step !== null &&
				(await page.evaluate(
					(id) =>
						window.__seelite.requestsView().offers.some((o) => o.id === id),
					step?.id,
				)),
			step ? `${step.family} ${step.id}` : "none",
		);
		await openRequests(step.id);
		check(
			"the bound step is a row on this station's Requests tab",
			(await page
				.locator(
					`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${step.id}"]`,
				)
				.count()) === 1,
		);
		if (step.family === "bounty")
			await page.evaluate(() => window.__arcsProbe.fitScanner());
		await openRequests(step.id);
		await press("accept", step.id);
		const taken = await arcOf(opening.id);
		check(
			"accepting the step moves the arc from lead to step",
			taken.current.kind === "step" && taken.current.offerId === step.id,
		);
		const cue = await page.evaluate((id) => {
			const g = window.__seelite;
			g.actOnRequest("track", id);
			if (g.dockPhase !== "flying") {
				g.launch();
				g.skipDockTraversal();
				for (let i = 0; i < 120; i++) g.step(1 / 60);
			}
			g.updateCockpit();
			return document.querySelector("[data-live-request-cue-arc]")?.textContent;
		}, step.id);
		check(
			"the tracked step's cue shows the arc's question as a second line",
			cue === lead.question,
			String(cue),
		);
		const cargo = step.operand.kind !== "target";
		if (!cargo)
			await page.evaluate(
				(key) => window.__arcsProbe.kill(key),
				step.operand.carrierKey,
			);
		else await goTo(step.reportAt.carrierKey);
		await dockAt(step.reportAt.carrierKey);
		await openRequests(step.id);
		if (cargo) await press("deliver", step.id);
		const cash = await credits();
		await press("report", step.id);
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
	const cashAfter = await credits();
	const again = await page.evaluate(
		(id) => window.__seelite.actOnRequest("report", id),
		lastStepId,
	);
	check(
		"reporting again pays nothing",
		!again && (await credits()) === cashAfter,
	);
	await page.screenshot({ path: `${out}/02-answered.png` });
} finally {
	await browser.close();
}
console.log("DONE");
process.exit(0);
