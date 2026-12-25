import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** One word or phrase a `CONTEXT.md` `_Avoid_` line bans, and its term. */
export interface Alias {
	readonly term: string;
	readonly alias: string;
	readonly line: number;
}

/**
 * Every alias on an `_Avoid_` line of `markdown`. A line runs on until a blank
 * line, a new term, a scope note or a quote; what stands in brackets explains
 * an alias and is not one.
 */
export function avoidedAliases(markdown: string): Alias[] {
	const lines = markdown.split("\n");
	let term = "";
	return lines.flatMap((text, i) => {
		term = /^\*\*(.+?)\*\*:/.exec(text)?.[1] ?? term;
		if (!text.startsWith("_Avoid_:")) return [];
		const block = [text.slice("_Avoid_:".length)];
		for (const next of lines.slice(i + 1)) {
			if (next.trim() === "" || /^(?:\*\*|>|#|_Avoid_)/.test(next)) break;
			block.push(next);
		}
		return block
			.join(" ")
			.replace(/<!--.*?-->/g, "")
			.replace(/\([^)]*\)/g, "")
			.split(/[,;]/)
			.map((alias) => alias.replace(/[`".]/g, "").trim())
			.filter(Boolean)
			.map((alias) => ({ term, alias, line: i + 1 }));
	});
}

/** The text of every TypeScript file under `root/src`, in lower case. */
export function sourceText(root: string): string {
	return readdirSync(join(root, "src"), { recursive: true })
		.map(String)
		.filter((file) => file.endsWith(".ts"))
		.map((file) => readFileSync(join(root, "src", file), "utf8"))
		.join("\n")
		.toLowerCase();
}

/** How often `alias` stands as a whole word or phrase in lower-case `text`. */
export function usesOf(alias: string, text: string): number {
	const words = alias.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return (
		text.match(new RegExp(`(?<![\\w$])${words}(?![\\w$])`, "g"))?.length ?? 0
	);
}
