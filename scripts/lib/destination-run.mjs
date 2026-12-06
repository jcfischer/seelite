// A default-layout probe (#381 D11): the New game form is walked with Enter and ArrowDown by name — https://github.com/jcfischer/seelite/issues/381
import { createServer } from "vite";
import { publicUrl } from "./game-url.mjs";
import { freePort } from "./free-port.mjs";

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

export async function dockAt(page, stationId) {
	const docked = await page.evaluate(async (id) => {
		const g = window.__seelite;
		const berths = g.berthIdsOfStation(id);
		if (!berths.length) return { missing: true, phase: g.dockPhase };
		const held = g.dockingSnapshot(id)?.berthId ?? null;
		await window.__parkInBerth(id, held ?? berths[0]);
		g.setHeadLook("forward");
		g.updateCockpit();
		return { phase: g.dockPhase, stationId: g.dockedAt };
	}, stationId);
	if (docked.missing === true)
		throw new Error(`station ${stationId} has no berth in this system`);
	if (docked.phase !== "docked")
		throw new Error(`docking at ${stationId} ended ${docked.phase}`);
	return docked;
}

export const jumpTo = (page, systemIndex) =>
	page.evaluate((index) => {
		const g = window.__seelite;
		const apart = (a, b) =>
			Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
		const leave = () => {
			for (let i = 0; i < 3600 && g.dockPhase !== "flying"; i++) {
				if (g.dockPhase === "docked") g.launch();
				g.skipDockTraversal();
				g.step(1 / 60);
			}
			return g.dockPhase === "flying";
		};
		const jumpOne = (system) => {
			if (!leave())
				return { failed: `could not leave the dock (${g.dockPhase})` };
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
					jumped: false,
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
		stationId: key.slice(at + 1),
	};
};

export async function flyToStation(page, carrierKey) {
	const { systemIndex, stationId } = splitCarrierKey(carrierKey);
	const jump = await jumpTo(page, systemIndex);
	if (!jump.reached)
		throw new Error(
			`the jump to ${systemIndex} did not arrive: ${jump.notice ?? "no notice"}`,
		);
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

export const openBoard = async (page) => {
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	const tab = page.locator('[data-live-station-tab="Board"]');
	if ((await tab.count()) === 0) return false;
	await tab.click();
	await settle(page);
	return true;
};

export const openJournal = async (page) => {
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("left");
		g.updateCockpit();
	});
	const tab = page.locator('[data-live-left-tab="Journal"]');
	if ((await tab.count()) === 0) return false;
	await tab.click();
	await settle(page);
	return true;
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
	await flyToStation(page, offer.reportAt);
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

export async function ensureDocked(page) {
	const phase = await page.evaluate(() => window.__seelite.dockPhase);
	if (phase === "docked") return true;
	const stationId = await page.evaluate(() => {
		const g = window.__seelite;
		const stations = g.world.system.contents.stations;
		const trade = stations.find((s) => s.type === "trade");
		return (trade ?? stations[0])?.id ?? null;
	});
	if (!stationId) return false;
	await dockAt(page, stationId);
	return true;
}

export async function workForCredits(page, target, { rounds = 12 } = {}) {
	const log = [];
	await ensureDocked(page);
	for (let round = 0; round < rounds; round++) {
		const ledger = await readLedger(page);
		if (ledger.credits >= target)
			return { reached: true, credits: ledger.credits, rounds: log };
		const offers = (await readOffers(page)).filter(
			(offer) => offer.family === "courier" || offer.family === "procurement",
		);
		const usable = offers.find((offer) => offer.operand?.entrusted !== false);
		const next = usable ?? offers[0];
		if (!next) {
			await advanceClock(page, 1800);
			log.push({ round, paid: 0, note: "no cargo offer on the board" });
			continue;
		}
		const cockpit = await openBoard(page);
		if (!cockpit)
			throw new Error("the station console has no Board tab to accept from");
		const result = await flyOffer(page, next);
		log.push({ round, id: next.id, ...result });
	}
	const ledger = await readLedger(page);
	return {
		reached: ledger.credits >= target,
		credits: ledger.credits,
		rounds: log,
	};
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
	{ seed, system, station, query, ms, hooks },
) {
	const lines = [];
	const stamp = `${(ms / 1000).toFixed(1)}s`;
	lines.push(
		`seelite destination · guided new game launched from the site's Play link (${query || "no query"}) · seed ${seed} · docked at ${station}, ${system} · ${stamp}`,
	);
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
