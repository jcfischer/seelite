// A default-layout probe (#381 D11): the New game form is walked with Enter and ArrowDown by name — https://github.com/jcfischer/seelite/issues/381
import { createServer } from "vite";
import { freePort } from "./free-port.mjs";
import { publicUrl } from "./game-url.mjs";

export class BootFailure extends Error {}

export class StepFailure extends Error {
	constructor(step, reading) {
		super(`${step}: ${reading}`);
		this.step = step;
		this.reading = reading;
	}
}

export class ClauseSkipped extends Error {
	constructor(needed) {
		super(needed);
		this.needed = needed;
	}
}

export async function startMeasureServer(origin = process.env.PROBE_ORIGIN) {
	if (origin) return { url: origin, close: async () => {} };
	const server = await createServer({
		server: {
			port: await freePort(),
			strictPort: true,
			host: "127.0.0.1",
			open: false,
		},
		logLevel: "warn",
	});
	await server.listen();
	const url = server.resolvedUrls?.local?.[0];
	if (!url) throw new Error("the dev server started but reported no URL");
	return { url: url.replace(/\/$/, ""), close: () => server.close() };
}

const recordFacts = (page) =>
	page.evaluate(async () => {
		const g = window.__seelite;
		const trade = g.world.system.contents.stations.find(
			(s) => s.type === "trade",
		);
		const lastDocked = await g.save?.backend
			.read(g.save.defaultSlot, "lastDocked")
			.catch(() => null);
		return {
			seed: g.world.seed,
			system: g.world.system.record.index,
			systemName: g.world.system.record.name,
			stations: g.world.system.contents.stations.map((s) => ({
				id: s.id,
				type: s.type,
				name: s.name,
			})),
			tradeStationId: trade?.id ?? null,
			phase: g.dockPhase,
			stationId: g.dock.stationId,
			firstDay: g.firstDay,
			credits: g.commander.credits,
			hull: g.commander.hull,
			computerFitted: g.hasDockingComputer,
			query: window.location.search,
			checkpoint:
				lastDocked?.commander?.dockedAt ??
				lastDocked?.commander?.state?.dockedAt ??
				null,
		};
	});

export async function bootGuidedNewGame(page, origin, { seed, name }) {
	try {
		await page.goto(publicUrl(origin), { waitUntil: "load" });
		await page.locator("a.button--primary").click();
		await page.waitForFunction(() => window.__seelite !== undefined, null, {
			timeout: 120000,
		});
		await page.keyboard.press("Escape");
		const overlay = await page.evaluate(() => ({
			open: window.__seelite.commanderBoot?.overlay.isOpen() ?? false,
			menu:
				document.querySelector('#seelite-commander [data-kind="new-game"]') !==
				null,
		}));
		if (!overlay.open) throw new Error("the Commander overlay did not open");
		await page.keyboard.press("Enter");
		await page.waitForSelector('[data-field="name"]', { timeout: 20000 });
		await page.fill('[data-field="name"]', name);
		await page.fill('[data-field="seed"]', String(seed));
		for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
		const reload = page.waitForEvent("load", { timeout: 60000 });
		await page.keyboard.press("Enter");
		await reload;
		await page.waitForFunction(() => window.__seelite !== undefined, null, {
			timeout: 120000,
		});
		const openingStarted = await page
			.waitForFunction(() => window.__seelite.openingActive === true, null, {
				timeout: 30000,
			})
			.then(() => true)
			.catch(() => false);
		if (openingStarted) {
			await page.keyboard.press("Enter");
			await page.waitForFunction(() => !window.__seelite.openingActive, null, {
				timeout: 60000,
			});
		}
		await page.waitForFunction(() => !window.__seelite.clockHeld, null, {
			timeout: 60000,
		});
		const facts = await recordFacts(page);
		if (facts.firstDay !== "guided" || facts.phase !== "docked")
			throw new Error(
				`the new game booted ${facts.firstDay} and ${facts.phase}`,
			);
		return { ...facts, openingStarted, overlay: overlay.menu };
	} catch (error) {
		throw new BootFailure(
			error instanceof Error ? error.message : String(error),
		);
	}
}

export const settle = (page, frames = 2) =>
	page.evaluate(
		(n) =>
			new Promise((resolve) => {
				let left = n;
				const tick = () =>
					left-- <= 0 ? resolve() : requestAnimationFrame(tick);
				tick();
			}),
		frames,
	);

export const readLedger = (page) =>
	page.evaluate(() => {
		const g = window.__seelite;
		const record = g.commanderRecord();
		return {
			credits: g.commander.credits,
			hold: { ...g.commander.cargo },
			rungs: g.rungs(),
			banked: {
				combat: Number(record.ladders?.banked?.combat ?? 0),
				trade: Number(record.ladders?.banked?.trade ?? 0),
				exploration: Number(record.ladders?.banked?.exploration ?? 0),
			},
			pending: { ...(g.ladderPending ?? {}) },
			requests: Object.values(record.requests?.byId ?? {}).map((r) => ({
				id: r.terms.id,
				family: r.terms.family,
				status: r.status,
			})),
		};
	});

/**
 * How the run enters a berth, and the two hooks that stand in for the flying.
 *
 * A ship with no docking computer cannot be docked by one, so the run starts on
 * the hand-flown approach and switches to the computer only after the Equipment
 * tab has sold it one (#408). The hook line each row prints is the mode that was
 * actually used, which is why the mode lives here rather than at each call site.
 */
export const DOCK_HOOKS = {
	hand: "__dest.handDock: the ship was held on the berth's axis and crossed the plane without the docking computer",
	computer: "the docking computer docked the ship",
};

let dockMode = "hand";

/** Which approach every later `dockAt` flies. The prep step sets this once. */
export const useDockMode = (mode) => {
	dockMode = mode;
};

export const dockHook = (mode = dockMode) =>
	mode === "computer" ? DOCK_HOOKS.computer : DOCK_HOOKS.hand;

export async function dockAt(page, stationId) {
	const hand = dockMode === "hand";
	const docked = await page.evaluate(
		async ({ id, hand }) => {
			const g = window.__seelite;
			const berths = g.berthIdsOfStation(id);
			if (!berths.length) return { missing: true, phase: g.dockPhase };
			if (hand) {
				const flown = await window.__dest.handDock(id);
				return { ...flown, hand: true };
			}
			const held = g.dockingSnapshot(id)?.berthId ?? null;
			await window.__parkInBerth(id, held ?? berths[0]);
			g.setHeadLook("forward");
			g.updateCockpit();
			return {
				phase: g.dockPhase,
				stationId: g.dockedAt,
				computer: g.hasDockingComputer,
			};
		},
		{ id: stationId, hand },
	);
	if (docked.missing === true)
		throw new Error(`station ${stationId} has no berth in this system`);
	if (docked.phase !== "docked")
		throw new Error(
			`docking at ${stationId} ended ${docked.phase}: ${JSON.stringify({
				clearance: docked.clearance ?? null,
				rangeKm: docked.rangeKm ?? null,
				computerEngaged: docked.computerEngaged ?? null,
				entry: docked.entry ?? null,
			}).slice(0, 400)}`,
		);
	return { ...docked, hook: dockHook() };
}

export const jumpTo = (page, systemIndex) =>
	page.evaluate((index) => {
		const g = window.__seelite;
		const apart = (a, b) =>
			Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
		const leave = () => {
			const startedAt = g.world.gameTime;
			for (let i = 0; i < 60 * 1800 && g.dockPhase !== "flying"; i++) {
				if (g.dockPhase === "docked") g.launch();
				g.skipDockTraversal();
				g.step(1 / 60);
			}
			if (g.dockPhase === "flying") return null;
			return {
				phase: g.dockPhase,
				waitedS: Math.round(g.world.gameTime - startedAt),
				hold: g.launchHold ? { ...g.launchHold } : null,
				refinerySaving: g.refinerySaving ?? null,
				clockHeld: g.clockHeld,
				dead: g.dead,
			};
		};
		const jumpOne = (system) => {
			const stuck = leave();
			if (stuck)
				return { failed: `could not leave the dock: ${JSON.stringify(stuck)}` };
			const tank = g.jumpRangeLy ?? 7;
			g.commander = { ...g.commander, fuelLy: tank };
			g.performJump(system);
			for (let i = 0; i < 120; i++) g.step(1 / 60);
			return g.world.system.record.index === system.index;
		};
		const target = g.world.galaxy.systems.find((s) => s.index === index);
		if (!target)
			return {
				reached: false,
				jumped: false,
				index: null,
				notice: "no such system",
			};
		const hops = [];
		for (
			let hop = 0;
			hop < 12 && g.world.system.record.index !== index;
			hop++
		) {
			const here = g.world.system.record;
			const tank = g.jumpRangeLy ?? 7;
			let next = target;
			if (apart(here, target) > tank) {
				const step = g.world.galaxy.systems
					.filter((s) => s.galaxy === here.galaxy && s.index !== here.index)
					.map((s) => ({
						system: s,
						reach: apart(here, s),
						left: apart(s, target),
					}))
					.filter((s) => s.reach <= tank)
					.sort((a, b) => a.left - b.left)[0];
				if (!step) break;
				next = step.system;
			}
			const jumped = jumpOne(next);
			if (jumped.failed)
				return {
					reached: false,
					jumped: hops.length > 0,
					index: g.world.system.record.index,
					notice: jumped.failed,
				};
			if (!jumped)
				return {
					reached: false,
					jumped: true,
					index: g.world.system.record.index,
					notice: g.jumpNotice ?? "the jump was refused",
				};
			hops.push(next.index);
		}
		return {
			reached: g.world.system.record.index === index,
			jumped: hops.length > 0,
			index: g.world.system.record.index,
			hops,
			notice: g.jumpNotice ?? null,
		};
	}, systemIndex);

export const splitCarrierKey = (key) => {
	const at = key.indexOf(":");
	return {
		systemIndex: Number(key.slice(0, at)),
		localCarrierId: key.slice(at + 1),
	};
};

/**
 * The station's lookup `id` for a persistence key's carrier slot.
 *
 * `carrierKey` names the slot (`localCarrierId`), which is what a save row is
 * filed under and what an offer's `reportAt` carries; docking, berths and the
 * system's body index are all keyed on the station's own `id`. They are equal in
 * v1 and are still two things (`system.ts`'s `Station` note), so a station whose
 * ids diverge must not become unreachable here. Resolved after the jump, in the
 * system the key names.
 */
export const stationIdFor = async (page, carrierKey) => {
	const { localCarrierId } = splitCarrierKey(carrierKey);
	const id = await page.evaluate((local) => {
		const stations = window.__seelite.world.system.contents.stations;
		return (
			stations.find((station) => station.localCarrierId === local)?.id ?? null
		);
	}, localCarrierId);
	return id ?? localCarrierId;
};

export async function flyToStation(page, carrierKey) {
	const { systemIndex } = splitCarrierKey(carrierKey);
	const jump = await jumpTo(page, systemIndex);
	if (!jump.reached)
		throw new Error(
			`the jump to ${systemIndex} did not arrive: ${jump.notice ?? "no notice"}`,
		);
	const stationId = await stationIdFor(page, carrierKey);
	const dock = await dockAt(page, stationId);
	if (dock.phase !== "docked")
		throw new Error(`docking at ${stationId} ended ${dock.phase}`);
	return { jump, dock };
}

export const readOffers = (page) =>
	page.evaluate(() =>
		window.__seelite.requestsView().offers.map((offer) => ({
			id: offer.id,
			family: offer.family,
			rewardCr: offer.rewardCr,
			distanceLy: offer.distanceLy,
			reportAt: offer.reportAt.carrierKey,
			reportName: offer.reportName,
			operand: offer.operand,
			title: offer.title,
		})),
	);

const chooseTab = async (page, selector) => {
	const clicked = await page.evaluate((sel) => {
		const tab = document.querySelector(sel);
		if (!tab) return false;
		tab.click();
		return true;
	}, selector);
	if (!clicked) return false;
	await settle(page);
	return true;
};

export const openBoard = async (page) => {
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	return chooseTab(page, '[data-live-station-tab="Board"]');
};

export const openJournal = async (page) => {
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("left");
		g.updateCockpit();
	});
	return chooseTab(page, '[data-live-left-tab="Journal"]');
};

export const boardRow = (page, id) =>
	page.locator(
		`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${id}"]`,
	);

export const boardAction = (page, action) =>
	page.locator(
		`[data-live-station-console] [data-live-request-action="${action}"]`,
	);

export const journalRow = (page, id) =>
	page.locator(
		`[data-live-panel="left"] [data-live-request-action="details"][data-live-request-id="${id}"]`,
	);

export const journalAction = (page, action, id) =>
	page.locator(
		`[data-live-panel="left"] [data-live-request-action="${action}"][data-live-request-id="${id}"]`,
	);

export const offerStatus = (page, id) =>
	page.evaluate(
		(id) => window.__seelite.commanderRecord().requests?.byId?.[id] ?? null,
		id,
	);

export const consoleMessage = (page) =>
	page.evaluate(
		() =>
			document.querySelector("[data-live-station-console] .lc-request-message")
				?.textContent ?? null,
	);

export async function acceptFromBoard(page, id) {
	await boardRow(page, id).click();
	await settle(page);
	const accept = boardAction(page, "accept");
	if ((await accept.count()) === 0)
		return { accepted: false, message: await consoleMessage(page) };
	await accept.first().click();
	await settle(page);
	return { accepted: true, message: await consoleMessage(page) };
}

export async function handOverAndReport(page, id) {
	if (!(await openJournal(page))) throw new Error("no Journal tab");
	await journalRow(page, id).click();
	await settle(page);
	const deliver = journalAction(page, "deliver", id);
	if ((await deliver.count()) > 0) {
		await deliver.first().click();
		await settle(page);
	}
	const report = journalAction(page, "report", id);
	if ((await report.count()) > 0) {
		await report.first().click();
		await settle(page);
	}
	return offerStatus(page, id);
}

export async function flyOffer(page, offer) {
	const before = (await readLedger(page)).credits;
	const taken = await acceptFromBoard(page, offer.id);
	void taken;
	const status = await offerStatus(page, offer.id);
	if (status?.status !== "accepted")
		return {
			accepted: false,
			status: status?.status ?? "missing",
			paid: 0,
			before,
		};
	const flown = await flyToStation(page, offer.reportAt);
	const settled = await handOverAndReport(page, offer.id);
	const after = (await readLedger(page)).credits;
	return {
		accepted: true,
		flown,
		status: settled?.status ?? "missing",
		paid: Math.round((after - before) * 100) / 100,
		before,
		rewardCr: offer.rewardCr,
	};
}

export async function ensureDocked(page) {
	const phase = await page.evaluate(() => window.__seelite.dockPhase);
	if (phase === "docked") return null;
	const stationId = await page.evaluate(() => {
		const g = window.__seelite;
		const stations = g.world.system.contents.stations;
		const trade = stations.find((s) => s.type === "trade");
		return (trade ?? stations[0])?.id ?? null;
	});
	if (!stationId) return null;
	return dockAt(page, stationId);
}

async function cargoRound(page, round) {
	const next = (await readOffers(page)).find(
		(offer) =>
			(offer.family === "courier" || offer.family === "procurement") &&
			offer.operand?.entrusted !== false,
	);
	if (!next) {
		await advanceClock(page, 1800);
		return { round, paid: 0, note: "no cargo offer on the board" };
	}
	if (!(await openBoard(page)))
		throw new Error("the station console has no Board tab to accept from");
	return { round, id: next.id, ...(await flyOffer(page, next)) };
}

export const flownRuns = (rounds) =>
	rounds.filter((round) => round.accepted).length;

export const workHooks = (rounds, why) => {
	const flown = flownRuns(rounds);
	const idle = rounds.filter((round) => round.note).length;
	return [
		...(flown > 0 ? [`the pilot flew ${flown} cargo run(s) ${why}`] : []),
		...(idle > 0
			? [
					`the clock advanced ${idle} market epoch(s) with no cargo offer on the board`,
				]
			: []),
	];
};

export async function workForCredits(page, target, { rounds = 12 } = {}) {
	const log = [];
	await ensureDocked(page);
	for (let round = 0; round < rounds; round++) {
		const ledger = await readLedger(page);
		if (ledger.credits >= target)
			return { reached: true, credits: ledger.credits, rounds: log };
		log.push(await cargoRound(page, round));
	}
	const ledger = await readLedger(page);
	return {
		reached: ledger.credits >= target,
		credits: ledger.credits,
		rounds: log,
	};
}

/** Fly cargo work until a ladder stands on `rung`, then hand the ledger back. */
export async function workForRung(page, ladder, rung, { rounds = 40 } = {}) {
	const log = [];
	await ensureDocked(page);
	let ledger = await readLedger(page);
	for (let round = 0; round < rounds && ledger.rungs[ladder] < rung; round++) {
		log.push(await cargoRound(page, round));
		ledger = await readLedger(page);
	}
	return {
		reached: ledger.rungs[ladder] >= rung,
		ledger,
		rounds: log,
	};
}

/**
 * The first station in reach whose stock carries one of `kinds` in one of
 * `slots`, read in one page evaluation.
 *
 * The stock is a pure function of the station, the system's technology and the
 * market epoch (`module-stock.ts`), so a search docks nowhere: it generates each
 * system once and reads the rows. `fits` is the game's own fitting rule, asked
 * rather than restated, so a row the search offers is one the Equipment tab can
 * actually take.
 */
export const findStock = (page, { kinds, slots, systems = 12 }) =>
	page.evaluate(
		async ({ kinds, slots, systems }) => {
			const g = window.__seelite;
			const { generateContents } = await import("/src/system.ts");
			const { moduleStock, moduleLocked } = await import(
				"/src/module-stock.ts"
			);
			const { makeModule } = await import("/src/loadout.ts");
			const { HULL_SPECS } = await import("/src/hull.ts");
			const { fits } = await import("/src/module-catalog.ts");
			const { hasMarket, marketStationOf } = await import("/src/market.ts");
			const here = g.world.system.record;
			const hull = HULL_SPECS[g.commander.hull];
			const wanted = hull.slots.filter((slot) => slots.includes(slot.key));
			const rungs = g.rungs();
			const ordered = g.world.galaxy.systems
				.filter((system) => system.galaxy === here.galaxy)
				.map((system) => ({
					record: system,
					dist: Math.hypot(
						system.pos.x - here.pos.x,
						system.pos.y - here.pos.y,
						system.pos.z - here.pos.z,
					),
				}))
				.sort((a, b) => a.dist - b.dist)
				.slice(0, systems);
			const searched = [];
			const foundAt = (chosen, record, station, dist) => ({
				found: {
					systemIndex: record.index,
					systemName: record.name,
					distLy: dist,
					stationId: station.id,
					stationName: station.name,
					slot: chosen.slot,
					candidateId: `stock:${chosen.row.kind}/${chosen.row.size}/${chosen.row.grade}`,
					priceCr: chosen.row.priceCr,
					kind: chosen.row.kind,
					grade: chosen.row.grade,
					locked: chosen.locked,
				},
			});
			let lockedOnly = null;
			for (const { record, dist } of ordered) {
				const contents = generateContents(record);
				for (const station of contents.stations) {
					if (!hasMarket(station)) continue;
					const rows = moduleStock({
						station: marketStationOf(station, record.seed),
						displayTL: record.displayTL,
						economy: record.economy ?? 0,
						gameTimeMin: g.world.gameTime / 60,
					})
						.filter((row) => kinds.includes(row.kind))
						.map((row) => {
							const module = makeModule(row.kind, row.size, row.grade);
							const place = wanted.filter((slot) => fits(row, slot));
							return {
								row,
								slot: place[0]?.key ?? null,
								fits: place.length > 0,
								locked: moduleLocked(module, rungs),
							};
						});
					if (rows.length === 0) continue;
					searched.push(
						`${station.id}, ${record.name}: ${rows
							.map(
								(entry) =>
									`${entry.row.kind}/${entry.row.size}/${entry.row.grade} ${entry.row.priceCr} Cr${entry.fits ? "" : " (no slot fits)"}${entry.locked ? ` (locked at ${entry.locked.ladder.toUpperCase()} ${entry.locked.rung})` : ""}`,
							)
							.join(", ")}`,
					);
					const fitting = rows
						.filter((entry) => entry.fits)
						.sort((a, b) => a.row.priceCr - b.row.priceCr);
					const unlocked = fitting.find((entry) => entry.locked === null);
					if (unlocked !== undefined)
						return {
							...foundAt(unlocked, record, station, dist),
							readings: rows,
						};
					if (fitting.length > 0 && lockedOnly === null)
						lockedOnly = { chosen: fitting[0], record, station, dist, rows };
				}
			}
			if (lockedOnly !== null)
				return {
					...foundAt(
						lockedOnly.chosen,
						lockedOnly.record,
						lockedOnly.station,
						lockedOnly.dist,
					),
					readings: lockedOnly.rows,
				};
			return { found: null, searched };
		},
		{ kinds, slots, systems },
	);

/** Ask every station in reach which of them lists `goodName`, nearest first. */
export const sellersOf = (page, goodName, { systems = 8, limit = 4 } = {}) =>
	page.evaluate(
		async ({ goodName, systems, limit }) => {
			const g = window.__seelite;
			const { generateContents } = await import("/src/system.ts");
			const { stationCommodities, marketStationOf } = await import(
				"/src/market.ts"
			);
			const here = g.world.system.record;
			const ordered = g.world.galaxy.systems
				.filter((system) => system.galaxy === here.galaxy)
				.map((system) => ({
					record: system,
					dist: Math.hypot(
						system.pos.x - here.pos.x,
						system.pos.y - here.pos.y,
						system.pos.z - here.pos.z,
					),
				}))
				.sort((a, b) => a.dist - b.dist)
				.slice(0, systems);
			const out = [];
			for (const { record, dist } of ordered) {
				const contents =
					record.index === here.index
						? g.world.system.contents
						: generateContents(record);
				for (const station of contents.stations) {
					const listed = stationCommodities(
						marketStationOf(station, record.seed),
					);
					if (!listed.some((commodity) => commodity.name === goodName))
						continue;
					out.push({
						systemIndex: record.index,
						systemName: record.name,
						localCarrierId: station.localCarrierId,
						stationId: station.id,
						stationName: station.name,
						distLy: dist,
					});
					if (out.length >= limit) return out;
				}
			}
			return out;
		},
		{ goodName, systems, limit },
	);

export const openMarket = async (page) => {
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.stationConsoleTab = "Market";
		g.stationConsoleRevision++;
		g.updateCockpit();
	});
	await chooseTab(page, '[data-live-station-tab="Market"]');
};

/**
 * Sell the hold down at the docked station's Market, one press of each row's
 * SELL control at a time.
 *
 * A berth that does not list a good cannot buy it, so what is left is returned
 * rather than forced: the caller reads `after` and knows the ship's free hold.
 */
export async function sellHold(page) {
	const cargo = () =>
		page.evaluate(() => ({ ...window.__seelite.commander.cargo }));
	const before = await cargo();
	await openMarket(page);
	for (const [good, tonnes] of Object.entries(before)) {
		for (let press = 0; press < tonnes; press++) {
			const sell = page.locator(
				`[data-live-market-row="${good}"] [data-live-station-action="sell-commodity"]`,
			);
			if ((await sell.count()) === 0) break;
			await sell.first().click();
			await settle(page);
			if (((await cargo())[good] ?? 0) >= tonnes - press) break;
		}
	}
	return { before, after: await cargo() };
}

/**
 * Buy `tonnes` of one good at the docked station, one press of the row's own
 * BUY control at a time, and report what the hold carries afterwards.
 */
export async function buyGood(page, goodName, tonnes) {
	const hold = () =>
		page.evaluate(
			(good) => window.__seelite.commander.cargo[good] ?? 0,
			goodName,
		);
	const before = await hold();
	const row = page.locator(`[data-live-market-row="${goodName}"]`);
	const listed =
		(await row.count()) > 0 &&
		(await row.getAttribute("data-live-listed")) === "true";
	if (!listed) return { before, after: before, bought: 0, listed };
	const buy = page.locator(
		`[data-live-market-row="${goodName}"] [data-live-station-action="buy-commodity"]`,
	);
	let bought = 0;
	for (let press = 0; press < tonnes; press++) {
		if ((await buy.count()) === 0) break;
		await buy.first().click();
		await settle(page);
		const now = await hold();
		if (now <= before + bought) break;
		bought += 1;
		void now;
	}
	return { before, after: await hold(), bought, listed };
}

export const advanceClock = (page, seconds) =>
	page.evaluate(async (seconds) => {
		const g = window.__seelite;
		const W = await import("/src/world-state.ts");
		const Sim = await import("/src/sim.ts");
		const from = g.world.gameTime;
		Sim.advanceWorldClock(g.world, seconds);
		g.adoptWorld(W.advanceTo(g.commerceWorld, g.world.gameTime));
		return { from, now: g.world.gameTime, seconds: g.world.gameTime - from };
	}, seconds);

export const clauseRows = [
	{
		key: "courier",
		clause: "1",
		title: "a Courier job taken and finished",
	},
	{
		key: "procurement",
		clause: "1",
		title: "a Procurement job taken and finished",
	},
	{ key: "salvage", clause: "1", title: "a Salvage job taken and finished" },
	{ key: "bounty", clause: "1", title: "a Bounty job taken and finished" },
	{
		key: "offence",
		clause: "2",
		title: "an offence charged, with the witnesses answering it",
	},
	{
		key: "death",
		clause: "3",
		title: "a death that wakes at a dock with the cost applied",
	},
	{ key: "module", clause: "4", title: "a module bought and fitted" },
	{ key: "mining", clause: "5", title: "ore mined, refined and sold" },
	{ key: "combat-rung", clause: "6", title: "one rung up the combat ladder" },
	{ key: "trade-rung", clause: "6", title: "one rung up the trade ladder" },
	{
		key: "exploration-rung",
		clause: "6",
		title: "one rung up the exploration ladder",
	},
	{
		key: "arc",
		clause: "7",
		title: "one composed arc, question to answer",
	},
];

export function checkPlan(plan) {
	const planned = plan.map(([key]) => key);
	const reported = clauseRows.map((row) => row.key);
	const faults = [
		...reported
			.filter((key) => !planned.includes(key))
			.map((key) => `${key} has no runner`),
		...planned
			.filter((key, at) => planned.indexOf(key) !== at)
			.map((key) => `${key} has more than one runner`),
		...planned
			.filter((key) => !reported.includes(key))
			.map((key) => `${key} has no report row`),
	];
	if (faults.length > 0)
		throw new Error(`the clause plan is wrong: ${faults.join(", ")}`);
}

export function createMeasure() {
	const results = new Map();
	for (const row of clauseRows)
		results.set(row.key, {
			...row,
			status: "not run",
			needed: null,
			detail: null,
			hooks: new Set(),
		});
	const seenSteps = new Map();
	let current = null;
	const hooks = new Set();
	return {
		results,
		hooks,
		start(key) {
			current = results.get(key);
			current.status = "running";
			seenSteps.set(key, []);
		},
		step(key, name, ok, reading) {
			const steps = seenSteps.get(key) ?? [];
			steps.push({ name, ok: ok === true, reading });
			seenSteps.set(key, steps);
			if (ok !== true) throw new StepFailure(name, reading);
		},
		hook(key, name) {
			hooks.add(name);
			results.get(key).hooks.add(name);
		},
		note(key, text) {
			results.get(key).detail = text;
		},
		met(key) {
			const row = results.get(key);
			row.status = "met";
			if (row.detail === null) {
				const steps = seenSteps.get(key) ?? [];
				row.detail = steps.map((s) => s.name).join(" · ");
			}
			current = null;
		},
		failed(key, error) {
			const row = results.get(key);
			row.status = "not met";
			row.detail = `${error.step} · read: ${error.reading}`;
			current = null;
		},
		skipped(key, error) {
			const row = results.get(key);
			row.status = "not run";
			row.needed = error.needed;
			row.detail = error.needed;
			current = null;
		},
		broken(key, error) {
			const row = results.get(key);
			const steps = seenSteps.get(key) ?? [];
			const last = steps.at(-1)?.name ?? "the clause's first step";
			row.status = "not met";
			row.detail = `after "${last}" the clause threw · read: ${String(error).split("\n")[0].slice(0, 240)}`;
			current = null;
		},
	};
}

export const MARKS = { met: "met", "not met": "NOT MET", "not run": "not run" };
const INDENT = "    ";

export function formatResults(
	results,
	{ seed, system, station, query, ms, hooks, preparation = [] },
) {
	const lines = [];
	const stamp = `${(ms / 1000).toFixed(1)}s`;
	lines.push(
		`seelite destination · guided new game launched from the site's Play link (${query || "no query"}) · seed ${seed} · docked at ${station}, ${system} · ${stamp}`,
	);
	for (const line of preparation)
		lines.push(`${INDENT}before the clauses: ${line}`);
	lines.push("");
	const width = Math.max(...[...results.values()].map((r) => r.title.length));
	for (const row of results.values()) {
		const mark = MARKS[row.status] ?? row.status;
		lines.push(`${row.clause}. ${row.title.padEnd(width)}  ${mark}`);
		if (row.detail) lines.push(`${INDENT}${row.clause}. ${row.detail}`);
		const rowHooks = [...row.hooks].join(", ");
		if (rowHooks) lines.push(`${INDENT}${row.clause}. hooks: ${rowHooks}`);
	}
	const counts = { met: 0, "not met": 0, "not run": 0 };
	for (const row of results.values()) counts[row.status] += 1;
	lines.push("");
	lines.push(
		`${counts.met} met · ${counts["not met"]} not met · ${counts["not run"]} not run · ${stamp} wall`,
	);
	if (hooks.size > 0) lines.push(`hooks used: ${[...hooks].sort().join(", ")}`);
	return lines.join("\n");
}
