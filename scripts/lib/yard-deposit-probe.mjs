import { bootedGame } from "../probe-guard.mjs";

export async function yardDepositProbe(page, check, out) {
	const fixture = await page.evaluate(async () => {
		const g = window.__seelite;
		const { generateContents } = await import("/src/system.ts");
		const { carrierKey } = await import("/src/carrier-key.ts");
		const { newCommanderRecord } = await import("/src/save-envelope.ts");
		const { newWorld } = await import("/src/world-state.ts");
		const { accountOf, acquire, withAccount } = await import(
			"/src/commodity-pools.ts"
		);
		const { money } = await import("/src/exact-amount.ts");
		const { yardBill } = await import("/src/yard-terms.ts");
		const yards = g.world.galaxy.systems.flatMap((r) =>
			generateContents(r)
				.stations.filter((s) => s.type === "shipyard")
				.map((s) => ({ r, s })),
		);
		const home = yards.find(({ r }) =>
			yards.some(
				({ r: b }) =>
					b.index !== r.index &&
					Math.hypot(r.pos.x - b.pos.x, r.pos.y - b.pos.y, r.pos.z - b.pos.z) <
						3,
			),
		);
		const record = newCommanderRecord("courier", { systemIndex: home.r.index });
		const account = acquire(
			accountOf({ ...record.state, credits: 100000 }),
			"Alloys",
			3.5,
			money.fromNumber(31),
		);
		const { freighterPilot } = await import(
			"/scripts/lib/commander-fixture.ts"
		);
		const commander = freighterPilot({
			...record,
			state: withAccount(record.state, account),
			dockedAt: carrierKey(home.r.index, home.s.localCarrierId),
		});
		await g.save.backend.writeMany(
			g.save.defaultSlot,
			["live", "lastDocked"],
			g.save.serialize({ world: newWorld(g.world.seed), commander }),
		);
		return {
			home: home.r.index,
			station: commander.dockedAt,
			yards: yards.map((y) => y.r.index),
			required: yardBill({ hull: "freighter" }).find((c) => c.good === "Alloys")
				.tonnes,
		};
	});
	const openTab = async () => {
		await page.evaluate(async () => {
			const g = window.__seelite;

			g.stationConsoleTab = "Shipyard";
			g.stationConsoleRevision++;
			g.updateCockpit();
		});
		await page.locator("[data-live-yard-project]").waitFor({ timeout: 30000 });
	};
	const reload = async () => {
		await page.reload({ waitUntil: "load" });
		await bootedGame(page);
		await openTab();
	};
	const click = async (label) => {
		await page
			.getByRole("button", { name: label, exact: true })
			.click({ timeout: 30000 });
		await page.waitForFunction(
			() => window.__seelite.stationConsoleMessage === "Yard materials saved.",
		);
	};
	const state = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			const { commanderHold } = await import("/src/station-commerce.ts");
			const { yardProjectAt, yardUnits } = await import("/src/yard-custody.ts");
			const station = g.dockedStationContext().stationKey;
			const project = yardProjectAt(
				g.commander,
				g.world.system.record.galaxy,
				station,
			);
			return {
				station,
				goods: g.consoleInput(g.dockedStationContext()).stockMovements ?? {},
				held: commanderHold(g.commander, 0).usedT,
				cash: g.commander.credits,
				hull: g.commander.hull,
				deposited: yardUnits(project?.deposited.Alloys),
				project: project?.hull,
				text: document.querySelector("[data-live-yard-project]").textContent,
			};
		});
	const visit = async (home) => {
		await page.evaluate(
			async ({ home, fixture }) => {
				const g = window.__seelite;
				g.launch();
				for (let n = 0; n < 3600 && g.dockPhase !== "flying"; n++) {
					g.skipDockTraversal();
					g.step(1 / 60);
				}
				if (g.dockPhase !== "flying") throw Error("could not launch from yard");
				const destination = home
					? g.world.galaxy.systems[fixture.home]
					: g.world.galaxy.systems.find(
							(r) =>
								fixture.yards.includes(r.index) &&
								r.index !== fixture.home &&
								g.jumpDecision(r).ok &&
								g.jumpDecision(r).plan.fuelLeftLy >=
									g.jumpDecision(r).plan.distanceLy,
						);
				if (!destination || !g.jumpDecision(destination).ok)
					throw Error("no reachable second yard");
				g.performJump(destination);
				const id = g.world.system.bodies.find(
					(b) => b.kind === "station" && b.stationType === "shipyard",
				).id;
				await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
			},
			{ home, fixture },
		);
		await openTab();
	};
	await reload();
	const before = await state();
	await click("START PROJECT · FREIGHTER");
	const started = await state();
	check(
		"opening a yard project leaves the hold, ship and cash alone",
		started.station === fixture.station &&
			started.project === "freighter" &&
			started.deposited === 0 &&
			started.cash === before.cash &&
			started.held === before.held &&
			started.hull === before.hull,
		JSON.stringify(started),
	);
	await click("DEPOSIT 1 t Alloys · FREIGHTER");
	const first = await state();
	check(
		"the first yard delivery frees one tonne now",
		first.deposited === 1 &&
			first.held === before.held - 1 &&
			first.cash === before.cash &&
			first.text.includes(`Outstanding ${fixture.required - 1} t`),
		JSON.stringify(first),
	);
	await reload();
	const saved = await state();
	check(
		"the partial bill and smaller hold survive reload",
		saved.station === first.station &&
			saved.deposited === 1 &&
			saved.held === first.held &&
			saved.text.includes(`Outstanding ${fixture.required - 1} t`),
		JSON.stringify(saved),
	);
	await visit(false);
	const away = await state();
	check(
		"a second yard has no access to the first reservation",
		away.station !== first.station &&
			!away.project &&
			away.deposited === 0 &&
			away.held === first.held &&
			away.text.includes("START PROJECT · FREIGHTER"),
		JSON.stringify(away),
	);
	await visit(true);
	const back = await state();
	check(
		"the original yard still has its first tonne",
		back.station === fixture.station &&
			back.deposited === 1 &&
			back.held === first.held,
		JSON.stringify(back),
	);
	await click("DEPOSIT 2 t Alloys · FREIGHTER");
	const last = await state();
	check(
		"the second delivery updates the bill without consuming fractional cargo",
		last.held === first.held - 2 &&
			last.deposited === 3 &&
			last.cash === back.cash &&
			last.hull === before.hull &&
			last.text.includes(`Outstanding ${fixture.required - 3} t`) &&
			!last.text.includes("DEPOSIT "),
		JSON.stringify(last),
	);
	await page.screenshot({ path: `${out}/yard-deposit.png` });
	const quote = await page.evaluate(async () => {
		const g = window.__seelite;
		const { hullOffer } = await import("/src/station-commerce.ts");
		const o = hullOffer(g.consoleInput(g.dockedStationContext()), "freighter");
		const row = document.querySelector('[data-live-hull-row="freighter"]');
		if (!o.accepted) throw Error(row.textContent);
		if (
			JSON.parse(row.querySelector("button").dataset.liveStationName).ticket !==
			o.ticket
		)
			throw Error("Price changed before purchase");
		return {
			net: o.netCr,
			materials: o.manufacture.components,
			visible: row.querySelector("[data-live-hull-net]").textContent,
			bill: row.querySelector("small").innerText,
			seed: g.world.seed,
		};
	});
	check(
		"the two deliveries reduce the freighter bill on the purchase row",
		quote.visible === quote.net.toLocaleString("en-US") + " Cr" &&
			quote.materials.every((c) =>
				quote.bill.includes(
					`${c.good}: ${c.suppliedT}/${c.tonnes} t supplied, ${c.missingT} t missing`,
				),
			) &&
			quote.materials.find((c) => c.good === "Alloys").suppliedT ===
				last.deposited,
		JSON.stringify({ station: last.station, quote }),
	);
	await page.locator('[data-live-hull-row="freighter"] button').click();
	await page.waitForFunction(
		() => window.__seelite.stationConsoleMessage === "Hull purchased.",
	);
	const bought = await state();
	await reload();
	const restored = await state();
	for (const [step, current] of [
		["purchase", bought],
		["reload", restored],
	]) {
		check(
			"the freighter, charged wallet, remaining hold and yard stock agree with the quote at " +
				step,
			current.station === last.station &&
				current.hull === "freighter" &&
				current.cash === last.cash - quote.net &&
				current.held === last.held &&
				!current.project &&
				quote.materials.every(
					(c) =>
						(current.goods[c.good] ?? 0) ===
						(last.goods[c.good] ?? 0) - c.missingT,
				),
			JSON.stringify({ ...current, text: undefined }),
		);
	}
	await page.screenshot({ path: out + "/yard-order.png" });
	return { reload, click, openTab };
}
