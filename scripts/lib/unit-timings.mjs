import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const TIMINGS_PATH = "tests/timings.json";

const SHARD_ARTIFACT = /^unit-timings-(\d+)$/;
const HEAVY_SHARE_OF_A_SHARD = 0.05;

const sum = (values) => values.reduce((total, ms) => total + ms, 0);

export const readTimings = (path) => {
	const read = JSON.parse(readFileSync(path, "utf8"));
	if (read.version !== 1) throw new Error(`${path}: version ${read.version}`);
	return read.files;
};

export const writeTimings = (files) => {
	const sorted = Object.fromEntries(
		Object.entries(files).sort(([a], [b]) => a.localeCompare(b)),
	);
	writeFileSync(
		TIMINGS_PATH,
		`${JSON.stringify({ version: 1, files: sorted }, null, "\t")}\n`,
	);
};

/** How many shards the workflow's unit job has, whatever other jobs have. */
export const unitShardCount = (workflow) =>
	Number(
		workflow.match(/^ {2}unit:\n(?:(?: {4}.*)?\n)*? +total: \[(\d+)\]$/m)?.[1],
	);

export const readShards = (dir) => {
	const expected = unitShardCount(
		readFileSync(".github/workflows/ci.yml", "utf8"),
	);
	const shards = readdirSync(dir)
		.filter((name) => SHARD_ARTIFACT.test(name))
		.map((name) => ({
			shard: Number(name.match(SHARD_ARTIFACT)[1]),
			files: readTimings(join(dir, name, "timings.json")),
		}));
	if (shards.length !== expected)
		throw new Error(`${shards.length} of ${expected} shard timings in ${dir}`);
	return shards;
};

export const judgeTimings = ({ committed, shards, exists }) => {
	const current = Object.entries(committed).filter(([file]) => exists(file));
	const limitMs =
		(HEAVY_SHARE_OF_A_SHARD * sum(current.map(([, ms]) => ms))) / shards.length;
	const heavy = shards.flatMap(({ shard, files }) => {
		const ran = Object.entries(files);
		const listed = ran.filter(([file]) => file in committed);
		const slowdown =
			sum(listed.map(([, ms]) => ms)) /
			sum(listed.map(([file]) => committed[file]));
		if (!(slowdown > 0))
			throw new Error(`shard ${shard} ran no listed file to compare with`);
		return ran
			.filter(([file]) => !(file in committed) && exists(file))
			.map(([file, ms]) => ({ file, measuredMs: ms, listMs: ms / slowdown }))
			.filter(({ listMs }) => listMs >= limitMs);
	});
	return {
		limitMs,
		heavy: heavy.sort((a, b) => b.listMs - a.listMs),
		stale: Object.keys(committed).filter((file) => !exists(file)),
	};
};

export const addMissing = (committed, { heavy, stale }) => ({
	...Object.fromEntries(
		Object.entries(committed).filter(([file]) => !stale.includes(file)),
	),
	...Object.fromEntries(
		heavy.map(({ file, listMs }) => [file, Math.round(listMs)]),
	),
});

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

export const timingsReport = ({ verdict, changed, pullRequest, runId }) => {
	const fix = `Run \`npm run test:timings -- --missing ${runId}\` and commit ${TIMINGS_PATH}.`;
	const blocks = ({ file }) => pullRequest && changed.has(file);
	const heavy = verdict.heavy.map(
		(entry) =>
			`::${blocks(entry) ? "error" : "warning"} file=${entry.file},title=Heavy test file without a timing entry::${entry.file} took ${seconds(entry.measuredMs)} in this run and has no entry in ${TIMINGS_PATH}, so CI cannot balance its shards around it. That is ${seconds(entry.listMs)} at the list's speed, and a file needs an entry from ${seconds(verdict.limitMs)}. ${fix}`,
	);
	const stale = verdict.stale.map(
		(file) =>
			`::warning file=${TIMINGS_PATH},title=Timing entry for a missing file::${file} has an entry in ${TIMINGS_PATH} but no longer exists. ${fix}`,
	);
	return {
		lines: [...heavy, ...stale],
		failed: verdict.heavy.some(blocks),
	};
};
