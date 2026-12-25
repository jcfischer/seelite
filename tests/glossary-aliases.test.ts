import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type Alias,
	avoidedAliases,
	sourceText,
	usesOf,
} from "./helpers/glossary-aliases";

const ROOT = join(import.meta.dir, "..");
const BASELINE_FILE = "tests/glossary-aliases-baseline.json";
const keyOf = ({ term, alias }: Alias) => `${term}: ${alias}`;

describe("an _Avoid_ alias is not a word the code already uses", () => {
	const source = sourceText(ROOT);
	const used = avoidedAliases(
		readFileSync(join(ROOT, "CONTEXT.md"), "utf8"),
	).filter(({ alias }) => usesOf(alias, source) > 0);
	const baseline: string[] = JSON.parse(
		readFileSync(join(ROOT, BASELINE_FILE), "utf8"),
	);

	test("CONTEXT.md bans no word src/ uses, beyond the baseline", () => {
		const fresh = used
			.filter((a) => !baseline.includes(keyOf(a)))
			.map(
				(a) =>
					`CONTEXT.md:${a.line} bans "${a.alias}" for ${a.term}, and src/ says it ${usesOf(a.alias, source)} times: write it as a scope note beside the term, or rename those uses to ${a.term} in the same change`,
			);
		expect(fresh).toEqual([]);
	});

	test("a baselined alias that is gone or unused is deleted from the baseline", () => {
		const keys = used.map(keyOf);
		const stale = baseline
			.filter((key) => !keys.includes(key))
			.map((key) => `delete "${key}" from ${BASELINE_FILE}`);
		expect(stale).toEqual([]);
	});
});

describe("avoidedAliases", () => {
	test("reads each alias with its term, across lines and without its brackets", () => {
		const md = [
			"**Call**:",
			"A party asking the pilot to talk.",
			"_Avoid_: Incoming hail, message (that is",
			"any text); `ping`.",
			"**Scope note, not an _Avoid_ line.** Hail, wave.",
			"",
			"**Lead**:",
			"_Avoid_: Mission <!-- glossary-ignore: Mission -->",
		].join("\n");
		expect(avoidedAliases(md)).toEqual([
			{ term: "Call", alias: "Incoming hail", line: 3 },
			{ term: "Call", alias: "message", line: 3 },
			{ term: "Call", alias: "ping", line: 3 },
			{ term: "Lead", alias: "Mission", line: 8 },
		]);
	});
});

describe("usesOf", () => {
	test("counts whole words in any case and no part of a longer name", () => {
		const text = "the message, a message; messages errormessage message$";
		expect(usesOf("Message", text)).toBe(2);
		expect(usesOf("a message", text)).toBe(1);
	});
});
