import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

test("every capture boot passes the parsed timeout override", async () => {
	const source = await Bun.file(
		new URL("../scripts/capture-views.mjs", import.meta.url),
	).text();
	const boots = [...source.matchAll(/await bootedGame\([^;]+;/g)].map(
		([boot]) => boot,
	);

	expect(boots).toHaveLength(3);
	for (const boot of boots)
		expect(boot).toBe("await bootedGame(page, BOOT_TIMEOUT_MS);");
	expect(
		/const BOOT_TIMEOUT_MS = parseBootTimeout\(\s*arg\("boot-timeout-ms", undefined\),?\s*\);/.test(
			source,
		),
	).toBe(true);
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
