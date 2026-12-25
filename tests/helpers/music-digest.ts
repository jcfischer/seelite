import { createHash } from "node:crypto";
import { STATION_ROLES } from "../../src/music-generate";
import { berlinFlightBed } from "../../src/music-generate-berlin";
import {
	PIANO_STYLE_NAMES,
	pianoFlightBed,
	pianoStationBed,
} from "../../src/music-generate-piano";
import {
	CALM_FORM_NAMES,
	schoolFlightBed,
	schoolStationBed,
} from "../../src/music-generate-school";
import {
	TECHNO_STYLE_NAMES,
	technoFlightBed,
	technoStationBed,
} from "../../src/music-generate-techno";
import type { Song } from "../../src/music-score";

const SEEDS = [1234, 99, 987654];

const digest = (songs: readonly Song[]) =>
	createHash("sha256").update(JSON.stringify(songs)).digest("hex").slice(0, 16);

const rounded = (songs: readonly Song[]): Song[] =>
	JSON.parse(JSON.stringify(songs), (_, v) =>
		typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v,
	);

const byName = <N extends string>(names: readonly N[], bed: (n: N) => Song[]) =>
	Object.fromEntries(names.map((n) => [n, digest(bed(n))]));

/** The beds as they stood when the principal approved calm by ear, one digest
 *  each: every note, part and tempo point is in it, so none changes unnoticed. The piano stands as it was merged: the
 *  four styles approved by ear, then combat lowered a little. */
export const APPROVED = {
	berlin: {
		bed: "d1225e2e02dcd749",
	},
	calm: {
		voyage: "c097843b692dde58",
		drive: "43d941fb84334351",
		tide: "607d23c6eba20219",
		lantern: "b6c7be4b4ff5986e",
		ascent: "a4b322107edb56a3",
		cathedral: "eea18fddca8a1671",
		pulse: "4af615b63bb4da0e",
		nocturne: "e6d6e4a31a85473a",
	},
	techno: {
		deep: "55e52b192a93143f",
		dub: "4be22b47813de8a8",
		acid: "19cf9aea04d9efb3",
		minimal: "ceb7c9198ec7b979",
		hypnotic: "ededd13b4139ceab",
		detroit: "1e2445f010f4f0ef",
		industrial: "bbe92d60fddd5c63",
	},
	stations: {
		trade: "2314c7301b09cc27",
		refinery: "2db6bdea49ec4cbc",
		shipyard: "d01a91d1ddcb03af",
		outpost: "4cea32dbc5629968",
	},
	piano: {
		ritual: "eca713496b52e0ad",
		felt: "40d3bef5203a7c39",
		island: "42c88e52580fa453",
		river: "6965de95673f1b79",
	},
	pianoStations: {
		ritual: "eac7a64a434fa65f",
		felt: "7fd9cfd04a7f3ecb",
		island: "27de52e4d1d985ed",
		river: "ff5b9bab94332649",
	},
};

/** The digests of the beds as they are written now. */
export const written = {
	berlin: () =>
		byName(["bed"], () => SEEDS.map((s, v) => berlinFlightBed(s, v))),
	calm: () =>
		byName(CALM_FORM_NAMES, (form) =>
			SEEDS.map((seed, v) => schoolFlightBed(seed, v, form)),
		),
	techno: () =>
		byName(TECHNO_STYLE_NAMES, (style) =>
			SEEDS.map((seed, v) => technoFlightBed(seed, v, style)),
		),
	piano: () =>
		byName(PIANO_STYLE_NAMES, (style) =>
			rounded(SEEDS.map((seed, v) => pianoFlightBed(seed, v, style))),
		),
	pianoStations: () =>
		byName(PIANO_STYLE_NAMES, (style) =>
			rounded(
				STATION_ROLES.flatMap((role) =>
					SEEDS.map((seed, v) => pianoStationBed(seed, role, v, style)),
				),
			),
		),
	stations: () =>
		byName(STATION_ROLES, (role) =>
			SEEDS.flatMap((seed, v) => [
				schoolStationBed(seed, role, v),
				technoStationBed(seed, role, v),
			]),
		),
};
