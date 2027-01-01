import { describe, expect, test } from "bun:test";
import {
	promiseLines,
	relayBreaches,
	tipsWithheldUntilS,
} from "../src/breach-report";
import { carrierKey } from "../src/carrier-key";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import {
	type ClueFacts,
	FreighterIncident,
	type ShownHandoff,
} from "../src/freighter-incident";
import { handOverEnvelope } from "../src/holdings";
import {
	type IncidentMemory,
	type IncidentPromise,
	parseIncidentMemory,
	rememberIncident,
} from "../src/incident-memory";
import { retainedIncidents } from "../src/incident-time";
import {
	recordDestinationReport,
	shipmentLeads,
} from "../src/missing-shipment-clues";
import {
	type ShipmentStep,
	shipmentHandoffs,
} from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { recordingOffer } from "../src/recording-market";
import {
	bindsAt,
	EXCLUSIVE_WINDOW_S,
	exclusiveUntilS,
} from "../src/recording-promise";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import { newCommander } from "../src/station-commerce";
import { StationCommits } from "../src/station-commit";
import { generateContents } from "../src/system";
import {
	advanceTo,
	identifyMissingShipment,
	recordShipmentDeparture,
	reserveMissingShipment,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";
import { homes, roster } from "./helpers/incident-game";
import { incident, incidentIdOf } from "./helpers/shipment-incident";

const parsed = (
	raw: unknown,
	row: Parameters<typeof parseIncidentMemory>[1],
	now: number,
) => parseIncidentMemory(raw, row, now, 47);

const { reserved, binding, record, stationName } = incident(47, 2);
const stations = generateContents(record).stations;
const elsewhere = stations.find(
	(s) => s.type !== "outpost" && s.id !== binding.to,
)!;
const port = {
	galaxy: 0,
	system: binding.system,
	stationId: binding.to,
	hostile: false,
};
const berthAt = (stationId: string) => ({
	galaxy: 0,
	system: binding.system,
	stationId,
});
const row = (s: { world: WorldState }) =>
	s.world.galaxies[0].missingShipments[0]!;
const memoryOf = (s: { world: WorldState }) => row(s).memory!;
const promiseOf = (s: { world: WorldState }) => memoryOf(s).promises[0];
const reload = (s: SaveEnvelope) => parseSave(serializeSave(s));
const at = (s: SaveEnvelope, atS: number): SaveEnvelope => ({
	...s,
	world: advanceTo(s.world, atS),
});
const press = (s: SaveEnvelope, item: ShipmentStep) =>
	handOverEnvelope(s, {
		item,
		galaxy: 0,
		incidentId: memoryIncidentId(row(s)),
		port,
	});
const report = (s: SaveEnvelope) =>
	shipmentHandoffs(s.world, port, s.world.gameTime)[0];
const offered = (s: SaveEnvelope) => report(s).actions.map((a) => a.item);

function copied(): SaveEnvelope {
	const now = binding.lossAtS + 60;
	const lost = advanceTo(reserved, now);
	const save = {
		world: identifyMissingShipment(
			lost,
			0,
			incidentIdOf(lost),
			now,
			"visual identification",
		),
		commander: newCommanderRecord("courier", { systemIndex: binding.system }),
	};
	for (const item of Object.values(row(save).items)) item.state = "held";
	return press(save, "recording-copy");
}

const facade = (answer: () => void = () => {}, repaint = () => {}) =>
	new FreighterIncident(
		{
			isSaving: () => false,
			run: () => {
				answer();
				return Promise.resolve("committed" as const);
			},
		},
		{ adopt: () => {}, say: () => {}, repaint },
	);

const berthFacts = (s: SaveEnvelope, docked = true) => ({
	world: s.world,
	now: s.world.gameTime,
	port: docked ? port : null,
	pilot: {
		loadout: newCommander("courier").loadout,
		freeT: 0,
		jumpRangeLy: 7,
	},
});

const stationNotices = (
	world: WorldState,
	berth: ReturnType<typeof berthAt>,
	now = world.gameTime,
) => facade().notices({ world, now }, berth);

const dockedAt = (s: SaveEnvelope, stationId: string, afterS = 60) => {
	const now = s.world.gameTime + afterS;
	const facts: ClueFacts = {
		world: s.world,
		now,
		record,
		dock: { phase: "docked", stationId },
		inContact: new Set(),
		homes,
		nameOf: (actor) => actor.key,
	};
	const heard = facade().hear(facts);
	return { ...s, world: heard?.world ?? s.world };
};

const promised = () => press(copied(), "recording-exclusive");
const secret = () => press(promised(), "recording-breach");
const relayed = () => dockedAt(dockedAt(secret(), elsewhere.id), binding.to);

function nextOverdue(s: SaveEnvelope): SaveEnvelope {
	const world = structuredClone(s.world);
	const env = world.galaxies[0];
	const first = env.missingShipments[0];
	for (const item of Object.values(first.items)) item.state = "handed-over";
	first.resolvedAtS = world.gameTime;
	first.marketAppliedAtS ??= world.gameTime;
	env.shipmentCadence = { heard: 1, jumpsLeft: 0 };
	for (let n = 1; n < 60; n++) {
		const next = reserveMissingShipment(
			recordShipmentDeparture(
				advanceTo(world, world.gameTime + n * 60),
				0,
				binding.system,
			),
			record,
			roster,
		);
		const later = next.galaxies[0].missingShipments.at(-1)!;
		if (later.resolvedAtS !== undefined || later.attack) continue;
		expect(later.binding.to).toBe(binding.to);
		return { ...s, world: advanceTo(next, shortageDueAtS(later.binding) + 1) };
	}
	throw new Error("no later shipment for this refinery");
}
const tipHeard = (s: SaveEnvelope) =>
	s.world.galaxies[0].missingShipments
		.at(-1)!
		.observations.some((o) => o.channel === "report");

describe("the exclusive bid", () => {
	test("doubles the ordinary bid and keeps the pilot's copy across a reload", () => {
		const copy = copied();
		const ordinary = recordingOffer(
			row(copy),
			"recording-merchant",
			copy.world.gameTime,
		)!.receipt!.paidCr;
		const sold = reload(press(copy, "recording-exclusive"));
		expect(sold.commander.state.credits).toBeCloseTo(
			copy.commander.state.credits + 2 * ordinary,
			8,
		);
		expect(memoryOf(sold).copies).toEqual(["recording"]);
		expect(memoryOf(sold).receipts).toEqual([
			{
				fact: "recording",
				buyer: "merchant",
				atS: copy.world.gameTime,
				paidCr: 2 * ordinary,
				exclusive: false,
			},
		]);
		expect(promiseOf(sold)).toEqual({
			id: "recording-exclusive",
			kind: "exclusive",
			subject: "recording",
			beneficiary: "merchant",
			destination: binding.to,
			atS: copy.world.gameTime,
			untilS: copy.world.gameTime + EXCLUSIVE_WINDOW_S,
			status: "pending",
		});
		expect(report(sold).lines).toContain(
			`Exclusive to the merchant at ${stationName(binding.to)} until ${Math.round(copy.world.gameTime + EXCLUSIVE_WINDOW_S)} s.`,
		);
	});

	test("both prices, the duration and the recipient are shown before anything is paid", () => {
		const copy = copied();
		let commits = 0;
		let repaints = 0;
		const game = facade(
			() => {
				commits++;
			},
			() => {
				repaints++;
			},
		);
		const ordinary = memoryOf(copy).recordingCr!;
		const id = memoryIncidentId(row(copy));
		const shown = (): ShownHandoff => game.handoffs(berthFacts(copy))[0];
		const items = () => shown().actions.map((a) => a.item);
		const plain = items();
		expect(shown().actions.map((a) => a.label)).toContain(
			`Ask merchant for exclusive terms · ${(2 * ordinary).toFixed(1)} Cr`,
		);
		expect(items()).not.toContain("recording-exclusive");
		expect(game.pressHandoff("recording-exclusive", id, berthFacts(copy))).toBe(
			false,
		);
		expect(
			game.pressHandoff("ask-recording-exclusive", id, berthFacts(copy)),
		).toBe(true);
		const lines = shown().lines.join(" ");
		expect(lines).toContain(
			`Ordinary sale: ${ordinary.toFixed(1)} Cr. Exclusive sale: ${(2 * ordinary).toFixed(1)} Cr.`,
		);
		expect(lines).toContain(
			`only the merchant at ${stationName(binding.to)} for 8 h`,
		);
		expect(items()).toEqual(["recording-exclusive", "keep-recording"]);
		expect(shown().actions.map((a) => a.label)).toEqual([
			`Confirm exclusive sale to merchant · ${(2 * ordinary).toFixed(1)} Cr`,
			"Go back",
		]);
		expect(repaints).toBe(1);
		game.settle({ ...berthFacts(copy), holdT: 20 });
		expect(items()).toContain("recording-exclusive");
		expect(commits).toBe(0);
		expect(game.pressHandoff("keep-recording", id, berthFacts(copy))).toBe(
			true,
		);
		expect(items()).toEqual(plain);
		game.pressHandoff("ask-recording-exclusive", id, berthFacts(copy));
		expect(game.pressHandoff("recording-exclusive", id, berthFacts(copy))).toBe(
			true,
		);
		expect(commits).toBe(1);
		expect(items()).toEqual(plain);
	});

	test("leaving the berth withdraws the question", () => {
		const copy = copied();
		const game = facade();
		const id = memoryIncidentId(row(copy));
		game.pressHandoff("ask-recording-exclusive", id, berthFacts(copy));
		game.settle({ ...berthFacts(copy, false), holdT: 20 });
		expect(
			game.handoffs(berthFacts(copy))[0].actions.map((a) => a.item),
		).toContain("ask-recording-exclusive");
	});

	test("a recording anyone has already had is not eligible", () => {
		const copy = copied();
		expect(offered(copy)).toContain("recording-exclusive");
		for (const step of [
			"recording-merchant",
			"recording-authority",
			"recorder",
			"recording-exclusive",
		] as const) {
			const shared = press(copy, step);
			expect(shared).not.toBe(copy);
			expect(offered(shared)).not.toContain("recording-exclusive");
			expect(press(shared, "recording-exclusive")).toBe(shared);
		}
	});

	test("a worthless recording, a full memory or an earlier promise gets no exclusive bid", () => {
		const copy = copied();
		const bid = (promises: IncidentPromise[], atS = copy.world.gameTime) =>
			recordingOffer(
				{ ...row(copy), memory: { ...memoryOf(copy), promises } },
				"recording-exclusive",
				atS,
			);
		const spent: IncidentPromise = {
			...promiseOf(promised()),
			id: "earlier",
			status: "broken",
		};
		expect(bid([])).not.toBeNull();
		expect(bid([spent])).toBeNull();
		expect(bid([{ ...spent, subject: "other" }])).not.toBeNull();
		expect(bid([{ ...spent, kind: "passage" }])).not.toBeNull();
		expect(
			bid([{ ...spent, subject: "other", id: "recording-exclusive" }]),
		).toBeNull();
		const full = Array.from({ length: 16 }, (_, i) => ({
			...spent,
			subject: "other",
			id: `p${i}`,
		}));
		expect(bid(full)).toBeNull();
		expect(bid(full.slice(1))).not.toBeNull();
		expect(bid([], binding.lossAtS + 20 * DERELICT_SALVAGER_S)).toBeNull();
	});

	test("the promise outlives the pilot's copy, a reload and the closing of the incident", () => {
		const erased = reload(press(promised(), "recording-destroy"));
		expect(memoryOf(erased).copies).toEqual([]);
		expect(promiseOf(erased)).toEqual(promiseOf(promised()));
		const again = press(erased, "recording-copy");
		expect(offered(again)).not.toContain("recording-exclusive");
		expect(offered(again)).toContain("recording-breach");
		const closed = structuredClone(row(erased));
		for (const item of Object.values(closed.items)) item.state = "handed-over";
		closed.resolvedAtS = erased.world.gameTime;
		closed.marketAppliedAtS = erased.world.gameTime;
		const latest = { ...closed, memory: undefined, resolvedAtS: 1e9 };
		const kept = (atS: number) =>
			retainedIncidents([closed, latest], atS).includes(closed);
		const until = promiseOf(erased).atS + EXCLUSIVE_WINDOW_S;
		expect(kept(until - 1)).toBe(true);
		expect(kept(until)).toBe(false);
		closed.memory!.promises[0].status = "settled";
		expect(kept(until)).toBe(true);
	});
});

describe("breaking the promise", () => {
	test("needs its own confirmed step, warns first and pays the authority's ordinary price", () => {
		const sold = promised();
		expect(offered(sold)).not.toContain("recording-authority");
		expect(press(sold, "recording-authority")).toBe(sold);
		expect(press(sold, "share-authority")).toBe(sold);
		const game = facade();
		const id = memoryIncidentId(row(sold));
		expect(game.pressHandoff("recording-breach", id, berthFacts(sold))).toBe(
			false,
		);
		game.pressHandoff("ask-recording-breach", id, berthFacts(sold));
		const paidLabel = `sell copy to authority · ${(Math.floor((memoryOf(sold).recordingCr! * 10) / 4) / 10).toFixed(1)} Cr`;
		expect(
			facade()
				.handoffs(berthFacts(sold))[0]
				.actions.map((a) => a.label),
		).toContain(`Break exclusive promise: ${paidLabel}`);
		const [asked] = game.handoffs(berthFacts(sold));
		expect(asked.actions[0].label).toBe(`Confirm: ${paidLabel}`);
		expect(asked.lines).toContain(
			"The authority records your ship as the source. If that record reaches the merchant, they give you no private tips for 8 h.",
		);
		expect(asked.lines.join(" ")).toContain(
			`This breaks your promise to the merchant at ${stationName(binding.to)}.`,
		);
		expect(asked.actions.map((a) => a.item)).toEqual([
			"recording-breach",
			"keep-recording",
		]);
		const broken = reload(press(sold, "recording-breach"));
		const paid = Math.floor((memoryOf(sold).recordingCr! * 10) / 4) / 10;
		expect(memoryOf(broken).receipts[1]).toEqual({
			fact: "recording",
			buyer: "authority",
			atS: sold.world.gameTime,
			paidCr: paid,
			exclusive: false,
		});
		expect(broken.commander.state.credits).toBeCloseTo(
			sold.commander.state.credits + paid,
			8,
		);
		expect(promiseOf(broken)).toEqual({
			...promiseOf(sold),
			status: "broken",
			breach: { buyer: "authority", atS: sold.world.gameTime },
		});
		expect(press(broken, "recording-breach")).toBe(broken);
	});

	test("giving the authority a worthless copy for free is a breach too", () => {
		const start = copied();
		memoryOf(start).recordingCr = 0.1;
		const sold = press(start, "recording-exclusive");
		expect(report(sold).actions.map((a) => a.label)).toContain(
			"Confirm: share with authority for free",
		);
		const shared = press(sold, "recording-breach");
		expect(memoryOf(shared).receipts[1].paidCr).toBe(0);
		expect(shared.commander.state.credits).toBe(sold.commander.state.credits);
		expect(promiseOf(shared).status).toBe("broken");
	});

	test("leaves every other promise as it was", () => {
		const sold = promised();
		const [promise] = memoryOf(sold).promises;
		const others: IncidentPromise[] = [
			{ ...promise, id: "other", subject: "other" },
			{ ...promise, id: "spent", status: "broken" },
		];
		const promises = recordingOffer(
			{
				...row(sold),
				memory: { ...memoryOf(sold), promises: [promise, ...others] },
			},
			"recording-breach",
			sold.world.gameTime,
		)!.promises!;
		expect(promises[0].status).toBe("broken");
		expect(promises.slice(1)).toEqual(others);
	});

	test("handing the merchant the original is not a breach", () => {
		const submitted = press(promised(), "recorder");
		expect(promiseOf(submitted).status).toBe("pending");
		expect(row(submitted).items.recorder.state).toBe("handed-over");
	});

	test("a failed save leaves the promise, the cash and the knowledge as they were", async () => {
		const start = promised();
		let live = start;
		const backend = memorySaveBackend();
		const store = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			schedule: () => () => {},
			slot: "exclusive",
			current: () => live,
		});
		const commits = new StationCommits({
			saveStore: () => store,
			docked: () => true,
		});
		const sell = () =>
			commits.run("handover", {
				apply: (s) => press(s, "recording-breach"),
				adopt: (s) => {
					live = s;
				},
			});
		backend.failNextWrite();
		expect(await sell()).toBe("failed");
		expect(live).toBe(start);
		expect(await sell()).toBe("committed");
		expect(promiseOf(live).status).toBe("broken");
	});

	test("after the promise ends the same sale is ordinary and nothing is broken", () => {
		const sold = promised();
		const until = promiseOf(sold).atS + EXCLUSIVE_WINDOW_S;
		expect(offered(at(sold, until - 1))).toContain("recording-breach");
		const ended = reload(at(sold, until));
		expect(offered(ended)).not.toContain("recording-breach");
		expect(offered(ended)).not.toContain("recording-exclusive");
		const resold = reload(press(ended, "recording-authority"));
		expect(resold.commander.state.credits).toBeGreaterThan(
			ended.commander.state.credits,
		);
		expect(promiseOf(resold)).toEqual(promiseOf(sold));
		const home = dockedAt(dockedAt(resold, elsewhere.id), binding.to);
		expect(promiseOf(home).breach).toBeUndefined();
		expect(tipHeard(dockedAt(nextOverdue(home), binding.to))).toBe(true);
	});
});

describe("how the merchant finds out", () => {
	test("only the authority's record, carried out and back by the pilot's ship, tells them", () => {
		const broken = secret();
		const breachAtS = promiseOf(broken).breach!.atS;
		const stayed = dockedAt(broken, binding.to);
		expect(stayed.world).toBe(broken.world);
		const relayedAt = (stationId: string) =>
			relayBreaches(
				broken.world,
				{ galaxy: 0, system: 1, stationId },
				broken.world.gameTime,
			);
		expect(relayedAt("station-trade")).not.toBe(broken.world);
		expect(relayedAt("station-outpost")).toBe(broken.world);
		expect(relayedAt("nowhere")).toBe(broken.world);
		const out = reload(dockedAt(broken, elsewhere.id));
		expect(promiseOf(out).breach).toEqual({
			buyer: "authority",
			atS: breachAtS,
			via: {
				system: binding.system,
				stationId: elsewhere.id,
				atS: broken.world.gameTime + 60,
			},
		});
		expect(stationNotices(out.world, berthAt(elsewhere.id))).toContainEqual({
			text: "Your ship supplied a flight recording to the authority.",
			source: `${stationName(binding.to)} authority, carried here by your ship`,
			atS: breachAtS,
		});
		expect(dockedAt(out, elsewhere.id).world).toBe(out.world);
		const heard = reload(dockedAt(out, binding.to));
		expect(promiseOf(heard).breach!.heardAtS).toBe(out.world.gameTime + 60);
		expect(memoryOf(heard).receipts).toEqual(memoryOf(broken).receipts);
	});

	test("the merchant's penalty runs once from when they heard, however often it is relayed", () => {
		const heard = relayed();
		const until = promiseOf(heard).breach!.heardAtS! + EXCLUSIVE_WINDOW_S;
		const env = (s: SaveEnvelope) => s.world.galaxies[0];
		expect(tipsWithheldUntilS(env(heard), berthAt(binding.to), until - 1)).toBe(
			until,
		);
		expect(
			tipsWithheldUntilS(env(heard), berthAt(binding.to), until),
		).toBeNull();
		expect(
			tipsWithheldUntilS(env(heard), berthAt(elsewhere.id), until - 1),
		).toBeNull();
		expect(
			tipsWithheldUntilS(
				env(heard),
				{ ...berthAt(binding.to), system: 3 },
				until - 1,
			),
		).toBeNull();
		const again = dockedAt(dockedAt(heard, elsewhere.id), binding.to);
		expect(promiseOf(again)).toEqual(promiseOf(heard));
		const told = stationNotices(heard.world, berthAt(binding.to));
		expect(told).toContainEqual({
			text: `You broke our exclusive deal on a flight recording. No private tips for you until ${Math.round(until)} s.`,
			source: `${stationName(binding.to)} merchant`,
			atS: promiseOf(heard).breach!.heardAtS!,
		});
		expect(
			stationNotices(heard.world, berthAt(binding.to), until).some((n) =>
				n.source.endsWith("merchant"),
			),
		).toBe(false);
		expect(report(heard).lines.join(" ")).toContain(
			`Merchant heard of it at ${Math.round(until - EXCLUSIVE_WINDOW_S)} s, from the authority's record your ship carried by way of ${elsewhere.name}.`,
		);
	});

	test("a merchant who has heard gives no overdue report, and one who has not still does", () => {
		const heard = nextOverdue(relayed());
		const unheard = nextOverdue(secret());
		const legalBefore = heard.world.galaxies[0].legalStatus;
		expect(tipHeard(dockedAt(unheard, binding.to))).toBe(true);
		const refused = reload(dockedAt(heard, binding.to));
		expect(tipHeard(refused)).toBe(false);
		expect(shipmentLeads(refused.world, 0)).toEqual([]);
		expect(refused.world.galaxies[0].legalStatus).toEqual(legalBefore);
		expect(refused.commander.state.credits).toBe(heard.commander.state.credits);
		const first = refused.world.galaxies[0].missingShipments[0];
		const until =
			first.memory!.promises[0].breach!.heardAtS! + EXCLUSIVE_WINDOW_S;
		const forgiven = dockedAt(
			refused,
			binding.to,
			until - refused.world.gameTime,
		);
		expect(tipHeard(forgiven)).toBe(true);
	});

	test("the merchant's own words about a shortage stop too, not what a carrier relayed", () => {
		const heard = nextOverdue(relayed());
		const later = heard.world.galaxies[0].missingShipments.at(-1)!;
		later.observations.push({
			channel: "relay",
			source: "relay",
			atS: shortageDueAtS(later.binding),
			heardAtS: heard.world.gameTime,
		});
		const lead = (world: WorldState) =>
			shipmentLeads(world, 0, berthAt(binding.to)).at(-1)!;
		expect(lead(heard.world).sources).toHaveLength(1);
		expect(lead(heard.world).report).toBeNull();
		const trusted = structuredClone(heard.world);
		trusted.galaxies[0].missingShipments[0].memory = undefined;
		expect(lead(trusted).report).not.toBeNull();
	});

	test("the direct report writer refuses for itself", () => {
		const heard = nextOverdue(relayed());
		expect(
			recordDestinationReport(
				heard.world,
				berthAt(binding.to),
				heard.world.gameTime,
			),
		).toBe(heard.world);
	});

	test("a closed incident is kept until its breach has been heard and the penalty is over", () => {
		const closed = (s: SaveEnvelope) => ({
			...row(s),
			memory: { ...memoryOf(s), copies: [] },
			resolvedAtS: 1,
			marketAppliedAtS: 1,
		});
		const latest = { ...closed(secret()), memory: undefined, resolvedAtS: 1e9 };
		const kept = (s: SaveEnvelope, atS: number) => {
			const old = closed(s);
			return retainedIncidents([old, latest], atS).includes(old);
		};
		const heard = relayed();
		const until = promiseOf(heard).breach!.heardAtS! + EXCLUSIVE_WINDOW_S;
		expect(kept(secret(), 1e8)).toBe(true);
		expect(kept(heard, until - 1)).toBe(true);
		expect(kept(heard, until)).toBe(false);
	});

	test("the report stays open while the promise or its penalty runs", () => {
		const shown = (s: SaveEnvelope, atS: number) => {
			const world = structuredClone(at(s, atS).world);
			const old = world.galaxies[0].missingShipments[0];
			for (const item of Object.values(old.items)) item.state = "handed-over";
			old.rescue = {
				galaxy: 0,
				system: 2,
				stationId: binding.to,
				unanswered: true,
			};
			old.resolvedAtS = s.world.gameTime;
			old.memory!.copies = [];
			return shipmentHandoffs(world, port, atS)[0].closedAtS === undefined;
		};
		const sold = promised();
		const ends = promiseOf(sold).atS + EXCLUSIVE_WINDOW_S;
		expect(shown(sold, ends - 1)).toBe(true);
		expect(shown(sold, ends)).toBe(false);
		const heard = relayed();
		const until = promiseOf(heard).breach!.heardAtS! + EXCLUSIVE_WINDOW_S;
		expect(shown(heard, until - 1)).toBe(true);
		expect(shown(heard, until)).toBe(false);
		expect(shown(secret(), secret().world.gameTime)).toBe(false);
	});
});

describe("what is said of the promise", () => {
	const merchant = `the merchant at ${stationName(binding.to)}`;
	const said = (s: SaveEnvelope) => promiseLines(s.world, row(s));
	const passage: IncidentPromise = {
		id: "trip",
		kind: "passage",
		subject: "Mara",
		beneficiary: "Mara",
		destination: "home",
		atS: binding.lossAtS,
		status: "pending",
	};

	test("each state has its own lines, and other promises have none here", () => {
		const broken = secret();
		const first = `Exclusive promise to ${merchant} broken at ${Math.round(promiseOf(broken).breach!.atS)} s: the authority has the recording.`;
		expect(said(copied())).toEqual([]);
		expect(said(broken)).toEqual([first]);
		expect(said(relayed())).toEqual([first, expect.any(String)]);
		const bare = structuredClone(broken);
		memoryOf(bare).promises = [
			passage,
			{ ...promiseOf(broken), breach: undefined },
		];
		expect(said(bare)).toEqual([]);
		row(bare).memory = undefined;
		expect(said(bare)).toEqual([]);
	});

	test("a station the map no longer knows is not named", () => {
		const heard = relayed();
		promiseOf(heard).breach!.via!.stationId = "gone";
		expect(said(heard)[1]).toContain("by way of another station.");
	});

	test("only the two stations concerned post a notice, and only while it matters", () => {
		const count = (
			s: SaveEnvelope,
			here: ReturnType<typeof berthAt>,
			now?: number,
		) =>
			stationNotices(s.world, here, now).filter((n) =>
				/exclusive deal|Your ship supplied/.test(n.text),
			).length;
		const away = berthAt(elsewhere.id);
		const home = berthAt(binding.to);
		for (const s of [promised(), secret()]) {
			expect(stationNotices(s.world, away)).toEqual([]);
			expect(count(s, home)).toBe(0);
		}
		const out = dockedAt(secret(), elsewhere.id);
		expect(count(out, away)).toBe(1);
		expect(count(out, home)).toBe(0);
		const heard = dockedAt(out, binding.to);
		const until = promiseOf(heard).breach!.heardAtS! + EXCLUSIVE_WINDOW_S;
		for (const s of [out, heard]) {
			expect(count(s, { ...away, system: 3 })).toBe(0);
			expect(count(s, berthAt("third"))).toBe(0);
		}
		expect(count(heard, away, until - 1)).toBe(1);
		expect(stationNotices(heard.world, away, until)).toEqual([]);
	});

	test("notices are newest first", () => {
		const heard = relayed();
		const { localCarrierId } = stations.find((s) => s.id === binding.to)!;
		const key = carrierKey(binding.system, localCarrierId);
		const world = structuredClone(heard.world);
		world.galaxies[0].incidentReports = [
			{
				incidentId: "x",
				system: binding.system,
				source: key,
				holder: key,
				kind: "mayday",
				atS: binding.lossAtS,
			},
		];
		const times = stationNotices(world, berthAt(binding.to)).map((n) => n.atS);
		expect(times).toEqual([
			promiseOf(heard).breach!.heardAtS!,
			binding.lossAtS,
		]);
	});

	test("the later of two breaches decides when the tips return", () => {
		const heard = relayed();
		const later = structuredClone(row(heard));
		later.memory!.promises[0].breach!.heardAtS! += 100;
		const until = promiseOf(heard).breach!.heardAtS! + EXCLUSIVE_WINDOW_S;
		expect(
			tipsWithheldUntilS(
				{ missingShipments: [row(heard), later] },
				berthAt(binding.to),
				heard.world.gameTime,
			),
		).toBe(until + 100);
	});

	test("a breach is relayed past another promise in the same incident", () => {
		const broken = secret();
		const m = memoryOf(broken);
		m.contacts.push({
			name: "Mara",
			fact: "recording",
			atS: binding.lossAtS,
		});
		m.promises.push(passage);
		const out = dockedAt(broken, elsewhere.id);
		expect(promiseOf(out).breach!.via).toBeDefined();
		expect(memoryOf(out).promises[1]).toEqual(passage);
	});
});

describe("the saved breach", () => {
	const heard = relayed();
	const parse = (mutate: (m: any) => void) => {
		const memory = structuredClone(memoryOf(heard));
		mutate(memory);
		return () => parsed(memory, row(heard), heard.world.gameTime);
	};
	const breach = (m: IncidentMemory) => m.promises[0].breach!;

	test("reads back whole, and an old broken promise without one still loads", () => {
		expect(parse(() => {})()).toEqual(memoryOf(heard));
		expect(
			parse((m) => {
				delete m.promises[0].breach;
			})()!.promises[0].status,
		).toBe("broken");
	});

	test("a promise that ends as it is made is refused", () => {
		const s = promised();
		const memory = structuredClone(memoryOf(s));
		memory.promises[0].untilS = memory.promises[0].atS;
		expect(() => parsed(memory, row(s), s.world.gameTime)).toThrow(
			"incident memory",
		);
	});

	test("reads back at every bound", () => {
		for (const mutate of [
			(m: IncidentMemory) => {
				breach(m).via!.system = 0;
			},
			(m: IncidentMemory) => {
				breach(m).via!.system = 255;
			},
			(m: IncidentMemory) => {
				breach(m).via!.atS = breach(m).atS;
			},
			(m: IncidentMemory) => {
				breach(m).heardAtS = breach(m).via!.atS;
			},
		])
			expect(parse(mutate)).not.toThrow();
	});

	test("the agreed end holds, and a promise without one lasts the usual window", () => {
		const promise = promiseOf(promised());
		expect(
			bindsAt({ ...promise, untilS: promise.atS + 5 }, promise.atS + 4),
		).toBe(true);
		expect(
			bindsAt({ ...promise, untilS: promise.atS + 5 }, promise.atS + 5),
		).toBe(false);
		const { untilS, ...old } = promise;
		expect(exclusiveUntilS(old)).toBe(untilS!);
		expect(
			parse((m) => {
				delete m.promises[0].untilS;
			}),
		).not.toThrow();
	});

	test("a passage has no agreed end", () => {
		const trip = (untilS?: number) =>
			parse((m) => {
				m.contacts.push({
					name: "Mara",
					fact: "recording",
					atS: binding.lossAtS,
				});
				m.promises.push({
					id: "trip",
					kind: "passage",
					subject: "Mara",
					beneficiary: "Mara",
					destination: "home",
					atS: binding.lossAtS,
					status: "pending",
					...(untilS === undefined ? {} : { untilS }),
				});
			});
		expect(trip()).not.toThrow();
		expect(trip(1e6)).toThrow("incident memory");
	});

	test("a sale breaks the promise until the moment it ends", () => {
		const until = memoryOf(heard).promises[0].atS + EXCLUSIVE_WINDOW_S;
		const soldAt = (atS: number) => {
			const memory = structuredClone(memoryOf(heard));
			memory.receipts[1].atS = atS;
			memory.promises[0].breach = { buyer: "authority", atS };
			return () => parsed(memory, row(heard), until + 1);
		};
		expect(soldAt(until - 1)).not.toThrow();
		expect(soldAt(until)).toThrow("incident memory");
	});

	const faults: Record<string, (m: any) => void> = {
		"a sale before the promise": (m) => {
			m.promises[0].atS += 1;
		},
		"a receipt for something else": (m) => {
			m.facts.push({ ...m.facts[0], id: "other" });
			m.receipts[1].fact = "other";
		},
		"a kept promise": (m) => {
			m.promises[0].status = "pending";
		},
		"an end before the breach": (m) => {
			m.promises[0].untilS = breach(m).atS;
		},
		"no real end": (m) => {
			m.promises[0].untilS = Number.POSITIVE_INFINITY;
		},
		"a settled promise": (m) => {
			m.promises[0].status = "settled";
		},
		"no receipt behind it": (m) => {
			m.receipts.pop();
		},
		"another time than the receipt": (m) => {
			breach(m).atS += 1;
		},
		"the buyer who was promised": (m) => {
			breach(m).buyer = "merchant";
		},
		"an unknown field": (m) => {
			m.promises[0].breach.extra = 1;
		},
		"nothing in it": (m) => {
			m.promises[0].breach = null;
		},
		"an unknown field on the way": (m) => {
			m.promises[0].breach.via.extra = 1;
		},
		"no system on the way": (m) => {
			breach(m).via!.system = 1.5;
		},
		"a system off the map": (m) => {
			breach(m).via!.system = 256;
		},
		"a negative system": (m) => {
			breach(m).via!.system = -1;
		},
		"an unnamed station on the way": (m) => {
			breach(m).via!.stationId = "";
		},
		"a relay before the sale": (m) => {
			breach(m).via!.atS = breach(m).atS - 1;
		},
		"a relay in the future": (m) => {
			breach(m).via!.atS = 1e9;
		},
		"news nobody carried": (m) => {
			delete m.promises[0].breach.via;
		},
		"news before the relay": (m) => {
			breach(m).heardAtS = breach(m).via!.atS - 1;
		},
		"news from the future": (m) => {
			breach(m).heardAtS = 1e9;
		},
		"a passage": (m) => {
			m.contacts.push({
				name: "recording",
				fact: "recording",
				atS: m.promises[0].atS,
			});
			m.promises[0].kind = "passage";
			delete m.promises[0].untilS;
		},
	};
	for (const [name, mutate] of Object.entries(faults))
		test(`is refused with ${name}`, () => {
			expect(parse(mutate)).toThrow("incident memory");
		});

	test("cannot be taken back, moved or refreshed", () => {
		const id = memoryIncidentId(row(heard));
		const change = (mutate: (m: any) => void) => {
			const { incidentId: _, ...memory } = structuredClone(memoryOf(heard));
			mutate(memory);
			return () => rememberIncident(heard.world, 0, id, memory);
		};
		for (const mutate of [
			(m: any) => {
				delete m.promises[0].breach;
			},
			(m: any) => {
				m.promises[0].untilS += 1;
			},
			(m: any) => {
				delete m.promises[0].breach.heardAtS;
			},
			(m: any) => {
				m.promises[0].breach.heardAtS = heard.world.gameTime - 1;
			},
			(m: any) => {
				m.promises[0].breach.via.stationId = "other";
			},
		])
			expect(change(mutate)).toThrow("incident memory");
		expect(change(() => {})).not.toThrow();
	});
});
