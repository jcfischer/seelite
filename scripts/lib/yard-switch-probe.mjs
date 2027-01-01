export async function yardSwitchProbe(
	page,
	check,
	out,
	{ reload, click, openTab },
) {
	const fixture = await page.evaluate(async () => {
		const g = window.__seelite;
		const { accountOf, acquire, withAccount } = await import(
			"/src/commodity-pools.ts"
		);
		const { money } = await import("/src/exact-amount.ts");
		const { newCommanderRecord } = await import("/src/save-envelope.ts");
		const { newWorld } = await import("/src/world-state.ts");
		const { startYard, depositYard, depositTicket } = await import(
			"/src/yard-custody.ts"
		);
		const { commanderHold } = await import("/src/station-commerce.ts");
		const { yardBill } = await import("/src/yard-terms.ts");
		const { stationKey, galaxyIndex } = g.dockedStationContext();
		const record = newCommanderRecord("courier", {
			systemIndex: g.world.system.record.index,
			galaxyIndex,
		});
		const keep = yardBill({ hull: "freighter" }).find(
			(c) => c.good === "Alloys",
		).tonnes;
		const reserve = keep + 4;
		const acquired = acquire(
			accountOf({ credits: 10000, cargo: {} }),
			"Alloys",
			reserve,
			money.fromNumber(31.25),
		);
		const { freighterPilot } = await import(
			"/scripts/lib/commander-fixture.ts"
		);
		const planned = startYard(
			withAccount(record.state, acquired),
			galaxyIndex,
			stationKey,
			"miner",
		);
		const deposited = depositYard(planned, {
			galaxyIndex,
			station: stationKey,
			hull: "miner",
			good: "Alloys",
			quantity: reserve,
			ticket: depositTicket(planned.yardProjects[0], "Alloys"),
		});
		const capacity = commanderHold(deposited, 0).capacityT;
		const state = withAccount(
			deposited,
			acquire(
				accountOf(deposited),
				"Food",
				capacity - 1,
				money.fromNumber(9000),
			),
		);
		const commander = freighterPilot({
			...record,
			state,
			dockedAt: stationKey,
		});
		await g.save.backend.writeMany(
			g.save.defaultSlot,
			["live", "lastDocked"],
			g.save.serialize({ world: newWorld(g.world.seed), commander }),
		);
		return {
			seed: g.world.seed,
			stationKey,
			capacity,
			keep,
			reserve,
			cost: String(acquired.basis.Alloys.cost),
			banked: String(accountOf(commander.state).bankedTrade),
		};
	});
	const state = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			const { accountOf } = await import("/src/commodity-pools.ts");
			const { commanderHold } = await import("/src/station-commerce.ts");
			const { yardProjectAt, yardUnits } = await import("/src/yard-custody.ts");
			const { stationKey, galaxyIndex } = g.dockedStationContext();
			const p = yardProjectAt(g.commander, galaxyIndex, stationKey);
			const account = accountOf(g.commander);
			return {
				stationKey,
				held: commanderHold(g.commander, 0).usedT,
				cash: g.commander.credits,
				alloys: g.commander.cargo.Alloys,
				deposit: yardUnits(p?.deposited.Alloys),
				waiting: yardUnits(p?.reclaimable.Alloys),
				project: p?.hull,
				cost: String(
					account.basis.Alloys.cost +
						(p?.deposited.Alloys?.cost ?? 0n) +
						(p?.reclaimable.Alloys?.cost ?? 0n),
				),
				banked: String(account.bankedTrade),
				text: document.querySelector("[data-live-yard-project]").textContent,
			};
		});
	const free = async (quantity) => {
		await page.evaluate(async (quantity) => {
			const g = window.__seelite;
			if (
				!g.transactStation({
					type: "sell-commodity",
					commodity: "Food",
					quantity,
				})
			)
				throw Error(g.stationConsoleMessage);
			await g.saveStore.settled();
		}, quantity);
	};
	const revisit = async () => {
		await page.evaluate(async () => {
			const g = window.__seelite;
			const id = g.dock.stationId;
			g.launch();
			for (let n = 0; n < 3600 && g.dockPhase !== "flying"; n++) {
				g.skipDockTraversal();
				g.step(1 / 60);
			}
			if (g.dockPhase !== "flying") throw Error("did not leave the yard");
			await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
		});
		await openTab();
	};
	await reload();
	const before = await state();
	await page
		.locator("[data-live-yard-project]")
		.getByText("CHANGE TO FREIGHTER", { exact: true })
		.click({ timeout: 10000 });
	const preview = await state();
	const transfer = `Alloys · Keep ${fixture.keep} t · Return now 1 t · Collect here 3 t`;
	const shown = await page
		.locator("[data-live-yard-project] details[open]")
		.getByText(transfer, { exact: true })
		.isVisible();
	check(
		"the yard previews the exact transfer and waits for confirmation",
		shown &&
			preview.text.includes(transfer) &&
			before.cash >= 0 &&
			preview.project === "miner" &&
			preview.held === fixture.capacity - 1 &&
			preview.deposit === fixture.reserve,
		JSON.stringify(preview),
	);
	await click("CONFIRM FREIGHTER");
	const switched = await state();
	check(
		"the smaller project returns one tonne and keeps the surplus for collection",
		switched.held === fixture.capacity &&
			switched.deposit === fixture.keep &&
			switched.waiting === 3 &&
			switched.project === "freighter" &&
			switched.alloys === 1 &&
			switched.cash === before.cash &&
			switched.cost === fixture.cost &&
			!switched.text.includes("RECLAIM "),
		JSON.stringify(switched),
	);
	await page.screenshot({ path: `${out}/yard-switch.png` });
	await free(1);
	const reclaim = "RECLAIM 1 t Alloys";
	await click(reclaim);
	await reload();
	const first = await state();
	check(
		"a partial collection survives reloading with its exact basis",
		first.waiting === 2 &&
			first.alloys === 2 &&
			first.cost === fixture.cost &&
			first.stationKey === fixture.stationKey,
		JSON.stringify(first),
	);
	await revisit();
	await free(fixture.capacity - 2);
	await click(reclaim);
	await click(reclaim);
	const second = await state();
	check(
		"the second visit drains the remaining surplus without changing the bill",
		second.waiting === 0 &&
			second.alloys === 4 &&
			second.deposit === fixture.keep &&
			second.cost === fixture.cost &&
			second.stationKey === fixture.stationKey,
		JSON.stringify(second),
	);
	await page
		.locator("[data-live-yard-project]")
		.getByText("CANCEL PROJECT", { exact: true })
		.click({ timeout: 10000 });
	await click("CONFIRM CANCELLATION");
	for (let n = 0; n < fixture.keep; n++) await click(reclaim);
	const last = await state();
	check(
		"cancellation releases every deposited share once without a fee or profit",
		!last.project &&
			last.alloys === fixture.reserve &&
			last.cost === fixture.cost &&
			last.banked === fixture.banked &&
			last.cash === second.cash &&
			last.held === fixture.reserve,
		JSON.stringify(last),
	);
}
