import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
	judgeTimings,
	readShards,
	readTimings,
	TIMINGS_PATH,
	timingsReport,
} from "./lib/unit-timings.mjs";

const { GITHUB_EVENT_NAME, GITHUB_RUN_ID = "<run-id>" } = process.env;
const changed = new Set(
	execFileSync(
		"git",
		["diff", "--name-only", "HEAD^1", "HEAD", "--", "tests/"],
		{ encoding: "utf8" },
	).split("\n"),
);
const { lines, failed } = timingsReport({
	verdict: judgeTimings({
		committed: readTimings(TIMINGS_PATH),
		shards: readShards(process.argv[2]),
		exists: existsSync,
	}),
	changed,
	pullRequest: GITHUB_EVENT_NAME === "pull_request",
	runId: GITHUB_RUN_ID,
});
for (const line of lines) console.log(line);
if (!lines.length)
	console.log(`check-unit-timings: ${TIMINGS_PATH} lists every heavy file`);
process.exit(failed ? 1 : 0);
