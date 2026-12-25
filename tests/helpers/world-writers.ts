import ts from "typescript";
import { sourceFiles } from "./source-files";

/**
 * The functions `text` exports whose declared result names `WorldState`, and
 * those that take one and declare no result, which could return one unseen.
 */
export function worldWriters(text: string): string[] {
	const ast = ts.createSourceFile("m.ts", text, ts.ScriptTarget.Latest, true);
	const namesWorld = (node: ts.Node | undefined) =>
		/\bWorldState\b/.test(node?.getText(ast) ?? "");
	const returnsWorld = (fn: ts.SignatureDeclaration) =>
		fn.type
			? namesWorld(fn.type)
			: fn.parameters.some((p) => namesWorld(p.type));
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
	return new Map(
		sourceFiles(root)
			.map(
				({ file, text }) =>
					[file.replace(/\.ts$/, ""), worldWriters(text)] as const,
			)
			.filter(([, writers]) => writers.length > 0),
	);
}
