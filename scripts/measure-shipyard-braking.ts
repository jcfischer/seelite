import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	type ComputerFlight,
	type ComputerFlightInput,
	DockingComputer,
	flyComputer,
} from "../src/docking-computer";
import { speedDemand } from "../src/sim";
import { formsInPlay } from "../src/station";
import { admittedHulls } from "../src/station-interior";
import { length } from "../src/vec3";
import { flyTheComputer } from "../tests/helpers/fly-the-computer";
import { shipyardStart } from "../tests/helpers/shipyard-start";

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

function compareRuns(beforePath: string, afterPath: string): number {
	const baseline = readRuns(beforePath);
	const before = new Map(baseline.map((run) => [run.key, run]));
	if (before.size !== baseline.length)
		throw new Error("Duplicate baseline keys");
	const after = readRuns(afterPath);
	const lost: string[] = [];
	const newHits: string[] = [];
	const increasedDamage: { key: string; before: number; after: number }[] = [];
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
		if (run.damage > old.damage)
			increasedDamage.push({
				key: run.key,
				before: old.damage,
				after: run.damage,
			});
	}
	if (before.size)
		throw new Error("Missing runs: " + [...before.keys()].join(", "));
	console.log(
		JSON.stringify(
			{ pairs: after.length, transitions, lost, newHits, increasedDamage },
			null,
			2,
		),
	);
	return lost.length || newHits.length || increasedDamage.length ? 1 : 0;
}

type HistoricalFlight =
	| Extract<ComputerFlight, { engaged: false }>
	| (Omit<Extract<ComputerFlight, { engaged: true }>, "demand" | "assist"> &
			Partial<
				Pick<Extract<ComputerFlight, { engaged: true }>, "demand" | "assist">
			>);

async function sweep(output: string, modulePath?: string): Promise<void> {
	const computer: {
		DockingComputer: typeof DockingComputer;
		flyComputer: (input: ComputerFlightInput) => HistoricalFlight;
	} = modulePath
		? await import(resolve(modulePath))
		: { DockingComputer, flyComputer };
	const fly = (input: ComputerFlightInput): ComputerFlight => {
		const flight = computer.flyComputer(input);
		if (!flight.engaged) return flight;
		return {
			...flight,
			demand: flight.demand ?? speedDemand(flight.throttle),
			assist: flight.assist ?? true,
		};
	};
	writeFileSync(output, "");
	for (const form of formsInPlay("shipyard")) {
		for (const hull of admittedHulls("shipyard")) {
			for (let i = 0; i < 120; i++)
				for (const km of [1.4, 2.5])
					for (const kms of [0.3, 0.5]) {
						const run = flyTheComputer({
							...shipyardStart(form, hull, i, km, kms),
							route: new computer.DockingComputer().route,
							computer: fly,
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
}

const [mode, ...args] = process.argv.slice(2);
if (mode === "--compare") {
	const [beforePath, afterPath] = args;
	if (!beforePath || !afterPath)
		throw new Error("--compare before.jsonl after.jsonl");
	process.exitCode = compareRuns(beforePath, afterPath);
} else {
	const output = mode;
	const [modulePath] = args;
	if (!output)
		throw new Error(
			"Usage: bun scripts/measure-shipyard-braking.ts output.jsonl [baseline-computer.ts]",
		);
	await sweep(output, modulePath);
}
