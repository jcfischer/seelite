import ts from "typescript";

const VLQ = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Decodes a source map's `mappings` into per-line segments [generatedColumn, sourceIndex, originalLine, originalColumn]. */
export function decodeMappings(mappings) {
	const lines = [];
	let source = 0,
		origLine = 0,
		origCol = 0;
	for (const line of mappings.split(";")) {
		const segments = [];
		let genCol = 0;
		for (const text of line.split(",")) {
			if (!text) continue;
			const values = [];
			let value = 0,
				shift = 0;
			for (const ch of text) {
				const digit = VLQ.indexOf(ch);
				if (digit < 0) throw new Error(`bad VLQ character ${ch}`);
				value += (digit & 31) << shift;
				if (digit & 32) shift += 5;
				else {
					values.push(value & 1 ? -(value >>> 1) : value >>> 1);
					value = 0;
					shift = 0;
				}
			}
			genCol += values[0];
			if (values.length >= 4) {
				source += values[1];
				origLine += values[2];
				origCol += values[3];
				segments.push([genCol, source, origLine, origCol]);
			}
		}
		lines.push(segments);
	}
	return lines;
}

/** The source map a Vite dev module carries inline, or null. */
export function inlineSourceMap(code) {
	const match = code.match(
		/\/\/# sourceMappingURL=data:application\/json;(?:charset=utf-8;)?base64,([A-Za-z0-9+/=]+)\s*$/,
	);
	if (!match) return null;
	return JSON.parse(Buffer.from(match[1], "base64").toString("utf8"));
}

const lineStarts = (text) => {
	const starts = [0];
	for (let i = 0; i < text.length; i++)
		if (text[i] === "\n") starts.push(i + 1);
	return starts;
};

const lineOf = (starts, offset) => {
	let lo = 0,
		hi = starts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (starts[mid] <= offset) lo = mid;
		else hi = mid - 1;
	}
	return lo;
};

/** Maps generated offsets to offsets in the original source, through the nearest preceding mapping segment. */
export function offsetMapper(code, map) {
	const lines = decodeMappings(map.mappings);
	const genStarts = lineStarts(code);
	const original = map.sourcesContent?.[0];
	if (typeof original !== "string")
		throw new Error("source map carries no sourcesContent");
	const origStarts = lineStarts(original);
	return {
		original,
		toOriginal(offset) {
			let line = lineOf(genStarts, offset);
			let col = offset - genStarts[line];
			for (; line >= 0; line--, col = Infinity) {
				const segments = lines[line] ?? [];
				for (let i = segments.length - 1; i >= 0; i--)
					if (segments[i][0] <= col)
						return origStarts[segments[i][2]] + segments[i][3];
			}
			return null;
		},
	};
}

/** Game's members with their offsets: methods and get accessors by name, setters as `set name`, the constructor, and fields. */
export function gameMembers(text) {
	const ast = ts.createSourceFile(
		"main.ts",
		text,
		ts.ScriptTarget.Latest,
		true,
	);
	const game = ast.statements.find(
		(n) => ts.isClassDeclaration(n) && n.name?.text === "Game",
	);
	if (!game) return null;
	const members = [];
	for (const member of game.members) {
		const name = memberKey(member, ast);
		if (name)
			members.push({
				name,
				start: member.getStart(ast),
				end: member.end,
				field:
					ts.isPropertyDeclaration(member) &&
					!isFunctionValued(member.initializer),
			});
	}
	return { members, start: game.getStart(ast), end: game.end };
}

const isFunctionValued = (node) =>
	!!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** The key a Game member is known by in the coverage map, or null for a member with no runtime body. */
export function memberKey(member, ast) {
	if (ts.isConstructorDeclaration(member))
		return member.body ? "constructor" : null;
	if (ts.isClassStaticBlockDeclaration(member)) return "static {}";
	if (!member.name) return null;
	const name = member.name.getText(ast);
	if (ts.isSetAccessorDeclaration(member))
		return member.body ? `set ${name}` : null;
	if (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member))
		return member.body ? name : null;
	if (ts.isPropertyDeclaration(member)) return name;
	return null;
}

/** Every probe's Game members run, merged over its record files; one original main.ts across all of them or it throws. */
export function reduceCoverageRecords(records, sourceOf) {
	const probes = {};
	const problems = [];
	let original = null;
	const cache = new Map();
	for (const record of records) {
		const run = (probes[record.probe] ??= new Set());
		for (const [url, script] of Object.entries(record.scripts)) {
			if (!script.sha || script.sha.startsWith("unfetched")) {
				problems.push(`${record.probe}: no source for ${url} (${script.sha})`);
				continue;
			}
			if (!cache.has(script.sha)) {
				const code = sourceOf(script.sha);
				const map = inlineSourceMap(code);
				const text = map?.sourcesContent?.[0];
				if (original !== null && text !== original)
					throw new Error(
						`${record.probe}: ${url} maps to a different main.ts`,
					);
				original = text;
				cache.set(script.sha, code);
			}
			for (const name of membersRun(cache.get(script.sha), script.functions)
				.run)
				run.add(name);
		}
	}
	return {
		original,
		problems,
		probes: Object.fromEntries(
			Object.entries(probes)
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([probe, run]) => [probe, [...run].sort()]),
		),
	};
}

const memberLabel = (member) => {
	if (!member) return "(class)";
	return member.field ? "(fields)" : member.name;
};

const analyses = new Map();
const analysed = (code) => {
	if (!analyses.has(code)) {
		const map = inlineSourceMap(code);
		if (!map) throw new Error("module has no inline source map");
		const mapper = offsetMapper(code, map);
		const game = gameMembers(mapper.original);
		if (!game) throw new Error("source has no class Game");
		analyses.clear();
		analyses.set(code, { mapper, game });
	}
	return analyses.get(code);
};

/** The Game member keys whose bodies ran, from one module's covered function ranges. V8 reports field initializers as one synthetic function starting at the first field, so a plain field reads as `(fields)`; `(class)` is code in Game outside any member. */
export function membersRun(code, functions) {
	const { mapper, game } = analysed(code);
	const run = new Set();
	for (const [start] of functions) {
		const at = mapper.toOriginal(start);
		if (at === null || at < game.start || at >= game.end) continue;
		const member = game.members.find((m) => m.start <= at && at < m.end);
		run.add(memberLabel(member));
	}
	return { original: mapper.original, run: [...run].sort() };
}
