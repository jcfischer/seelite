import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DockingComputer, flyComputer } from "../src/docking-computer";
import { stagedHull } from "../src/staged-hulls";
import { formsInPlay } from "../src/station";
import { stagedPose } from "../src/station-activity";
import { admittedHulls } from "../src/station-interior";
import { length, scale } from "../src/vec3";
import {
	FIXTURE_AXIS as axis,
	FIXTURE_REFERENCE as reference,
	flyTheComputer,
} from "../tests/helpers/fly-the-computer";
import { direction } from "../tests/helpers/route-fixtures";
import { requireStagedShip } from "../tests/helpers/staged-yard";

interface Run {
	key: string;
	docked: boolean;
	hits: number;
	damage: number;
	refused: string | null;
}
const readRuns = (path: string): Run[] =>
	readFileSync(path, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as Run);
const [output, baselineModule, afterPath] = process.argv.slice(2);
if (output === "--compare") {
	if (!baselineModule || !afterPath)
		throw new Error("--compare before.jsonl after.jsonl");
	const baseline = readRuns(baselineModule);
	const before = new Map(baseline.map((run) => [run.key, run]));
	if (before.size !== baseline.length)
		throw new Error("Duplicate baseline keys");
	const after = readRuns(afterPath);
	const lost: string[] = [];
	const newHits: string[] = [];
	const transitions: Record<string, number> = {};
	const outcome = (run: Run) => {
		if (run.docked) return "dock";
		if (run.hits) return "hit";
		return run.refused ? "refused" : "timeout";
	};
	for (const run of after) {
		const old = before.get(run.key);
		if (!old) throw new Error("No baseline for " + run.key);
		before.delete(run.key);
		const transition = outcome(old) + " -> " + outcome(run);
		transitions[transition] = (transitions[transition] ?? 0) + 1;
		if (old.docked && !run.docked) lost.push(run.key);
		if (!old.hits && run.hits) newHits.push(run.key);
	}
	if (before.size)
		throw new Error("Missing runs: " + [...before.keys()].join(", "));
	console.log(
		JSON.stringify(
			{ pairs: after.length, transitions, lost, newHits },
			null,
			2,
		),
	);
	process.exit(lost.length || newHits.length ? 1 : 0);
}
if (!output)
	throw new Error(
		"Usage: bun scripts/measure-shipyard-braking.ts output.jsonl [baseline-computer.ts]",
	);
const computer: {
	DockingComputer: typeof DockingComputer;
	flyComputer: typeof flyComputer;
} = baselineModule
	? await import(resolve(baselineModule))
	: { DockingComputer, flyComputer };
writeFileSync(output, "");
for (const form of formsInPlay("shipyard")) {
	const staged = stagedHull(
		"yard",
		stagedPose(requireStagedShip("shipyard", form)),
	);
	for (const hull of admittedHulls("shipyard")) {
		for (let i = 0; i < 120; i++)
			for (const km of [1.4, 2.5])
				for (const kms of [0.3, 0.5]) {
					const way = direction(i, 120);
					const run = flyTheComputer({
						type: "shipyard",
						hull,
						axis,
						reference,
						spinRpm: 0,
						axisSwingRadPerS: 0,
						from: scale(way, km),
						vel: scale(way, -kms),
						stationPlan: { formId: form, berthSeed: 1, assemblySeed: 0 },
						staged,
						coastAfterRefusal: true,
						route: new computer.DockingComputer().route,
						computer: computer.flyComputer,
					});
					appendFileSync(
						output,
						JSON.stringify({
							key: `${form}/${hull}/${i}/${km}/${kms}`,
							docked: run.docked,
							refused: run.refused,
							hits: run.impacts.length,
							damage: run.impacts.reduce((sum, hit) => sum + hit.damage, 0),
							seconds: run.gameTime,
							refusalSpeed: run.refusalPose
								? length(run.refusalPose.vRel)
								: null,
							violations: run.violations,
						}) + "\n",
					);
				}
		console.log(form, hull);
	}
}
console.log(
	"Wrote",
	output,
	readFileSync(output, "utf8").trim().split("\n").length,
	"runs",
);
