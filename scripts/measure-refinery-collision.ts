import { cpus, loadavg } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
	hullBox,
	IDENTITY_AXES,
	sweepShip,
	type SolidMotion,
} from "../src/collision";
import { HULL_SPECS } from "../src/hull";
import {
	refineryStructureMembers,
	refineryMemberPose,
} from "../src/refinery-structure-members";
import { resolverPrimitive, stationProxy } from "../src/station-proxy";
import { STATION_GEOMETRY } from "../src/station";
import { MAX_DT } from "../src/units";
import { add, scale, v3 } from "../src/vec3";
import { median, seededShuffler } from "./lib/measurement.mjs";

const frames = 200,
	blocks = 7,
	shuffle = seededShuffler(1539);
const report = {
	cpu: cpus()[0].model,
	load: loadavg(),
	frames,
	blocks,
	fixtures: [] as unknown[],
};
for (const form of ["a", "b", "c", "d"] as const) {
	const proxy = stationProxy("refinery", form, 0, 0)!;
	const members = refineryStructureMembers(form);
	const added = new Set(
		members.map((m) => {
			const p = refineryMemberPose(m);
			return [p.centre.x / 1000, p.centre.y / 1000, p.centre.z / 1000].join();
		}),
	);
	const baseline = proxy.spinning.filter(
		(p) => p.kind !== "box" || !added.has([p.cx, p.cy, p.cz].join()),
	);
	if (proxy.spinning.length - baseline.length !== members.length)
		throw Error("Wrong baseline proxy partition");
	const pose = { origin: v3(), ...IDENTITY_AXES };
	const arms = [baseline, proxy.spinning].map((primitives) => [
		{
			start: pose,
			end: pose,
			velStart: v3(),
			velEnd: v3(),
			primitives: primitives.map(resolverPrimitive),
		},
	]);
	const member = refineryMemberPose(members[0]);
	const centre = scale(member.centre, 0.001),
		axis = member.axes[0];
	const plane = STATION_GEOMETRY.refinery.aperturePlaneKm;
	const fixtures = [
		{ name: "docking-axis", from: v3(0, 0, plane + 0.2), to: v3(0, 0, plane) },
		{
			name: "first-member-crossing",
			from: add(centre, scale(axis, -0.1)),
			to: add(centre, scale(axis, 0.1)),
		},
	];
	for (const fixture of fixtures) {
		const velocity = scale(
			add(fixture.to, scale(fixture.from, -1)),
			1 / MAX_DT,
		);
		const hull = HULL_SPECS.courier;
		const ship: SolidMotion = {
			start: { origin: fixture.from, ...IDENTITY_AXES },
			end: { origin: fixture.to, ...IDENTITY_AXES },
			velStart: velocity,
			velEnd: velocity,
			primitives: [hullBox(hull.env, hull.envCentre)],
		};
		const samples = [[], []] as number[][];
		const impacts = arms.map(
			(solids) => sweepShip(ship, solids, MAX_DT).impacts.length,
		);
		for (const solids of arms)
			for (let i = 0; i < 100; i++) sweepShip(ship, solids, MAX_DT);
		for (let block = 0; block < blocks; block++)
			for (const arm of shuffle([0, 1])) {
				const start = performance.now();
				let observedImpacts = 0;
				for (let i = 0; i < frames; i++)
					observedImpacts += sweepShip(ship, arms[arm], MAX_DT).impacts.length;
				if (observedImpacts !== impacts[arm] * frames)
					throw Error("Collision outcome changed in timed block");
				samples[arm].push((performance.now() - start) / frames);
			}
		const row = {
			form,
			fixture: fixture.name,
			proxyCounts: [baseline.length, proxy.spinning.length],
			impacts,
			samples,
			medianMs: samples.map(median),
		};
		report.fixtures.push(row);
		console.log(JSON.stringify(row));
	}
}
const out = process.argv[2] ?? "probe-shots/refinery-collision-cost.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
