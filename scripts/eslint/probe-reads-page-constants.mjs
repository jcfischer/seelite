import { readFileSync } from "node:fs";
import tsParser from "@typescript-eslint/parser";

const UNITS_URL = new URL("../../src/units.ts", import.meta.url);
const COMPARISONS = new Set(["===", "!==", "==", "!=", "<", "<=", ">", ">="]);
const TRIVIAL_COUNTS = new Set([100, 1000]);
const ROWS = /^rows$|[a-z0-9_]Rows$/;
const MARKET = /market|cargo|commodit|goods/i;
const SEED_TEXT = /\bseed[ =](\d+)/i;

function numberOf(node) {
	if (node?.type === "Literal" && typeof node.value === "number")
		return node.value;
	if (
		node?.type === "UnaryExpression" &&
		node.operator === "-" &&
		node.argument.type === "Literal" &&
		typeof node.argument.value === "number"
	)
		return -node.argument.value;
	return undefined;
}

function isDistinctive(value) {
	return Number(value.toPrecision(3)) !== value;
}

/** The distinctive numeric constants `src/units.ts` exports, by value. */
export function unitsByValue(source = readFileSync(UNITS_URL, "utf8")) {
	const byValue = new Map();
	for (const statement of tsParser.parse(source, { sourceType: "module" })
		.body) {
		if (statement.type !== "ExportNamedDeclaration") continue;
		if (statement.declaration?.type !== "VariableDeclaration") continue;
		for (const d of statement.declaration.declarations) {
			const value = numberOf(d.init);
			if (value !== undefined && isDistinctive(value))
				byValue.set(value, d.id.name);
		}
	}
	return byValue;
}

function nameOf(node) {
	if (node.type === "Identifier") return node.name;
	if (node.type === "MemberExpression" && !node.computed)
		return node.property.name;
	return undefined;
}

function rowsSubject(node) {
	const counted =
		node.type === "MemberExpression" &&
		!node.computed &&
		node.property.name === "length"
			? node.object
			: node;
	const name = nameOf(counted);
	return name && ROWS.test(name) ? name : undefined;
}

let units;

/** @type {import("eslint").Rule.RuleModule} */
export const probeReadsPageConstants = {
	meta: {
		type: "problem",
		docs: {
			description:
				"A probe reads a constant the page owns instead of restating its value",
		},
		messages: {
			unit: "{{value}} is units.{{name}}: read units.{{name}} off window.__seelite (or import it from src/units.ts) instead of restating it.",
			marketRows:
				"{{subject}} compared with {{value}} restates the market's row count: read CARGO_COMMODITIES.length off the page (import it from /src/market.ts inside page.evaluate) instead of restating it.",
			rows: "{{subject}} compared with {{value}} restates a count the page owns: read the list it counts off window.__seelite (or import it from its src/ module, as CARGO_COMMODITIES from /src/market.ts) instead of restating it.",
			seed: "This text names seed {{value}}: read world.seed off window.__seelite (or declare the seed once and build the URL and this text from it) instead of restating it.",
		},
		schema: [],
	},
	create(context) {
		units ??= unitsByValue();
		const seedIn = (node, text) => {
			const found = SEED_TEXT.exec(text);
			if (found)
				context.report({ node, messageId: "seed", data: { value: found[1] } });
		};
		return {
			Literal(node) {
				if (typeof node.value === "string") return seedIn(node, node.value);
				const name =
					typeof node.value === "number" &&
					(units.get(node.value) ?? units.get(-node.value));
				if (name)
					context.report({
						node,
						messageId: "unit",
						data: { value: String(node.value), name },
					});
			},
			TemplateElement(node) {
				seedIn(node, node.value.cooked ?? node.value.raw);
			},
			BinaryExpression(node) {
				if (!COMPARISONS.has(node.operator)) return;
				for (const [count, other] of [
					[node.left, node.right],
					[node.right, node.left],
				]) {
					const value = numberOf(count);
					if (
						!Number.isInteger(value) ||
						value < 3 ||
						TRIVIAL_COUNTS.has(value)
					)
						continue;
					const subject = rowsSubject(other);
					if (!subject) continue;
					context.report({
						node,
						messageId: MARKET.test(subject) ? "marketRows" : "rows",
						data: {
							subject: context.sourceCode.getText(other),
							value: String(value),
						},
					});
				}
			},
		};
	},
};
