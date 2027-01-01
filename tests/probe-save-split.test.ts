import { expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { parse } from "@typescript-eslint/parser";
import { auditCheckPredicates } from "../scripts/lib/probe-check-audit.mjs";
import originalRows from "./fixtures/probe-save-checks.json";

const probeSources = [
	"../scripts/probe-save.mjs",
	"../scripts/probe-save-storage.mjs",
	"../scripts/lib/yard-save-probe.mjs",
]
	.map((path) => new URL(path, import.meta.url))
	.filter(existsSync)
	.map((path) => readFileSync(path, "utf8"));

test("the split keeps every original save check condition and row name exactly once", () => {
	const before = originalRows
		.map(
			({ name, predicate }) => `check(${JSON.stringify(name)}, ${predicate});`,
		)
		.join("\n");
	const after = probeSources.join("\n");
	expect(auditCheckPredicates(before, after)).toEqual({
		matched: originalRows.length,
		missing: [],
		added: [],
	});
	const names: string[] = [];
	function visit(node: unknown) {
		if (!node || typeof node !== "object") return;
		const item = node as Record<string, any>;
		if (
			item.type === "CallExpression" &&
			item.callee.type === "Identifier" &&
			item.callee.name === "check"
		)
			names.push(item.arguments[0].value);
		for (const [key, value] of Object.entries(item)) {
			if (["range", "loc", "comments", "tokens"].includes(key)) continue;
			if (Array.isArray(value)) value.forEach(visit);
			else if (value && typeof value === "object") visit(value);
		}
	}
	visit(parse(after, { sourceType: "module" }));
	expect(names.sort()).toEqual(originalRows.map(({ name }) => name).sort());
});
