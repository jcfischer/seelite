import { incidentIdOf } from "./helpers/shipment-incident";
import { expect, test } from "bun:test";
import {
	recordCarrierRelay,
	recordDestinationReport,
	shipmentLeads,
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
	shipments: shipmentLeads(world, 0, {
		system: binding.system,
		stationId: stationId ?? null,
	}),
});

test("the Journal shows source, age and region, with nothing to accept", () => {
	const world = relay(recordDestinationReport(lost, dock, now), now);
	const here = { system: binding.system, stationId: null };
	const lead = shipmentLeads(world, 0, here)[0]!;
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
	const report = view(world, binding.to).shipments![0]!.report!;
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
	const { shipmentReports } = await import("../src/missing-shipment-careers");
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
		selected: new Map(),
	};
	expect(
		journalBody({
			...view(world),
			shipments: shipmentReports(input),
		}),
	).toMatchSnapshot();
	ladders.banked.trade = threshold("trade", 1);
	ladders.banked.exploration = threshold("exploration", 1);
	expect(
		journalBody({
			...view(world),
			shipments: shipmentReports({
				...input,
				selected: new Map([[incidentIdOf(world), ["trade", "exploration"]]]),
			}),
		}),
	).toMatchSnapshot();
});

test("Board and Journal draw each handover line and only the offered actions", () => {
	const handoffs = [
		{
			incidentId: "0:a<b",
			lines: ["first", "second"],
			actions: [
				{
					item: "cargo" as const,
					galaxy: 0,
					incidentId: "0:a<b",
					label: "Return <it>",
				},
				{
					item: "recorder" as const,
					galaxy: 0,
					incidentId: "0:a<b",
					label: "Submit",
				},
			],
		},
		{ incidentId: "1:c", lines: ["third"], actions: [] },
	];
	const button = (item: string, label: string) =>
		`<button class="lc-station-action" type="button" data-live-request-action="handoff-${item}" data-live-request-id="0:a&lt;b">${label}</button>`;
	const line = (text: string) =>
		`<span class="lc-request-trail" data-live-shipment-outcome>${text}</span>`;
	const block = (id: string, body: string) =>
		`<p class="lc-request-arc" data-live-shipment-handoff="${id}"><strong>Recovered from the lost freighter.</strong>${body}</p>`;
	const expected =
		block(
			"0:a&lt;b",
			`${line("first")}${line("second")}${button("cargo", "Return &lt;it&gt;")}${button("recorder", "Submit")}`,
		) + block("1:c", line("third"));
	const shown = { ...view(lost), shipments: [], handoffs };
	expect(boardBody(shown)).toContain(
		`<p class="lc-request-message" role="status"></p>${expected}<p class="lc-request-intro">`,
	);
	expect(journalBody(shown)).toContain(expected);
	expect(journalBody(shown)).not.toContain('data-live-request-empty="journal"');
	expect(boardBody({ ...shown, handoffs: undefined })).not.toContain(
		"Recovered",
	);
});

test("a closed incident is one line among the past jobs, oldest first, and leaves the Board", () => {
	const closed = (incidentId: string, closedAtS: number) => ({
		incidentId,
		closedAtS,
		lines: [`Closed <${incidentId}>`],
		actions: [],
	});
	const shown = {
		...view(lost),
		shipments: [],
		handoffs: [
			closed("b", 20),
			{ incidentId: "open", lines: ["Open."], actions: [] },
			closed("a", 10),
		],
	};
	const openOnly = { ...shown, handoffs: [shown.handoffs[1]] };
	const line = (id: string) =>
		`<p class="lc-request-past-arc" data-live-shipment-past="${id}">Closed &lt;${id}&gt;</p>`;
	expect(journalBody(shown)).toContain(
		`<h4>Past</h4>${line("a")}${line("b")}</section>`,
	);
	expect(boardBody(shown)).toBe(boardBody(openOnly));
	expect(journalBody(openOnly)).not.toContain("data-live-shipment-past");
	const done = { ...shown, handoffs: [closed("a", 10)] };
	expect(journalBody(done)).toContain(line("a"));
	expect(journalBody(done)).not.toContain('data-live-request-empty="past"');
	expect(boardBody(done)).not.toContain("data-live-shipment-handoff");
	expect(journalBody({ ...done, handoffs: undefined })).toBe(
		journalBody({ ...done, handoffs: [] }),
	);
});

test("each heard incident is one entry and one notice, and none draws nothing", () => {
	const world = recordDestinationReport(lost, dock, now);
	const docked = view(world, binding.to);
	const [lead] = docked.shipments!;
	const two = { ...docked, shipments: [lead, lead] };
	const once = boardBody(docked);
	const notice = once.match(/<p class="lc-request-owed"[^]*?<\/p>/)![0];
	expect(boardBody(two)).toContain(`${notice}${notice}`);
	const journal = journalBody(docked);
	const entry = journal.match(
		/<p class="lc-request-arc" data-live-shipment-lead>[^]*?<\/p>/,
	)![0];
	expect(journalBody(two)).toContain(
		`<h4>Reports</h4>${entry}${entry}</section>`,
	);
	for (const shipments of [undefined, []]) {
		const none = { ...docked, shipments, handoffs: [] };
		expect(boardBody(none)).not.toContain("data-live-shipment-report");
		expect(journalBody(none)).not.toContain(
			'data-live-request-section="reports"',
		);
		expect(boardBody(none)).toContain(
			`<p class="lc-request-message" role="status"></p><p class="lc-request-intro">`,
		);
		expect(boardBody(none) + journalBody(none)).not.toContain("Stryker");
	}
});

test("a disabled ship's report has its own heading, a wreck's keeps the old one", () => {
	const heading = (title?: string) =>
		journalBody({
			...view(lost),
			handoffs: [{ incidentId: "x", lines: ["A line."], actions: [], title }],
		});
	expect(heading("Disabled freighter.")).toContain(
		"<strong>Disabled freighter.</strong>",
	);
	expect(heading()).toContain(
		"<strong>Recovered from the lost freighter.</strong>",
	);
});
