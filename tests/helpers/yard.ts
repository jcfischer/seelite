import { carrierKey } from "../../src/carrier-key";
import { accountOf, acquire, withAccount } from "../../src/commodity-pools";
import { money } from "../../src/exact-amount";
import { generateGalaxy } from "../../src/galaxy";
import { yardCommerceEnvelope } from "../../src/holdings";
import { TOP_RUNGS } from "../../src/ladder";
import { marketStationOf } from "../../src/market";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../../src/save-envelope";
import {
	type ConsoleInput,
	type StationAction,
	hullOffer,
} from "../../src/station-commerce";
import { generateContents } from "../../src/system";
import { newWorld } from "../../src/world-state";
import { yardActionNamed, yardControls } from "../../src/yard-controls";

const seed = 47;
const yards = generateGalaxy(seed, 0).systems.flatMap((r) =>
	generateContents(r)
		.stations.filter((s) => s.type === "shipyard")
		.map((s) => ({ r, s })),
);
function dock(which = 0): SaveEnvelope {
	const { r, s } = yards[which];
	return {
		world: newWorld(seed),
		commander: {
			...newCommanderRecord("courier", { systemIndex: r.index }),
			dockedAt: carrierKey(r.index, s.localCarrierId),
		},
	};
}
function input(e: SaveEnvelope): ConsoleInput {
	const { r, s } = yards.find(({ r }) => r.index === e.commander.systemIndex)!;
	return {
		manufacture: true,
		yardLocation: { seed, galaxyIndex: 0 },
		commander: e.commander.state,
		station: marketStationOf(s, seed),
		stationKey: e.commander.dockedAt!,
		deficits: {},
		economy: r.economy,
		displayTL: r.displayTL,
		gameTimeMin: 0,
		entrustedT: 0,
		rungs: TOP_RUNGS,
		hullReach: () => ({ ok: true, systems: 5 }),
	};
}
function funded(
	e: SaveEnvelope,
	quantity: number,
	good = "Alloys",
	cost = 31.25,
) {
	const state = e.commander.state;
	return {
		...e,
		commander: {
			...e.commander,
			state: withAccount(
				state,
				acquire(accountOf(state), good, quantity, money.fromNumber(cost)),
			),
		},
	};
}
function html(e: SaveEnvelope, hull?: "miner" | "freighter") {
	const i = input(e);
	return yardControls(
		i,
		hull
			? [hullOffer(i, hull)]
			: [hullOffer(i, "miner"), hullOffer(i, "freighter")],
	);
}
function click(e: SaveEnvelope, label: string, hull?: "miner" | "freighter") {
	const match = [
		...html(e, hull).matchAll(
			/data-live-station-action="([^"]*)" data-live-station-name="([^"]*)">([^<]*)<\/button>/g,
		),
	].find((m) => m[3] === label);
	if (!match) throw Error("missing action: " + label);
	return yardActionNamed(match[1], match[2].replaceAll("&quot;", '"'))!;
}
const act = (e: SaveEnvelope, a: StationAction) =>
	yardCommerceEnvelope(e, input(e), a);

const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));

export { seed, dock, input, funded, html, click, act, reload };
