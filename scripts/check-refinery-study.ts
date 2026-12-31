import { deepStrictEqual, strictEqual } from "node:assert";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { ModuleKind, transpileModule } from "typescript";
import {
	refineryStructureMembers,
	type RefineryMember,
} from "../src/refinery-structure-members";

const repository = process.argv[2];
if (!repository)
	throw Error("Usage: bun scripts/check-refinery-study.ts <study repository>");
const commit = "88eb0b3746a5ab7ea16380cebdecc6f8c0aeef9e";
const path = "spikes/structural-scale/design.ts";
const source = execFileSync("git", [
	"-C",
	repository,
	"show",
	`${commit}:${path}`,
]);
const sourceSha256 = createHash("sha256").update(source).digest("hex");
strictEqual(
	sourceSha256,
	"d317da3772d896ab1e244632745722548e8c0953d1eb94bfa276cf16b21e4940",
);
type StudyMember = Omit<RefineryMember, "finish"> & {
	metal: number;
	pipe: boolean;
};
const study = {} as {
	design(name: string): StudyMember[];
	finishes: RefineryMember["finish"][];
};
const require = createRequire(import.meta.url);
runInNewContext(
	transpileModule(source.toString("utf8"), {
		compilerOptions: { module: ModuleKind.CommonJS },
	}).outputText,
	{
		exports: study,
		require: (name: string) => {
			strictEqual(name, "three");
			return require(name);
		},
	},
);
console.log(JSON.stringify({ commit, path, sourceSha256 }));
for (const [form, name] of [
	["a", "Warren"],
	["b", "Collar"],
	["c", "Spar"],
	["d", "Works"],
] as const) {
	const expected = Array.from(
		study.design(name),
		({ from, to, width, metal, pipe }) => {
			return {
				from: { x: from.x, y: from.y, z: from.z },
				to: { x: to.x, y: to.y, z: to.z },
				width,
				finish: study.finishes[metal],
				pipe,
			};
		},
	);
	const actual = refineryStructureMembers(form);
	deepStrictEqual(
		JSON.parse(
			JSON.stringify(actual, (_, v) =>
				typeof v === "number" ? Math.round(v * 1e9) : v,
			),
		),
		JSON.parse(
			JSON.stringify(expected, (_, v) =>
				typeof v === "number" ? Math.round(v * 1e9) : v,
			),
		),
	);
	console.log(
		JSON.stringify({
			form,
			name,
			members: expected.length,
			sha256: createHash("sha256")
				.update(
					JSON.stringify(expected, (_, v) =>
						typeof v === "number" ? Math.round(v * 1e6) : v,
					),
				)
				.digest("hex"),
			comparisonToleranceM: 1e-9,
		}),
	);
}
