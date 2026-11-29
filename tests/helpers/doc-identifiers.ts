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

function filesUnder(dir: string, keep: (path: string) => boolean): string[] {
	return readdirSync(dir)
		.flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) return filesUnder(path, keep);
			return keep(path) ? [path] : [];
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

/** What `src/` defines, read once: the files that declare each name (by a
 *  declaration keyword or an export list), the names bound by `import * as`,
 *  and the keys, fields and accessors each file's text introduces. */
export interface SourceIndex {
	readonly root: string;
	readonly declaredIn: ReadonlyMap<string, readonly string[]>;
	readonly namespaces: ReadonlySet<string>;
	readonly membersOf: ReadonlyMap<string, ReadonlySet<string>>;
}

const DECLARATION =
	/\b(?:const|let|var|enum|class|function\*?|type|interface|namespace)\s+([A-Za-z_$][\w$]*)/g;
const MEMBER =
	/(?:^|[\s{,])([A-Za-z_$][\w$]*)\s*[:(,}]|\bget\s+([A-Za-z_$][\w$]*)|\b([A-Za-z_$][\w$]*)\s*=/gm;

/** Reads every `.ts`, `.mjs` and `.js` file under `root/src` into a {@link SourceIndex}. */
export function sourceIndex(root: string): SourceIndex {
	const declaredIn = new Map<string, string[]>();
	const namespaces = new Set<string>();
	const membersOf = new Map<string, Set<string>>();
	const declare = (name: string, file: string) => {
		const files = declaredIn.get(name) ?? [];
		if (!files.includes(file)) files.push(file);
		declaredIn.set(name, files);
	};
	for (const path of filesUnder(join(root, "src"), (p) =>
		/\.(ts|mjs|js)$/.test(p),
	)) {
		const file = relative(root, path);
		const text = readFileSync(path, "utf8");
		for (const m of text.matchAll(DECLARATION)) declare(m[1], file);
		for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g))
			for (const part of m[1].split(","))
				declare(
					part
						.trim()
						.split(/\s+as\s+/)
						.pop() ?? "",
					file,
				);
		for (const m of text.matchAll(/\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)/g))
			namespaces.add(m[1]);
		membersOf.set(
			file,
			new Set([...text.matchAll(MEMBER)].map((m) => m[1] ?? m[2] ?? m[3])),
		);
	}
	return { root, declaredIn, namespaces, membersOf };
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
		const lines = readFileSync(file, "utf8").split("\n");
		if (lines.at(-1) === "") lines.pop();
		const length = lines.length;
		return last > length
			? `line ${last} is past the file's ${length} lines`
			: undefined;
	}
	if (SCREAMING.test(span))
		return index.declaredIn.has(span) ? undefined : "defined nowhere in src/";
	const dotted = DOTTED.exec(span);
	if (
		dotted &&
		!FILE_EXTENSION.test(dotted[2]) &&
		!index.namespaces.has(dotted[1])
	) {
		const files = index.declaredIn.get(dotted[1]);
		if (!files) return `${dotted[1]} is defined nowhere in src/`;
		return files.some((f) => index.membersOf.get(f)?.has(dotted[2]))
			? undefined
			: `${dotted[1]} has no member ${dotted[2]} in ${files.join(", ")}`;
	}
	return undefined;
}

/** Every unresolved code reference in `docs/specs/**\/*.md` and `CONTEXT.md`. */
export function docMisses(
	root: string,
	index: SourceIndex = sourceIndex(root),
): DocMiss[] {
	const docs = [
		...filesUnder(join(root, "docs", "specs"), (p) => p.endsWith(".md")),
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
