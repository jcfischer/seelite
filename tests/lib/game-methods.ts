/**
 * Run `Game`'s real methods, and `main.ts`'s own top-level functions, without
 * constructing WebGL. The members are read out of the source with the
 * TypeScript AST, transpiled into a bare class, and handed the module-level
 * names they close over through `bindings`, so a test drives the shipped body
 * rather than restating it. `display-contact.test.ts` also reads the parsed
 * source itself, which is why `mainSource` and `gameClass` are exported.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { forwardFlightLeg, newFlightLeg } from "../../src/flight-leg";
import { repoPath } from "./source-scan";

export const mainSource = ts.createSourceFile(
	"main.ts",
	readFileSync(repoPath("src/main.ts"), "utf8"),
	ts.ScriptTarget.Latest,
	true,
);
const source = mainSource;
export const gameClass = source.statements.find(
	(n): n is ts.ClassDeclaration =>
		ts.isClassDeclaration(n) && n.name?.text === "Game",
);

const transpile = (text: string) =>
	ts.transpileModule(text, {
		compilerOptions: { target: ts.ScriptTarget.ES2022 },
	}).outputText;

function bind(js: string, ret: string, bindings: Record<string, unknown>) {
	const names = Object.keys(bindings);
	return new Function(...names, `${js}; return ${ret};`)(
		...names.map((n) => bindings[n]),
	);
}

/** The source text of one of `Game`'s methods or getters. */
export function gameMethodSource(name: string): string {
	const member = gameClass?.members.find(
		(n) =>
			(ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n)) &&
			n.name.getText(source) === name,
	);
	if (!member) throw new Error(`Missing Game.${name}`);
	return member.getText(source);
}

const gameAccessorSource = (name: string): string =>
	[
		gameMethodSource(name),
		...(gameClass?.members ?? [])
			.filter(
				(n) =>
					ts.isSetAccessorDeclaration(n) && n.name.getText(source) === name,
			)
			.map((n) => n.getText(source)),
	].join("\n");

/** What one of `Game`'s fields is initialised to, with `subject` as its `this`. */
export function gameFieldValue(
	name: string,
	subject: object,
	bindings: Record<string, unknown> = {},
): any {
	const field = gameClass?.members.find(
		(n): n is ts.PropertyDeclaration =>
			ts.isPropertyDeclaration(n) && n.name.getText(source) === name,
	);
	if (!field?.initializer) throw new Error(`Missing Game.${name}`);
	return bind(
		transpile(
			`function init() { return ${field.initializer.getText(source)}; }`,
		),
		"init",
		bindings,
	).call(subject);
}

/**
 * A `Game` built from the named members only: methods, accessors and field
 * initializers, all from the shipped source. The initializers run in the
 * order `main.ts` declares them, whatever order they are named in.
 */
export function gameWith(
	names: readonly string[],
	bindings: Record<string, unknown> = {},
): any {
	const members = (gameClass?.members ?? []).filter(
		(n) => n.name !== undefined && names.includes(n.name.getText(source)),
	);
	const found = new Set(members.map((n) => n.name?.getText(source)));
	const missing = names.filter((name) => !found.has(name));
	if (missing.length > 0) throw new Error(`Missing Game.${missing.join(", ")}`);
	const Subject = bind(
		transpile(
			`class Subject { ${members.map((n) => n.getText(source)).join("\n")} }`,
		),
		"Subject",
		bindings,
	);
	return new Subject();
}

/** Game.render statements from a named declaration through a for-of loop, inclusive. */
export function renderStatementSlice(
	startName: string,
	loopExpr: string,
): string {
	const render = gameClass?.members.find(
		(member) =>
			ts.isMethodDeclaration(member) &&
			member.name.getText(source) === "render",
	);
	if (!render || !ts.isMethodDeclaration(render) || !render.body)
		throw new Error("Missing Game.render body");
	const statements = [...render.body.statements];
	const start = statements.findIndex(
		(statement) =>
			ts.isVariableStatement(statement) &&
			statement.declarationList.declarations.some(
				(declaration) => declaration.name.getText(source) === startName,
			),
	);
	if (start < 0)
		throw new Error(`Missing Game.render declaration: ${startName}`);
	const end = statements.findIndex(
		(statement) =>
			ts.isForOfStatement(statement) &&
			statement.expression.getText(source) === loopExpr,
	);
	if (end <= start)
		throw new Error(`Missing Game.render loop after ${startName}: ${loopExpr}`);
	return statements
		.slice(start, end + 1)
		.map((statement) => statement.getText(source))
		.join("\n");
}

const ownLeg = (subject: object, leg: unknown) =>
	Object.defineProperty(subject, "leg", {
		value: leg,
		writable: true,
		configurable: true,
		enumerable: true,
	});

/**
 * `Game`'s named methods and getters, on a prototype with no constructor.
 * The prototype carries `Game`'s leg forwarding, and an instance's first
 * touch of `leg` gives it a fresh one, so a fake built with `Object.assign`
 * sets leg fields by their old names as the browser handle does.
 */
export function gameMethods(
	names: string[],
	bindings: Record<string, unknown> = {},
): any {
	const prototype = bind(
		transpile(`class Subject { ${names.map(gameAccessorSource).join("\n")} }`),
		"Subject.prototype",
		{ newFlightLeg, ...bindings },
	);
	Object.defineProperty(prototype, "leg", {
		configurable: true,
		get(this: object) {
			const leg = newFlightLeg();
			ownLeg(this, leg);
			return leg;
		},
		set(this: object, leg: unknown) {
			ownLeg(this, leg);
		},
	});
	forwardFlightLeg(prototype);
	return prototype;
}

/** One of `main.ts`'s top-level function declarations. */
export function mainFunction(
	name: string,
	bindings: Record<string, unknown> = {},
): (...args: any[]) => any {
	const fn = source.statements.find(
		(n): n is ts.FunctionDeclaration =>
			ts.isFunctionDeclaration(n) && n.name?.text === name,
	);
	if (!fn) throw new Error(`Missing function ${name} in main.ts`);
	return bind(transpile(fn.getText(source)), name, bindings);
}

const importedNames = new Map<string, { from: string; name: string }>();
const topLevel = new Map<string, ts.Statement>();
for (const statement of source.statements) {
	if (ts.isImportDeclaration(statement)) {
		const clause = statement.importClause;
		if (!clause || clause.isTypeOnly) continue;
		const from = (statement.moduleSpecifier as ts.StringLiteral).text;
		if (clause.name)
			importedNames.set(clause.name.text, { from, name: "default" });
		const named = clause.namedBindings;
		if (named && ts.isNamespaceImport(named))
			importedNames.set(named.name.text, { from, name: "*" });
		else if (named)
			for (const element of named.elements)
				if (!element.isTypeOnly)
					importedNames.set(element.name.text, {
						from,
						name: (element.propertyName ?? element.name).text,
					});
	} else if (ts.isFunctionDeclaration(statement) && statement.name) {
		topLevel.set(statement.name.text, statement);
	} else if (ts.isVariableStatement(statement)) {
		for (const declaration of statement.declarationList.declarations)
			if (ts.isIdentifier(declaration.name))
				topLevel.set(declaration.name.text, statement);
			else
				for (const element of declaration.name.elements)
					if (ts.isBindingElement(element))
						topLevel.set(element.name.getText(source), statement);
	}
}

const gameMethodNames = new Set(
	gameClass?.members
		.filter((member) => ts.isMethodDeclaration(member))
		.map((member) => (member.name as ts.Identifier).getText(source)),
);

/**
 * One or more of `Game`'s methods with everything they reach: the methods called on
 * `this`, `main.ts`'s own top-level names and the real imported modules. `fake`
 * is the instance's state, and a method it supplies replaces the shipped one.
 */
export async function liveGame(
	entry: string | readonly string[],
	fake: Record<string, unknown>,
): Promise<any> {
	const methods = new Set<string>();
	const statements = new Set<ts.Statement>();
	const imports = new Map<string, unknown>();
	const visited = new Set<string>();
	const visit = (text: string) => {
		const queue: ts.Node[] = [
			ts.createSourceFile(
				"reached.ts",
				transpile(text),
				ts.ScriptTarget.Latest,
				true,
			),
		];
		for (let node = queue.pop(); node; node = queue.pop()) {
			ts.forEachChild(node, (child) => {
				queue.push(child);
			});
			if (
				ts.isPropertyAccessExpression(node) &&
				node.expression.kind === ts.SyntaxKind.ThisKeyword
			)
				reachMethod(node.name.text);
			else if (
				ts.isIdentifier(node) &&
				!(
					ts.isPropertyAccessExpression(node.parent) &&
					node.parent.name === node
				)
			)
				reachName(node.text);
		}
	};
	const reachMethod = (name: string) => {
		if (methods.has(name) || name in fake || !gameMethodNames.has(name)) return;
		methods.add(name);
		visit(`class Subject { ${gameMethodSource(name)} }`);
	};
	const reachName = (name: string) => {
		if (visited.has(name)) return;
		visited.add(name);
		if (importedNames.has(name)) imports.set(name, undefined);
		const statement = topLevel.get(name);
		if (!statement || statements.has(statement)) return;
		visit(statement.getText(source));
		statements.add(statement);
	};
	for (const name of [entry].flat()) reachMethod(name);
	for (const name of imports.keys()) {
		const { from, name: exported } = importedNames.get(name)!;
		const module = await import(
			from.startsWith(".") ? repoPath(`src/${from}`) : from
		);
		imports.set(name, exported === "*" ? module : module[exported]);
	}
	const locals = [...visited].filter((name) => topLevel.has(name));
	const bound = Object.fromEntries(imports);
	const constants = bind(
		transpile([...statements].map((s) => s.getText(source)).join("\n")),
		`{ ${locals.join(", ")} }`,
		bound,
	);
	return Object.assign(
		Object.create(gameMethods([...methods], { ...bound, ...constants })),
		fake,
	);
}
