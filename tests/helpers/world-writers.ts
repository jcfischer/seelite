import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** The functions `text` exports whose declared result is a `WorldState`. */
export function worldWriters(text: string): string[] {
	const ast = ts.createSourceFile("m.ts", text, ts.ScriptTarget.Latest, true);
	const returnsWorld = (fn: ts.SignatureDeclaration) =>
		/^WorldState\b/.test(fn.type?.getText(ast) ?? "");
	return ast.statements.flatMap((statement) => {
		const exported =
			ts.canHaveModifiers(statement) &&
			ts
				.getModifiers(statement)
				?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
		if (!exported) return [];
		if (ts.isFunctionDeclaration(statement))
			return statement.name && returnsWorld(statement)
				? [statement.name.text]
				: [];
		if (!ts.isVariableStatement(statement)) return [];
		return statement.declarationList.declarations
			.filter(
				({ initializer }) =>
					initializer &&
					ts.isArrowFunction(initializer) &&
					returnsWorld(initializer),
			)
			.map(({ name }) => name.getText(ast));
	});
}

/** Every world writer under `root/src`, by module name without its extension. */
export function worldWritersIn(root: string): Map<string, string[]> {
	const found = new Map<string, string[]>();
	for (const file of readdirSync(join(root, "src"), { recursive: true })
		.map(String)
		.filter((f) => f.endsWith(".ts"))
		.sort()) {
		const writers = worldWriters(readFileSync(join(root, "src", file), "utf8"));
		if (writers.length > 0) found.set(file.replace(/\.ts$/, ""), writers);
	}
	return found;
}
