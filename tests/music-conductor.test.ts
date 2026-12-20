import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
	type ConductorHost,
	type MusicFacts,
	MusicConductor,
	musicScene,
} from "../src/music-conductor";
import { danubeSong } from "../src/music-danube";
import {
	initialMusicState,
	type MusicArms,
	musicArms,
	numbersRoom,
} from "../src/music-director";
import type { Song } from "../src/music-score";

const ARMS: MusicArms = musicArms("").arms;

const FLIGHT: MusicFacts = {
	dockPhase: "flying",
	dead: false,
	openingActive: false,
	jumping: false,
	computerEngaged: false,
	ready: true,
	held: false,
	cruise: false,
	encounter: "none",
	sinceStruckS: 999,
	raiderFiring: false,
	engaged: false,
	standing: "clean",
	shieldShare: 1,
	hullShare: 1,
	systemSeed: 0,
	stationRole: null,
	gameTimeS: 0,
};

const hybrid = danubeSong("hybrid");
const firstPart = Object.keys(hybrid.parts)[0];
const SAMPLED: Song = {
	...hybrid,
	parts: {
		...hybrid.parts,
		[firstPart]: {
			...hybrid.parts[firstPart],
			voice: "sampler",
			samples: "kit",
		},
	} as Song["parts"],
};

const fixture = (
	options: {
		facts?: Partial<MusicFacts>;
		waltzNamed?: boolean;
		waltzOverride?: string | null;
		versions?: Promise<Readonly<Record<string, Song>>>;
		nearest?: { key: string; id: string } | null;
		version?: string;
		audible?: boolean;
	} = {},
) => {
	const state = {
		facts: { ...FLIGHT, ...options.facts } as MusicFacts,
		log: [] as unknown[][],
		loads: 0,
		nearestAsked: 0,
		waltzAsked: [] as string[],
		audible: options.audible ?? true,
	};
	const host: ConductorHost = {
		facts: () => state.facts,
		audible: () => state.audible,
		send: (command) => state.log.push(["send", command.type]),
		preload: (load) => state.log.push(["preload", load]),
		releaseSamples: () => state.log.push(["release"]),
		duckShip: (db) => state.log.push(["duck", db]),
		renderNumbersAhead: (phrase) => state.log.push(["ahead", phrase]),
		sayNumbers: (voice, room) => state.log.push(["say", voice, room]),
		loadWaltzVersions: () => {
			state.loads++;
			return options.versions ?? Promise.resolve({});
		},
		nearestStation: () => {
			state.nearestAsked++;
			return options.nearest === undefined
				? { key: "0/7/station-trade", id: "station-trade" }
				: options.nearest;
		},
		stationWaltz: (id) => {
			state.waltzAsked.push(id);
			return options.version ?? "hybrid";
		},
		openSound: () => state.log.push(["open"]),
		saveDirty: () => state.log.push(["dirty"]),
	};
	const conductor = new MusicConductor(host, {
		arms: ARMS,
		waltzNamed: options.waltzNamed ?? false,
		waltzOverride: options.waltzOverride ?? null,
	});
	const kinds = (kind: string) =>
		state.log.filter((entry) => entry[0] === kind);
	return { conductor, state, kinds };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the music scene", () => {
	const scene = (facts: Partial<MusicFacts>) =>
		musicScene({ ...FLIGHT, ...facts });

	test("is dead above everything else", () => {
		expect(
			scene({
				dead: true,
				dockPhase: "docked",
				openingActive: true,
				jumping: true,
				computerEngaged: true,
			}),
		).toBe("dead");
	});

	test("under the opening is only docked or flight", () => {
		for (const dockPhase of ["docked", "arriving"] as const)
			expect(scene({ openingActive: true, dockPhase, jumping: true })).toBe(
				"docked",
			);
		expect(
			scene({ openingActive: true, jumping: true, computerEngaged: true }),
		).toBe("flight");
	});

	test("is witchspace through a jump, then the docking computer", () => {
		expect(
			scene({ jumping: true, computerEngaged: true, dockPhase: "docked" }),
		).toBe("witchspace");
		expect(scene({ computerEngaged: true, dockPhase: "docked" })).toBe(
			"dockingComputer",
		);
	});

	test("is docked at or into a berth, and flight otherwise", () => {
		expect(scene({ dockPhase: "docked" })).toBe("docked");
		expect(scene({ dockPhase: "arriving" })).toBe("docked");
		expect(scene({ dockPhase: "launching" })).toBe("flight");
		expect(scene({})).toBe("flight");
	});
});

describe("the music conductor", () => {
	afterEach(() => {
		spyOn(console, "warn").mockRestore();
	});

	test("starts from the director's initial state with no firsts", () => {
		const { conductor } = fixture();
		expect(conductor.state).toEqual(initialMusicState());
		expect(conductor.firsts).toEqual([]);
		expect(conductor.waltzVersion).toBeNull();
	});

	test("asks for the waltz versions once, and again after a failure", async () => {
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		const failing = fixture({ versions: Promise.reject(new Error("offline")) });
		failing.conductor.step(0.1, 0.1);
		failing.conductor.step(0.1, 0.1);
		expect(failing.state.loads).toBe(1);
		await settle();
		expect(warn).toHaveBeenCalledWith(
			"docking waltz versions failed to load",
			expect.any(Error),
		);
		failing.conductor.step(0.1, 0.1);
		expect(failing.state.loads).toBe(2);
		const loaded = fixture();
		loaded.conductor.step(0.1, 0.1);
		await settle();
		loaded.conductor.step(0.1, 0.1);
		expect(loaded.state.loads).toBe(1);
	});

	test("starts the flight bed, sends its commands and leaves the ship unducked", () => {
		const { conductor, state } = fixture();
		conductor.step(0.5, 0.5);
		expect(state.log.slice(0, 5)).toEqual([
			["send", "load"],
			["send", "crossfade"],
			["send", "stem"],
			["send", "tempo"],
			["duck", 0],
		]);
		expect(conductor.state.bed).toBe("flight");
	});

	test("sends nothing while the synth is not ready", () => {
		const { conductor, kinds } = fixture({ facts: { ready: false } });
		conductor.step(0.5, 0.5);
		expect(kinds("send")).toEqual([]);
		expect(conductor.state.bed).toBe("none");
	});

	test("renders the next numbers phrase once and says it when the director asks", () => {
		const { conductor, kinds } = fixture();
		conductor.step(1, 1);
		conductor.step(1, 1);
		expect(kinds("ahead")).toEqual([["ahead", "6 5 6 0. 4 2 9 6. 5 0 8 8."]]);
		for (let i = 0; i < 300 && kinds("say").length === 0; i++)
			conductor.step(1, 1);
		expect(kinds("say")[0]).toEqual([
			"say",
			"6 5 6 0. 4 2 9 6. 5 0 8 8.",
			numbersRoom(ARMS, 0),
		]);
		expect(kinds("ahead").length).toBeGreaterThan(1);
	});

	test("renders the phrase again for another system at the same index", () => {
		const { conductor, state, kinds } = fixture();
		conductor.step(1, 1);
		state.facts = { ...state.facts, systemSeed: 7 };
		conductor.step(1, 1);
		expect(kinds("ahead")).toEqual([
			["ahead", "6 5 6 0. 4 2 9 6. 5 0 8 8."],
			["ahead", "6 2 5 5. 1 4 8 3. 2 3 9 2."],
		]);
	});

	test("renders no numbers phrase where the bed is not the flight bed", () => {
		const { conductor, kinds } = fixture({ facts: { dockPhase: "docked" } });
		for (let i = 0; i < 5; i++) conductor.step(1, 1);
		expect(kinds("ahead")).toEqual([]);
	});

	test("the boot piece is cued once and opens the sound", () => {
		const { conductor, kinds } = fixture();
		conductor.cueBootPiece();
		conductor.cueBootPiece();
		expect(kinds("open")).toHaveLength(1);
		conductor.step(0.1, 0.1);
		expect(conductor.state.piece).toBe("strauss-zarathustra");
	});

	test("a cue is taken by one step and not repeated", () => {
		const { conductor } = fixture();
		conductor.cue("boot");
		conductor.step(0.1, 0.1);
		expect(conductor.state.piece).toBe("strauss-zarathustra");
		const quiet = fixture();
		quiet.conductor.step(0.1, 0.1);
		expect(quiet.conductor.state.piece).toBeNull();
	});

	test("a first is marked once and saved", () => {
		const { conductor, kinds } = fixture();
		conductor.markFirst("hull-bought");
		conductor.markFirst("hull-bought");
		expect(conductor.firsts).toEqual(["hull-bought"]);
		expect(kinds("dirty")).toHaveLength(1);
	});

	test("a played first piece is marked", () => {
		const { conductor, kinds } = fixture();
		conductor.markFirst("hull-bought");
		conductor.cue("newHull");
		for (let i = 0; i < 5; i++) conductor.step(0.1, 0.1);
		expect(conductor.firsts.length).toBe(2);
		expect(kinds("dirty")).toHaveLength(2);
	});
});

describe("the docking waltz", () => {
	const computer = { computerEngaged: true, dockPhase: "flying" as const };

	test("plays the nearest station's waltz under the computer and ducks the ship", () => {
		const { conductor, state, kinds } = fixture({ facts: computer });
		conductor.step(0.1, 0.1);
		expect(conductor.state.waltz).toBe("playing");
		expect(conductor.waltzVersion).toBe("hybrid");
		expect(state.waltzAsked).toEqual(["station-trade"]);
		expect(kinds("duck").at(-1)).toEqual(["duck", 6]);
	});

	test("an inaudible waltz does not duck the ship", () => {
		const { conductor, kinds } = fixture({ facts: computer, audible: false });
		conductor.step(0.1, 0.1);
		expect(kinds("duck")).toEqual([["duck", 0]]);
	});

	test("is picked once per station and not asked while it plays", () => {
		const { conductor, state } = fixture({ facts: computer });
		conductor.step(0.1, 0.1);
		conductor.step(0.1, 0.1);
		expect(state.nearestAsked).toBe(1);
		conductor.state = { ...conductor.state, waltz: "none" };
		conductor.step(0.1, 0.1);
		expect(state.nearestAsked).toBe(2);
		expect(state.waltzAsked).toEqual(["station-trade"]);
	});

	test("is not asked for outside the docking computer", () => {
		const { conductor, state } = fixture();
		conductor.step(0.1, 0.1);
		expect(state.nearestAsked).toBe(0);
	});

	test("a URL override replaces the station's pick", () => {
		const { conductor, state } = fixture({
			facts: computer,
			waltzNamed: true,
			waltzOverride: "hybrid",
		});
		conductor.step(0.1, 0.1);
		expect(state.nearestAsked).toBe(1);
		expect(state.waltzAsked).toEqual([]);
		expect(conductor.state.waltz).toBe("playing");
	});

	test("a named voicing with no override plays no station waltz", () => {
		const { conductor, state } = fixture({ facts: computer, waltzNamed: true });
		conductor.step(0.1, 0.1);
		expect(state.nearestAsked).toBe(0);
	});

	test("with no station near, or a version not loaded, there is no waltz", () => {
		const alone = fixture({ facts: computer, nearest: null });
		alone.conductor.step(0.1, 0.1);
		expect(alone.state.nearestAsked).toBe(1);
		expect(alone.state.waltzAsked).toEqual([]);
		const missing = fixture({ facts: computer, version: "unloaded" });
		missing.conductor.step(0.1, 0.1);
		missing.conductor.state = { ...missing.conductor.state, waltz: "none" };
		missing.conductor.step(0.1, 0.1);
		expect(missing.state.waltzAsked).toEqual([
			"station-trade",
			"station-trade",
		]);
	});

	test("a sampled waltz preloads its samples and releases them after", async () => {
		const { conductor, kinds, state } = fixture({
			facts: computer,
			version: "sampled",
			versions: Promise.resolve({ "danube-sampled": SAMPLED }),
		});
		conductor.step(0.1, 0.1);
		await settle();
		state.log.length = 0;
		conductor.state = { ...conductor.state, waltz: "none" };
		conductor.step(0.1, 0.1);
		expect(kinds("preload")).toEqual([["preload", SAMPLED]]);
		state.facts = { ...state.facts, computerEngaged: false };
		conductor.step(0.1, 0.1);
		expect(kinds("release")).toEqual([["release"]]);
	});
});
