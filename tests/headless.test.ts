/**
 * The boundary this whole tier stands on: these modules must load without a DOM.
 *
 * It is one `import` away from not being true. In seekolous, a thousand lines
 * of routing arithmetic could only be loaded inside a browser because of a
 * single value import — a constant from a module that imports a module that
 * calls `document.createElement` at module scope. Nothing announced that; it
 * was found by trying.
 *
 * `import type` is free: it is erased before this ever runs. It is the value
 * import that couples, and the two look nearly identical in a diff.
 *
 * If this file stops passing, the fix is to find the value import and either
 * move the constant to the module that needs it or make the import type-only —
 * not to move the module out of this list.
 *
 * The tier matters more here than the count of modules in it suggests. The
 * scale design puts the authoritative float64 world in `sim.ts` and keeps
 * Three.js out of it; "loads without a browser" is the cheap, automatic version
 * of that claim, and it is the one that will catch the day someone imports
 * `THREE.Vector3` into the simulation because it was convenient.
 */
import { expect, test } from "bun:test";
import { codeOf, srcFiles } from "./lib/source-scan";
import {
	FAR_NEAR_UNITS,
	FAR_SCALE,
	HANDOFF_HYSTERESIS,
	HANDOFF_KM,
	NEAR_FAR_KM,
	layerFor,
} from "../src/units";

const HEADLESS = [
	"audio",
	"audio-cue",
	"backdrop",
	"binding-store",
	"carrier-key",
	"cockpit",
	"collision",
	"combat-prototype",
	"weapon-sound",
	"commands",
	"console-sound",
	"controls-catalogue",
	"controls-reference",
	"cruise",
	"death-cost",
	"deficits",
	"docking",
	"eject",
	"escape-html",
	"flight-sound",
	"galaxy",
	"galaxy-frame",
	"gamepad",
	"held-keys",
	"hull-alarm",
	"hud",
	"hold",
	"holdings",
	"hull",
	"hyperspace",
	"key-dispatch",
	"key-names",
	"layout-choice",
	"layout-notice",
	"music-engine",
	"music-score",
	"music-sequencer",
	"music-test-score",
	"music-voices",
	"names",
	"noise",
	"pad-bindings",
	"pilot-demand",
	"panel-focus",
	"planet-appearance",
	"postcard",
	"punch-sound",
	"full-sound",
	"drive-voices",
	"sound-kit",
	"quat",
	"rng",
	"ship-mesh",
	"sim",
	"star-colour",
	"station-console",
	"system",
	"units",
	"vec3",
	"voice-pool",
	"world-state",
] as const;

test("no DOM is present in this runtime", () => {
	// The control. Every assertion below is worthless if something has quietly
	// provided a `document`, since then a coupled module would import fine.
	expect(typeof globalThis.document).toBe("undefined");
	expect(typeof globalThis.window).toBe("undefined");
});

test.each([...HEADLESS])("src/%s.ts loads without a browser", async (name) => {
	const mod = await import(`../src/${name}`);
	expect(Object.keys(mod).length).toBeGreaterThan(0);
});

test("no module has been quietly dropped from the list", () => {
	// Membership, not a count. A floor of *n* stops moving the moment an
	// (n+1)th headless module is added: from then on, deleting any of these to
	// make a red test green leaves the length at n and passes — which is
	// exactly the silent regression this is here to catch.
	//
	// The two lists must be **the same set**. Checking only `required ⊆
	// HEADLESS` fails open in the direction a new module always arrives from: a
	// module added to `HEADLESS` alone would be listed, loaded, and entirely
	// unguarded, so deleting it later would leave this test green. That is
	// exactly how it went wrong in seekolous.
	const required = [
		"audio",
		"audio-cue",
		"backdrop",
		"binding-store",
		"carrier-key",
		"cockpit",
		"collision",
		"combat-prototype",
		"weapon-sound",
		"commands",
		"console-sound",
		"controls-catalogue",
		"controls-reference",
		"cruise",
		"death-cost",
		"deficits",
		"docking",
		"eject",
		"escape-html",
		"flight-sound",
		"galaxy",
		"galaxy-frame",
		"gamepad",
		"held-keys",
		"hull-alarm",
		"hud",
		"hold",
		"holdings",
		"hull",
		"hyperspace",
		"key-dispatch",
		"key-names",
		"layout-choice",
		"layout-notice",
		"music-engine",
		"music-score",
		"music-sequencer",
		"music-test-score",
		"music-voices",
		"names",
		"noise",
		"pad-bindings",
		"pilot-demand",
		"panel-focus",
		"planet-appearance",
		"postcard",
		"punch-sound",
		"full-sound",
		"drive-voices",
		"sound-kit",
		"quat",
		"rng",
		"ship-mesh",
		"sim",
		"star-colour",
		"station-console",
		"system",
		"units",
		"vec3",
		"voice-pool",
		"world-state",
	];
	const listed = new Set<string>(HEADLESS);
	for (const name of required) expect(listed.has(name), name).toBe(true);
	// The other direction, sorted rather than compared as sets so a failure
	// names the module instead of reporting a size.
	expect([...listed].sort()).toEqual([...required].sort());
	expect(new Set(HEADLESS).size).toBe(HEADLESS.length);
});

/**
 * Every way a module can name another one, with the prose removed first.
 *
 * Three alternatives rather than a `^\s*import\s` match, and each one closes a
 * hole seekolous shipped: the static form alone misses
 * `const t = await import("./units")`, and matching `import` anywhere still
 * misses `export { AU_KM } from "./units"`. `from` followed by a string literal
 * is what actually names another module, so that is the third and the one that
 * catches the re-export form.
 *
 * Comments are stripped before matching, so a docstring may say the word
 * "import" — several of these files do, at length — without reddening the test
 * that guards them. A code-position false positive would fail *closed*, which
 * for a leaf is the right direction to be wrong in.
 */
const importsIn = (file: string) =>
	codeOf(`src/${file}`).match(/\bimport\b|\brequire\s*\(|\bfrom\s*["'`]/g) ??
	[];

test("src/units.ts is a leaf, which is the whole of its job", () => {
	// Its docstring says what belongs in it; this says what must stay true of
	// it. A leaf with no imports cannot drag a renderer anywhere, and that
	// property — not the prose — is why both `sim.ts` and `main.ts` can read the
	// unit scheme without either depending on the other.
	expect(importsIn("units.ts")).toEqual([]);
});

/**
 * A re-export, matched up to the statement's `;` rather than the end of the
 * line: biome wraps a long `export { … } from` across lines, and a single-line
 * match reads that form as no re-export at all (sage round 1 on #502). One
 * copy, so both rows below that look for a re-export read the same form.
 */
const RE_EXPORT_FROM = String.raw`^\s*export\b[^;]*?\bfrom\s*["'${"`"}]`;

/**
 * What stops a module from being a types-only leaf: its value imports, static
 * or dynamic, and its re-exports. One copy for every such leaf rather than a
 * regex per row.
 */
const typesOnlyViolations = (file: string) => {
	const code = codeOf(file);
	return {
		valueImports:
			(code.match(/^\s*import\s+(?!type\b)/gm) ?? []).length +
			(code.match(/\bimport\s*\(/g) ?? []).length,
		reExports: (code.match(new RegExp(RE_EXPORT_FROM, "gm")) ?? []).length,
	};
};

test("src/knowledge-labels.ts imports types and nothing else", () => {
	// **Its doc stakes the module on this**, and until #275's fifth review round
	// nothing checked it: the module imported `FacilityChip` back from
	// `galaxy-finder.ts` — the high-level module it had just been split out of —
	// while `galaxy-finder.ts` imported `fenceKnowledge` the other way. A
	// declaration cycle, held open only by one side staying type-only.
	//
	// A *value* import here is what would matter: it is pulled by both the main
	// bundle and the lazily loaded chart chunk, so a runtime dependency drags
	// the finder into the game's entry chunk for a handful of label strings.
	// Type imports are erased and cost nothing, which is why this counts value
	// imports rather than asserting the empty list `units.ts` gets.
	expect(typesOnlyViolations("src/knowledge-labels.ts")).toEqual({
		valueImports: 0,
		reExports: 0,
	});
});

test("src/key-names.ts imports types and nothing else", () => {
	// #499 D4. `commands.ts` value-imports the Commander overlay for its
	// default key, and the overlay imports `OwnKey` from here — as a type
	// today, so there is no runtime loop yet. The row is what lets the overlay
	// take a *value* from here later (#498 declined sharing the close phrase
	// for the want of exactly that): with the leaf's half held type-only,
	// `commander-overlay` → `key-names` → `commands` → `commander-overlay`
	// cannot close at runtime whichever way the overlay imports.
	//
	// And no re-exports, because the leaf is the one module that spells a key
	// (#499 D2) and a second import path to its names is the coupling
	// `carrier-key.ts` was split out to end.
	expect(typesOnlyViolations("src/key-names.ts")).toEqual({
		valueImports: 0,
		reExports: 0,
	});
});

test("no module re-exports src/key-names.ts", () => {
	// The other half of one import path (#499 D2): the leaf re-exporting
	// nothing does not stop `controls-reference.ts` handing its names on, which
	// is the arm #499 refused for keeping `derived-names.test.ts` byte-identical.
	const LEAF = String.raw`\./key-names["'${"`"}]`;
	const reExportsLeaf = new RegExp(RE_EXPORT_FROM + LEAF, "m");
	const importsLeaf = new RegExp(String.raw`\bfrom\s*["'${"`"}]` + LEAF);
	const scanned = srcFiles().map((file) => ({ file, code: codeOf(file) }));
	expect(
		scanned.filter(({ code }) => reExportsLeaf.test(code)).map((s) => s.file),
	).toEqual([]);
	// The control, over the same scan: it found the modules that import the
	// leaf, so a scan that read no files, or read them under the wrong paths,
	// fails here instead of passing as a clean tree (sage round 2 on #502).
	expect(
		scanned.filter(({ code }) => importsLeaf.test(code)).map((s) => s.file),
	).toEqual(
		expect.arrayContaining([
			"src/controls-reference.ts",
			"src/capture-modal.ts",
			"src/main.ts",
		]),
	);
});

test("the hysteresis band fits inside the near layer's reach", () => {
	// The threshold is not what has to fit — the *band* is. A body admitted to
	// the near layer is held there out to `HANDOFF_KM × HANDOFF_HYSTERESIS`, so
	// if `NEAR_FAR_KM` ever landed between the two, a body inside the band would
	// be drawn at 1:1 past the near camera's far plane and so not drawn at all:
	// the vanishing-between-layers failure `HANDOFF_KM`'s docstring warns about.
	//
	// Headless rather than only in the probe, which is why the hysteresis lives
	// in `units.ts` beside the constant it modifies rather than in the renderer
	// that applies it — a constant `main.ts` owns cannot be checked without a
	// browser, and this is arithmetic.
	expect(HANDOFF_KM * HANDOFF_HYSTERESIS).toBeLessThan(NEAR_FAR_KM);
	// And the band is a widening, not a narrowing.
	expect(HANDOFF_HYSTERESIS).toBeGreaterThanOrEqual(1);
});

test("the far camera's near plane admits a body that has not crossed yet", () => {
	// The other end of the same seam. A body at `HANDOFF_KM` is still in the far
	// layer, at `HANDOFF_KM × FAR_SCALE` far-units; if the far camera's near
	// plane sat beyond that, there would be a band where a body is assigned to
	// the far layer and clipped out of it.
	expect(FAR_NEAR_UNITS).toBeLessThan(HANDOFF_KM * FAR_SCALE);
});

test("layerFor holds and releases on the right sides of the band", () => {
	// The hysteresis state machine itself, which until this round needed a
	// browser to exercise: it lived in `Game` while both constants it reads lived
	// here. As a pure function it is arithmetic, and the two failures worth
	// pinning are the ones `probe-handoff.mjs` had to walk a ship around to find.
	const inside = HANDOFF_KM * 0.5;
	const band = HANDOFF_KM * ((1 + HANDOFF_HYSTERESIS) / 2);
	const outside = HANDOFF_KM * (HANDOFF_HYSTERESIS + 0.1);

	// Coming from far: the threshold is the bare one, so the band is *not* a
	// second chance to be admitted. A renderer that used the widened threshold in
	// both directions would admit a body here.
	expect(layerFor("far", band)).toBe("far");
	expect(layerFor("far", inside)).toBe("near");

	// Already near: held through the band, released past it. A band that never
	// releases returns "near" for `outside`; no band at all returns "far" for
	// `band`.
	expect(layerFor("near", band)).toBe("near");
	expect(layerFor("near", outside)).toBe("far");

	// Unplaced bodies start far — nothing is generated inside the handoff.
	expect(layerFor(undefined, outside)).toBe("far");
	expect(layerFor(undefined, inside)).toBe("near");
});

test("src/vec3.ts is a leaf, which is why the import cycle is gone", () => {
	// The vectors were in `sim.ts` while `sim.ts` was the only module with
	// positions. `galaxy.ts` and `system.ts` then imported them from there, and
	// wiring the generator into the world pointed `sim.ts` back at both — a
	// cycle ESM happens to resolve today because every use sits inside a function
	// body. Moving the shared half to a leaf is what removed it, and having no
	// imports is the property that keeps it removed: a leaf cannot close a cycle.
	expect(importsIn("vec3.ts")).toEqual([]);
});

test("src/hull.ts is a leaf, and that is what lets both sides read it", () => {
	// The roster is read by `sim.ts`, which may not import Three, and by
	// `ship-mesh.ts`, which is nothing but Three. A table with an import could
	// only ever satisfy one of them, and #181 moved it out of `ship-mesh.ts`
	// precisely because that is where it had been — so the flight model had no
	// way to know how heavy a ship was without dragging a renderer into the
	// headless tier.
	expect(importsIn("hull.ts")).toEqual([]);
});

test("src/audio.ts stays free of the rest of the game", () => {
	// The synth kit reaches `window` inside its methods and nowhere at module
	// scope, which is what lets it sit in the headless list at all. Importing
	// only its two leaves is the stronger claim beside it: an audio layer that
	// imported the simulation to decide what to play would be a coupling in the
	// wrong direction — cues are pushed to it, never pulled by it.
	//
	// #552 relaxed this from *no imports*, on purpose and to exactly two: the
	// cue vocabulary the step modules also read, and the voice pool. Both are
	// leaves themselves (below), so the audio layer still reaches nothing else.
	const from = [
		...codeOf("src/audio.ts").matchAll(/\bfrom\s*["'`]([^"'`]+)["'`]/g),
	].map((m) => m[1]);
	expect(from.sort()).toEqual([
		"./audio-cue",
		"./audio-pacer",
		"./drive-voices",
		"./full-sound",
		"./sound-kit",
		"./voice-pool",
	]);
	const audioOnly = [
		"./audio-cue",
		"./audio-pacer",
		"./drive-voices",
		"./sound-kit",
	];
	for (const f of ["full-sound", "drive-voices", "sound-kit"])
		for (const m of codeOf(`src/${f}.ts`).matchAll(/\bfrom\s*"([^"]+)"/g))
			expect(audioOnly).toContain(m[1]);
	expect(codeOf("src/audio.ts").match(/\brequire\s*\(|\bimport\s*\(/g)).toBe(
		null,
	);
});

test("the cue vocabulary and the voice pool are leaves", () => {
	// #542 D3: the cue type lives in a leaf that imports nothing, so a step
	// module can return a cue without reaching the audio layer, and the audio
	// layer can play one without reaching the simulation.
	expect(importsIn("audio-cue.ts")).toEqual([]);
	expect(importsIn("voice-pool.ts")).toEqual([]);
	expect(importsIn("audio-pacer.ts")).toEqual([]);
});

/** The modules a file names with `from`, sorted: static imports and
 *  re-exports alike. */
const fromsIn = (file: string) =>
	[...codeOf(`src/${file}`).matchAll(/\bfrom\s*["'`]([^"'`]+)["'`]/g)]
		.map((m) => m[1])
		.sort();

test("the music vocabulary is a leaf", () => {
	// #543 D3: the score's types and the transport's messages, read by the
	// main thread and the worklet alike, so neither reaches the other.
	expect(importsIn("music-score.ts")).toEqual([]);
});

test("the music worklet's modules reach only each other and the score", () => {
	// #560: everything the worklet bundles is pure — the score, the scheduling
	// core, the voices, the space and the engine — so bun runs all of it headless and the
	// worklet shell is the only part that needs `AudioWorkletGlobalScope`.
	// None of them reaches the audio layer, the game or a browser global.
	expect(fromsIn("music-sequencer.ts")).toEqual(["./music-score"]);
	// The strings' knob table (#547 D15) is the voices' defaults and the lab's
	// sliders: data, reaching only the score's types.
	// The sampler's pick rule (O27) is a leaf of its own, so the main
	// thread's sample loader reads the very rule the voice does.
	expect(fromsIn("music-voices.ts")).toEqual([
		"./music-sample-pick",
		"./music-score",
		"./strings-params",
	]);
	expect(importsIn("music-sample-pick.ts")).toEqual([]);
	expect(fromsIn("strings-params.ts")).toEqual(["./music-score"]);
	expect(fromsIn("music-space.ts")).toEqual([]);
	expect(importsIn("music-finish.ts")).toEqual([]);
	expect(fromsIn("music-engine.ts")).toEqual([
		"./music-finish",
		"./music-score",
		"./music-sequencer",
		"./music-space",
		"./music-voices",
	]);
	expect(fromsIn("music-worklet.ts")).toEqual([
		"./music-engine",
		"./music-score",
	]);
	expect(fromsIn("music-test-score.ts")).toEqual(["./music-score"]);
	// The worklet file registers itself on load, so it is never imported for
	// its values: only `?worker&url` names it, and that only in `music.ts`.
	const namesWorklet = srcFiles()
		.filter((f) => /music-worklet/.test(codeOf(f)))
		.map((f) => f.replace(/^.*\/src\//, "src/"))
		.filter((f) => f !== "src/music-worklet.ts");
	expect(namesWorklet).toEqual(["src/music.ts"]);
	expect(codeOf("src/music.ts")).toMatch(
		/from\s*"\.\/music-worklet\.ts\?worker&url"/,
	);
});

test("the flight sound step reads only the cue vocabulary", () => {
	// #544: flight state in, loop levels and cues out, with no path to the
	// audio layer or the simulation.
	const from = [
		...codeOf("src/flight-sound.ts").matchAll(/\bfrom\s*["'`]([^"'`]+)["'`]/g),
	].map((m) => m[1]);
	expect(from).toEqual(["./audio-cue"]);
	expect(importsIn("flight-sound.ts")).toHaveLength(2);
});

test("the combat sound step reads only the cue vocabulary, and only types", () => {
	// #545: gun, shields, hull and target in, cues and loop levels out, with no
	// path to the audio layer or the simulation.
	const source = codeOf("src/weapon-sound.ts");
	const from = [...source.matchAll(/\bfrom\s*["'`]([^"'`]+)["'`]/g)].map(
		(m) => m[1],
	);
	expect(from).toEqual(["./audio-cue"]);
	expect(source).toMatch(/import type \{[^}]*\} from "\.\/audio-cue"/);
});

test("the punch arm reads only a type from the cue vocabulary", () => {
	// #577: the arm is parsed where the URL is read and handed to the engine,
	// with no path to the audio layer or the simulation.
	const source = codeOf("src/punch-sound.ts");
	const from = [...source.matchAll(/\bfrom\s*["'`]([^"'`]+)["'`]/g)].map(
		(m) => m[1],
	);
	expect(from).toEqual(["./audio-cue"]);
	expect(source).toMatch(/import type \{[^}]*\} from "\.\/audio-cue"/);
});

test("src/relief-bands.ts imports only types", () => {
	// #207's band rule is read by the frame loop and stepped twice by a headless
	// test, so it must not drag either its appearance vocabulary or
	// `planet-shaders.ts` — and three behind it — into the headless tier. It is
	// not a leaf: it names `SurfaceClass` and `ReliefPath`. What keeps both
	// harmless is that their imports are **type-only** and erased at build; a
	// value import of either name would compile and would not be erased.
	//
	// Asserted on the source rather than on the module graph, for the reason
	// every check in this file is: the failure is a line someone writes, and the
	// line is what this can see.
	const source = codeOf("src/relief-bands.ts");
	const froms = source.match(/\bfrom\s*["'][^"']+["']/g) ?? [];
	expect(froms).toEqual([
		'from "./planet-appearance"',
		'from "./planet-shaders"',
	]);
	expect(source).toMatch(/import type \{[^}]*\} from "\.\/planet-appearance"/);
	expect(source).toMatch(/import type \{[^}]*\} from "\.\/planet-shaders"/);
	// And no other import form at all — no bare `import "…"` for a side effect,
	// no dynamic one.
	expect(source.match(/\bimport\b/g)).toHaveLength(2);
	expect(source.match(/\brequire\s*\(/g)).toBeNull();
});

test("src/gamepad.ts is a leaf, which is what makes it copyable", () => {
	// The module arrived here as a **copy** from seekolous (#249) and will be
	// copied again; an import is the one thing that would not survive that, since
	// a third game pasting this file would paste a reference to a module it does
	// not have. Its header states the rule in prose; this is the half of it that
	// cannot be argued with.
	//
	// It is also the mechanical half of the no-binding-table rule: a binding
	// table would have to name a station, a target or a regime, and every one of
	// those names lives behind an import.
	expect(importsIn("gamepad.ts")).toEqual([]);
});

test("src/key-dispatch.ts is a leaf, which is what lets the unit tier run the key law", () => {
	// #377: `main.ts` cannot load headless, so the dispatch law lives here and
	// `main.ts` acts on its answer. The controls catalogue derives its Alt rows
	// from `ALT_CHORDS`; an import from here toward the game would pull it in.
	expect(importsIn("key-dispatch.ts")).toEqual([]);
});

test("src/boot-mode.ts is a leaf, which is what keeps its test headless", () => {
	// `tests/game-url.test.ts` imports it to assert the page and the probe URL
	// builder spell `?boot=direct` the same way (#306). The Commander overlay
	// that reads the mode is DOM and storage; an import from here toward either
	// would pull that into the headless tier and nothing else would go red.
	expect(importsIn("boot-mode.ts")).toEqual([]);
});

test("src/panel-focus.ts is a leaf, which is what lets six panels share it", () => {
	// The cursor model is the one thing the Navigation list, the market rows, the
	// chart's buttons, the settings rows and the perf toggles have in common, and
	// the only way it stays that is by naming none of them. An import here would
	// be a station, a commodity or a setting key arriving in the model, and the
	// next panel would need its own.
	expect(importsIn("panel-focus.ts")).toEqual([]);
});

test("src/pad-bindings.ts names the pad module only as a type", () => {
	// The binding table is the one place that knows a button means `j`, and it
	// has to be loadable here for that to be checked at all. It is not a leaf —
	// it names `PadFrame` — and what keeps that harmless is that the import is
	// **type-only** and erased at build. A value import of the same name would
	// compile, would not be erased, and would put a second copy of the pad
	// module's constants behind this one.
	const source = codeOf("src/pad-bindings.ts");
	const froms = source.match(/\bfrom\s*["'][^"']+["']/g) ?? [];
	expect(froms).toEqual(['from "./gamepad"']);
	expect(source).toMatch(/import type \{[^}]*\} from "\.\/gamepad"/);
	expect(source.match(/\bimport\b/g)).toHaveLength(1);
	expect(source.match(/\brequire\s*\(/g)).toBeNull();
});

test("station-commerce, requests and market do not import src/hold.ts", () => {
	// #443's hold summary reads `station-commerce.ts` for the capacity rule and
	// `requests.ts` for the entrusted lots. Both of those are read by the till,
	// so an import back the other way would make the hold's *screen* a
	// dependency of the hold's *rules* — and the till would then be able to
	// refuse against a figure the screen had composed.
	//
	// **Only those three.** Modules *above* the projection read it freely —
	// `main.ts` calls `holdSummary` and `live-cockpit.ts` names `HoldSummary`
	// as a type — so the rule is one-directional and this row's title names the
	// direction it holds.
	//
	// Asserted on the source of the three modules it reads, rather than on a
	// module graph, for the reason every check in this file is: the failure is a
	// line someone writes.
	for (const file of ["station-commerce.ts", "requests.ts", "market.ts"])
		expect(codeOf(`src/${file}`), file).not.toMatch(
			/from\s*["'`]\.\/hold["'`]/,
		);
});

test("station-console names the refusal union as a type and never as a value", () => {
	// `station-commerce.ts` imports `stationEquipmentScreen` from
	// `station-console.ts`, so the sentence map's import of `CommerceRefusal`
	// runs back up the same edge. A **type** import is erased at build and
	// cannot close the cycle; a value import of the same name would compile,
	// would not be erased, and would put the till behind the screen.
	const source = codeOf("src/station-console.ts");
	expect(source).toMatch(
		/import type \{[^}]*CommerceRefusal[^}]*\} from "\.\/station-commerce"/,
	);
	// And there is exactly one mention of that module, so a second, untyped one
	// cannot hide beside it.
	expect(source.match(/from\s*["'`]\.\/station-commerce["'`]/g)).toHaveLength(
		1,
	);
});

test("src/escape-html.ts is a leaf, which is what lets three builders share it", () => {
	// It replaced three copies of the same five-character table —
	// `live-cockpit.ts`, `commander-overlay.ts` and `requests-view.ts` had one
	// each, and #445 nearly added a fourth. A table with an import could only
	// ever be taken by some of them, and the failure when two drift is silent:
	// the module with the older table keeps rendering, and what it renders is
	// markup.
	expect(importsIn("escape-html.ts")).toEqual([]);
});

test("nothing keeps a second copy of the escape table", () => {
	// The property that matters is not "the leaf exists" but "nobody has one
	// of their own", and a list of four filenames cannot say that — a fifth
	// builder with its own table passes it silently. Every module in `src/`
	// but the leaf, and every spelling of the ampersand entity the five-case
	// table can use.
	const entity = /&(amp|#0*38|#x0*26);/i;
	// `srcFiles()` returns repo-relative paths already.
	for (const file of srcFiles()) {
		if (file === "src/escape-html.ts") continue;
		expect(entity.test(codeOf(file)), file).toBe(false);
	}
	// The control: the leaf itself has one, so a scan that matched nothing
	// anywhere would be caught here rather than read as a clean tree.
	expect(entity.test(codeOf("src/escape-html.ts"))).toBe(true);
});
