import { expect, test } from "bun:test";
import {
	recordCarrierRelay,
	recordDestinationReport,
	shipmentLead,
} from "../src/missing-shipment-clues";
import { emptyRequests } from "../src/requests";
import {
	boardBody,
	journalBody,
	type RequestsView,
} from "../src/requests-view";
import { advanceTo, type WorldState } from "../src/world-state";
import { carriers, incident } from "./helpers/shipment-incident";

const { binding, due, lost, stationName } = incident(47, 2);
const now = lost.gameTime;
const dock = { galaxy: 0, system: binding.system, stationId: binding.to };
const relay = (w: WorldState, at: number) =>
	recordCarrierRelay(w, { galaxy: 0, system: binding.system, carriers }, at);

const view = (world: WorldState, stationId?: string): RequestsView => ({
	state: emptyRequests(),
	offers: [],
	selectedId: null,
	message: "",
	revision: 0,
	now: world.gameTime,
	docked: null,
	hold: null,
	equipment: [],
	shipment: shipmentLead(world, 0, {
		system: binding.system,
		stationId: stationId ?? null,
	}),
});

test("the Journal shows source, age and region, with nothing to accept", () => {
	const world = relay(recordDestinationReport(lost, dock, now), now);
	const lead = shipmentLead(world, 0)!;
	const to = stationName(binding.to);
	const age = `<span data-live-request-age="${due}">${Math.floor(now - due)}s old</span>`;
	const html = journalBody(view(world));
	expect(html).toContain(
		`<section class="lc-request-section" data-live-request-section="reports"><h4>Reports</h4><p class="lc-request-arc" data-live-shipment-lead><strong>${lead.title}</strong><span class="lc-request-trail">${lead.detail}</span><span class="lc-request-trail" data-live-shipment-region>${lead.region}</span><small class="lc-request-trail" data-live-shipment-source>${to} refinery report · ${age}</small><small class="lc-request-trail" data-live-shipment-source>${to} refinery report, relayed by AD-77 · ${age}</small></p></section>`,
	);
	expect(html).not.toContain('data-live-request-action="accept"');
});

test("a Journal with nothing heard has no Reports section", () => {
	const html = journalBody(view(lost));
	expect(html).not.toContain("Reports");
	expect(html).toContain('data-live-request-empty="journal"');
});

test("an age never reads below zero", () => {
	const world = relay(lost, now);
	const early = { ...view(world), now: due - 5 };
	expect(journalBody(early)).toContain(">0s old</span>");
});

test("the destination's Board carries the report and names the short good", () => {
	const world = recordDestinationReport(lost, dock, now);
	const report = view(world, binding.to).shipment!.report!;
	expect(boardBody(view(world, binding.to))).toContain(
		`<p class="lc-request-owed" data-live-shipment-report><strong>Overdue shipment.</strong> ${report}</p>`,
	);
	expect(report).toContain(`short of ${binding.good}`);
});

test("another station's Board carries nothing", () => {
	const world = recordDestinationReport(lost, dock, now);
	expect(boardBody(view(world, binding.from))).toContain(
		'<p class="lc-request-message" role="status"></p><p class="lc-request-intro">',
	);
});

test("a market that made the shortfall up is not called short", () => {
	const later = advanceTo(lost, now + 86_400);
	const world = recordDestinationReport(later, dock, later.gameTime);
	expect(boardBody(view(world, binding.to))).toContain(
		`made up its ${binding.good}`,
	);
});

test("career controls render labels, incident identity, reasons, enablement and results", async () => {
	const { shipmentReport } = await import("../src/missing-shipment-careers");
	const { emptyLadderRecord, threshold } = await import("../src/ladder");
	const { recordBeaconSweep } = await import("../src/missing-shipment-clues");
	const world = recordBeaconSweep(
		recordDestinationReport(lost, dock, now),
		0,
		binding.system,
		now,
	);
	const ladders = emptyLadderRecord();
	const input = {
		world,
		galaxy: 0,
		system: binding.system,
		stationId: null,
		ladders,
		quotes: [],
		selected: [],
	};
	expect(
		journalBody({ ...view(world), shipment: shipmentReport(input) }),
	).toMatchSnapshot();
	ladders.banked.trade = threshold("trade", 1);
	ladders.banked.exploration = threshold("exploration", 1);
	expect(
		journalBody({
			...view(world),
			shipment: shipmentReport({
				...input,
				selected: ["trade", "exploration"],
			}),
		}),
	).toMatchSnapshot();
});
