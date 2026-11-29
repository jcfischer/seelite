import { describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type DocMiss,
	docMisses,
	inlineSpans,
	missOf,
	sourceIndex,
} from "./helpers/doc-identifiers";

const ROOT = join(import.meta.dir, "..");
const BASELINE_FILE = "tests/doc-identifiers-baseline.json";

function baseline(): Map<string, Set<string>> {
	const raw = JSON.parse(
		readFileSync(join(ROOT, BASELINE_FILE), "utf8"),
	) as Record<string, string[]>;
	return new Map(Object.entries(raw).map(([doc, ids]) => [doc, new Set(ids)]));
}

const sentence = (m: DocMiss) =>
	`${m.doc}:${m.line} cites \`${m.identifier}\`, which ${m.why}: fix the doc to name what the code calls it, or rename the code back`;

describe("a code reference in a spec names something in the tree", () => {
	const misses = docMisses(ROOT);

	test("docs/specs and CONTEXT.md cite no missing path, line or constant beyond the baseline", () => {
		const known = baseline();
		const fresh = misses.filter((m) => !known.get(m.doc)?.has(m.identifier));
		expect(fresh.map(sentence)).toEqual([]);
	});

	test("the baseline only shrinks: an entry that now resolves is removed", () => {
		const stale = [...baseline()].flatMap(([doc, ids]) =>
			[...ids]
				.filter(
					(id) => !misses.some((m) => m.doc === doc && m.identifier === id),
				)
				.map(
					(id) =>
						`${doc}: \`${id}\` resolves now; delete it from ${BASELINE_FILE}`,
				),
		);
		expect(stale).toEqual([]);
	});
});

describe("inlineSpans", () => {
	test("reads a span that wraps onto the next line and skips fenced blocks", () => {
		const md = [
			"See `src/a.ts` and `WITCHSPACE.",
			"riftEndS` here.",
			"",
			"```ts",
			"`NOT_A_SPAN`",
			"```",
			"After `B_C`.",
		].join("\n");
		expect(inlineSpans(md)).toEqual([
			{ text: "src/a.ts", line: 1 },
			{ text: "WITCHSPACE. riftEndS", line: 1 },
			{ text: "B_C", line: 7 },
		]);
	});
});

describe("missOf", () => {
	const root = mkdtempSync(join(tmpdir(), "seelite-doc-ids-"));
	mkdirSync(join(root, "src"));
	writeFileSync(
		join(root, "src", "witchspace.ts"),
		[
			'import * as THREE from "three";',
			"export const WITCHSPACE = Object.freeze({",
			"\triftEndS: 1,",
			"});",
			"const JUMP_CHARGE_S = 2;",
			"export const ring = new THREE.Mesh();",
		].join("\n"),
	);
	const index = sourceIndex(root);
	rmSync(root, { recursive: true, force: true });

	test("a constant or member the source defines resolves", () => {
		expect(missOf("WITCHSPACE.riftEndS", index)).toBeUndefined();
		expect(missOf("JUMP_CHARGE_S", index)).toBeUndefined();
		expect(missOf("THREE.Points", index)).toBeUndefined();
		expect(missOf("CONTEXT.md", index)).toBeUndefined();
		expect(missOf("worldSeed", index)).toBeUndefined();
	});

	test("a member, constant or object the source lacks is a miss", () => {
		expect(missOf("WITCHSPACE.RING_HULL_RATIO", index)).toBe(
			"WITCHSPACE has no member RING_HULL_RATIO anywhere in src/",
		);
		expect(missOf("RING_HULL_RATIO", index)).toBe("defined nowhere in src/");
		expect(missOf("ARRIVAL_RIFT.radiusReaches", index)).toBe(
			"ARRIVAL_RIFT is defined nowhere in src/",
		);
	});

	test("a path resolves only to a file that exists and has the cited line", () => {
		const repo = sourceIndex(ROOT);
		expect(missOf("src/units.ts", repo)).toBeUndefined();
		expect(missOf("src/units.ts:1", repo)).toBeUndefined();
		expect(missOf("src/no-such-module.ts", repo)).toBe("no such file");
		expect(missOf("scripts/probe-all.mjs:999999", repo)).toMatch(
			/^line 999999 is past the file's \d+ lines$/,
		);
		expect(missOf("src/units.ts:1-999999", repo)).toMatch(/^line 999999/);
	});
});
