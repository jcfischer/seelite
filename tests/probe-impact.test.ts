import { describe, expect, test } from "bun:test";
import {
	affectedProbes,
	changedMethods,
	dependencyClosure,
} from "../scripts/lib/probe-impact.mjs";
import { selectImpact, methodCallers } from "../scripts/lib/probe-impact.mjs";
import { selectProbes } from "../scripts/lib/probe-selection.mjs";
import {
	PROBE_ROOTS,
	SMOKE_PROBES,
	MAIN_METHOD_CALLERS,
	contractRoots,
} from "../scripts/lib/probe-contract-roots.mjs";
import { discoverProbeFiles } from "../scripts/lib/probe-inventory.mjs";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const sources = new Map<string, string>();
function readSources(dir: string) {
	for (const entry of readdirSync(resolve(root, dir), {
		withFileTypes: true,
	})) {
		const path = `${dir}/${entry.name}`;
		if (entry.isDirectory()) readSources(path);
		else if (/\.(ts|js|mjs|css|json)$/.test(path))
			sources.set(path, readFileSync(resolve(root, path), "utf8"));
	}
}
readSources("src");
readSources("scripts");
readSources("spikes");
const inventory = discoverProbeFiles(resolve(root, "scripts"));
const impact = (paths: string[], before = sources, after = sources) =>
	selectImpact(paths, { before, after }, inventory);

describe("production contract ownership", () => {
	test.each(["src/save-store.ts", "src/save-envelope.ts"])(
		"%s selects both standalone save contracts",
		(path) => {
			const selected = impact([path]).probes;
			for (const probe of ["probe-save.mjs", "probe-save-storage.mjs"]) {
				expect(PROBE_ROOTS[probe]).toContain(path);
				expect(selected).toContain(probe);
			}
		},
	);
	test("editing the shared save probe setup selects both halves", () => {
		const selected = impact(["scripts/lib/save-probe.mjs"]).probes;
		expect(selected).toEqual(
			[...SMOKE_PROBES, "probe-save.mjs", "probe-save-storage.mjs"].sort(),
		);
	});
	test("the save halves keep their scenario-specific owners", () => {
		for (const path of [
			"src/yard-custody.ts",
			"src/yard-controls.ts",
			"src/freighter-incident.ts",
		])
			expect(PROBE_ROOTS["probe-save-storage.mjs"]).toContain(path);
		for (const path of ["src/market.ts", "src/docking.ts", "src/save-badge.ts"])
			expect(PROBE_ROOTS["probe-save.mjs"]).toContain(path);
	});
	test.each([
		"src/missing-shipment-hold.ts",
		"src/deficits.ts",
		"src/derelict.ts",
		"src/ladder.ts",
		"src/scanner-view.ts",
		"src/pirate-relay.ts",
	])("%s selects the missing-freighter flight check", (path) => {
		expect(impact([path]).probes).toContain("probe-missing-freighter.mjs");
	});
	test("the alternate cockpit asset selects its live rendering probe", () => {
		expect(impact(["scripts/fixtures/cockpit-text-cabin.glb"]).probes).toEqual(
			[...new Set([...SMOKE_PROBES, "probe-live-cockpit.mjs"])].sort(),
		);
	});
	test("the alternate cockpit module selects its live rendering probe", () => {
		expect(impact(["scripts/fixtures/cockpit-text-cabin.ts"]).probes).toEqual(
			[...new Set([...SMOKE_PROBES, "probe-live-cockpit.mjs"])].sort(),
		);
	});
	test("rock placement declares its Game placement paths as an owner", () => {
		expect(PROBE_ROOTS["probe-rock-placement.mjs"]).toContain("src/main.ts");
	});
	test("removing any Game placement arm still selects the rock placement probe", async () => {
		const main = sources.get("src/main.ts")!;
		const calls = [...main.matchAll(/markShipPlaced\(this\.world\);/g)];
		expect(calls).toHaveLength(5);
		for (const call of calls) {
			const after = new Map(sources);
			after.set(
				"src/main.ts",
				main.slice(0, call.index) + main.slice(call.index! + call[0].length),
			);
			const result = await selectProbes({
				changedFiles: ["src/main.ts"],
				impact: { before: sources, after },
			});
			expect(result.probes).toContain("probe-rock-placement.mjs");
		}
	});
	test("new probe contracts inherit game dependencies unless reviewed standalone", () => {
		const roots = contractRoots("probe-new-game-contract.mjs", [
			"src/new-feature.ts",
		]);
		expect(roots).toContain("src/new-feature.ts");
		expect(roots).toContain("src/boot-system.ts");
		expect(roots).toContain("src/sim.ts");
		for (const probe of ["probe-music.mjs", "probe-public-site.mjs"])
			expect(contractRoots(probe, [])).not.toContain("src/boot-system.ts");
	});
	test("feature fixtures use dependencies, while shared runner edits expand", async () => {
		const result = await selectProbes({
			changedFiles: ["scripts/lib/opening-probe.mjs"],
			impact: { before: sources, after: sources },
		});
		expect(result.mode).toBe("affected");
		expect(result.probes).toContain("probe-opening.mjs");
		expect(result.probes).toContain("probe-opening-cinematic.mjs");
		expect(result.probes).not.toContain("probe-music.mjs");
		const harness = await selectProbes({
			changedFiles: ["scripts/lib/probe-lock.mjs"],
			impact: { before: sources, after: sources },
		});
		expect(harness.mode).toBe("all");
	});
	test("reviewed method callers match the production orchestrator", () => {
		for (const [method, callers] of Object.entries(MAIN_METHOD_CALLERS))
			expect(methodCallers(sources.get("src/main.ts"), method)).toEqual(
				callers,
			);
	});
	test.each([
		[
			"applyViewFov",
			"if (this.nearCamera.fov === fov) return;",
			"if (this.nearCamera.fov !== fov) return;",
		],
		[
			"layerCameras",
			"private get layerCameras() {\n\t\treturn [\n\t\t\tthis.backdropCamera,",
			"private get layerCameras() {\n\t\treturn [",
		],
	])(
		"a body-only %s edit selects its reviewed FOV contracts and smoke",
		async (method, from, to) => {
			const main = sources.get("src/main.ts")!;
			const edited = main.replace(from, to);
			expect(changedMethods(main, edited)).toEqual([method]);
			const after = new Map(sources);
			after.set("src/main.ts", edited);
			const result = await selectProbes({
				changedFiles: ["src/main.ts"],
				impact: { before: sources, after },
			});
			expect(result.mode).toBe("affected");
			expect(result.probes).toEqual(
				[
					...SMOKE_PROBES,
					"probe-hud.mjs",
					"probe-chase-view.mjs",
					"probe-cruise-light.mjs",
				].sort(),
			);
		},
	);
	test("a body-only unowned getter edit expands to all probes", async () => {
		const main = sources.get("src/main.ts")!;
		const edited = main.replace(
			'this.view === "cockpit" && !this.cabinHidden',
			'this.view === "cockpit" || !this.cabinHidden',
		);
		expect(changedMethods(main, edited)).toEqual(["drawsCabin"]);
		const after = new Map(sources);
		after.set("src/main.ts", edited);
		const result = await selectProbes({
			changedFiles: ["src/main.ts"],
			impact: { before: sources, after },
		});
		expect(result.mode).toBe("all");
		expect(result.probes).toEqual(inventory);
		expect(result.reason).toContain("unowned methods");
	});
	test.each([false, true])(
		"a new layerCameras reader expands to all probes (already in base: %s)",
		async (alreadyInBase) => {
			const main = sources.get("src/main.ts")!;
			const withReader = main.replace(
				"private navRows(): NavRow[] {",
				"private navRows(): NavRow[] { void this.layerCameras;",
			);
			expect(methodCallers(withReader, "layerCameras")).toEqual([
				"applyViewFov",
				"navRows",
			]);
			const before = new Map(sources);
			before.set("src/main.ts", alreadyInBase ? withReader : main);
			const after = new Map(sources);
			after.set(
				"src/main.ts",
				withReader.replace(
					"private get layerCameras() {\n\t\treturn [\n\t\t\tthis.backdropCamera,",
					"private get layerCameras() {\n\t\treturn [",
				),
			);
			const result = await selectProbes({
				changedFiles: ["src/main.ts"],
				impact: { before, after },
			});
			expect(result.mode).toBe("all");
			expect(result.probes).toEqual(inventory);
			expect(result.reason).toContain(
				"method callers differ from reviewed ownership",
			);
		},
	);
	test("a new layerCameras collaborator expands to all probes", async () => {
		const main = sources.get("src/main.ts")!;
		const edited = main.replace(
			"private get layerCameras() {",
			"private get layerCameras() { this.saveFlush();",
		);
		expect(changedMethods(main, edited)).toEqual(["layerCameras"]);
		expect(methodCallers(edited, "layerCameras")).toEqual(["applyViewFov"]);
		const after = new Map(sources);
		after.set("src/main.ts", edited);
		const result = await selectProbes({
			changedFiles: ["src/main.ts"],
			impact: { before: sources, after },
		});
		expect(result.mode).toBe("all");
		expect(result.probes).toEqual(inventory);
		expect(result.reason).toContain("introduces new calls/member access");
	});
	test.each([false, true])(
		"a new applyViewFov caller expands to all probes (already in base: %s)",
		async (alreadyInBase) => {
			const main = sources.get("src/main.ts")!;
			const withCaller = main.replace(
				"private navRows(): NavRow[] {",
				"private navRows(): NavRow[] { this.applyViewFov();",
			);
			expect(methodCallers(withCaller, "applyViewFov")).toEqual([
				"constructor",
				"navRows",
				"render",
			]);
			const before = new Map(sources);
			before.set("src/main.ts", alreadyInBase ? withCaller : main);
			const after = new Map(sources);
			after.set(
				"src/main.ts",
				withCaller.replace(
					"if (this.nearCamera.fov === fov) return;",
					"if (this.nearCamera.fov !== fov) return;",
				),
			);
			const result = await selectProbes({
				changedFiles: ["src/main.ts"],
				impact: { before, after },
			});
			expect(result.mode).toBe("all");
			expect(result.probes).toEqual(inventory);
			expect(result.reason).toContain(
				"method callers differ from reviewed ownership",
			);
		},
	);
	test("owns every runner probe and roots exist", () => {
		expect(Object.keys(PROBE_ROOTS).sort()).toEqual(inventory);
		for (const roots of Object.values(PROBE_ROOTS))
			for (const path of roots)
				expect(existsSync(resolve(root, path))).toBe(true);
	});
	test("equipment display excludes music and cinematics but keeps its consumers and smoke", () => {
		const selected = impact(["src/outfitting-view.ts"]).probes!;
		for (const probe of [
			...SMOKE_PROBES,
			"probe-outfitting.mjs",
			"probe-station-console.mjs",
		])
			expect(selected).toContain(probe);
		expect(selected).not.toContain("probe-music.mjs");
		expect(selected).not.toContain("probe-opening-cinematic.mjs");
	});
	test("camera and synth changes select their expensive contracts", () => {
		expect(impact(["src/opening-camera.ts"]).probes).toContain(
			"probe-opening-cinematic.mjs",
		);
		const music = impact(["src/music-worklet.ts"]).probes!;
		expect(music).toContain("probe-music.mjs");
		expect(music).toContain("probe-music-game.mjs");
	});
	test("a comment burn-down slice selects its file's contracts, not the suite", () => {
		const slice = impact([
			"src/market.ts",
			"eslint-suppressions.json",
			"tests/market.test.ts",
		]).probes!;
		expect(slice).toEqual(impact(["src/market.ts"]).probes!);
		expect(slice).toContain("probe-market-shelf.mjs");
	});
	test("the death presentation, moved out of Game, selects the death probes and smoke, not the suite (node #1475)", () => {
		const selected = impact(["src/death-presentation.ts"]).probes!;
		for (const probe of [
			...SMOKE_PROBES,
			"probe-death-sequence.mjs",
			"probe-death.mjs",
			"probe-death-wreck.mjs",
			"probe-eject.mjs",
		])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(SMOKE_PROBES.length + 4);
	});
	test("the refinery desk, moved out of Game, selects exactly the refinery contracts and smoke (node #1478)", () => {
		const selected = impact(["src/refinery-desk.ts"]).probes!;
		for (const probe of [
			...SMOKE_PROBES,
			"probe-refinery-jobs.mjs",
			"probe-refinery-quote.mjs",
			"probe-refinery-collection.mjs",
			"probe-mining-release.mjs",
			"probe-industrial-journey.mjs",
		])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(SMOKE_PROBES.length + 5);
	});
	test("the station commits, moved out of Game, select exactly the refinery, request and handover contracts and smoke (node #1598)", () => {
		const selected = impact(["src/station-commit.ts"]).probes!;
		const observers = [
			"probe-refinery-jobs.mjs",
			"probe-refinery-collection.mjs",
			"probe-mining-release.mjs",
			"probe-industrial-journey.mjs",
			"probe-requests.mjs",
			"probe-missing-freighter.mjs",
		];
		for (const probe of [...SMOKE_PROBES, ...observers])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(
			new Set([...SMOKE_PROBES, ...observers]).size,
		);
	});
	test("the eject control, moved out of Game, selects exactly the eject contracts and smoke (node #1482)", () => {
		const selected = impact(["src/eject-control.ts"]).probes!;
		for (const probe of [...SMOKE_PROBES, "probe-eject.mjs", "probe-death.mjs"])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(SMOKE_PROBES.length + 2);
	});
	test("the Traffic authority, moved out of Game, selects exactly the traffic contracts and smoke (node #1599)", () => {
		const selected = impact(["src/traffic-authority.ts"]).probes!;
		const traffic = [
			"probe-station-route-traffic.mjs",
			"probe-docking-traffic.mjs",
			"probe-traffic-continuity.mjs",
			"probe-lane-wait.mjs",
			"probe-inter-system-traffic.mjs",
			"probe-traffic-engagement.mjs",
		];
		expect(new Set(selected)).toEqual(new Set([...SMOKE_PROBES, ...traffic]));
	});
	test("the freighter incident, moved out of Game, selects exactly the probes that run it and smoke (node #1623)", () => {
		const selected = impact(["src/freighter-incident.ts"]).probes!;
		const observers = [
			"probe-docked-screen.mjs",
			"probe-missing-freighter.mjs",
			"probe-requests.mjs",
			"probe-ladders.mjs",
			"probe-market-shelf.mjs",
			"probe-station-route-traffic.mjs",
			"probe-system-sweep.mjs",
			"probe-outfitting.mjs",
			"probe-save-storage.mjs",
		];
		expect(new Set(selected)).toEqual(new Set([...SMOKE_PROBES, ...observers]));
	});
	test("the relay visit, moved out of Game, selects exactly the probes that read the relay and smoke (nodes #1655, #1657)", () => {
		const selected = impact(["src/relay-visit.ts"]).probes!;
		const readers = [
			"probe-bounty.mjs",
			"probe-relay-defender.mjs",
			"probe-relay.mjs",
			"probe-system-sweep.mjs",
		];
		expect(new Set(selected)).toEqual(new Set([...SMOKE_PROBES, ...readers]));
	});
	test("the carrier hit, moved out of Game, selects exactly the probes that hit a carrier and smoke (node #1681)", () => {
		const selected = impact(["src/carrier-hit.ts"]).probes!;
		const hitters = [
			"probe-traffic-engagement.mjs",
			"probe-witnesses.mjs",
			"probe-variants-loadouts.mjs",
		];
		expect(new Set(selected)).toEqual(new Set([...SMOKE_PROBES, ...hitters]));
	});
	test("the station visit, moved out of Game, selects the probes that read its state and smoke (node #1622)", () => {
		const selected = impact(["src/station-visit.ts"]).probes!;
		const readers = [
			"probe-docking.mjs",
			"probe-comms.mjs",
			"probe-dock-arrival.mjs",
			"probe-docking-traffic.mjs",
			"probe-lane-wait.mjs",
			"probe-station-route-traffic.mjs",
			"probe-traffic-continuity.mjs",
			"probe-shipyard.mjs",
			"probe-miner-cockpit.mjs",
			"probe-live-cockpit.mjs",
			"probe-first-day.mjs",
			"probe-raider-outpost.mjs",
			"probe-rock-placement.mjs",
		];
		expect(new Set(selected)).toEqual(new Set([...SMOKE_PROBES, ...readers]));
	});
	test("the cargo and body marks, moved out of Game, select the probes that read them and smoke (node #1606)", () => {
		const selected = impact(["src/glass-marks.ts"]).probes!;
		const readers = [
			"probe-display-contacts.mjs",
			"probe-duel-hud.mjs",
			"probe-hud.mjs",
			"probe-mining-survey.mjs",
			"probe-raider-consequence.mjs",
			"probe-relay.mjs",
			"probe-station-route-traffic.mjs",
			"probe-traffic-engagement.mjs",
			"probe-witnesses.mjs",
		];
		for (const probe of [...SMOKE_PROBES, ...readers])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(new Set([...SMOKE_PROBES, ...readers]).size);
	});
	test("the music conductor, moved out of Game, selects exactly the music contracts and smoke (node #1486)", () => {
		const selected = impact(["src/music-conductor.ts"]).probes!;
		for (const probe of [
			...SMOKE_PROBES,
			"probe-music-game.mjs",
			"probe-station-waltz.mjs",
			"probe-waltz-preload.mjs",
			"probe-voices.mjs",
		])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(SMOKE_PROBES.length + 4);
	});
	test("the drill-camera screen, moved out of Game, selects exactly the Longwall drill contracts and smoke (node #1488)", () => {
		const selected = impact(["src/drill-camera-screen.ts"]).probes!;
		for (const probe of [
			...SMOKE_PROBES,
			"probe-miner-cockpit.mjs",
			"probe-mining-drill.mjs",
			"probe-mining-release.mjs",
		])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(SMOKE_PROBES.length + 3);
	});
	test("the mining rig, moved out of Game, selects exactly the mining and drill contracts and smoke (node #1604)", () => {
		for (const file of ["src/mining-rig.ts", "src/rock-site.ts"]) {
			const selected = impact([file]).probes!;
			for (const probe of [
				...SMOKE_PROBES,
				"probe-fire-groups.mjs",
				"probe-miner-cockpit.mjs",
				"probe-mining-drill.mjs",
				"probe-mining-goods.mjs",
				"probe-mining-mounts.mjs",
				"probe-mining-release.mjs",
				"probe-mining-survey.mjs",
				"probe-ring-water.mjs",
			])
				expect(selected).toContain(probe);
			expect(selected).toHaveLength(SMOKE_PROBES.length + 8);
		}
	});
	test("the station Board, moved out of Game, selects exactly the probes that read an offer off it and smoke (node #1620)", () => {
		const selected = impact(["src/station-board.ts"]).probes!;
		for (const probe of [
			...SMOKE_PROBES,
			"probe-arcs.mjs",
			"probe-bounty.mjs",
			"probe-first-day.mjs",
			"probe-hold.mjs",
			"probe-market-shelf.mjs",
			"probe-missing-freighter.mjs",
			"probe-requests.mjs",
		])
			expect(selected).toContain(probe);
		expect(selected).toHaveLength(SMOKE_PROBES.length + 7);
	});
	test("a module the shared boot roots import selects its own contracts, not every game probe (node #1473)", () => {
		const selected = impact(["src/requests.ts"]).probes!;
		expect(selected).toContain("probe-requests.mjs");
		for (const probe of SMOKE_PROBES) expect(selected).toContain(probe);
		expect(selected).not.toContain("probe-laser-origin.mjs");
		expect(selected.length).toBeLessThan(inventory.length / 2);
	});
	test("a change to a shared boot root itself selects every game probe (node #1473)", () => {
		const live = inventory.filter((probe) =>
			contractRoots(probe, []).includes("src/save-store.ts"),
		);
		expect(live.length).toBeGreaterThan(inventory.length / 2);
		const selected = impact(["src/save-store.ts"]).probes!;
		for (const probe of live) expect(selected).toContain(probe);
		expect(selected).not.toContain("probe-music.mjs");
	});
	test("the bloom kernel keeps coverage of every game scene, beyond the star probe", () => {
		const live = inventory.filter((probe) =>
			contractRoots(probe, []).includes("src/save-store.ts"),
		);
		const selected = impact(["src/bloom.ts"]).probes!;
		for (const probe of live) expect(selected).toContain(probe);
		expect(selected).not.toContain("probe-music.mjs");
	});
	test("new ownerless sources and catalog drift expand coverage", () => {
		expect(impact(["src/unknown.ts"]).probes).toBeUndefined();
		expect(
			selectImpact(["src/outfitting.ts"], { before: sources, after: sources }, [
				...inventory,
				"probe-new.mjs",
			]).probes,
		).toBeUndefined();
	});
	test("a measurement script no probe loads selects smoke, not the suite", () => {
		// The retro on 2026-10-11: a `scripts/measure-*.ts` edit sent #866 to
		// all probes, 2163 s, though no probe can load the file.
		const instrument = impact(["scripts/measure-ladder-rates.ts"]);
		expect(instrument.probes).toEqual([...SMOKE_PROBES].sort());
		expect(instrument.reason).toContain("measurement script");
		// A new instrument is just as unreachable, on the head side only.
		const after = new Map(sources);
		after.set("scripts/measure-new-thing.mjs", "export const x = 1;");
		expect(
			impact(["scripts/measure-new-thing.mjs"], sources, after).probes,
		).toEqual([...SMOKE_PROBES].sort());
		// One a probe imports keeps that probe's ownership.
		const reached = new Map(sources);
		const owner = Object.keys(PROBE_ROOTS).find(
			(p) => p !== "probe-boot.mjs" && !SMOKE_PROBES.includes(p),
		)!;
		reached.set(
			`scripts/${owner}`,
			`import "./measure-ladder-rates.ts";\n${sources.get(`scripts/${owner}`)}`,
		);
		expect(
			impact(["scripts/measure-ladder-rates.ts"], sources, reached).probes,
		).toContain(owner);
		// The name alone does not exempt a source file.
		expect(impact(["src/measure-unknown.ts"]).probes).toBeUndefined();
	});
	test("a new source no runtime file reaches selects smoke, not the suite", () => {
		const smoke = [...SMOKE_PROBES].sort();
		const added = new Map(sources);
		added.set(
			"src/arc-orphan.ts",
			'import { b } from "./arc-orphan-b.ts";\nexport const a = b;',
		);
		added.set("src/arc-orphan-b.ts", "export const b = 1;");
		added.set(
			"scripts/measure-arc-orphan.ts",
			'import { a } from "../src/arc-orphan.ts";\nconsole.log(a);',
		);
		const fresh = impact(
			[
				"src/arc-orphan.ts",
				"src/arc-orphan-b.ts",
				"scripts/measure-arc-orphan.ts",
			],
			sources,
			added,
		);
		expect(fresh.probes).toEqual(smoke);
		expect(fresh.reason).toContain(
			"no runtime file reaches new source src/arc-orphan.ts, src/arc-orphan-b.ts",
		);

		const wired = new Map(added);
		wired.set(
			"src/main.ts",
			`import "./arc-orphan.ts";\n${sources.get("src/main.ts")}`,
		);
		expect(
			impact(["src/arc-orphan.ts"], sources, wired).probes,
		).toBeUndefined();

		const globbed = new Map(sources);
		globbed.set(
			"src/music-danube-variants/new-take.ts",
			"export const VARIANT = {};",
		);
		expect(
			impact(["src/music-danube-variants/new-take.ts"], sources, globbed)
				.probes,
		).not.toEqual(smoke);

		expect(impact(["src/arc-orphan.ts"], added, added).probes).toBeUndefined();
	});
	test("a new probe's catalog and roots entries select that probe and smoke", async () => {
		// The retro on 2026-10-11: registering one new probe sent #865 to all
		// probes, because both registries live under scripts/lib/probe-*.
		const CATALOG = "scripts/lib/probe-catalog.mjs";
		const ROOTS = "scripts/lib/probe-contract-roots.mjs";
		const PROBE = "scripts/probe-witchspace.mjs";
		const before = new Map(sources);
		const catalog = sources.get(CATALOG)!;
		const start = catalog.indexOf('\t\tentry(\n\t\t\t"probe-witchspace.mjs"');
		const end = catalog.indexOf("\t\t),\n", start) + "\t\t),\n".length;
		before.set(CATALOG, catalog.slice(0, start) + catalog.slice(end));
		const roots = sources.get(ROOTS)!;
		const line = roots.match(/\t"probe-witchspace\.mjs": .*\n/)![0];
		before.set(ROOTS, roots.replace(line, ""));
		before.delete(PROBE);
		const select = (after: Map<string, string>, files = [CATALOG, ROOTS]) =>
			selectProbes({
				changedFiles: [...files, PROBE],
				impact: { before, after },
			});
		const added = await select(sources);
		expect(added.mode).toBe("exact");
		expect(added.probes).toEqual(
			[...SMOKE_PROBES, "probe-witchspace.mjs"].sort(),
		);
		expect(added.reason).toContain("probe-witchspace.mjs");
		// Its own sources still route through the new contract's roots.
		const withSource = await select(sources, [
			CATALOG,
			ROOTS,
			"src/witchspace.ts",
		]);
		expect(withSource.mode).toBe("affected");
		expect(withSource.probes).toContain("probe-witchspace.mjs");
		// Anything but a pure addition is still the harness.
		const edited = new Map(sources);
		edited.set(
			CATALOG,
			catalog.replace(
				"the live station-witness legal loop",
				"the station-witness legal loop",
			),
		);
		expect((await select(edited)).mode).toBe("all");
		const smoke = new Map(sources);
		smoke.set(ROOTS, roots.replace('"probe-live-cockpit.mjs",', ""));
		expect((await select(smoke)).mode).toBe("all");
		const removed = await selectProbes({
			changedFiles: [CATALOG, ROOTS],
			impact: { before: sources, after: before },
		});
		expect(removed.mode).toBe("all");
	});
	test("quarantining or lifting a red selects that probe and smoke", async () => {
		// F13 of the 2026-10-11 retro: the list lived in the runner, so recording
		// a red there sent the PR to all probes.
		const FILE = "scripts/lib/probe-quarantine.mjs";
		const text = sources.get(FILE)!;
		const quarantined = new Map(sources);
		quarantined.set(
			FILE,
			text.replace(
				"new Map([\n",
				'new Map([\n\t["probe-witchspace.mjs", "#1 the rift lens"],\n',
			),
		);
		const select = (before: Map<string, string>, after: Map<string, string>) =>
			selectProbes({ changedFiles: [FILE], impact: { before, after } });
		const add = await select(sources, quarantined);
		expect(add.mode).toBe("exact");
		expect(add.probes).toEqual(
			[...SMOKE_PROBES, "probe-witchspace.mjs"].sort(),
		);
		const lift = await select(quarantined, sources);
		expect(lift.probes).toEqual(add.probes);
		const reworded = new Map(sources);
		reworded.set(
			FILE,
			quarantined.get(FILE)!.replace("the rift lens", "the arrival lens"),
		);
		expect((await select(quarantined, reworded)).probes).toEqual(add.probes);
		// A probe the runner does not know, or a line outside the list, is harness.
		const unknown = new Map(sources);
		unknown.set(
			FILE,
			text.replace("new Map([\n", 'new Map([\n\t["probe-nope.mjs", "#1"],\n'),
		);
		expect((await select(sources, unknown)).mode).toBe("all");
		const outside = new Map(sources);
		outside.set(FILE, `${quarantined.get(FILE)}\nexport const X = 1;\n`);
		expect((await select(sources, outside)).mode).toBe("all");
	});
	test("mapped main projection narrows; new collaborators and unowned methods expand", () => {
		const before = new Map(sources);
		before.set(
			"src/main.ts",
			"class Game { updateCockpit() { return this.navRows(); } navRows() { return 1; } update() { return 1; } }",
		);
		const after = new Map(before);
		after.set(
			"src/main.ts",
			before
				.get("src/main.ts")!
				.replace("navRows() { return 1", "navRows() { return 2"),
		);
		expect(impact(["src/main.ts"], before, after).probes).toContain(
			"probe-navigation-console.mjs",
		);
		expect(impact(["src/main.ts"], before, after).probes).not.toContain(
			"probe-music.mjs",
		);
		const drifted = new Map(before);
		drifted.set(
			"src/main.ts",
			before
				.get("src/main.ts")!
				.replace(
					"class Game {",
					"class Game { audit() { return this.navRows(); }",
				),
		);
		const driftedAfter = new Map(drifted);
		driftedAfter.set(
			"src/main.ts",
			drifted
				.get("src/main.ts")!
				.replace("navRows() { return 1", "navRows() { return 2"),
		);
		expect(
			impact(["src/main.ts"], drifted, driftedAfter).probes,
		).toBeUndefined();
		after.set(
			"src/main.ts",
			"class Game { updateCockpit() { return this.navRows(); } navRows() { this.saveFlush(); return 1; } update() { return 1; } }",
		);
		expect(impact(["src/main.ts"], before, after).probes).toBeUndefined();
		after.set(
			"src/main.ts",
			before
				.get("src/main.ts")!
				.replace("update() { return 1", "update() { return 2"),
		);
		expect(impact(["src/main.ts"], before, after).probes).toBeUndefined();
	});
});

describe("deterministic browser impact", () => {
	test("follows static, dynamic and worklet URL imports transitively", () => {
		const sources = new Map([
			[
				"src/root.ts",
				'import {x} from "./a"; import("./b"); new URL("./worker.ts", import.meta.url);',
			],
			["src/a.ts", 'export {x} from "./leaf";'],
			["src/b.ts", ""],
			["src/worker.ts", ""],
			["src/leaf.ts", ""],
		]);
		expect([...dependencyClosure(["src/root.ts"], sources)].sort()).toEqual(
			[...sources.keys()].sort(),
		);
	});
	test("a path's edges follow its text and the snapshot's files, not an earlier snapshot", () => {
		const first = new Map([
			["src/root.ts", 'import "./a";'],
			["src/a.ts", ""],
			["src/b/index.ts", ""],
		]);
		expect([...dependencyClosure(["src/root.ts"], first)].sort()).toEqual([
			"src/a.ts",
			"src/root.ts",
		]);
		const edited = new Map(first);
		edited.set("src/root.ts", 'import "./b";');
		expect([...dependencyClosure(["src/root.ts"], edited)].sort()).toEqual([
			"src/b/index.ts",
			"src/root.ts",
		]);
		const moved = new Map(edited);
		moved.set("src/b.ts", "");
		expect([...dependencyClosure(["src/root.ts"], moved)].sort()).toEqual([
			"src/b.ts",
			"src/root.ts",
		]);
	});
	test("a changed helper reaches its owner, not an unrelated synth", () => {
		const sources = new Map([
			["src/panel.ts", 'import "./text";'],
			["src/text.ts", ""],
			["src/music.ts", ""],
		]);
		const contracts = { panel: ["src/panel.ts"], music: ["src/music.ts"] };
		expect(
			affectedProbes(["src/text.ts"], sources, sources, contracts),
		).toEqual(["panel"]);
	});
	test("removed imports retain base-side coverage", () => {
		const before = new Map([
			["src/panel.ts", 'import "./text";'],
			["src/text.ts", ""],
		]);
		const after = new Map([["src/panel.ts", ""]]);
		expect(
			affectedProbes(["src/text.ts"], before, after, {
				panel: ["src/panel.ts"],
			}),
		).toEqual(["panel"]);
	});
	test("unknown source impact refuses exclusion", () => {
		expect(
			affectedProbes(["src/new.ts"], new Map(), new Map(), {
				panel: ["src/panel.ts"],
			}),
		).toBeNull();
	});
	test("compares complete method bodies, and refuses changes outside methods", () => {
		const before =
			"class Game { panel() { return 1; } update() { this.panel(); } }";
		expect(
			changedMethods(before, before.replace("return 1", "return 2")),
		).toEqual(["panel"]);
		expect(changedMethods(before, 'import "./new"; ' + before)).toBeNull();
		expect(
			changedMethods(before, before.replace("panel()", "other()")),
		).toBeNull();
	});
	test("existing getter bodies use the same body-only boundary", () => {
		const before = "class Game { get cameras() { return [this.near]; } }";
		expect(changedMethods(before, before.replace("[this.near]", "[]"))).toEqual(
			["cameras"],
		);
		for (const after of [
			before.replace("get cameras()", "get other()"),
			before.replace("get cameras()", "get cameras(): Camera[]"),
			before.replace("class Game {", "class Game { fov = 60;"),
			before.replace("class Game {", "class Game { get extra() { return 1; }"),
			"class Game {}",
		])
			expect(changedMethods(before, after)).toBeNull();
	});

	describe("spike rule: study files under spikes/", () => {
		const real = { before: sources, after: sources };
		const select = (files: string[], impact = real) =>
			selectProbes({ changedFiles: files, impact });
		test("a study confined diff selects no probe and names the rule", async () => {
			const result = await select([
				"spikes/stations/assembly-kit/index.html",
				"spikes/stations/assembly-kit/viewer.ts",
			]);
			expect(result.mode).toBe("none");
			expect(result.probes).toEqual([]);
			expect(result.reason).toContain("spike rule");
		});
		test("the Coriolis glb that src/ fetches by URL is runtime", async () => {
			const result = await select(["spikes/coriolis/coriolis-industrial.glb"]);
			expect(result.mode).not.toBe("none");
			expect(result.reason).not.toContain("spike rule");
		});
		test("a courier-cockpit asset that src/ loads from its directory is runtime", async () => {
			const result = await select(["spikes/courier-cockpit/anything.png"]);
			expect(result.mode).not.toBe("none");
			expect(result.reason).not.toContain("spike rule");
		});
		test("a study file is runtime when only the base or only the head names it", async () => {
			const naming = new Map([
				["src/viewer.ts", 'fetch("/spikes/demo/model.glb");'],
			]);
			const bare = new Map([["src/viewer.ts", ""]]);
			const files = ["spikes/demo/model.glb"];
			for (const impact of [
				{ before: naming, after: bare },
				{ before: bare, after: naming },
			])
				expect((await select(files, impact)).mode).not.toBe("none");
			expect((await select(files, { before: bare, after: bare })).mode).toBe(
				"none",
			);
		});
		test("a relative import, a glob and a bare spikes literal reach the files under them", async () => {
			const bare = new Map([["src/a.ts", ""]]);
			const cases: [string, string][] = [
				['import "../spikes/demo/lib";', "spikes/demo/lib.ts"],
				['import.meta.glob("/spikes/demo/**/*.glb");', "spikes/demo/x/y.glb"],
				[
					'import.meta.glob("/spikes/demo/model-*.glb");',
					"spikes/demo/model-a.glb",
				],
				[
					'import.meta.glob("/spikes/demo/model-{a,b}.glb");',
					"spikes/demo/model-a.glb",
				],
				[
					'import.meta.glob("/spikes/demo/model-[ab].glb");',
					"spikes/demo/model-a.glb",
				],
				['join(root, "spikes", name);', "spikes/demo/z.ts"],
				["fetch(`/spikes/demo/${name}.glb`);", "spikes/demo/q.glb"],
			];
			for (const [text, file] of cases) {
				const naming = new Map([["src/a.ts", text]]);
				expect(
					(await select([file], { before: bare, after: naming })).mode,
				).not.toBe("none");
			}
		});
		test("transitive spike imports retain their owners in either revision", async () => {
			for (const root of [
				"src/outfitting-view.ts",
				"scripts/probe-outfitting.mjs",
			]) {
				const naming = new Map([
					[root, 'import "../spikes/demo/entry";'],
					["spikes/demo/entry.ts", 'import "./lib";'],
					["spikes/demo/lib.ts", "export const value = 1;"],
				]);
				const bare = new Map([[root, ""]]);
				for (const impact of [
					{ before: naming, after: bare },
					{ before: bare, after: naming },
				]) {
					const result = await select(["spikes/demo/lib.ts"], impact);
					expect(result.mode).toBe("affected");
					expect(result.probes).toContain("probe-outfitting.mjs");
				}
			}
		});
		test("URLs named by transitive runtime imports stay runtime", async () => {
			const naming = new Map([
				["src/a.ts", 'import "../spikes/demo/entry";'],
				["spikes/demo/entry.ts", 'fetch("/spikes/other/model.glb");'],
			]);
			const result = await select(["spikes/other/model.glb"], {
				before: naming,
				after: naming,
			});
			expect(result.mode).toBe("all");
		});
		test("a comment that mentions a study does not reach it", async () => {
			const impact = {
				before: new Map([["src/a.ts", "// see spikes/demo/model.glb"]]),
				after: new Map([["src/a.ts", "// see spikes/demo/model.glb"]]),
			};
			expect((await select(["spikes/demo/model.glb"], impact)).mode).toBe(
				"none",
			);
		});
		test("a study file beside a runtime change keeps the runtime owners only", () => {
			const result = impact([
				"src/outfitting.ts",
				"spikes/stations/assembly-kit/viewer.ts",
			]);
			expect(result.probes).toBeDefined();
			expect(result.reason).toContain("study files");
		});
		test("without snapshots a spikes/ path is never a study file", async () => {
			const result = await selectProbes({
				changedFiles: ["spikes/stations/assembly-kit/viewer.ts"],
			});
			expect(result.reason).not.toContain("spike rule");
		});
	});
});
