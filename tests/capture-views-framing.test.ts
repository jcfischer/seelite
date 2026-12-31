import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { bootBudgetMs, bootedGame } from "../scripts/probe-guard.mjs";

test("every capture boot uses the page budget unless the CLI overrides it", async () => {
	const source = await Bun.file(
		new URL("../scripts/capture-views.mjs", import.meta.url),
	).text();
	const args = source.slice(
		source.indexOf("function arg("),
		source.indexOf("\n/**", source.indexOf("function arg(")),
	);
	const settings = source.slice(
		source.indexOf("const REF ="),
		source.indexOf("\n/** Apply requested settings"),
	);
	const boots = [...source.matchAll(/await bootedGame\([^;]+;/g)];
	expect(boots).toHaveLength(3);
	for (const argv of [
		[],
		["--boot-timeout-ms", "4321"],
		["--boot-timeout-ms=8765"],
	]) {
		for (const full of [false, true]) {
			const page = {
				url: () =>
					`http://localhost:5173/play/?boot=direct${full ? "&models-full" : ""}`,
				waitForFunction: async (
					_predicate: unknown,
					_sky: unknown,
					options: { timeout: number },
				) => {
					expect(options.timeout).toBe(
						argv.length === 0
							? bootBudgetMs(page)
							: Number(argv.at(-1)?.split("=").at(-1)),
					);
				},
			};
			for (const [boot] of boots) {
				const run = new Function(
					"process",
					"gitRef",
					"selectViews",
					"page",
					"bootedGame",
					`return (async () => { ${args}\n${settings}\n${boot} })();`,
				);
				await run(
					{ argv: ["node", "capture-views.mjs", ...argv] },
					() => "test",
					() => [],
					page,
					bootedGame,
				);
			}
		}
	}
});

// Execute the production placer's callbacks with a fixture that records the
// requested framing. Importing the capture entry point would launch Chromium.
test("NPC captures preserve the requested framing, with ring as the default", async () => {
	const source = await Bun.file(
		new URL("../scripts/capture-views.mjs", import.meta.url),
	).text();
	const start = source.indexOf("const PLACERS = {");
	const end = source.indexOf("\n};", start);
	expect(start).toBeGreaterThan(0);
	expect(end).toBeGreaterThan(start);
	const expression = source.slice(start + "const PLACERS = ".length, end + 2);
	for (const event of ["arrival", "departure"]) {
		for (const framing of ["player-lane-point", undefined]) {
			const samples: unknown[][] = [];
			const fixture = {
				plan: { actor: { schedule: { departureAtS: 10 } } },
				voyage: { tOut: 20 },
				follow() {},
				sample(...args: unknown[]) {
					samples.push(args);
					return {
						jump: { kind: event },
						rift: 1,
						riftRadiusKm: 0.1,
						flare: 0,
						hullThroughPlaneKm: 0,
						cameraRangeKm: 0.24,
					};
				},
			};
			const placers = new Function(
				"window",
				"installHaulerFixture",
				`return (${expression});`,
			)({ __haulerFixture: fixture }, () => {});
			await placers["npc-jump"](
				{ evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg) },
				{ event, phaseS: 0.25, framing },
			);
			expect(samples.at(-1)).toEqual([20.25, true, framing ?? "ring"]);
		}
	}
});

test("canonical capture refuses an invalid boot deadline before opening a browser", () => {
	for (const value of ["0", "-1", "NaN", "20000.5"]) {
		const result = spawnSync(
			"node",
			["scripts/capture-views.mjs", "--boot-timeout-ms", value],
			{
				encoding: "utf8",
				env: { ...process.env, PROBE_ORIGIN: "http://127.0.0.1:1" },
			},
		);
		expect(result.status).not.toBe(0);
		expect(result.stderr).toContain("--boot-timeout-ms");
	}
});
