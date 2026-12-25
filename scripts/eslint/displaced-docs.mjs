import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parse } from "@typescript-eslint/parser";

const LINTED =
	/^(?:(?:src|tests|scripts)\/.*\.(?:ts|mjs|js)|[^/]+\.(?:ts|mjs))$/;
const SKIPPED_KEYS = new Set(["parent", "range", "loc", "comments", "tokens"]);
const NAMED = new Set([
	"VariableDeclaration",
	"FunctionDeclaration",
	"ClassDeclaration",
	"TSInterfaceDeclaration",
	"TSTypeAliasDeclaration",
	"TSEnumDeclaration",
	"MethodDefinition",
	"PropertyDefinition",
	"TSPropertySignature",
	"TSMethodSignature",
	"ExportNamedDeclaration",
	"ExportDefaultDeclaration",
]);

function nameOf(node) {
	if (!node) return undefined;
	if (node.type.startsWith("Export")) return nameOf(node.declaration);
	if (node.type === "VariableDeclaration") return node.declarations[0].id.name;
	return node.id?.name ?? node.key?.name ?? node.key?.value;
}

function namedDeclarations(ast) {
	const byStart = new Map();
	const names = new Set();
	const walk = (node, scope) => {
		if (Array.isArray(node)) {
			for (const child of node) walk(child, scope);
			return;
		}
		if (!node || typeof node !== "object" || !node.type) return;
		const name = NAMED.has(node.type) ? nameOf(node) : undefined;
		if (name !== undefined) {
			names.add(scope + name);
			if (!byStart.has(node.range[0])) byStart.set(node.range[0], scope + name);
		}
		const inner = /^(?:Class|TSInterface)Declaration$/.test(node.type)
			? `${scope}${node.id?.name ?? "default"}.`
			: scope;
		for (const [key, child] of Object.entries(node))
			if (!SKIPPED_KEYS.has(key)) walk(child, inner);
	};
	walk(ast.body, "");
	return { byStart, names };
}

function documented(code) {
	const ast = parse(code, {
		sourceType: "module",
		range: true,
		loc: true,
		comment: true,
	});
	const { byStart, names } = namedDeclarations(ast);
	const docs = new Map();
	for (const comment of ast.comments) {
		if (comment.type !== "Block" || !comment.value.startsWith("*")) continue;
		const end = comment.range[1];
		const gap = /^\s*/.exec(code.slice(end, end + 200))[0].length;
		const on = byStart.get(end + gap);
		if (on === undefined) continue;
		const text = comment.value.replace(/[\s*]+/g, " ").trim();
		docs.set(
			text,
			docs.has(text) ? undefined : { on, line: comment.loc.start.line },
		);
	}
	return { docs, names };
}

/**
 * Every doc comment that sat on one declaration in `base` and sits, word for
 * word, on a declaration `head` adds, while the first one is still there: a
 * declaration was inserted between a doc and its subject. A renamed subject,
 * and a doc whose text appears twice, are not reported.
 * @param {string} base
 * @param {string} head
 */
export function displacedDocs(base, head) {
	const before = documented(base);
	const after = documented(head);
	const displaced = [];
	for (const [text, was] of before.docs) {
		const now = after.docs.get(text);
		if (!was || !now || now.on === was.on) continue;
		if (after.names.has(was.on) && !before.names.has(now.on))
			displaced.push({ line: now.line, from: was.on, to: now.on });
	}
	return displaced;
}

function git(args) {
	try {
		return execFileSync("git", args, {
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
			stdio: ["ignore", "pipe", "ignore"],
		});
	} catch {
		return null;
	}
}

function main() {
	const baseRef = process.env.LINT_BASE_REF ?? "origin/main";
	const base =
		git(["merge-base", baseRef, "HEAD"])?.trim() ||
		git(["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`])?.trim();
	const diff =
		base && git(["diff", "--name-status", "-M", "--diff-filter=MR", base]);
	if (!base || diff === null) {
		console.error(
			`displaced docs: cannot read ${baseRef}. Fetch it first: git fetch origin main`,
		);
		process.exit(2);
	}
	const problems = [];
	for (const row of diff.split("\n").filter(Boolean)) {
		const [, from, to = from] = row.split("\t");
		if (!LINTED.test(to) || !existsSync(to)) continue;
		const before = git(["show", `${base}:${from}`]);
		if (before === null) throw new Error(`cannot read ${from} at ${base}`);
		for (const d of displacedDocs(before, readFileSync(to, "utf8")))
			problems.push(
				`  ${to}:${d.line} the doc comment of \`${d.from}\` now sits on \`${d.to}\`: move \`${d.to}\` above the comment or below \`${d.from}\``,
			);
	}
	if (problems.length === 0) return;
	console.error(
		`A declaration was inserted between a doc comment and what it documents:\n${problems.join("\n")}`,
	);
	process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
