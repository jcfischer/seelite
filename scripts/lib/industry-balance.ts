import { outfittingScreen } from "../../src/outfitting";
import { QUANTITY_CAP } from "../../src/market";
import { accountOf } from "../../src/commodity-pools";
import { yardCommerceEnvelope } from "../../src/holdings";
import { serializeSave, type SaveEnvelope } from "../../src/save-envelope";
import {
	hullOffer,
	transactAtStation,
	type StationAction,
} from "../../src/station-commerce";
import { yardBill } from "../../src/yard-terms";
import { act, click, dock, input, reload } from "../../tests/helpers/yard";

function requireSample(ok: unknown, reason: string): asserts ok {
	if (!ok) throw Error("industry balance: " + reason);
}

const bill = yardBill({ hull: "freighter" })!;
function at(e: SaveEnvelope, manufacture = true) {
	const i = input(e);
	const { freight, deficits } = e.world.galaxies[0];
	return {
		...i,
		manufacture,
		deficits,
		stockDeficits: freight?.stockDeficits,
		stockMovements: freight?.stations[i.stationKey]?.goods,
	};
}
function refused(e: SaveEnvelope, action: StationAction, manufacture = true) {
	const i = at(e, manufacture);
	const result = transactAtStation({ ...i, action });
	requireSample(
		!result.accepted &&
			result.commander === e.commander.state &&
			result.deficits === i.deficits,
		"repeat accepted or changed holdings",
	);
	return result.reason;
}
function order(
	e: SaveEnvelope,
	hull: "freighter" | "courier",
	manufacture: boolean,
) {
	const i = at(e, manufacture);
	const offer = hullOffer(i, hull);
	const action = {
		type: "buy-hull",
		hull,
		ticket: offer.ticket,
		useHold: true,
	} as const;
	const after = reload(yardCommerceEnvelope(e, i, action));
	const state = after.commander.state;
	requireSample(
		state.hull === hull &&
			!Object.keys(state.cargo).length &&
			!state.yardProjects &&
			accountOf(state).bankedTrade === 0n &&
			Math.abs(e.commander.state.credits - offer.netCr - state.credits) < 1e-6,
		"order accounting",
	);
	return { after, action, offer };
}
function start() {
	const e = dock();
	e.commander.state.credits = 500000;
	return e;
}
function trial(supply: "control" | "partial" | "full" | "empty") {
	const e = start();
	let prepared = e;
	const manufacture = supply !== "control";
	if (supply === "partial" || supply === "full") {
		for (const { good, tonnes } of bill) {
			const quantity =
				supply === "full" ? tonnes : Number(good === "Alloys") * 3;
			if (quantity)
				prepared = reload(
					act(prepared, { type: "buy-commodity", commodity: good, quantity }),
				);
		}
	}
	const { after, action, offer } = order(prepared, "freighter", manufacture);
	const resale = order(after, "courier", manufacture);
	return {
		fromHold: offer.fromHold ?? [],
		netCr: offer.netCr,
		componentsCr: e.commander.state.credits - prepared.commander.state.credits,
		stock: at(after).stockMovements ?? {},
		repeat: refused(after, action, manufacture),
		resaleCr: resale.offer.tradeInCr,
		cycleCr: resale.after.commander.state.credits - e.commander.state.credits,
	};
}
export function yardJourney() {
	const e = start();
	const held = reload(
		act(e, { type: "buy-commodity", commodity: "Alloys", quantity: 3 }),
	);
	const opened = act(held, click(held, "START PROJECT · FREIGHTER"));
	const deposited = reload(
		act(opened, click(opened, "DEPOSIT 3 t Alloys · FREIGHTER")),
	);
	const cancel = click(deposited, "CONFIRM CANCELLATION");
	const cancelled = reload(act(deposited, cancel));
	const repeatCancel = refused(cancelled, cancel);
	let collected = cancelled;
	for (let k = 0; k < 3; k++)
		collected = reload(act(collected, click(collected, "RECLAIM 1 t Alloys")));
	requireSample(
		JSON.stringify(serializeSave(held)) ===
			JSON.stringify(serializeSave(collected)),
		"cancellation failed conservation",
	);
	const result = {
		seed: e.world.seed,
		station: at(e).stationKey,
		returnedT: collected.commander.state.cargo.Alloys,
		repeatCancel,
		control: trial("control"),
		empty: trial("empty"),
		partial: trial("partial"),
		full: trial("full"),
	};
	verifyYardJourney(result);
	return result;
}
export function verifyYardJourney(j: ReturnType<typeof yardJourney>) {
	requireSample(
		j.returnedT === 3 && j.repeatCancel === "invalid-quantity",
		"duplicate cancellation",
	);
	for (const key of ["control", "empty", "partial", "full"] as const) {
		const arm = j[key];
		requireSample(
			arm.repeat === "hull-owned" &&
				Number.isFinite(
					arm.cycleCr + arm.netCr + arm.componentsCr + arm.resaleCr,
				) &&
				arm.cycleCr <= 0,
			"repeat or profitable resale",
		);
		const expected =
			key === "control"
				? []
				: bill.flatMap(({ good, tonnes }) => {
						const remaining =
							tonnes - Number(key === "partial" && good === "Alloys") * 3;
						return key === "full" ? [] : [[good, -remaining]];
					});
		requireSample(
			Object.keys(arm.stock).length === expected.length &&
				expected.every(([good, value]) => arm.stock[good] === value),
			"duplicated components",
		);
	}
}
export function serviceAccess(manufacture: boolean, depleted: boolean) {
	const i = {
		...at(start(), manufacture),
		stockMovements: depleted
			? Object.fromEntries(bill.map((c) => [c.good, -QUANTITY_CAP]))
			: {},
	};
	const hull = hullOffer(i, "freighter");
	const fitted = [
		["i2", "cargo-scoop"],
		["u1", "docking-computer"],
		["u1", "rescue-berth"],
	].map(([slot, name]) => {
		const { action, offer } = outfittingScreen(
			i,
			slot,
			"stock:" + name + "/1/E",
		);
		requireSample(
			action?.type === "buy-module" &&
				action.module.module === name &&
				action.module.grade === "E" &&
				offer?.accepted &&
				offer.commander.loadout[slot]?.module === name,
			"unavailable essential fitting " + name,
		);
		return name;
	});
	return {
		manufacture,
		depleted,
		freighter: hull.reason,
		shortages: hull.shortages ?? [],
		fitted,
	};
}
