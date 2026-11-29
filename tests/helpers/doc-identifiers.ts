import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** One backticked code reference in a doc that names nothing in the tree. */
export interface DocMiss {
	readonly doc: string;
	readonly line: number;
	readonly identifier: string;
	readonly why: string;
}

/** A backticked span and the 1-based line it opens on. */
export interface DocSpan {
	readonly text: string;
	readonly line: number;
}

const PATH =
	/^((?:src|scripts)\/[A-Za-z0-9_.\/-]*[A-Za-z0-9_])(?::(\d+)(?:-(\d+))?)?$/;
const SCREAMING = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const DOTTED = /^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)\.([A-Za-z_][A-Za-z0-9_]*)$/;
const FILE_EXTENSION = /^(md|ts|mjs|js|json|html|css|glb|png|txt)$/;

function markdownFiles(dir: string): string[] {
	return readdirSync(dir)
		.flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) return markdownFiles(path);
			return path.endsWith(".md") ? [path] : [];
		})
		.sort();
}

function sourceFiles(dir: string): string[] {
	return readdirSync(dir)
		.flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) return sourceFiles(path);
			return /\.(ts|mjs|js)$/.test(path) ? [path] : [];
		})
		.sort();
}

/**
 * Every inline code span in `markdown`, outside fenced blocks. A span may wrap
 * onto the next line of its paragraph, as Markdown allows; a blank line or a
 * fence ends it.
 */
export function inlineSpans(markdown: string): DocSpan[] {
	const lines = markdown.split("\n");
	const spans: DocSpan[] = [];
	let fenced = false;
	let paragraph: { text: string; line: number }[] = [];
	const flush = () => {
		const joined = paragraph.map((p) => p.text).join(" ");
		const starts: number[] = [];
		let at = 0;
		for (const p of paragraph) {
			starts.push(at);
			at += p.text.length + 1;
		}
		for (const m of joined.matchAll(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g)) {
			const offset = m.index ?? 0;
			let i = starts.length - 1;
			while (i > 0 && starts[i] > offset) i--;
			spans.push({ text: m[2].trim(), line: paragraph[i].line });
		}
		paragraph = [];
	};
	lines.forEach((text, i) => {
		if (/^\s*(```|~~~)/.test(text)) {
			flush();
			fenced = !fenced;
			return;
		}
		if (fenced) return;
		if (text.trim() === "") flush();
		else paragraph.push({ text, line: i + 1 });
	});
	flush();
	return spans;
}

/** What the source tree defines, read once: each file's text, and every
 *  name a declaration or an object key introduces. */
export interface SourceIndex {
	readonly root: string;
	readonly declared: ReadonlySet<string>;
	readonly namespaces: ReadonlySet<string>;
	readonly text: string;
}

export function sourceIndex(root: string): SourceIndex {
	const text = sourceFiles(join(root, "src"))
		.map((f) => readFileSync(f, "utf8"))
		.join("\n");
	const declared = new Set<string>();
	const namespaces = new Set<string>();
	for (const m of text.matchAll(
		/\b(?:const|let|var|enum|class|function\*?|type|interface|namespace)\s+([A-Za-z_$][\w$]*)/g,
	))
		declared.add(m[1]);
	for (const m of text.matchAll(/\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)/g))
		namespaces.add(m[1]);
	for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g))
		for (const part of m[1].split(","))
			declared.add(
				part
					.trim()
					.split(/\s+as\s+/)
					.pop() ?? "",
			);
	return { root, declared, namespaces, text };
}

function hasMember(text: string, member: string): boolean {
	return new RegExp(
		`(?:^|[\\s{,])${member}\\s*[:(,}]|\\bget\\s+${member}\\b|\\b${member}\\s*=`,
		"m",
	).test(text);
}

/** Why `span` names nothing in the tree, or undefined when it resolves or is
 *  not a code reference this check reads. */
export function missOf(span: string, index: SourceIndex): string | undefined {
	const path = PATH.exec(span);
	if (path) {
		const file = join(index.root, path[1]);
		if (!existsSync(file)) return "no such file";
		const last = Number(path[3] ?? path[2] ?? 0);
		if (last === 0) return undefined;
		if (statSync(file).isDirectory()) return "a line number on a directory";
		const length = readFileSync(file, "utf8").split("\n").length;
		return last > length
			? `line ${last} is past the file's ${length} lines`
			: undefined;
	}
	if (SCREAMING.test(span))
		return index.declared.has(span) ? undefined : "defined nowhere in src/";
	const dotted = DOTTED.exec(span);
	if (
		dotted &&
		!FILE_EXTENSION.test(dotted[2]) &&
		!index.namespaces.has(dotted[1])
	) {
		if (!index.declared.has(dotted[1]))
			return `${dotted[1]} is defined nowhere in src/`;
		return hasMember(index.text, dotted[2])
			? undefined
			: `${dotted[1]} has no member ${dotted[2]} anywhere in src/`;
	}
	return undefined;
}

/** Every unresolved code reference in `docs/specs/**\/*.md` and `CONTEXT.md`. */
export function docMisses(root: string): DocMiss[] {
	const index = sourceIndex(root);
	const docs = [
		...markdownFiles(join(root, "docs", "specs")),
		join(root, "CONTEXT.md"),
	];
	return docs.flatMap((path) => {
		const doc = relative(root, path);
		return inlineSpans(readFileSync(path, "utf8")).flatMap(({ text, line }) => {
			const why = missOf(text, index);
			return why ? [{ doc, line, identifier: text, why }] : [];
		});
	});
}
