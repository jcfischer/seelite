import { expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { parse } from "@typescript-eslint/parser";
import { auditCheckPredicates } from "../scripts/lib/probe-check-audit.mjs";
import originalRows from "./fixtures/probe-save-checks.json";

const source = [
	"../scripts/probe-save.mjs",
	"../scripts/probe-save-storage.mjs",
	"../scripts/lib/yard-save-probe.mjs",
]
	.map((path) => new URL(path, import.meta.url))
	.filter(existsSync)
	.map((path) => readFileSync(path, "utf8"))
	.join("\n");

test("the split keeps every original save check condition and row name exactly once", () => {
	const rows: { name: string; predicate: string }[] = [];
	function visit(node: unknown) {
		if (!node || typeof node !== "object") return;
		const item = node as Record<string, any>;
		if (
			item.type === "CallExpression" &&
			item.callee.type === "Identifier" &&
			item.callee.name === "check"
		)
			rows.push({
				name: item.arguments[0].value,
				predicate: source.slice(...item.arguments[1].range),
			});
		for (const [key, value] of Object.entries(item)) {
			if (["range", "loc", "comments", "tokens"].includes(key)) continue;
			if (Array.isArray(value)) value.forEach(visit);
			else if (value && typeof value === "object") visit(value);
		}
	}
	visit(parse(source, { range: true, sourceType: "module" }));
	expect(rows.map(({ name }) => name).sort()).toEqual(
		originalRows.map(({ name }) => name).sort(),
	);
	for (const original of originalRows) {
		const [current] = rows.filter(({ name }) => name === original.name);
		const check = ({ name, predicate }: typeof original) =>
			`check(${JSON.stringify(name)}, ${predicate});`;
		expect(auditCheckPredicates(check(original), check(current))).toEqual({
			matched: 1,
			missing: [],
			added: [],
		});
	}
});
