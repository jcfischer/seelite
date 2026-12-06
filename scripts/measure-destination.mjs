#!/usr/bin/env node
import { installDestinationHooks } from "./lib/destination-hooks.mjs";
import {
	acceptFromBoard,
	advanceClock,
	boardRow,
	ClauseSkipped,
	ensureDocked,
	createMeasure,
	dockAt,
	formatResults,
	flyOffer,
	flyToStation,
	handOverAndReport,
	journalAction,
	journalRow,
	jumpTo,
	openBoard,
	openJournal,
	offerStatus,
	readLedger,
	readOffers,
	settle,
	startMeasureServer,
	StepFailure,
	workForCredits,
} from "./lib/destination-run.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import {
	bootedGame,
	installViewPlacement,
	launchChromium,
} from "./probe-guard.mjs";

const SEED = Number(process.env.DESTINATION_SEED ?? 2024);
const NAME = "Measure One";
const ONLY = new Set(
	(process.env.DESTINATION_CLAUSES ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean),
);

const started = Date.now();
const avoided = new Set();
const measure = createMeasure();
const server = await startMeasureServer();
const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(8000);
page.on("pageerror", (error) => {
	const row = [...measure.results.values()].find((r) => r.status === "running");
	console.error(
		`pageerror${row ? ` in ${row.key}` : ""}: ${String(error).slice(0, 400)}`,
	);
});

const install = async () => {
	await page.evaluate(installDestinationHooks);
};

const step = (key, name, ok, reading) => measure.step(key, name, ok, reading);

const familiesOf = (offers) =>
	[...new Set(offers.map((o) => o.family))].join(", ");

await installViewPlacement(page);
await installViewFraming(page);

let boot;
try {
	boot = await (await import("./lib/destination-run.mjs")).bootGuidedNewGame(
		page,
		server.url,
		{ seed: SEED, name: NAME },
	);
} catch (error) {
	console.error(`the game did not boot: ${error.message}`);
	await browser.close();
	await server.close();
	process.exit(1);
}
await install();

const which = (key) => ONLY.size === 0 || ONLY.has(key);

async function clauseCourier() {
	const key = "courier";
	measure.start(key);
	const home = await page.evaluate(
		(avoid) => {
			const g = window.__seelite;
			const stations = g.world.system.contents.stations;
			const free = stations.find((s) => !avoid.includes(s.id));
			return (free ?? stations[0])?.id ?? null;
		},
		[...avoided],
	);
	await flyToStation(page, `${boot.system}:${home}`);
	measure.hook(key, "performJump");
	measure.hook(key, "the docking computer docked the ship");
	await openBoard(page);
	const offers = await readOffers(page);
	const offer = offers.find(
		(o) => o.family === "courier" && o.operand?.kind === "cargo",
	);
	step(
		key,
		"a Courier offer is posted at the station the pilot booted at",
		offer !== undefined,
		`${offers.length} offer(s) on the Board: ${familiesOf(offers)}`,
	);
	await openBoard(page);
	const result = await flyOffer(page, offer);
	measure.hook(key, "performJump");
	measure.hook(key, "launch, with the traversal skipped");
	measure.hook(key, "the docking computer docked the ship");
	step(
		key,
		"reporting the Courier's cargo pays its reward",
		result.status === "completed" &&
			Math.abs(result.paid - result.rewardCr) < 0.02,
		`status ${result.status}, paid ${result.paid} of ${result.rewardCr} Cr`,
	);
	measure.met(key);
}

async function clauseProcurement() {
	const key = "procurement";
	measure.start(key);
	const systems = await nearbySystems(page, 6);
	const stations = systems.flatMap((system) =>
		system.stations.map((station) => ({ ...station, systemName: system.name })),
	);
	const seen = [];
	let found = null;
	for (const system of systems) {
		if (found !== null) break;
		const jump = await jumpTo(page, system.systemIndex);
		measure.hook(key, "performJump");
		if (!jump.reached) continue;
		const live = await page.evaluate(() =>
			window.__seelite.world.system.contents.stations
				.filter((station) => station.type !== "outpost")
				.map((station) => ({ id: station.id, name: station.name })),
		);
		for (const station of live) {
			await dockAt(page, station.id);
			measure.hook(key, "the docking computer docked the ship");
			await openBoard(page);
			const offers = await readOffers(page);
			seen.push({
				at: `${station.name}, ${system.name}`,
				families: familiesOf(offers),
			});
			const offer = offers.find((o) => o.family === "procurement");
			if (offer) {
				found = offer;
				break;
			}
		}
	}
	if (found === null) {
		const deficit = await page.evaluate(async () => {
			const g = window.__seelite;
			const { readDeficit } = await import("/src/deficits.ts");
			const context = g.dockedStationContext();
			const screen = g.stationConsoleState();
			const rows = (screen?.market ?? []).filter((row) => row.listed);
			const best = rows
				.map((row) => ({
					good: row.commodity.name,
					deficit: readDeficit(
						context.envelope.deficits,
						context.stationKey,
						row.commodity.name,
						context.gameTimeMin,
					),
				}))
				.sort((a, b) => b.deficit - a.deficit)[0];
			return best
				? { good: best.good, deficit: Math.round(best.deficit * 10) / 10 }
				: null;
		});
		throw new StepFailure(
			`a station posts a Procurement offer (${stations.length} stations searched)`,
			`none of ${seen.length} Boards posted one (${seen.map((s) => `${s.at}: ${s.families}`).join("; ")}); the largest listed deficit at ${seen.at(-1)?.at ?? "the last station"} is ${deficit ? `${deficit.good} ${deficit.deficit} t` : "none"} (the binder wants 4 t)`,
		);
	}
	const result = await flyOffer(page, found);
	step(
		key,
		"the Procurement cargo is bought, carried and reported",
		result.status === "completed",
		`status ${result.status}, paid ${result.paid} Cr`,
	);
	measure.met(key);
}

async function nearbySystems(target, limit) {
	return page.evaluate(
		async ({ limit }) => {
			const g = window.__seelite;
			const { generateContents } = await import("/src/system.ts");
			const record = g.world.system.record;
			const out = [];
			for (const system of g.world.galaxy.systems
				.filter((s) => s.galaxy === record.galaxy)
				.map((s) => ({
					record: s,
					dist: Math.hypot(
						s.pos.x - record.pos.x,
						s.pos.y - record.pos.y,
						s.pos.z - record.pos.z,
					),
				}))
				.filter((s) => s.dist <= g.jumpRangeLy)
				.sort((a, b) => a.dist - b.dist)
				.slice(0, limit)) {
				const contents = generateContents(system.record);
				out.push({
					systemIndex: system.record.index,
					name: system.record.name,
					dist: system.dist,
					stations: contents.stations.map((station) => ({
						systemIndex: system.record.index,
						stationId: station.id,
						name: station.name,
						type: station.type,
					})),
				});
			}
			return out;
		},
		{ limit },
	);
}

async function clauseSalvage() {
	const key = "salvage";
	measure.start(key);
	const plan = await page.evaluate(() => window.__dest.derelictPlan(40));
	step(
		key,
		"a wreck is lost within one jump of the pilot",
		plan.nearest !== null,
		`${plan.systemsSearched} system(s) within 7 LY searched; ${plan.nearest ? `the nearest loss is ${plan.nearest.slotKey} in ${plan.nearest.systemName} in ${((plan.nearest.at - plan.now) / 3600).toFixed(1)} h` : "no slot loses a ship"}`,
	);
	const wait = Math.max(0, plan.nearest.at - plan.now + 60);
	await advanceClock(page, wait);
	measure.hook(
		key,
		`the clock advanced ${(wait / 3600).toFixed(1)} h to the loss`,
	);
	await jumpTo(page, plan.nearest.systemIndex);
	measure.hook(key, "performJump");
	const home = await page.evaluate(
		(slotKey) => window.__dest.salvageHome(slotKey),
		plan.nearest.slotKey,
	);
	step(
		key,
		"the losing station posts a Salvage job for that wreck",
		home.target !== null && home.stationId !== null,
		`the loss ${plan.nearest.slotKey} is ${home.target ? "live" : "not live after the wait"}; home station ${home.stationId ?? "none"} (${home.stationName ?? "?"})`,
	);
	await dockAt(page, home.stationId);
	measure.hook(key, "the docking computer docked the ship");
	await openBoard(page);
	const offers = await readOffers(page);
	const offer = offers.find((o) => o.family === "salvage");
	step(
		key,
		"the posting station's Board lists the Salvage job",
		offer !== undefined,
		`${familiesOf(offers)} posted at ${plan.nearest.systemName}'s losing station`,
	);
	const accepted = await page.evaluate(async (id) => {
		const g = window.__seelite;
		const row = document.querySelector(
			`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${id}"]`,
		);
		if (!row) return { clicked: false };
		row.click();
		await new Promise((r) => setTimeout(r, 50));
		const accept = document.querySelector(
			'[data-live-station-console] [data-live-request-action="accept"]',
		);
		if (!accept) return { clicked: false };
		accept.click();
		await new Promise((r) => setTimeout(r, 50));
		return { clicked: true, status: g.requests.byId[id]?.status ?? null };
	}, offer.id);
	step(
		key,
		"the Salvage job is accepted at its posting station",
		accepted.status === "accepted",
		`status ${accepted.status ?? "missing"} after ${accepted.clicked ? "the Accept control" : "no Accept control"}`,
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 900 && g.dockPhase !== "flying"; i++) {
			if (g.dockPhase === "docked") g.launch();
			g.skipDockTraversal();
			g.step(1 / 60);
		}
	});
	measure.hook(key, "launch, with the traversal skipped");
	const named = offer.operand.item;
	const scoop = await page.evaluate(
		({ slotKey, containerId }) =>
			window.__dest.wreckScoop(slotKey, containerId),
		{ slotKey: plan.nearest.slotKey, containerId: named.id },
	);
	measure.hook(
		key,
		"__dest.wreckScoop: the ship was placed at the wreck's tether",
	);
	const custody = await page.evaluate((id) => {
		const g = window.__seelite;
		return Object.values(g.requests.entrustedByLotId ?? {})
			.filter((lot) => lot.goodName === id)
			.map((lot) => ({ lotId: lot.lotId, aboardT: lot.aboardT }));
	}, named.id);
	step(
		key,
		"the named container is scooped off the wreck",
		custody.length > 0,
		`hold ${JSON.stringify(scoop.hold)} · carried ${JSON.stringify(scoop.recovered ?? [])} · custody ${JSON.stringify(custody)} · exits ${JSON.stringify((scoop.log ?? []).map((entry) => entry.exit))} against the job's ${named.id}`,
	);
	await dockAt(page, home.stationId);
	measure.hook(key, "the docking computer docked the ship");
	await openJournal(page);
	await journalRow(page, offer.id).click();
	await settle(page);
	const deliver = journalAction(page, "deliver", offer.id);
	const offered = (await deliver.count()) > 0;
	const label = offered ? await deliver.first().innerText() : null;
	const enabled = offered ? await deliver.first().isEnabled() : false;
	step(
		key,
		"the hand-over is offered for the recovered container",
		enabled,
		`control ${label ?? "absent"}`,
	);
	await deliver.first().click();
	await settle(page);
	const settled = await offerStatus(page, offer.id);
	step(
		key,
		"the hand-over settles the Salvage job",
		settled?.status === "completed",
		`status ${settled?.status ?? "missing"}`,
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.stationConsoleTab = "Market";
		g.stationConsoleRevision++;
		g.updateCockpit();
	});
	await settle(page);
	const cargo = await page.evaluate(() => ({
		...window.__seelite.commander.cargo,
	}));
	for (const good of Object.keys(cargo)) {
		for (let click = 0; click < cargo[good]; click++) {
			const sell = page.locator(
				`[data-live-market-row="${good}"] [data-live-station-action="sell-commodity"]`,
			);
			if ((await sell.count()) === 0) break;
			await sell.first().click();
			await settle(page);
		}
	}
	const left = await page.evaluate(() => ({
		...window.__seelite.commander.cargo,
	}));
	measure.hook(
		key,
		`the wreck's other goods were sold at the Market (hold ${JSON.stringify(left)})`,
	);
	measure.met(key);
}

async function clauseBounty() {
	const key = "bounty";
	measure.start(key);
	let found = await findScanner(page);
	if (found === null) {
		await advanceClock(page, 1800);
		measure.hook(key, "the clock advanced one market epoch for a fresh stock");
		found = await findScanner(page);
	}
	step(
		key,
		"a station sells the Long-Range Scanner",
		found !== null,
		found
			? `${found.stationName} (${found.systemName}) lists ${found.candidateId} for ${found.priceCr} Cr`
			: "no Equipment stock row for the Long-Range Scanner at the stations searched",
	);
	const ledger = await readLedger(page);
	if (ledger.credits < found.priceCr) {
		const work = await workForCredits(page, found.priceCr);
		measure.hook(
			key,
			"the pilot flew ordinary cargo work to pay for the module",
		);
		step(
			key,
			`the pilot can afford the Long-Range Scanner (${found.priceCr} Cr)`,
			work.reached,
			`${ledger.credits} Cr at the read, ${work.credits} Cr after ${work.rounds.length} job run(s)`,
		);
	}
	await jumpTo(page, found.systemIndex);
	measure.hook(key, "performJump");
	await dockAt(page, found.stationId);
	measure.hook(key, "the docking computer docked the ship");
	const bought = await buyCandidate(page, found.slot, found.candidateId);
	measure.hook(key, "the Equipment tab's BUY control");
	step(
		key,
		"the Long-Range Scanner is bought and fitted",
		bought.fitted === true,
		`slot ${bought.slot ?? "none"} holds ${bought.module ?? "nothing"}; ${bought.credits} Cr left`,
	);
	const hunt = await findRelaySystem(page, boot);
	step(
		key,
		"a system in reach has an active relay to hunt",
		hunt.relay === true,
		`${hunt.systemName} (${hunt.systemIndex}): relay ${hunt.relay ? "active" : "not active"}`,
	);
	await flyToStation(page, `${hunt.systemIndex}:${hunt.stationId}`);
	measure.hook(key, "performJump");
	measure.hook(key, "the docking computer docked the ship");
	await openBoard(page);
	const offers = await readOffers(page);
	const offer = offers.find((o) => o.family === "bounty");
	step(
		key,
		"a lawful station posts a Bounty the pilot can accept",
		offer !== undefined,
		`${familiesOf(offers)} on the Board at ${hunt.systemName}`,
	);
	await page.evaluate((id) => {
		const row = document.querySelector(
			`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${id}"]`,
		);
		row?.click();
	}, offer.id);
	await settle(page);
	await page
		.locator('[data-live-station-console] [data-live-request-action="accept"]')
		.first()
		.click();
	await settle(page);
	const taken = await page.evaluate(
		(id) => window.__seelite.requests.byId[id]?.status ?? null,
		offer.id,
	);
	step(
		key,
		"the Bounty is accepted",
		taken === "accepted",
		`status ${taken ?? "missing"}`,
	);
	const beside = await page.evaluate(() => window.__dest.relayBeside(1));
	measure.hook(key, "__dest.relayBeside: the ship was placed beside the relay");
	const shot = await page.evaluate(() => window.__dest.shootRelay(4000));
	measure.hook(key, "the pulse laser fired through the trigger");
	step(
		key,
		"the relay is destroyed by the pulse laser",
		beside.condition === "operational" && shot.condition === "destroyed",
		`${beside.condition} → ${shot.condition} after ${shot.steps} frames`,
	);
	const ready = await page.evaluate(
		(id) => window.__seelite.requests.byId[id]?.status ?? null,
		offer.id,
	);
	step(
		key,
		"the kill readies the Bounty to report",
		ready === "ready-to-report",
		`status ${ready ?? "missing"}`,
	);
	await dockAt(page, await stationIdOf(page, offer.reportAt));
	measure.hook(key, "the docking computer docked the ship");
	const before = (await readLedger(page)).credits;
	const settled = await handOverAndReport(page, offer.id);
	const after = (await readLedger(page)).credits;
	step(
		key,
		"reporting the kill at the posting station pays",
		settled?.status === "completed" &&
			Math.abs(after - before - offer.rewardCr) < 0.02,
		`status ${settled?.status ?? "missing"}, ${before} → ${after} Cr against ${offer.rewardCr} Cr`,
	);
	measure.met(key);
}

const stationIdOf = async (page, carrierKey) =>
	carrierKey.slice(carrierKey.indexOf(":") + 1);

async function findRelaySystem(page, boot) {
	const systems = await nearbySystems(page, 4);
	const ordered = [
		...(systems.find((s) => s.systemIndex === boot.system)
			? [systems.find((s) => s.systemIndex === boot.system)]
			: []),
		...systems.filter((s) => s.systemIndex !== boot.system),
	];
	for (const system of ordered) {
		await jumpTo(page, system.systemIndex);
		const stationId =
			system.stations.find((s) => s.type === "trade")?.stationId ??
			system.stations[0]?.stationId ??
			null;
		if (stationId === null) continue;
		await dockAt(page, stationId);
		const relay = await page.evaluate(
			() => window.__seelite.relayReadout().active,
		);
		if (relay)
			return {
				relay: true,
				systemIndex: system.systemIndex,
				systemName: system.name,
				stationId,
			};
	}
	return {
		relay: false,
		systemIndex: boot.system,
		systemName: "none in reach",
		stationId: null,
	};
}

async function findScanner(page) {
	const systems = await nearbySystems(page, 10);
	for (const system of systems)
		for (const station of system.stations) {
			const rows = await page.evaluate(
				async ({ stationId, systemIndex }) => {
					const g = window.__seelite;
					const { generateContents } = await import("/src/system.ts");
					const { moduleStock } = await import("/src/module-stock.ts");
					const record = g.world.galaxy.systems.find(
						(s) => s.index === systemIndex,
					);
					const station = generateContents(record).stations.find(
						(s) => s.id === stationId,
					);
					if (!station) return [];
					return moduleStock({
						station,
						displayTL: record.displayTL,
						economy: record.economy ?? 0,
						gameTimeMin: g.world.gameTime / 60,
					})
						.filter((row) => row.kind === "long-range-scanner")
						.map((row) => ({
							id: `stock:${row.kind}/${row.size}/${row.grade}`,
							priceCr: row.priceCr,
							size: row.size,
						}));
				},
				{ stationId: station.stationId, systemIndex: system.systemIndex },
			);
			if (rows.length === 0) continue;
			const row = rows[0];
			return {
				systemIndex: system.systemIndex,
				systemName: system.name,
				stationId: station.stationId,
				stationName: station.name,
				slot: "flex",
				candidateId: row.id,
				priceCr: row.priceCr,
			};
		}
	return null;
}

async function buyCandidate(page, slot, candidateId) {
	await page.evaluate((slot) => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.stationConsoleTab = "Equipment";
		g.outfittingSlot = slot;
		g.outfittingCandidate = "";
		g.stationConsoleRevision++;
		g.updateCockpit();
	}, slot);
	await page
		.locator("[data-live-station-console]")
		.waitFor({ state: "visible", timeout: 10000 })
		.catch(() => {});
	const tab = page.locator('[data-live-station-tab="Equipment"]');
	if ((await tab.count()) > 0) await tab.click();
	await settle(page);
	const slotControl = page.locator(`[data-outfit-slot="${slot}"]`);
	if ((await slotControl.count()) > 0) await slotControl.click();
	await settle(page);
	const candidate = page.locator(`[data-outfit-candidate="${candidateId}"]`);
	if ((await candidate.count()) === 0)
		return { fitted: false, reason: `${candidateId} is not drawn` };
	await candidate.first().click();
	await settle(page);
	const buy = page.locator('[data-live-station-action="buy-module"]');
	if ((await buy.count()) === 0)
		return { fitted: false, reason: "the preview draws no BUY control" };
	await buy.first().click();
	await settle(page);
	return page.evaluate((slot) => {
		const g = window.__seelite;
		const fitted = g.commander.loadout?.[slot] ?? null;
		return {
			fitted: fitted !== null,
			slot,
			module: fitted?.module ?? null,
			credits: g.commander.credits,
		};
	}, slot);
}

async function clauseOffence() {
	const key = "offence";
	measure.start(key);
	await jumpTo(page, boot.system);
	measure.hook(key, "performJump");
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 900 && g.dockPhase !== "flying"; i++) {
			if (g.dockPhase === "docked") g.launch();
			g.skipDockTraversal();
			g.step(1 / 60);
		}
		cancelAnimationFrame(g.animationFrame);
		g.animationFrame = 0;
	});
	measure.hook(key, "launch, with the traversal skipped");
	measure.hook(
		key,
		"the frame loop stopped so the search steps the clock itself",
	);
	const airborne = await page.evaluate(() => {
		const g = window.__seelite;
		return {
			phase: g.dockPhase,
			system: g.world.system.record.index,
			actors: g.trafficActors.length,
			contacts: g.trafficContacts.size,
		};
	});
	step(
		key,
		"the ship is in flight where the traffic is",
		airborne.phase === "flying" && airborne.actors > 0,
		`phase ${airborne.phase} in ${airborne.system}: ${airborne.actors} carrier(s) on the rosters, ${airborne.contacts} in the sky`,
	);
	try {
		let warm = await page.evaluate(() => window.__dest.warmTraffic(300));
		const tried = [`${warm.warm}/${warm.candidates} warmed in ${boot.system}`];
		if (!warm.ready) {
			for (const system of (await nearbySystems(page, 3)).filter(
				(entry) => entry.systemIndex !== boot.system,
			)) {
				await jumpTo(page, system.systemIndex);
				measure.hook(key, "performJump");
				await page.evaluate(() => {
					const g = window.__seelite;
					for (let i = 0; i < 900 && g.dockPhase !== "flying"; i++) {
						if (g.dockPhase === "docked") g.launch();
						g.skipDockTraversal();
						g.step(1 / 60);
					}
				});
				warm = await page.evaluate(() => window.__dest.warmTraffic(300));
				tried.push(
					`${warm.warm}/${warm.candidates} warmed in ${system.systemIndex}`,
				);
				if (warm.ready) break;
			}
		}
		step(
			key,
			"the system's traffic materialises",
			warm.ready === true,
			`${warm.routes} route(s) after ${warm.frames} frames (tick ${warm.tick ?? "none"}); ${tried.join(", ")}`,
		);
		const search = await page.evaluate(() =>
			window.__dest.witnessSearch({ armed: false, standing: "clean" }, 600),
		);
		if (search.found !== null) avoided.add(search.found.stationId);
		step(
			key,
			"a Clean carrier is found inside a berth's reach",
			search.found !== null,
			search.found
				? `${search.found.key} is ${search.found.km.toFixed(0)} km from ${search.found.stationId}`
				: `no candidate in 1800 s of system clock: ${JSON.stringify(search.tally)}; traffic: ${JSON.stringify(search.progress)}`,
		);
		const lawBefore = await page.evaluate(() => window.__dest.lawReadout());
		const strike = await page.evaluate(
			(target) => window.__dest.strike(target, 900),
			search.found.key,
		);
		measure.hook(
			key,
			"__dest.strike: the ship was tethered 1.2 km off the carrier",
		);
		const law = await page.evaluate(() => window.__dest.lawReadout());
		const voice = await page.evaluate(() => window.__dest.chargeVoice());
		step(
			key,
			"firing on the carrier is charged",
			law.heat > lawBefore.heat && law.heat >= law.wantedHeat,
			`heat ${lawBefore.heat} → ${law.heat} against Wanted ${law.wantedHeat} after ${strike?.frames ?? 0} frames, carrier ${strike?.condition ?? "gone"}; the assault clock ${strike?.charge?.frame >= 0 ? `crossed at frame ${strike.charge.frame}` : "never crossed"}`,
		);
		step(
			key,
			"the charge is said on the glass or in the log",
			voice.charged !== null ||
				(voice.lines ?? []).some((line) => /charge|offence|fine/i.test(line)),
			voice.charged
				? `the notice drew (${JSON.stringify(voice.charged)})`
				: `no notice; log lines: ${JSON.stringify((voice.lines ?? []).slice(-3))}`,
		);
		const witnesses = law.stations.filter((station) => station.witnessed);
		step(
			key,
			"the berths that heard it answer the offence",
			witnesses.length > 0 && law.standing !== "clean",
			`${witnesses.length} of ${law.stations.length} berth(s) filed (${witnesses.map((s) => s.id).join(", ")}); standing ${law.standing}, heat ${law.heat}`,
		);
	} finally {
		await page.evaluate(() => {
			const g = window.__seelite;
			if (!g.animationFrame) g.animate();
		});
	}
	measure.met(key);
}

async function clauseDeath() {
	const key = "death";
	measure.start(key);
	await ensureDocked(page);
	measure.hook(key, "the docking computer docked the ship");
	const offers = (await openBoard(page)) ? await readOffers(page) : [];
	const cargoOffer = offers.find(
		(offer) =>
			(offer.family === "courier" || offer.family === "procurement") &&
			offer.operand?.entrusted !== false,
	);
	step(
		key,
		"a cargo job is taken so the death has something to cost",
		cargoOffer !== undefined,
		`${offers.length} offer(s) on the docked Board: ${familiesOf(offers)}`,
	);
	const taken = await acceptFromBoard(page, cargoOffer.id);
	const before = await page.evaluate((id) => {
		const g = window.__seelite;
		return {
			credits: g.commander.credits,
			hold: { ...g.commander.cargo },
			lots: Object.values(g.requests.entrustedByLotId ?? {}).map(
				(lot) => `${lot.goodName} ${lot.aboardT} t`,
			),
			accepted: g.requests.byId[id]?.status ?? null,
		};
	}, cargoOffer.id);
	step(
		key,
		"the job is accepted and its cargo is aboard",
		before.accepted === "accepted" && before.lots.length > 0,
		`status ${before.accepted ?? "missing"}; entrusted ${JSON.stringify(before.lots)}; ${taken.accepted ? (taken.message ?? "no message") : "no Accept control drawn"}`,
	);
	const reloaded = page
		.waitForEvent("load", { timeout: 30000 })
		.then(() => true)
		.catch(() => false);
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 900 && g.dockPhase !== "flying"; i++) {
			if (g.dockPhase === "docked") g.launch();
			g.skipDockTraversal();
			g.step(1 / 60);
		}
		g.updateCockpit();
	});
	measure.hook(key, "launch, with the traversal skipped");
	const airborne = await page.evaluate(() => window.__seelite.dockPhase);
	step(
		key,
		"the ship is in flight before the kill",
		airborne === "flying",
		`phase ${airborne}`,
	);
	await page.evaluate(() => window.__dest.killShip());
	let seen = false;
	try {
		await reloaded;
		seen = true;
	} catch {
		seen = false;
	}
	step(
		key,
		"the hull reaching zero reloads the page",
		seen,
		`reload seen: ${seen}`,
	);
	await page.waitForFunction(() => window.__seelite !== undefined, null, {
		timeout: 60000,
	});
	await new Promise((resolve) => setTimeout(resolve, 500));
	const woke = await page.evaluate(() => {
		const g = window.__seelite;
		return {
			clockHeld: g.clockHeld,
			overlay: g.commanderOverlay?.isOpen?.() ?? null,
			fault: g.saveFault ?? null,
			phase: g.dockPhase,
		};
	});
	if (woke.clockHeld || woke.overlay === true)
		throw new StepFailure(
			"the reload wakes the pilot at the dock",
			`clock held ${woke.clockHeld}, overlay ${woke.overlay}, fault ${JSON.stringify(woke.fault)}, phase ${woke.phase}`,
		);
	await install();
	const after = await page.evaluate((id) => {
		const g = window.__seelite;
		return {
			phase: g.dockPhase,
			stationId: g.dock.stationId,
			credits: g.commander.credits,
			hold: { ...g.commander.cargo },
			lots: Object.values(g.requests.entrustedByLotId ?? {}).map(
				(lot) => `${lot.goodName} ${lot.aboardT} t`,
			),
			accepted: g.requests.byId[id]?.status ?? null,
			dead: g.dead,
		};
	}, cargoOffer.id);
	step(
		key,
		"the pilot wakes at a dock",
		after.phase === "docked" && after.stationId !== null,
		`phase ${after.phase} at ${after.stationId}`,
	);
	step(
		key,
		"the cost is applied: the job and its entrusted cargo are gone, the credits are the dock's",
		after.accepted !== "accepted" &&
			after.lots.length === 0 &&
			after.credits === before.credits &&
			after.dead === false,
		`job ${before.accepted} → ${after.accepted ?? "gone"}; entrusted ${JSON.stringify(before.lots)} → ${JSON.stringify(after.lots)}; ${before.credits} → ${after.credits} Cr; dead ${after.dead}`,
	);
	measure.met(key);
}

async function clauseModule() {
	const key = "module";
	measure.start(key);
	const stations = await page.evaluate(() =>
		window.__seelite.world.system.contents.stations
			.filter((station) => station.type !== "outpost")
			.map((station) => ({ id: station.id, name: station.name })),
	);
	let found = null;
	for (const station of stations) {
		if (avoided.has(station.id)) continue;
		await dockAt(page, station.id);
		measure.hook(key, "the docking computer docked the ship");
		const stock = await page.evaluate(() => window.__dest.equipment("flex"));
		const rows = stock.rows.filter(
			(candidate) =>
				candidate.kind === "fuel-tank" &&
				candidate.locked === null &&
				candidate.grade === "E",
		);
		if (rows.length === 0) continue;
		found = {
			systemIndex: boot.system,
			stationId: station.id,
			name: station.name,
			candidateId: rows[0].id,
			priceCr: rows[0].priceCr,
		};
		break;
	}
	step(
		key,
		"a station in this system sells a fuel tank the pilot can fit",
		found !== null,
		found
			? `${found.name} lists ${found.candidateId} for ${found.priceCr} Cr`
			: `${stations.length} station(s) in ${boot.systemName}: none lists an unlocked fuel tank`,
	);
	const ledger = await readLedger(page);
	if (ledger.credits < found.priceCr) {
		const work = await workForCredits(page, found.priceCr);
		measure.hook(
			key,
			"the pilot flew ordinary cargo work to pay for the module",
		);
		step(
			key,
			`the pilot can afford the fuel tank (${found.priceCr} Cr)`,
			work.reached,
			`${ledger.credits} Cr at the read, ${work.credits} Cr after ${work.rounds.length} job run(s)`,
		);
	}
	await flyToStation(page, `${found.systemIndex}:${found.stationId}`);
	measure.hook(key, "performJump");
	measure.hook(key, "the docking computer docked the ship");
	const gaugeBefore = await page.evaluate(
		() => window.__seelite.fuelCapacityLy,
	);
	const bought = await buyCandidate(page, "flex", found.candidateId);
	measure.hook(key, "the Equipment tab's BUY control");
	const gaugeAfter = await page.evaluate(() => window.__seelite.fuelCapacityLy);
	step(
		key,
		"buying the fuel tank fits it and raises the gauge",
		bought.fitted === true && gaugeAfter > gaugeBefore,
		`flex holds ${bought.module ?? "nothing"}${bought.reason ? ` (${bought.reason})` : ""}; fuel capacity ${gaugeBefore} → ${gaugeAfter} LY; ${bought.credits ?? "?"} Cr left`,
	);
	measure.met(key);
}

async function clauseMining() {
	const key = "mining";
	measure.start(key);
	const station =
		boot.stations.find((s) => s.type === "refinery" && !avoided.has(s.id)) ??
		boot.stations.find((s) => !avoided.has(s.id)) ??
		boot.stations[0];
	await dockAt(page, station.id);
	measure.hook(key, "the docking computer docked the ship");
	const stock = await page.evaluate(() => window.__dest.equipment("h1"));
	const rows = stock.rows.filter(
		(candidate) => candidate.kind === "mining-laser",
	);
	const row =
		rows.sort((a, b) => (a.locked?.rung ?? -1) - (b.locked?.rung ?? -1))[0] ??
		null;
	step(
		key,
		"a Mining Laser is listed for sale at the refinery",
		row !== null,
		`${stock.rows.length} row(s) in the h1 stock at ${station.name}: ${stock.rows.map((r) => r.kind).join(", ") || "none"}`,
	);
	const standing = await page.evaluate(() => window.__seelite.rungs());
	step(
		key,
		"the Mining Laser can be fitted",
		row.locked === null,
		row.locked
			? `locked at ${row.locked.ladder.toUpperCase()} ${row.locked.rung} (${row.locked.name}); the pilot stands on ${standing[row.locked.ladder]}, and the cheapest of ${rows.length} listed grade(s) is ${row.grade}`
			: `unlocked at ${row.grade}`,
	);
	throw new StepFailure(
		"mine ore, refine it and sell it",
		"the Mining Laser is buyable; this run carries no mining rig, so the clause was not flown",
	);
}

async function clauseLadder(key, ladder) {
	measure.start(key);
	const ledger = await readLedger(page);
	const rung = ledger.rungs[ladder];
	const banked = ledger.banked[ladder] ?? 0;
	const pending = ledger.pending[ladder] ?? 0;
	const reading = `rung ${rung}, banked ${banked}${pending ? ` + ${pending} unbanked` : ""}`;
	if (rung < 1)
		throw new StepFailure(
			`bank one rung on the ${ladder} ladder`,
			`${reading}; the run never reached rung 1`,
		);
	measure.note(key, `${reading} — one rung up`);
	measure.met(key);
}

async function clauseArc() {
	const key = "arc";
	measure.start(key);
	const systems = await nearbySystems(page, 6);
	let opening = { offer: null, reason: null };
	const searched = [];
	for (const system of systems) {
		if (opening.offer !== null) break;
		const jump = await jumpTo(page, system.systemIndex);
		measure.hook(key, "performJump");
		if (!jump.reached) continue;
		const live = await page.evaluate(() =>
			window.__seelite.world.system.contents.stations
				.filter((station) => station.type !== "outpost")
				.map((station) => ({ id: station.id, name: station.name })),
		);
		for (const station of live) {
			await dockAt(page, station.id);
			measure.hook(key, "the docking computer docked the ship");
			await openBoard(page);
			opening = await page.evaluate(() => window.__dest.arcOpening());
			searched.push(`${station.name}, ${system.name}`);
			if (opening.offer !== null) break;
		}
	}
	step(
		key,
		"a Board job's report station asks the arc's opening question",
		opening.offer !== null,
		opening.offer
			? `${opening.offer.id} (${opening.offer.family}) reports at ${opening.reportAt}`
			: `no Board at ${searched.length} station(s) (${searched.join("; ")}) had an offer whose report station opens an arc: ${opening.reason ?? "no offers"}`,
	);
	const offer = opening.offer;
	const first = await flyOffer(page, offer);
	measure.hook(key, "performJump");
	measure.hook(key, "the docking computer docked the ship");
	step(
		key,
		"reporting the opening job pays and offers the lead",
		first.status === "completed",
		`status ${first.status}, paid ${first.paid} Cr`,
	);
	let arc = await page.evaluate((id) => window.__dest.arcState(id), offer.id);
	step(
		key,
		"the report opens a pursuit at the question",
		arc !== null && arc.status === "open" && typeof arc.question === "string",
		arc ? `question "${arc.question}"` : "no arc on the journal",
	);
	const families = new Set([offer.family]);
	const arcSystems = new Set([Number(opening.reportAt.split(":")[0])]);
	let lastStep = null;
	for (let guard = 0; guard < 8 && arc?.status === "open"; guard++) {
		if (arc.current.kind !== "lead") break;
		const at = arc.current.requester.carrierKey;
		await flyToStation(page, at);
		measure.hook(key, "performJump");
		measure.hook(key, "the docking computer docked the ship");
		const bound = await page.evaluate(() => window.__dest.arcStep());
		step(
			key,
			`the lead's requester ${at} binds a step`,
			bound !== null,
			bound ? `${bound.offer.family} ${bound.offer.id}` : "no step bound there",
		);
		await openBoard(page);
		await boardRow(page, bound.offer.id).click();
		await settle(page);
		const details = await page.evaluate(
			() =>
				document.querySelector(
					"[data-live-station-console] [data-live-request-details]",
				)?.textContent ?? null,
		);
		const accepted = await acceptFromBoard(page, bound.offer.id);
		const status = await page.evaluate(
			(id) => window.__seelite.requests.byId[id]?.status ?? null,
			bound.offer.id,
		);
		step(
			key,
			`the bound step ${bound.offer.id} is accepted`,
			accepted.accepted === true && status === "accepted",
			`status ${status ?? "missing"}; ${accepted.accepted ? (accepted.message ?? "no message") : `no Accept control drawn on "${(details ?? "no details").slice(0, 220)}"`}`,
		);
		families.add(bound.offer.family);
		arcSystems.add(Number(bound.offer.reportAt.split(":")[0]));
		if (bound.offer.operand.kind === "target") {
			await page.evaluate(
				(target) => window.__dest.killCarrier(target),
				bound.offer.operand.carrierKey,
			);
			measure.hook(key, "__dest.killCarrier: the step's target was destroyed");
		}
		await flyToStation(page, bound.offer.reportAt);
		measure.hook(key, "performJump");
		measure.hook(key, "the docking computer docked the ship");
		await handOverAndReport(page, bound.offer.id);
		lastStep = bound.offer.id;
		arc = await page.evaluate((id) => window.__dest.arcState(id), offer.id);
	}
	step(
		key,
		"the arc is answered",
		arc?.status === "answered",
		arc
			? `status ${arc.status} after ${lastStep ?? "no step"}; ${families.size} famil${families.size === 1 ? "y" : "ies"} (${[...families].join(", ")}), ${arcSystems.size} system(s)`
			: "the pursuit vanished",
	);
	step(
		key,
		"the arc crossed at least two job families and two systems",
		families.size >= 2 && arcSystems.size >= 2,
		`${families.size} famil${families.size === 1 ? "y" : "ies"} (${[...families].join(", ")}), ${arcSystems.size} system(s) (${[...arcSystems].join(", ")})`,
	);
	measure.met(key);
}

const plan = [
	["offence", clauseOffence],
	["courier", clauseCourier],
	["procurement", clauseProcurement],
	["module", clauseModule],
	["mining", clauseMining],
	["salvage", clauseSalvage],
	["bounty", clauseBounty],
	["arc", clauseArc],
	["combat-rung", () => clauseLadder("combat-rung", "combat")],
	["trade-rung", () => clauseLadder("trade-rung", "trade")],
	["exploration-rung", () => clauseLadder("exploration-rung", "exploration")],
	["death", clauseDeath],
];

const waitOutHeat = async (key) => {
	const heat = await page.evaluate(() => {
		const g = window.__seelite;
		return {
			standing: g.legalStanding(),
			heat: g.trafficReadout().legal.heatNow,
		};
	});
	if (heat.standing !== "clean") await advanceClock(page, 7200);
	const after = await page.evaluate(() => {
		const g = window.__seelite;
		return {
			standing: g.legalStanding(),
			heat: g.trafficReadout().legal.heatNow,
		};
	});
	measure.hook(
		key,
		`standing ${heat.standing} (heat ${heat.heat}) → ${after.standing} (heat ${after.heat}) after two hours`,
	);
	return after;
};

try {
	let first = true;
	for (const [key, run] of plan) {
		if (!which(key)) continue;
		first = false;
		if (key === "courier" && measure.results.get("offence").status === "met")
			await waitOutHeat("courier");
		await run().catch((error) => fail(key, error));
	}
} finally {
	const text = formatResults(measure.results, {
		seed: boot.seed,
		system: `${boot.systemName} (${boot.system})`,
		station: boot.stations.find((s) => s.id === boot.stationId)?.name ?? "?",
		query: boot.query,
		ms: Date.now() - started,
		hooks: measure.hooks,
	});
	console.log(text);
	await browser.close();
	await server.close();
}

function fail(key, error) {
	if (error instanceof ClauseSkipped) measure.skipped(key, error);
	else if (error instanceof StepFailure) measure.failed(key, error);
	else measure.broken(key, error);
}
