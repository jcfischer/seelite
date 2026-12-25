import { expect, test } from "bun:test";
import { sweepBody } from "../src/live-cockpit";
import { sweepSources } from "../src/system-sweep";
import {
	beltSweepCompletion,
	sweepPanel,
	sweepCompletion,
	sweepRowLabel,
} from "../src/system-sweep-view";
import { newWorld, recordBeltSweep } from "../src/world-state";

test("each EDVESO sweep offers its charted site without turning regional hints into targets", () => {
	let world = newWorld(6218014);
	for (let i = 0; i <= 12; i++) {
		const readings = sweepSources(world, 0, 37);
		const context = {
			galaxyIndex: 0,
			systemIndex: 37,
			fitted: true,
			visible: true,
			flying: true,
			cruise: false,
			charge: null,
			status: beltSweepCompletion(readings, true),
		};
		const panel = sweepPanel(readings, 0, world.seed, {
			...context,
			chartedSite: (id) => ({ id, name: "Site & mine", range: "0.188 AU" }),
		});
		const html = sweepBody(panel);
		expect(panel.rows.map((r) => r.id)).toEqual(readings.map((r) => r.id));
		const remote = readings.flatMap((r) => [
			{ ...r, galaxyIndex: 1 },
			{ ...r, systemIndex: 38 },
		]);
		expect(sweepPanel(remote, 0, world.seed, context).rows).toEqual([]);
		expect(
			sweepPanel(readings, 0, world.seed, { ...context, visible: false }).rows,
		).toEqual([]);
		expect(panel.rows.map((r) => r.label)).toEqual(
			readings.map((r) =>
				r.kind === "field"
					? "Belt site charted · Site & mine"
					: sweepRowLabel(r),
			),
		);
		expect(
			sweepPanel(readings, 0, world.seed, context).rows.map((r) => r.label),
		).toEqual(readings.map(sweepRowLabel));
		expect(
			sweepBody(sweepPanel(readings, 0, world.seed, context)),
		).not.toContain("data-live-nav-target");
		if (i === 12) {
			expect(panel.status).toContain("All belt sites charted");
			expect(html).not.toContain("data-live-nav-target");
			expect(beltSweepCompletion(readings, false)).not.toContain("belt");
			break;
		}
		expect(panel.status).toBe(sweepCompletion(readings.length));
		expect(html.match(/data-live-nav-target=/g)).toHaveLength(1);
		expect(html).toContain(
			'data-live-nav-target="field-' + String(i + 2).padStart(2, "0") + '"',
		);
		expect(html).toContain("Site &amp; mine · 0.188 AU");
		expect(html.indexOf("data-live-nav-target")).toBeLessThan(
			html.indexOf("data-live-sweep-region"),
		);
		expect(
			sweepBody(
				sweepPanel(readings, 0, world.seed, {
					...context,
					visible: false,
					chartedSite: () => {
						throw Error();
					},
				}),
			),
		).not.toContain("data-live-nav-target");
		world = recordBeltSweep(world, 0, 37);
	}
});
