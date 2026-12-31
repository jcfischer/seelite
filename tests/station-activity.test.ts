import { expect, test } from "bun:test";
import { Box3, Group, InstancedMesh, Matrix4, Mesh, Vector3 } from "three";
import { HULL_REACH_KM } from "../src/ship-mesh";
import { makeWorldAtSystem } from "../src/sim";
import {
	formsInPlay,
	OUTPOST_FORM,
	STATION_GEOMETRY,
	STATION_TYPES,
} from "../src/station";
import {
	type ActivityKind,
	projectActivity,
	StationActivity,
} from "../src/station-activity";
import { activityModel } from "../src/station-crews";
import { buildStationForm, stationSilhouetteKm } from "../src/station-mesh";
import { v3 } from "../src/vec3";
import { liveGame } from "./lib/game-methods";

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

test("local conditions change the same port without allocating traffic", () => {
	const port = {
		...approach,
		type: "trade" as const,
		parent: { x: 0, y: 0, z: -1 },
		time: 0,
		seed: 0,
	};
	const fleet = (change: Partial<Parameters<typeof projectActivity>[0]>) =>
		projectActivity({ ...port, ...change }).map((p) => p.kind);
	expect(fleet({})).toContain("carrier");
	expect(fleet({ shortage: true }).length).toBeLessThan(fleet({}).length);
	expect(fleet({ threat: true })).toEqual([
		"freighter",
		"interceptor",
		"interceptor",
	]);
	expect(fleet({ time: 360 })).not.toContain("carrier");
	expect(fleet({ time: 360, parent: undefined })).toContain("carrier");
	expect(fleet({ type: "shipyard", authoredYard: "a" })).toContain("yard");
	expect(fleet({ type: "refinery" })).toContain("tow");
	expect(fleet({ silhouetteKm: NaN })).toEqual([]);
	expect(port.traffic).toEqual([]);
});
test("every station keeps work envelopes clear of each other, the hub and contacts", () => {
	for (const type of ["trade", "shipyard", "refinery", "outpost"] as const) {
		for (let time = 0; time < 620; time += 1.37) {
			const input = { ...approach, type, time, parent: { x: 1, y: 0, z: -1 } };
			const fleet = projectActivity(input);
			for (const [i, a] of fleet.entries()) {
				if (Math.hypot(a.pos.x, a.pos.y) - a.reachKm < input.silhouetteKm)
					throw Error(a.kind);
				for (const b of fleet.slice(i + 1))
					if (a.pos.distanceTo(b.pos) < a.reachKm + b.reachKm)
						throw Error(a.kind + b.kind);
			}
			const contact = fleet[0]!;
			const blocked = projectActivity({ ...input, traffic: [contact] });
			expect(
				blocked.every(
					(b) => b.pos.distanceTo(contact.pos) > b.reachKm + contact.reachKm,
				),
			).toBe(true);
		}
	}
});

test("jumping between roles reuses a bounded set of models and preserves scale", () => {
	const work = new StationActivity();
	const roots = new Set();
	for (let pass = 0; pass < 3; pass++) {
		const before = roots.size;
		for (const type of ["trade", "shipyard", "refinery", "outpost"] as const) {
			const station = new Group();
			station.scale.setScalar(0.0005);
			for (const time of [0, 5, 9, 350]) {
				work.update(station, {
					...approach,
					seed: 0,
					type,
					authoredYard: type === "shipyard" ? "a" : undefined,
					time,
					scale: 0.001,
				});
				const group = station.getObjectByName("Station activity")!;
				expect(group.getWorldScale(new Vector3()).x).toBeCloseTo(0.001, 7);
				for (const child of group.children) roots.add(child);
				if (type === "shipyard") {
					const yard = group.getObjectByName("yard")!;
					const installed = !!yard.getObjectByName("dreadnought-hull-frame");
					for (const drone of ["Builder 12", "Mite 03"])
						expect(yard.getObjectsByProperty("name", drone)).toHaveLength(
							installed ? 1 : 0,
						);
				}
				if (type === "refinery")
					expect(group.getObjectByName("Container rack")).toBeDefined();
			}
			work.detach();
			expect(station.children).toHaveLength(0);
		}
		if (pass) expect(roots.size).toBe(before);
	}
});

test("model lengths include the visible collars and rack, with a stationary coupling window", () => {
	const work = new StationActivity();
	const station = new Group();
	for (const [type, name, length] of [
		["trade", "Orbital 07", 0.02953],
		["refinery", "tow", 0.11276],
	] as const) {
		work.update(station, { ...approach, type, seed: 0, time: 6 });
		const craft = station.getObjectByName(name)!;
		const start = craft.position.clone();
		craft.removeFromParent();
		craft.position.setScalar(0);
		craft.quaternion.identity();
		expect(
			new Box3().setFromObject(craft, true).getSize(new Vector3()).x,
		).toBeCloseTo(length, 6);
		if (type === "refinery") {
			const next = projectActivity({
				...approach,
				type,
				seed: 0,
				time: 1,
			}).find((a) => a.kind === "tow")!;
			expect(start.distanceTo(next.pos)).toBeLessThan(1e-6);
		}
	}
});
test("surface traffic follows the actual parent, including a negative across direction", () => {
	const moves = projectActivity({
		...approach,
		type: "trade",
		seed: 0,
		time: 370,
		parent: { x: -1, y: 0, z: 0 },
	});
	expect(moves.some((m) => m.pos.x < -1)).toBe(true);
});

test("the capital uses reduced and outline detail on approach and returns to full nearby", () => {
	const station = new Group();
	const work = new StationActivity();
	for (const [distanceKm, level] of [
		[3, "reduced"],
		[15, "outline"],
		[0.75, "full"],
	] as const) {
		work.update(station, { ...approach, type: "trade", distanceKm });
		const hull = station.getObjectByName("hull-carrier")!;
		expect(hull.userData.shipVisual.detail).toBe(level);
	}
});

test("the rotating form budget and every moving tool fit their projected clearance", () => {
	const radii = new Map<ActivityKind, number>();
	for (const type of STATION_TYPES) {
		for (const form of formsInPlay(type)) {
			const silhouetteKm = stationSilhouetteKm(type, form);
			for (let time = 0; time < 610; time += 0.25) {
				const input = {
					...approach,
					type,
					silhouetteKm,
					time,
					seed: 0,
					parent: { x: -1, y: -2, z: 3 },
					threat: time >= 600,
					authoredYard:
						type === "shipyard" ? (form as "a" | "b" | "c") : undefined,
				};
				for (const m of projectActivity(input)) {
					radii.set(m.kind, m.reachKm);
					if (m.berthed) continue;
					if (Math.hypot(m.pos.x, m.pos.y) < silhouetteKm + m.reachKm)
						throw Error(type + form + m.kind);
				}
			}
		}
	}
	const vertex = new Vector3();
	const transform = new Matrix4();
	for (const [kind, reach] of radii) {
		const model = activityModel(kind);
		let maxSquared = 0;
		for (const t of [0, 1, 3, 5, 7.89, 9.6, 99]) {
			model.animate(t, 0.5, "high");
			model.root.updateMatrixWorld(true);
			model.root.traverseVisible((part) => {
				if (!(part instanceof Mesh)) return;
				const position = part.geometry.attributes.position;
				const count = part instanceof InstancedMesh ? part.count : 1;
				for (let i = 0; i < count; i++) {
					transform.identity();
					if (part instanceof InstancedMesh) part.getMatrixAt(i, transform);
					transform.premultiply(part.matrixWorld);
					for (let j = 0; j < position.count; j++) {
						vertex.fromBufferAttribute(position, j).applyMatrix4(transform);
						maxSquared = Math.max(maxSquared, vertex.lengthSq());
					}
				}
			});
		}
		expect(Math.sqrt(maxSquared), kind).toBeLessThan(reach);
	}
});

test("shipyard service craft stay in view for complete circuits in clear space", () => {
	for (const silhouetteKm of [0.26, 0.43, 0.8]) {
		for (let time = 0; time <= 236; time += 0.25) {
			const moves = projectActivity({
				...approach,
				seed: 0,
				type: "shipyard",
				authoredYard: "a",
				silhouetteKm,
				time,
			});
			expect(moves.map((m) => m.kind)).toEqual([
				"yard",
				"tug",
				"tug",
				"orbital",
				"utility",
			]);
		}
	}
});

test("a large ship beside a station stays drawn as the player flies up to it, and yields to real Traffic", async () => {
	const world = makeWorldAtSystem(47, 42);
	const contacts = new Map();
	const work = new StationActivity();
	const game = await liveGame("updateStationActivity", {
		world,
		flownHull: "courier",
		trafficContacts: contacts,
		trafficEngagements: new Map(),
		raiderListed: false,
		commerceWorld: {
			galaxies: { [world.system.record.galaxy]: { deficits: {} } },
		},
		settings: { value: { quality: "high" } },
		stationActivity: work,
	});
	for (const [type, name] of [
		["trade", "carrier"],
		["shipyard", "yard"],
		["refinery", "tow"],
	] as const) {
		const port = world.system.contents.stations.find((s) => s.type === type)!;
		const body = world.system.byId.get(port.id)!;
		const root = new Group();
		const drawn = () => {
			game.updateStationActivity(
				{
					body,
					station: {
						root,
						type,
						silhouetteKm: 0.43,
						authoredYard: type === "shipyard" ? "a" : undefined,
					},
					zero: { across: v3(1, 0, 0), up: v3(0, 1, 0) },
					axis: v3(0, 0, 1),
					distanceKm: 1,
					scale: 1,
				},
				world.ship.pos,
			);
			return root.getObjectByName(name)?.visible ?? false;
		};
		world.ship.pos = v3(body.pos.x, body.pos.y, body.pos.z + 5);
		expect(drawn(), name).toBe(true);
		const berth = root.getObjectByName(name)!.position.clone();
		const beside = (km: number) =>
			v3(body.pos.x + berth.x + km, body.pos.y + berth.y, body.pos.z + berth.z);
		for (const km of [2, 1, 0.4, 0.3, 0.2, 0.1, 0.05, 0]) {
			world.ship.pos = beside(km);
			expect(drawn(), `${name} at ${km} km`).toBe(true);
		}
		contacts.set("carrier", {
			pos: beside(0.1),
			shipType: "freighter",
			radiusKm: HULL_REACH_KM.freighter,
		});
		expect(drawn(), `${name} beside Traffic`).toBe(false);
		contacts.clear();
		work.detach();
	}
});
