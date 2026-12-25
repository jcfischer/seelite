/** @type {import("eslint").Rule.RuleModule} */
export const importsFirst = {
	meta: {
		type: "suggestion",
		docs: { description: "Imports stand together at the top of the file" },
		messages: {
			late: "Import below other code. Move it to the import block at the top of the file, and merge it with an import of the same module there.",
		},
		schema: [],
	},
	create(context) {
		return {
			Program({ body }) {
				const start = body.findIndex(
					(s) => s.type !== "ImportDeclaration" && !s.directive,
				);
				if (start < 0) return;
				for (const statement of body.slice(start))
					if (statement.type === "ImportDeclaration")
						context.report({ node: statement, messageId: "late" });
			},
		};
	},
};
