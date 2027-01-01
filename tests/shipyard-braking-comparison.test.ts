import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = (key: string, hits = 0, damage = 0, docked = false) => ({
	key,
	hits,
	damage,
	docked,
	refused: null,
});

function compare(
	before: ReturnType<typeof run>[],
	after: ReturnType<typeof run>[],
) {
	const dir = mkdtempSync(join(tmpdir(), "shipyard-comparison-"));
	try {
		const paths = [join(dir, "before.jsonl"), join(dir, "after.jsonl")];
		for (const [i, rows] of [before, after].entries())
			writeFileSync(
				paths[i],
				rows.map((row) => JSON.stringify(row)).join("\n"),
			);
		const result = Bun.spawnSync([
			process.execPath,
			"scripts/measure-shipyard-braking.ts",
			"--compare",
			...paths,
		]);
		return {
			status: result.exitCode,
			output: result.stdout.toString(),
			error: result.stderr.toString(),
		};
	} finally {
		rmSync(dir, { recursive: true });
	}
}

test.each([
	[0, 128.61],
	[36.97, 219.98],
])(
	"an existing contact whose damage rises from %f to %f fails",
	(before, after) => {
		const result = compare(
			[run("contact", 1, before)],
			[run("contact", 1, after)],
		);
		expect(result.status).toBe(1);
		expect(JSON.parse(result.output)).toMatchObject({
			pairs: 1,
			lost: [],
			newHits: [],
			increasedDamage: [{ key: "contact", before, after }],
		});
	},
);

test("equal and reduced damage pass with every earlier dock kept", () => {
	const before = [
		run("equal", 1, 30),
		run("less", 1, 40),
		run("dock", 0, 0, true),
	];
	const after = [
		run("dock", 0, 0, true),
		run("less", 1, 20),
		run("equal", 1, 30),
	];
	const result = compare(before, after);
	expect(result.status).toBe(0);
	expect(JSON.parse(result.output)).toMatchObject({
		pairs: 3,
		increasedDamage: [],
	});
});

test.each([
	[[run("dock", 0, 0, true)], [run("dock")], "lost"],
	[[run("new-hit")], [run("new-hit", 1)], "newHits"],
] as const)(
	"a lost dock or new contact fails: %j → %j",
	(before, after, field) => {
		const result = compare([...before], [...after]);
		expect(result.status).toBe(1);
		expect(JSON.parse(result.output)[field]).toEqual([before[0].key]);
	},
);

test.each([
	[[run("one"), run("one")], [run("one")]],
	[[run("one")], [run("one"), run("one")]],
	[[run("one"), run("two")], [run("one")]],
	[[run("one")], [run("other")]],
])("an incomplete or duplicated pairing fails: %j → %j", (before, after) => {
	const result = compare(before, after);
	expect(result.status).not.toBe(0);
	expect(result.error).toMatch(/Duplicate|No baseline|Missing runs/);
});
