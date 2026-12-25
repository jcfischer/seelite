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

function buildsWithoutCasting(build: (seed: number) => StationMesh) {
	countCasts();
	const first = build(0);
	const second = build(1);
	expect(casts).toBe(0);
	expect(lampPositions(second)).toEqual(lampPositions(first));
}

beforeAll(installShippedTrades);
afterAll(uninstallTrades);

test("the shipped Coriolis casts its navigation mounts when its builder is made, and no build casts them", async () => {
	countCasts();
	const { build } = await readShippedCoriolisBuilder();
	expect(casts).toBeGreaterThan(0);
	buildsWithoutCasting((seed) => build(seed, 0x9aa6b2));
});

for (const form of TRADE_FORMS)
	test(`trade ${form} builds its navigation fittings without casting`, () => {
		buildsWithoutCasting((seed) =>
			buildStationForm("trade", form, 0x9aa6b2, seed, seed),
		);
	});
