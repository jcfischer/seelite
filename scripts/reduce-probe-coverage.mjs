#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	gameMembers,
	reduceCoverageRecords,
} from "./lib/probe-coverage-map.mjs";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
	console.error(
		"usage: reduce-probe-coverage.mjs <coverage-dir> <out.json>, the dir from SEELITE_PROBE_COVERAGE=<dir> npm run probe",
	);
	process.exit(2);
}
const records = readdirSync(dir)
	.filter((f) => f.endsWith(".json"))
	.map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
const source = (sha) => readFileSync(join(dir, "sources", `${sha}.js`), "utf8");
const reduced = reduceCoverageRecords(records, source);
const members = gameMembers(reduced.original).members.map((m) => m.name);
writeFileSync(
	out,
	JSON.stringify(
		{
			mainSha256: createHash("sha256").update(reduced.original).digest("hex"),
			members: [...new Set(members)].sort(),
			probes: reduced.probes,
			problems: reduced.problems,
		},
		null,
		1,
	),
);
console.log(
	`${Object.keys(reduced.probes).length} probes with coverage, ${reduced.problems.length} problems, written to ${out}`,
);
for (const p of reduced.problems) console.log(`  ${p}`);
