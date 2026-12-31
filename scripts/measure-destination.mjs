#!/usr/bin/env node
import { waitForYardCommit } from "./lib/await-yard.mjs";
import { installDestinationHooks } from "./lib/destination-hooks.mjs";
import {
	acceptFromBoard,
	advanceClock,
	boardRow,
	buyGood,
	checkPlan,
	ClauseSkipped,
	createMeasure,
	dockAt,
	ensureDocked,
	findStock,
	flownRuns,
	flyOffer,
	flyToStation,
	formatResults,
	handOverAndReport,
	journalAction,
	journalRow,
	jumpTo,
	offerStatus,
	openBoard,
	openJournal,
	openMarket,
	readLedger,
	readOffers,
	StepFailure,
	sellersOf,
	sellHold,
	settle,
	splitCarrierKey,
	startMeasureServer,
	stationIdFor,
	useDockMode,
	workForCredits,
	workForRung,
	workHooks,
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

const plan = [
	["offence", clauseOffence],
	["courier", clauseCourier],
	["procurement", clauseProcurement],
	["module", clauseModule],
	["bounty", clauseBounty],
	["mining", clauseMining],
	["salvage", clauseSalvage],
	["arc", clauseArc],
	["combat-rung", () => clauseLadder("combat-rung", "combat")],
	["trade-rung", () => clauseLadder("trade-rung", "trade")],
	["exploration-rung", () => clauseLadder("exploration-rung", "exploration")],
	["death", clauseDeath],
];

checkPlan(plan);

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

const dock = async (key, stationId) => {
	const docked = await dockAt(page, stationId);
	measure.hook(key, docked.hook);
	return docked;
};

const fly = async (key, carrierKey) => {
	const flown = await flyToStation(page, carrierKey);
	if (flown.jump.jumped) measure.hook(key, "performJump");
	measure.hook(key, flown.dock.hook);
	return flown;
};

const hop = async (key, systemIndex) => {
	const jump = await jumpTo(page, systemIndex);
	if (jump.jumped) measure.hook(key, "performJump");
	return jump;
};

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
	await fly(key, `${boot.system}:${home}`);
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
	if (result.flown) {
		if (result.flown.jump.jumped) measure.hook(key, "performJump");
		measure.hook(key, "launch, with the traversal skipped");
		measure.hook(key, result.flown.dock.hook);
	}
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
		const jump = await hop(key, system.systemIndex);
		if (!jump.reached) continue;
		const live = await page.evaluate(() =>
			window.__seelite.world.system.contents.stations
				.filter((station) => station.type !== "outpost")
				.map((station) => ({ id: station.id, name: station.name })),
		);
		for (const station of live) {
			await dock(key, station.id);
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
	const taken = await acceptFromBoard(page, found.id);
	const accepted = await offerStatus(page, found.id);
	step(
		key,
		"the Procurement order is accepted",
		accepted?.status === "accepted",
		`status ${accepted?.status ?? "missing"}; ${taken.accepted ? (taken.message ?? "accepted") : "no Accept control drawn"}`,
	);
	const bought = await buyForOrder(key, found);
	step(
		key,
		`the order's ${found.operand.tonnes} t of ${found.operand.goodName} is bought and carried`,
		bought.held >= found.operand.tonnes &&
			bought.purchased >= found.operand.tonnes,
		`the hold carries ${bought.held} t of ${found.operand.goodName} against ${found.operand.tonnes} t wanted; ${bought.purchased} t bought across ${bought.stops.length} stop(s); ${bought.stops.map((stop) => `${stop.at}: ${stop.bought} t (shelf ${stop.listed ? "listed" : "not listed"})`).join("; ")}`,
	);
	const before = (await readLedger(page)).credits;
	const settled = await handOverAndReport(page, found.id);
	const after = (await readLedger(page)).credits;
	step(
		key,
		"reporting the Procurement cargo pays its reward",
		settled?.status === "completed" &&
			Math.abs(after - before - found.rewardCr) < 0.02,
		`status ${settled?.status ?? "missing"}, ${before} → ${after} Cr against ${found.rewardCr} Cr`,
	);
	measure.met(key);
}

async function buyForOrder(key, offer) {
	const good = offer.operand.goodName;
	const want = offer.operand.tonnes;
	const held = () =>
		page.evaluate(
			(name) =>
				Math.round((window.__seelite.commander.cargo[name] ?? 0) * 1000) / 1000,
			good,
		);
	const stops = [];
	const berth = () =>
		page.evaluate(() => {
			const g = window.__seelite;
			const id = g.dock.stationId;
			return {
				system: g.world.system.record.index,
				station: id,
				local:
					g.world.system.contents.stations.find((s) => s.id === id)
						?.localCarrierId ?? id,
			};
		});
	const here = await berth();
	await openMarket(page);
	stops.push({
		at: "the posting station",
		...(await buyGood(page, good, want)),
	});
	if ((await held()) < want) {
		for (const seller of (await sellersOf(page, good, { limit: 4 })).filter(
			(entry) =>
				entry.systemIndex !== here.system || entry.stationId !== here.station,
		)) {
			await fly(key, `${seller.systemIndex}:${seller.localCarrierId}`);
			await openMarket(page);
			stops.push({
				at: `${seller.stationName}, ${seller.systemName}`,
				...(await buyGood(page, good, want - (await held()))),
			});
			if ((await held()) >= want) break;
		}
	}
	const ending = await berth();
	if (offer.reportAt !== `${ending.system}:${ending.local}`)
		await fly(key, offer.reportAt);
	return {
		held: await held(),
		purchased: stops.reduce((sum, stop) => sum + (stop.bought ?? 0), 0),
		want,
		stops,
	};
}

async function fulfil(key, offer) {
	if (offer.operand.kind === "target") {
		await page.evaluate(
			(target) => window.__dest.killCarrier(target),
			offer.operand.carrierKey,
		);
		measure.hook(key, "__dest.killCarrier: the job's target was destroyed");
	}
	if (offer.operand.entrusted === false) await buyForOrder(key, offer);
	else await fly(key, offer.reportAt);
}

async function flyAnyOffer(key, offer) {
	const before = (await readLedger(page)).credits;
	const taken = await acceptFromBoard(page, offer.id);
	const status = await offerStatus(page, offer.id);
	if (status?.status !== "accepted")
		return {
			accepted: false,
			status: status?.status ?? "missing",
			paid: 0,
			before,
			message: taken.message ?? null,
		};
	await fulfil(key, offer);
	const settled = await handOverAndReport(page, offer.id);
	const after = (await readLedger(page)).credits;
	return {
		accepted: true,
		status: settled?.status ?? "missing",
		paid: Math.round((after - before) * 100) / 100,
		before,
		rewardCr: offer.rewardCr,
	};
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
	const jump = await hop(key, plan.nearest.systemIndex);
	step(
		key,
		`the pilot reaches ${plan.nearest.systemName}, where the wreck is lost`,
		jump.reached,
		`jump to ${plan.nearest.systemIndex} ended in ${jump.index}${jump.notice ? `: ${jump.notice}` : ""}`,
	);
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
	await dock(key, home.stationId);
	await openBoard(page);
	const offers = await readOffers(page);
	const offer = offers.find((o) => o.family === "salvage");
	step(
		key,
		"the posting station's Board lists the Salvage job",
		offer !== undefined,
		`${familiesOf(offers)} posted at ${plan.nearest.systemName}'s losing station`,
	);
	await openBoard(page);
	const accepted = await acceptFromBoard(page, offer.id);
	const taken = await offerStatus(page, offer.id);
	step(
		key,
		"the Salvage job is accepted at its posting station",
		taken?.status === "accepted",
		`status ${taken?.status ?? "missing"} after ${accepted.accepted ? "the Accept control" : `no Accept control (${accepted.message ?? "no message"})`}`,
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 60 * 1800 && g.dockPhase !== "flying"; i++) {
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
	await dock(key, home.stationId);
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
	const others = await sellHold(page);
	if (Object.keys(others.before).length > 0)
		measure.hook(
			key,
			`the wreck's other goods were sold at the Market (${JSON.stringify(others.before)} → ${JSON.stringify(others.after)})`,
		);
	measure.met(key);
}

async function clauseBounty() {
	const key = "bounty";
	measure.start(key);
	let looked = await findStock(page, {
		kinds: ["long-range-scanner"],
		slots: ["flex", "i1", "i2", "i3", "i4"],
		systems: 10,
	});
	if (looked.found === null) {
		await advanceClock(page, 1800);
		measure.hook(key, "the clock advanced one market epoch for a fresh stock");
		looked = await findStock(page, {
			kinds: ["long-range-scanner"],
			slots: ["flex", "i1", "i2", "i3", "i4"],
			systems: 10,
		});
	}
	const found = looked.found;
	step(
		key,
		"a station sells the Long-Range Scanner",
		found !== null,
		found
			? `${found.stationName} (${found.systemName}) lists ${found.candidateId} for ${found.priceCr} Cr in ${found.slot}`
			: `no sellable row in ${looked.searched.length} station stock(s) searched: ${looked.searched.slice(0, 4).join("; ") || "none lists one"}`,
	);
	const bought = await clauseBuy(key, {
		at: `${found.systemIndex}:${found.stationId}`,
		slot: found.slot,
		wanted: (row) => row.kind === "long-range-scanner",
	});
	step(
		key,
		"the Long-Range Scanner is bought and fitted",
		bought.fitted === true,
		`slot ${found.slot} holds ${bought.module ?? "nothing"}${bought.reason ? ` (${bought.reason})` : ""}; ${bought.credits ?? "?"} Cr left`,
	);
	const hunt = await findRelaySystem(key, boot);
	step(
		key,
		"a system in reach has an active relay to hunt",
		hunt.relay === true,
		`${hunt.systemName} (${hunt.systemIndex}): relay ${hunt.relay ? "active" : "not active"}`,
	);
	await fly(key, `${hunt.systemIndex}:${hunt.stationId}`);
	await openBoard(page);
	const offers = await readOffers(page);
	const offer = offers.find((o) => o.family === "bounty");
	step(
		key,
		"a lawful station posts a Bounty the pilot can accept",
		offer !== undefined,
		`${familiesOf(offers)} on the Board at ${hunt.systemName}`,
	);
	const accepted = await acceptFromBoard(page, offer.id);
	const taken = await offerStatus(page, offer.id);
	step(
		key,
		"the Bounty is accepted",
		taken?.status === "accepted",
		`status ${taken?.status ?? "missing"}; ${accepted.accepted ? (accepted.message ?? "accepted") : `no Accept control drawn (${accepted.message ?? "no message"})`}`,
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
	const ready = await offerStatus(page, offer.id);
	step(
		key,
		"the kill readies the Bounty to report",
		ready?.status === "ready-to-report",
		`status ${ready?.status ?? "missing"}`,
	);
	await dock(key, await stationIdFor(page, offer.reportAt));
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

async function findRelaySystem(key, boot) {
	const systems = await nearbySystems(page, 16);
	const ordered = [
		...(systems.find((s) => s.systemIndex === boot.system)
			? [systems.find((s) => s.systemIndex === boot.system)]
			: []),
		...systems.filter((s) => s.systemIndex !== boot.system),
	];
	for (const system of ordered) {
		if (!(await hop(key, system.systemIndex)).reached) continue;
		const stationId =
			system.stations.find((s) => s.type === "trade")?.stationId ??
			system.stations[0]?.stationId ??
			null;
		if (stationId === null) continue;
		await dock(key, stationId);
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
		systemName: `none of ${ordered.length} system(s) in reach`,
		stationId: null,
	};
}

async function drawnRow(slot, wanted, onEpoch) {
	for (let epoch = 0; ; epoch++) {
		const stock = await page.evaluate(
			(slot) => window.__dest.equipment(slot),
			slot,
		);
		const row = stock.rows
			.filter((row) => row.locked === null && wanted(row))
			.sort((a, b) => a.priceCr - b.priceCr)[0];
		if (row || epoch === 6) return { row: row ?? null, rows: stock.rows };
		await advanceClock(page, 1800);
		onEpoch("for a fresh stock");
	}
}

async function fundAndBuy({
	at,
	slot,
	wanted,
	travel,
	onEpoch,
	onWork,
	onBuy,
	rounds,
}) {
	let worked = 0;
	for (let attempt = 0; ; attempt++) {
		const docked = await page.evaluate(() => {
			const g = window.__seelite;
			if (g.dockPhase !== "docked") return null;
			const station = g.world.system.contents.stations.find(
				(s) => s.id === g.dock.stationId,
			);
			return `${g.world.system.record.index}:${station?.localCarrierId}`;
		});
		if (docked !== at) await travel(at);
		const { row, rows } = await drawnRow(slot, wanted, onEpoch);
		if (!row)
			return {
				fitted: false,
				row,
				worked,
				reason: `no unlocked row is drawn; the slot's stock is ${JSON.stringify(rows)}`,
			};
		const { credits } = await readLedger(page);
		if (credits >= row.priceCr) {
			const bought = await buyDrawn(slot, row.id);
			if (bought.clicked) onBuy();
			if (!bought.refused || attempt === 3) return { ...bought, row, worked };
			await advanceClock(page, 1800);
			onEpoch(`past a refused purchase (${bought.reason})`);
			continue;
		}
		const short = {
			fitted: false,
			row,
			worked,
			credits,
			reason: `${row.id} costs ${row.priceCr} Cr and the pilot carries ${credits} Cr after ${worked} job run(s)`,
		};
		if (attempt === 3) return short;
		const work = await workForCredits(page, row.priceCr, { rounds });
		worked += flownRuns(work.rounds);
		onWork(work);
		if (!work.reached)
			return {
				...short,
				worked,
				credits: work.credits,
				reason: `${row.id} costs ${row.priceCr} Cr and the pilot carries ${work.credits} Cr after ${worked} job run(s)`,
			};
	}
}

const clauseBuy = (key, purchase) =>
	fundAndBuy({
		...purchase,
		travel: (at) => fly(key, at),
		onEpoch: (why) =>
			measure.hook(key, `the clock advanced one market epoch ${why}`),
		onWork: (work) => {
			for (const line of workHooks(work.rounds, "to pay for the module"))
				measure.hook(key, line);
		},
		onBuy: () => measure.hook(key, "the Equipment tab's BUY control"),
	});

async function buyDrawn(slot, candidateId) {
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
		return {
			fitted: false,
			refused: true,
			reason: `the preview of ${candidateId} draws no BUY control: ${await page.evaluate(
				() =>
					document.querySelector(
						"[data-live-outfit-preview] .lc-station-locked",
					)?.textContent ?? "no refusal sentence",
			)}`,
		};
	await buy.first().click();
	await waitForYardCommit(page);
	await settle(page);
	return page.evaluate((slot) => {
		const g = window.__seelite;
		const fitted = g.commander.loadout?.[slot] ?? null;
		return {
			clicked: true,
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
	const home = await hop(key, boot.system);
	step(
		key,
		"the pilot is back in the boot system",
		home.reached,
		`jump to ${boot.system} ended in ${home.index}${home.notice ? `: ${home.notice}` : ""}`,
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 60 * 1800 && g.dockPhase !== "flying"; i++) {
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
	try {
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
		let warm = await page.evaluate(() => window.__dest.warmTraffic(300));
		const tried = [`${warm.warm}/${warm.candidates} warmed in ${boot.system}`];
		if (!warm.ready) {
			for (const system of (await nearbySystems(page, 3)).filter(
				(entry) => entry.systemIndex !== boot.system,
			)) {
				if (!(await hop(key, system.systemIndex)).reached) {
					tried.push(`the jump to ${system.systemIndex} did not arrive`);
					continue;
				}
				await page.evaluate(() => {
					const g = window.__seelite;
					for (let i = 0; i < 60 * 1800 && g.dockPhase !== "flying"; i++) {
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
			"a Clean carrier is found where a lawful berth can hear it",
			search.found !== null,
			search.found
				? `${search.found.key} is ${search.found.km.toFixed(0)} km from ${search.found.stationId}; in earshot of ${(search.found.heard ?? []).join(", ") || "no berth"}`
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
		const heard = search.found?.heard ?? [];
		const filed = new Set(witnesses.map((station) => station.localCarrierId));
		const earshot = new Set(
			heard.map((keyName) => splitCarrierKey(keyName).localCarrierId),
		);
		const outside = witnesses.filter(
			(station) => !earshot.has(station.localCarrierId),
		);
		step(
			key,
			"every berth in earshot answers the offence, and no berth outside it does",
			heard.length > 0 &&
				[...earshot].every((local) => filed.has(local)) &&
				outside.length === 0 &&
				law.standing !== "clean",
			`in earshot: ${heard.join(", ") || "none"}; filed: ${witnesses.map((s) => s.id).join(", ") || "none"} of ${law.stations.length} berth(s); outside earshot that filed: ${outside.map((s) => s.id).join(", ") || "none"}; standing ${law.standing}, heat ${law.heat}`,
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
	const docked = await ensureDocked(page);
	if (docked) measure.hook(key, docked.hook);
	const freed = await sellHold(page);
	if (Object.keys(freed.before).length > 0)
		measure.hook(
			key,
			`the hold was sold down at the Market (${JSON.stringify(freed.before)} → ${JSON.stringify(freed.after)})`,
		);
	const room = await page.evaluate(() => window.__dest.hold());
	const offers = (await openBoard(page)) ? await readOffers(page) : [];
	const cargoOffer = offers.find(
		(offer) =>
			(offer.family === "courier" || offer.family === "procurement") &&
			offer.operand?.entrusted !== false &&
			offer.operand.tonnes <= room.free,
	);
	step(
		key,
		"a cargo job that fits the hold is taken so the death has something to cost",
		cargoOffer !== undefined,
		`${offers.length} offer(s) on the docked Board: ${familiesOf(offers)}; ${room.free} t free of ${room.capacity} t (hold ${JSON.stringify(room.cargo)})`,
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
		for (let i = 0; i < 60 * 1800 && g.dockPhase !== "flying"; i++) {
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
	const seen = await reloaded;
	if (!seen) {
		const stuck = await page.evaluate(() => {
			const g = window.__seelite;
			return {
				dead: g.dead,
				hull: Math.round(g.condition.hull * 10) / 10,
				phase: g.dockPhase,
				clockHeld: g.clockHeld,
				overlay: g.commanderOverlay?.isOpen?.() ?? null,
				fault: g.saveFault ?? null,
				notice:
					document.querySelector("[data-death-frame]")?.textContent ?? null,
			};
		});
		throw new StepFailure(
			"the hull reaching zero reloads the page",
			`no load event in 30 s: ${JSON.stringify(stuck)}`,
		);
	}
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
	const here = await page.evaluate(() => ({
		system: window.__seelite.world.system.record.index,
		systemName: window.__seelite.world.system.record.name,
		stations: window.__seelite.world.system.contents.stations
			.filter((station) => station.type !== "outpost")
			.map((station) => ({
				id: station.id,
				name: station.name,
				localCarrierId: station.localCarrierId,
			})),
	}));
	const stations = here.stations;
	let found = null;
	for (const station of stations) {
		if (avoided.has(station.id)) continue;
		await dock(key, station.id);
		const stock = await page.evaluate(() => window.__dest.equipment("flex"));
		const rows = stock.rows.filter(
			(candidate) =>
				candidate.kind === "fuel-tank" &&
				candidate.locked === null &&
				candidate.grade === "E",
		);
		if (rows.length === 0) continue;
		found = {
			systemIndex: here.system,
			stationId: station.id,
			localCarrierId: station.localCarrierId,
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
			: `${stations.length} station(s) in ${here.systemName}: none lists an unlocked fuel tank`,
	);
	const gaugeBefore = await page.evaluate(
		() => window.__seelite.fuelCapacityLy,
	);
	const bought = await clauseBuy(key, {
		at: `${found.systemIndex}:${found.localCarrierId}`,
		slot: "flex",
		wanted: (row) => row.kind === "fuel-tank" && row.grade === "E",
	});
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
	const reach = await page.evaluate(() => window.__dest.fieldSystems(10));
	const mineable = reach.filter(
		(entry) => entry.charted && entry.refineryId !== null,
	);
	step(
		key,
		"a system in reach has a charted field and a refinery",
		mineable.length > 0,
		`${mineable.length} of the nearest ${reach.length} system(s) carry both: ${reach.map((entry) => `${entry.systemName} (field ${entry.charted}, refinery ${entry.refineryName ?? "none"})`).join("; ")}`,
	);
	const gate = await page.evaluate(async () => {
		const { gateOf, RUNG_NAMES } = await import("/src/ladder.ts");
		const gate = gateOf("Mining Laser");
		return gate ? { ...gate, name: RUNG_NAMES[gate.ladder][gate.rung] } : null;
	});
	let ledger = await readLedger(page);
	if (ledger.rungs[gate.ladder] < gate.rung) {
		const work = await workForRung(page, gate.ladder, gate.rung);
		for (const line of workHooks(
			work.rounds,
			"to reach the rung the Mining Laser is gated on",
		))
			measure.hook(key, line);
		step(
			key,
			`the pilot works the ${gate.ladder} ladder to rung ${gate.rung} (${gate.name})`,
			work.reached,
			`rung ${ledger.rungs[gate.ladder]} at ${Math.round(ledger.banked[gate.ladder])} Cr banked → rung ${work.ledger.rungs[gate.ladder]} at ${Math.round(work.ledger.banked[gate.ladder])} Cr after ${flownRuns(work.rounds)} job run(s), ${work.ledger.credits} Cr in the wallet`,
		);
		ledger = work.ledger;
	}
	let looked = await findStock(page, {
		kinds: ["mining-laser"],
		slots: ["h1"],
		systems: 16,
	});
	for (let epoch = 0; epoch < 6 && looked.found === null; epoch++) {
		await advanceClock(page, 1800);
		measure.hook(key, "the clock advanced one market epoch for a fresh stock");
		looked = await findStock(page, {
			kinds: ["mining-laser"],
			slots: ["h1"],
			systems: 16,
		});
	}
	const laser = looked.found;
	step(
		key,
		"a station in reach sells a Mining Laser the courier's hardpoint takes",
		laser !== null,
		laser
			? `${laser.stationName} (${laser.systemName}) lists ${laser.candidateId} in ${laser.slot} for ${laser.priceCr} Cr`
			: `no sellable row in ${looked.searched.length} station stock(s): ${looked.searched.slice(0, 4).join("; ") || "none lists one"}`,
	);
	step(
		key,
		`the Mining Laser is not locked at ${gate.ladder} rung ${gate.rung} (${gate.name})`,
		laser.locked === null,
		laser.locked
			? `locked at ${laser.locked.ladder.toUpperCase()} ${laser.locked.rung} (${laser.locked.name}); the pilot stands on ${ledger.rungs[laser.locked.ladder]}`
			: `unlocked at grade ${laser.grade}`,
	);
	const bought = await clauseBuy(key, {
		at: `${laser.systemIndex}:${laser.stationId}`,
		slot: laser.slot,
		wanted: (row) => row.kind === "mining-laser",
	});
	step(
		key,
		"the Mining Laser is bought and fitted",
		bought.fitted === true,
		`${laser.slot} holds ${bought.module ?? "nothing"}${bought.reason ? ` (${bought.reason})` : ""} at ${laser.stationName}; ${bought.credits ?? "?"} Cr left`,
	);
	const mine = mineable[0];
	const jump = await hop(key, mine.systemIndex);
	step(
		key,
		`the pilot flies to ${mine.systemName}, a system with a charted field and a refinery`,
		jump.reached && jump.index === mine.systemIndex,
		`jump to ${mine.systemIndex} ended in ${jump.index}${jump.notice ? `: ${jump.notice}` : ""}`,
	);
	const mined = await page.evaluate(() => window.__dest.mineOre(5));
	measure.hook(
		key,
		"__dest.mineOre: the ship was stood off the rock's face and placed at each fragment",
	);
	step(
		key,
		"the laser surveys a rock and cuts ore out of it",
		mined.launched === true && mined.surveyed === true && mined.released >= 1,
		`${mined.fields} field(s) in ${mined.systemName ?? "the system"}, profile ${mined.profile ?? "none"}; rock ${mined.rockId ?? "none"} (${mined.radiusKm ?? 0} km, surface ${mined.surfaceT ?? 0} t, deep ${mined.deepT ?? 0} t) surveyed ${mined.surveyed}, released ${mined.released ?? 0} t, taken ${mined.taken ?? 0}`,
	);
	const ore = mined.oreName;
	step(
		key,
		"the cut ore is scooped into the hold",
		ore !== null && (mined.hold?.[ore] ?? 0) > 0,
		`hold ${JSON.stringify(mined.hold ?? {})}`,
	);
	const refinery = await page.evaluate(() => {
		const station = window.__seelite.world.system.contents.stations.find(
			(candidate) => candidate.type === "refinery",
		);
		return station
			? {
					id: station.id,
					name: station.name,
					local: station.localCarrierId,
				}
			: null;
	});
	step(
		key,
		"the system the pilot mined in has a refinery to work the ore",
		refinery !== null,
		refinery
			? `${refinery.name} in ${mined.systemName ?? mine.systemName}`
			: `no refinery in ${mined.systemName ?? mine.systemName}`,
	);
	await dock(key, refinery.id);
	const online = await page.evaluate(() => window.__dest.refineryReady());
	if (online.waitedS > 0)
		measure.hook(
			key,
			`the clock advanced ${(online.waitedS / 3600).toFixed(1)} h to the end of the refinery outage`,
		);
	step(
		key,
		"the refinery is online",
		online.operational === true,
		`${online.stationName}: operational ${online.operational}`,
	);
	const tonnes = Math.min(5, Math.floor(mined.hold[ore] ?? 0));
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.stationConsoleTab = "Refinery";
		g.stationConsoleRevision++;
		g.updateCockpit();
	});
	const refineryTab = page.locator('[data-live-station-tab="Refinery"]');
	if ((await refineryTab.count()) > 0) await refineryTab.click();
	await settle(page);
	await page.locator("[data-live-refinery-tonnes]").fill(String(tonnes));
	await page.locator('[data-live-refinery-action="quote"]').click();
	await settle(page);
	const fee = await page
		.locator("[data-live-refinery-fee]")
		.innerText()
		.catch(() => null);
	await page.locator('[data-live-refinery-action="submit"]').click();
	await page
		.waitForFunction(
			() => {
				const g = window.__seelite;
				const context = g.dockedStationContext();
				const queue = context
					? g.commerceWorld.galaxies[context.galaxyIndex]?.refineries?.[
							context.stationKey
						]
					: null;
				return (queue?.jobs.length ?? 0) >= 1 && g.refinerySaving === false;
			},
			null,
			{ timeout: 30000 },
		)
		.catch(() => {});
	const queued = await page.evaluate(() => {
		const g = window.__seelite;
		g.stationConsoleRevision++;
		g.updateCockpit();
		const view = g.stationConsoleState()?.refinery ?? null;
		const context = g.dockedStationContext();
		const queue = context
			? g.commerceWorld.galaxies[context.galaxyIndex]?.refineries?.[
					context.stationKey
				]
			: null;
		const job = queue?.jobs?.[0] ?? null;
		return {
			jobs: view?.jobs?.length ?? null,
			work: job?.work ?? null,
			hold: { ...g.commander.cargo },
			notice: g.refineryNotice ?? null,
			stationKey: context?.stationKey ?? null,
			queues: context
				? Object.keys(
						g.commerceWorld.galaxies[context.galaxyIndex]?.refineries ?? {},
					)
				: [],
		};
	});
	step(
		key,
		"the refinery takes the ore into a paid queue job",
		queued.jobs >= 1 && (queued.hold[ore] ?? 0) < (mined.hold[ore] ?? 0),
		`${tonnes} t of ${ore} for a ${fee ?? "?"} fee left the hold (${JSON.stringify(queued.hold)}); queue ${queued.jobs} job(s), ${Math.round(queued.work ?? 0)} s of work ahead at ${queued.stationKey ?? "no station"}; notice ${JSON.stringify(queued.notice)}; queues ${JSON.stringify(queued.queues)}`,
	);
	await advanceClock(page, Math.ceil((queued.work ?? 0) + 600));
	measure.hook(
		key,
		`the clock advanced ${(((queued.work ?? 0) + 600) / 60).toFixed(0)} min for the refinery to finish`,
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		g.refineryView = "jobs";
		g.stationConsoleRevision++;
		g.updateCockpit();
	});
	const collectTab = page.locator('[data-live-refinery-action="view-jobs"]');
	if ((await collectTab.count()) > 0) await collectTab.click();
	await settle(page);
	const collect = page.locator("[data-live-refinery-collect]").first();
	const product = (await collect.count())
		? await collect.getAttribute("data-live-refinery-collect")
		: null;
	const offerable =
		product !== null && (await collect.isEnabled().catch(() => false));
	const jobRows = await page.evaluate(() =>
		[...document.querySelectorAll("[data-live-refinery-job]")].map(
			(row) => row.textContent ?? "",
		),
	);
	step(
		key,
		"the finished job offers a whole unit of its output for collection",
		offerable,
		product
			? `${product} is ${offerable ? "collectable" : "not collectable yet"}; jobs: ${JSON.stringify(jobRows)}`
			: `no COLLECT control drawn on the Jobs view; jobs: ${JSON.stringify(jobRows)}`,
	);
	await collect.click();
	await page.waitForFunction(() => window.__seelite.refinerySaving === false, {
		timeout: 30000,
	});
	const collected = await page.evaluate(
		(name) => ({ ...window.__seelite.commander.cargo }),
		product,
	);
	step(
		key,
		"the refined product is collected into the hold",
		(collected[product] ?? 0) > 0,
		`hold ${JSON.stringify(collected)}`,
	);
	const saleBefore = (await readLedger(page)).credits;
	await openMarket(page);
	const sell = page.locator(
		`[data-live-market-row="${product}"] [data-live-station-action="sell-commodity"]`,
	);
	if ((await sell.count()) > 0) {
		await sell.first().click();
		await settle(page);
	}
	const saleAfter = (await readLedger(page)).credits;
	step(
		key,
		`the refined ${product} sells at the Market`,
		saleAfter > saleBefore,
		`${saleBefore} → ${saleAfter} Cr at ${refinery.name}'s market`,
	);
	measure.met(key);
}

async function clauseLadder(key, ladder) {
	measure.start(key);
	const ledger = await readLedger(page);
	const first = await page.evaluate(async (name) => {
		const { threshold, RUNG_NAMES } = await import("/src/ladder.ts");
		return { need: threshold(name, 1), name: RUNG_NAMES[name][1] };
	}, ladder);
	const rung = ledger.rungs[ladder];
	const banked = ledger.banked[ladder] ?? 0;
	const pending = ledger.pending[ladder] ?? 0;
	const reading = `rung ${rung}, banked ${Math.round(banked * 10) / 10}${pending ? ` + ${Math.round(pending * 10) / 10} unbanked` : ""}; rung 1 (${first.name}) costs ${Math.round(first.need * 10) / 10}`;
	if (rung < 1)
		throw new StepFailure(
			`bank one rung on the ${ladder} ladder`,
			`${reading}; the run never reached it`,
		);
	measure.note(key, `${reading} — one rung up`);
	measure.met(key);
}

async function giveUpPursuits(key) {
	const live = await page.evaluate(() =>
		Object.entries(window.__seelite.commanderRecord().requests?.arcsById ?? {})
			.filter(([, arc]) => arc.status === "open" || arc.status === "dormant")
			.map(([id]) => id),
	);
	if (live.length === 0) return;
	if (!(await openJournal(page))) throw new Error("no Journal tab");
	for (const id of live) {
		await journalAction(page, "drop-arc", id).first().click();
		await settle(page);
	}
	measure.hook(
		key,
		`${live.length} pursuit(s) earlier jobs had opened were given up on the Journal`,
	);
}

async function clauseArc() {
	const key = "arc";
	measure.start(key);
	const docked = await ensureDocked(page);
	if (docked) measure.hook(key, docked.hook);
	const freed = await sellHold(page);
	if (Object.keys(freed.before).length > 0)
		measure.hook(
			key,
			`the hold was sold down at the Market (${JSON.stringify(freed.before)} → ${JSON.stringify(freed.after)})`,
		);
	await giveUpPursuits(key);
	const systems = await nearbySystems(page, 6);
	let opening = { offer: null, reason: null };
	let arc = null;
	let completed = false;
	const searched = [];
	const tried = [];
	const settledOn = () => arc?.status === "open" || tried.length === 4;
	for (const system of systems) {
		if (settledOn()) break;
		const jump = await hop(key, system.systemIndex);
		if (!jump.reached) continue;
		const live = await page.evaluate(() =>
			window.__seelite.world.system.contents.stations
				.filter((station) => station.type !== "outpost")
				.map((station) => ({ id: station.id, name: station.name })),
		);
		for (const station of live) {
			if (settledOn()) break;
			if (!(await hop(key, system.systemIndex)).reached) break;
			await dock(key, station.id);
			await openBoard(page);
			opening = await page.evaluate(() => window.__dest.arcOpening());
			searched.push(`${station.name}, ${system.name}`);
			if (opening.offer === null) continue;
			const { id, family } = opening.offer;
			const first = await flyAnyOffer(key, opening.offer);
			completed ||= first.status === "completed";
			arc = await page.evaluate((id) => window.__dest.arcState(id), id);
			tried.push(
				`the ${family} job ${id}, reported at ${opening.reportAt}: status ${first.status}, paid ${first.paid} Cr, ${arc ? `pursuit ${arc.status}` : "no pursuit"}`,
			);
		}
	}
	step(
		key,
		"a Board job's report station asks the arc's opening question",
		tried.length > 0,
		tried.length > 0
			? tried.join("; ")
			: `no Board at ${searched.length} station(s) (${searched.join("; ")}) had an offer whose report station opens an arc: ${opening.reason ?? "no offers"}`,
	);
	step(
		key,
		"reporting the opening job pays and offers the lead",
		completed,
		tried.join("; "),
	);
	step(
		key,
		"the report opens a pursuit at the question",
		arc?.status === "open" && typeof arc.question === "string",
		arc?.question ? `question "${arc.question}"` : tried.join("; "),
	);
	const offer = opening.offer;
	const families = new Set([offer.family]);
	const arcSystems = new Set([Number(opening.reportAt.split(":")[0])]);
	let lastStep = null;
	for (let guard = 0; guard < 8 && arc?.status === "open"; guard++) {
		if (arc.current.kind !== "lead") break;
		const at = arc.current.requester.carrierKey;
		await fly(key, at);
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
		await fulfil(key, bound.offer);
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

async function prepare() {
	const log = [];
	const hooks = new Set();
	const say = (line) => log.push(line);
	let looked = await findStock(page, {
		kinds: ["docking-computer"],
		slots: ["u1", "u2", "u3"],
		systems: 12,
	});
	if (looked.found === null) {
		await advanceClock(page, 1800);
		hooks.add("the clock advanced one market epoch for a fresh stock");
		looked = await findStock(page, {
			kinds: ["docking-computer"],
			slots: ["u1", "u2", "u3"],
			systems: 12,
		});
	}
	const found = looked.found;
	if (found === null) {
		say(
			`no docking computer a courier's utility slots take is on sale at ${looked.searched.length} station stock(s) in reach; every berth this run enters is hand-flown (${[...hooks].join(", ") || "no other stand-in"})`,
		);
		return { lines: log, bought: false };
	}
	const bought = await fundAndBuy({
		at: `${found.systemIndex}:${found.stationId}`,
		slot: found.slot,
		wanted: (row) => row.kind === "docking-computer",
		rounds: 24,
		travel: async (at) => {
			const flown = await flyToStation(page, at);
			if (flown.jump.jumped) hooks.add("performJump");
			hooks.add(flown.dock.hook);
		},
		onEpoch: (why) => hooks.add(`the clock advanced one market epoch ${why}`),
		onWork: (work) => {
			for (const line of workHooks(
				work.rounds,
				"to pay for it, every berth hand-flown",
			))
				hooks.add(line);
		},
		onBuy: () => hooks.add("the Equipment tab's BUY control"),
	});
	const fitted = await page.evaluate(() => window.__seelite.hasDockingComputer);
	if (fitted) useDockMode("computer");
	say(
		`docking computer ${fitted ? "bought" : "not fitted"}: ${found.candidateId} in ${found.slot} at ${found.stationName} (${found.systemName}) for ${bought.row?.priceCr ?? found.priceCr} Cr${bought.reason ? ` (${bought.reason})` : ""}, ${bought.credits ?? "?"} Cr left; berths before it were hand-flown, berths after it ${fitted ? "by computer" : "hand-flown too"} (${[...hooks].join(", ")})`,
	);
	return { lines: log, bought: fitted };
}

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

let preparation = {
	lines: ["the run did not reach its preparation"],
	bought: false,
};
try {
	preparation = await prepare().catch((error) => ({
		lines: [
			`the docking computer preparation threw: ${String(error).slice(0, 200)}`,
		],
		bought: false,
	}));
	for (const [key, run] of plan) {
		if (!which(key)) continue;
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
		preparation: preparation.lines,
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
