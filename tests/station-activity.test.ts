import { expect, test } from "bun:test";
import { Box3, Group, type Mesh, Vector3 } from "three";
import { OUTPOST_FORM, STATION_GEOMETRY } from "../src/station";
import { buildStationForm } from "../src/station-mesh";
import { StationActivity } from "../src/station-activity";

const approach = {
	type: "outpost" as const,
	seed: 772,
	time: 32,
	distanceKm: 1.4,
	silhouetteKm: 0.43,
	traffic: [],
};

test("an approaching pilot sees one moving outpost delivery outside the pad", () => {
	const station = new Group();
	const work = new StationActivity();
	work.update(station, approach);
	const delivery = station.getObjectByName("Utility 04");
	expect(delivery?.visible).toBe(true);
	const start = delivery!.position.clone();
	expect(Math.hypot(start.x, start.y)).toBeGreaterThan(0.15);
	work.update(station, { ...approach, time: 33 });
	expect(delivery!.position.distanceTo(start)).toBeGreaterThan(0.001);
	work.update(station, approach);
	expect(delivery!.position.equals(start)).toBe(true);
	work.update(station, { ...approach, distanceKm: 100 });
	expect(station.getObjectByName("Utility 04")).toBeUndefined();
});

test("the rendered delivery keeps its size and clears the entire rotating envelope", () => {
	const built = buildStationForm(
		"outpost",
		OUTPOST_FORM,
		0xffffff,
		0,
		approach.seed,
	);
	const station = built.root;
	station.scale.setScalar(STATION_GEOMETRY.outpost.coreRadiusKm);
	const work = new StationActivity();
	const input = { ...approach, silhouetteKm: built.silhouetteKm };
	work.update(station, input);
	const ship = station.getObjectByName("Utility 04")!;
	expect(ship.children).toHaveLength(3);
	station.updateMatrixWorld(true);
	const box = new Box3().setFromObject(ship, true);
	expect(box.getSize(new Vector3()).length()).toBeGreaterThan(0.027);
	const bounds = new Box3();
	for (const child of ship.children) {
		const mesh = child as Mesh;
		mesh.geometry.computeBoundingBox();
		bounds.union(mesh.geometry.boundingBox!);
	}
	expect(bounds.getSize(new Vector3()).x).toBeCloseTo(0.02748, 5);
	for (let time = 0; time < 114; time++) {
		work.update(station, { ...input, time });
		const centre = ship.getWorldPosition(new Vector3());
		expect(Math.hypot(centre.x, centre.y) - 0.017).toBeGreaterThan(
			built.silhouetteKm,
		);
	}
	const traffic = [{ pos: ship.position.clone(), reachKm: 0.04 }];
	work.update(station, { ...input, time: 113, traffic });
	expect(ship.visible).toBe(false);
	work.detach();
	expect(station.getObjectByName(ship.name)).toBeUndefined();
	const next = new Group();
	work.update(next, input);
	expect(next.getObjectByName(ship.name)).toBe(ship);
	expect(ship.visible).toBe(true);
	built.dispose();
});
