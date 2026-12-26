import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import * as THREE from "three";
import {
	installShippedTrades,
	uninstallTrades,
} from "../scripts/lib/shipped-trades";
import { TRADE_FORMS } from "../src/trade-flight";
import { buildStationForm, type StationMesh } from "../src/station-mesh";
import { readShippedCoriolisBuilder } from "./helpers/read-coriolis-glb";

const NAVIGATION_LAMPS = [
	"strobe-a",
	"strobe-b",
	"beacon-coriolis-a",
	"beacon-coriolis-b",
];

const MAIN_POSITIONS: Record<string, number[][]> = {
	coriolis: [
		[-0.25, 0, 0.417],
		[0.25, 0, 0.417],
		[-0.18, 0.16, 0.4105],
		[0.18, 0.16, 0.4085],
	],
	b: [
		[-0.15, 0, 0.423200012207],
		[0.15, 0, 0.426900024414],
		[-0.13, 0.12, 0.414200012207],
		[0.13, 0.12, 0.414200012207],
	],
	c: [
		[-0.15, 0, 0.41625],
		[0.15, 0, 0.41625],
		[-0.13, 0.12, 0.398800018311],
		[0.13, 0.12, 0.398800018311],
	],
	e: [
		[-0.15, 0, 0.427],
		[0.15, 0, 0.4255],
		[-0.13, 0.12, 0.416399993896],
		[0.13, 0.12, 0.416399993896],
	],
};

const meshRaycast = THREE.Mesh.prototype.raycast;
let casts = 0;
function countCasts() {
	casts = 0;
	THREE.Mesh.prototype.raycast = function (raycaster, hits) {
		casts++;
		meshRaycast.call(this, raycaster, hits);
	};
}
afterEach(() => {
	THREE.Mesh.prototype.raycast = meshRaycast;
});

function lampPositions(mesh: StationMesh) {
	return NAVIGATION_LAMPS.map((name) => {
		const lamp = mesh.root.getObjectByName(name);
		expect(lamp).toBeDefined();
		return lamp!.position.toArray();
	});
}

function buildsWithoutCasting(
	station: string,
	build: (seed: number) => StationMesh,
) {
	countCasts();
	const builds = [build(0), build(1)];
	expect(casts).toBe(0);
	for (const mesh of builds)
		lampPositions(mesh).forEach((position, lamp) => {
			position.forEach((value, axis) => {
				expect(value).toBeCloseTo(MAIN_POSITIONS[station][lamp][axis], 9);
			});
		});
}

beforeAll(installShippedTrades);
afterAll(uninstallTrades);

test("the shipped Coriolis casts its navigation mounts when its builder is made, and every build stands its lamps where each build used to cast them", async () => {
	countCasts();
	const { build } = await readShippedCoriolisBuilder();
	expect(casts).toBeGreaterThan(0);
	buildsWithoutCasting("coriolis", (seed) => build(seed, 0x9aa6b2));
});

for (const form of TRADE_FORMS)
	test(`trade ${form} builds its navigation fittings without casting, where each build used to cast them`, () => {
		buildsWithoutCasting(form, (seed) =>
			buildStationForm("trade", form, 0x9aa6b2, seed, seed),
		);
	});
