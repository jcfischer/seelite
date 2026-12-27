import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	addMissing,
	judgeTimings,
	readShards,
	readTimings,
	TIMINGS_PATH,
	writeTimings,
} from "./lib/unit-timings.mjs";

const gh = (args) => execFileSync("gh", args, { encoding: "utf8" }).trim();

const latestGreenMainRun = () =>
	gh([
		"run",
		"list",
		"--workflow",
		"ci.yml",
		"--branch",
		"main",
		"--status",
		"success",
		"--limit",
		"1",
		"--json",
		"databaseId",
		"-q",
		".[0].databaseId",
	]);

const args = process.argv.slice(2);
const onlyMissing = args[0] === "--missing";
const runId = args[onlyMissing ? 1 : 0] ?? latestGreenMainRun();
if (!/^\d+$/.test(runId)) {
	console.error(`update-unit-timings: no CI run id (got "${runId}")`);
	process.exit(1);
}

const everyMeasured = (shards) => {
	const files = {};
	for (const { shard, files: read } of shards) {
		for (const file of Object.keys(read))
			if (file in files)
				throw new Error(
					`shard ${shard}: ${file} is in another shard's artifact`,
				);
		Object.assign(files, read);
	}
	return Object.fromEntries(
		Object.entries(files).filter(([file, ms]) => existsSync(file) && ms > 0),
	);
};

const dir = mkdtempSync(join(tmpdir(), "unit-timings-"));
try {
	gh(["run", "download", runId, "--pattern", "unit-timings-*", "--dir", dir]);
	const shards = readShards(dir);
	if (onlyMissing) {
		const committed = readTimings(TIMINGS_PATH);
		const verdict = judgeTimings({ committed, shards, exists: existsSync });
		writeTimings(addMissing(committed, verdict));
		for (const { file, listMs } of verdict.heavy)
			console.log(
				`update-unit-timings: added ${file}, ${Math.round(listMs)} ms`,
			);
		for (const file of verdict.stale)
			console.log(`update-unit-timings: removed ${file}`);
		console.log(
			`update-unit-timings: run ${runId}, ${verdict.heavy.length} added, ${verdict.stale.length} removed -> ${TIMINGS_PATH}`,
		);
	} else {
		const kept = everyMeasured(shards);
		writeTimings(kept);
		const total = Object.values(kept).reduce((sum, ms) => sum + ms, 0);
		console.log(
			`update-unit-timings: run ${runId}, ${shards.length} shards, ${Object.keys(kept).length} files, ${Math.round(total / 1000)} s summed -> ${TIMINGS_PATH}`,
		);
	}
} catch (error) {
	console.error(`update-unit-timings: ${error.message}`);
	process.exitCode = 1;
} finally {
	rmSync(dir, { recursive: true, force: true });
}
