import { buildStationMesh, updateStationVisuals } from "../src/station-mesh";
import { INTERIOR_GROUP_NAME } from "../src/station-interior-mesh";
import { expect, test } from "bun:test";
import { Box3, Mesh, Vector3 } from "three";
import { hullBox } from "../src/collision";
import { generateGalaxy } from "../src/galaxy";
import { HULL_SPECS } from "../src/hull";
import { marketRow, marketStationOf, stationCommodities } from "../src/market";
import { MERIDIAN_CENTER_Z, meridianPhase } from "../src/meridian";
import { buildMeridian } from "../src/meridian-mesh";
import {
	avoidanceSolids,
	bodyVelocity,
	flightPerformance,
	makeSystem,
	makeWorldAtSystem,
	restoreWorld,
	speedDemand,
	stationPose,
	stationObstacles,
	stepWorld,
} from "../src/sim";
import {
	PROXY_VERTEX_TOLERANCE_KM,
	proxyListDistanceKm,
	stationProxyOf,
} from "../src/station-proxy";
import { stationTrafficRoster } from "../src/station-traffic";
import { generateContents } from "../src/system";
import { MAX_DT } from "../src/units";
import { add } from "../src/vec3";

const host = generateGalaxy(5, 0).systems[95];
test("Meridian adds exactly two stable carriers at both inclusive thresholds", () => {
	const records = [
		[14, 55, 2],
		[13, 60, 0],
		[15, 54, 0],
		[15, 61, 2],
	];
	for (const [displayTL, population, count] of records) {
		const record = { ...host, displayTL, population };
		const { stations } = generateContents(record);
		expect(stations.filter((s) => s.meridian)).toHaveLength(count);
		expect(new Set(stations.map((s) => s.localCarrierId)).size).toBe(
			stations.length,
		);
		expect(generateContents(record).stations).toEqual(stations);
	}
});
test("the two fixed slots travel together with solid shells behind them", () => {
	for (const t of [0, 12345, 86400]) {
		const sys = makeSystem(host, t);
		const pair = sys.contents.stations.filter((s) => s.meridian);
		expect(pair).toHaveLength(2);
		const [a, b] = pair.map((s) => sys.byId.get(s.id)!.pos);
		expect(b.x - a.x).toBeCloseTo(10, 5);
		expect(b.y).toBe(a.y);
		expect(b.z).toBe(a.z);
		for (const s of pair) {
			expect(stationPose(sys, s.id, t)).toEqual({
				axis: { x: 0, y: 0, z: 1 },
				reference: { x: 1, y: 0, z: 0 },
				phaseRad: 0,
			});
			const p = stationProxyOf(s);
			expect(proxyListDistanceKm(p.static, 2.99, 0, -16.4)).toBeLessThanOrEqual(
				0,
			);
			expect(proxyListDistanceKm(p.static, 3.2, 0, -16.4)).toBeGreaterThan(0);
			expect(proxyListDistanceKm(p.static, 0, 0, 1)).toBeGreaterThan(0);
		}
	}
});

test("the two batched Meridian shells retain the approved scale, fixed hubs and clearance", () => {
	const pair = generateContents(host).stations.filter((s) => s.meridian);
	const phases: number[] = [];
	for (const s of pair) {
		const mesh = buildMeridian(s.meridian!);
		const rotor = mesh.root.getObjectByName("meridian-rotor")!;
		const bounds = new Box3()
			.setFromObject(rotor.getObjectByName("meridian-shell")!)
			.getSize(new Vector3());
		expect(bounds.z).toBeCloseTo(30, 5);
		expect(bounds.x).toBeCloseTo(6, 5);
		expect(bounds.y).toBeCloseTo(6, 5);
		expect(stationTrafficRoster(host.index, s)).toEqual([]);
		const proxy = stationProxyOf(s);
		const visible = () => {
			let count = 0;
			mesh.root.traverseVisible((o) => {
				if (o instanceof Mesh) count++;
			});
			return count;
		};
		const close = visible();
		expect(close).toBeLessThan(20);
		mesh.update(12, 300, "low");
		expect(visible()).toBeLessThan(close);
		expect(rotor.rotation.z).toBe(meridianPhase(s.meridian!, 12));
		phases.push(rotor.rotation.z);
		mesh.update(16, 4, "high");
		expect(visible()).toBe(close);
		expect(mesh.root.rotation.z).toBe(0);
		expect(mesh.root.position.z).toBe(MERIDIAN_CENTER_Z);
		mesh.root.updateMatrixWorld(true);
		let worst = 0;
		const point = new Vector3();
		mesh.root.traverse((o) => {
			if (!(o instanceof Mesh)) return;
			const p = o.geometry.attributes.position;
			for (let i = 0; i < p.count; i++) {
				point.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
				worst = Math.max(
					worst,
					proxyListDistanceKm(proxy.static, point.x, point.y, point.z),
				);
			}
		});
		expect(worst).toBeLessThan(PROXY_VERTEX_TOLERANCE_KM);
	}
	expect(phases[0]).toBeCloseTo(12 * Math.sqrt(9.80665 / 3000), 10);
	expect(phases[0]).toBe(-phases[1]);
});

test("the flight collision sweep meets either rotating shell but leaves the median passage clear", () => {
	for (const side of [-1, 0, 1]) {
		const world = makeWorldAtSystem(5, 95);
		const id = side > 0 ? "station-meridian-02" : "station-meridian-01";
		const pos = world.system.byId.get(id)!.pos;
		const nose = { x: 0, y: -1, z: 0 };
		const rates = { pitch: 0, yaw: 0, roll: 0 };
		const { env, envCentre } = HULL_SPECS.courier;
		world.ship.pos = add(pos, {
			x: side === 0 ? 5 : 0,
			y: 3.2,
			z: MERIDIAN_CENTER_Z,
		});
		world.ship.vel = add(bodyVelocity(world.system, id, world.gameTime), nose);
		const hits = [];
		for (let i = 0; i < Math.ceil(7 / MAX_DT); i++) {
			const t = world.gameTime;
			const result = stepWorld(
				world,
				{ nose, up: { x: 0, y: 0, z: 1 }, rates },
				{
					stick: rates,
					turnAssist: true,
					translation: {
						assist: false,
						demand: speedDemand(0),
						frame: {
							start: bodyVelocity(world.system, id, t),
							end: bodyVelocity(world.system, id, t + MAX_DT),
						},
					},
				},
				MAX_DT,
				flightPerformance("courier"),
				[hullBox(env, envCentre)],
			);
			hits.push(...result.impacts);
			if (hits.length) break;
		}
		if (!side)
			expect(world.ship.pos.y - world.system.byId.get(id)!.pos.y).toBeLessThan(
				-3.2,
			);
		expect(hits.map((h) => h.bodyId)).toEqual(side ? [id] : []);
	}
});

test("older postcard views retain their original station roster while saves gain Meridian", () => {
	const today = restoreWorld(5, 0, 95, 120).system;
	expect(restoreWorld(5, 0, 95, 120, 12).system.bodies).toEqual(today.bodies);
	const older = restoreWorld(5, 0, 95, 120, 11).system;
	expect(today.contents.stations.filter((s) => !s.meridian)).toEqual(
		older.contents.stations,
	);
	expect(today.bodies.slice(0, -2)).toEqual(older.bodies);
	expect(today.bodies).toHaveLength(older.bodies.length + 2);
});

test("a host gains two independently priced markets outside prior orbits", () => {
	let hosts = 0;
	for (let galaxy = 0; galaxy < 8; galaxy++) {
		for (const record of generateGalaxy(0x5ee11e, galaxy).systems) {
			const { stations, planets } = generateContents(record);
			const ports = stations.filter((s) => s.meridian);
			const expected =
				(record.displayTL >= 14 && record.population >= 55) ||
				!!record.meridianFallback;
			expect(ports.length).toBe(expected ? 2 : 0);
			if (!expected) continue;
			hosts++;
			const primary = planets.find((p) => p.isPrimary)!;
			const markets = stations
				.filter((s) => s.type === "trade")
				.map((s) => marketStationOf(s, record.seed));
			expect(new Set(markets.map((m) => m.seed)).size).toBe(3);
			expect(new Set(stations.map((s) => s.name)).size).toBe(stations.length);
			for (const market of markets) {
				const goods = stationCommodities(market);
				expect(goods.length).toBeGreaterThan(0);
				for (const good of goods)
					expect(
						marketRow(good, record.economy, market, 0).priceCr,
					).toBeGreaterThan(0);
			}
			for (const port of ports) {
				expect(port.parentId).toBe(primary.id);
				expect(port.orbit.radiusKm).toBe(primary.radiusKm * 2);
				expect(port.formId).toBe("a");
				const number = port.meridian === -1 ? "01" : "02";
				expect(port.name).toBe("Meridian " + number);
				expect(port.id).toBe("station-meridian-" + number);
				expect(port.localCarrierId).toBe(port.id);
				for (const original of stations.filter(
					(s) => s.parentId === primary.id && !s.meridian,
				)) {
					expect(port.orbit.radiusKm - original.orbit.radiusKm).toBeGreaterThan(
						2 * 50,
					);
				}
				for (const moon of primary.moons)
					expect(
						Math.abs(moon.orbit.radiusKm - port.orbit.radiusKm),
					).toBeGreaterThan(moon.radiusKm + 50);
			}
		}
	}
	expect(hosts).toBe(10);
});

test("the docking computer plans against both cities while collision ownership stays local", () => {
	const system = makeSystem(host, 30);
	for (const station of system.contents.stations) {
		if (!station.meridian) continue;
		const obstacles = stationObstacles(system, station.id, []);
		const siblingX = -station.meridian * 10;
		expect(
			proxyListDistanceKm(
				obstacles.proxy.static,
				siblingX,
				0,
				MERIDIAN_CENTER_Z,
			),
		).toBeLessThanOrEqual(0);
		expect(
			proxyListDistanceKm(
				stationProxyOf(station).static,
				siblingX,
				0,
				MERIDIAN_CENTER_Z,
			),
		).toBeGreaterThan(0);
		expect(stationObstacles(system, station.id, []).proxy).toBe(
			obstacles.proxy,
		);
	}
});

test("the axial slot stays lit from beyond the bay detail range on both quality settings", () => {
	const station = generateContents(host).stations.find((s) => s.meridian)!;
	const mesh = buildStationMesh(station, 0xffffff);
	const bay = mesh.spinner.getObjectByName(INTERIOR_GROUP_NAME)!;
	for (const quality of ["high", "low"] as const) {
		for (const distance of [30, 2, 3, 4, 10, 1]) {
			updateStationVisuals(mesh, 0, distance, quality);
			expect(mesh.spinner.visible).toBe(true);
			expect(mesh.spinner.getObjectByName("aperture-light")!.visible).toBe(
				true,
			);
			expect(bay.visible).toBe(distance < 4);
			const shade = mesh.spinner.getObjectByName("meridian-bay-shade") as Mesh;
			expect(shade.visible).toBe(distance > 2);
			if (shade.visible && !Array.isArray(shade.material))
				expect(shade.material.opacity).toBe(distance === 3 ? 0.5 : 1);
		}
	}
	mesh.dispose?.();
});

test("the pair reuses three texture sources and tears down each texture handle independently", () => {
	const paint = {};
	const pair = generateContents(host)
		.stations.filter((s) => s.meridian)
		.map((s) => buildStationMesh(s, 0xffffff, paint));
	const [left, right] = pair.map((m) => {
		const maps = new Set<import("three").Texture>();
		m.meridian!.root.traverse((o) => {
			if (o instanceof Mesh)
				for (const t of [
					o.material.map,
					o.material.emissiveMap,
					o.material.bumpMap,
				])
					if (t) maps.add(t);
		});
		return [...maps];
	});
	expect(left).toHaveLength(4);
	expect(right).toHaveLength(4);
	expect(
		left.filter((a) => right.some((b) => a.source === b.source)),
	).toHaveLength(3);
	let disposed = 0;
	for (const t of right) t.addEventListener("dispose", () => disposed++);
	pair[0].dispose?.();
	expect(disposed).toBe(0);
	pair[1].dispose?.();
	expect(disposed).toBe(4);
});

test("combat ships avoid the drum and bridge, with the fixed dock still in gun range", () => {
	const system = makeSystem(host, 30);
	const ports = system.contents.stations.filter((s) => s.meridian);
	for (const port of ports) {
		const pos = system.byId.get(port.id)!.pos;
		const own = avoidanceSolids(system, 30, [pos]).filter(
			(s) => s.id === port.id,
		);
		expect(own).toHaveLength(13);
		for (const solid of own) {
			expect(solid.vel).toEqual(bodyVelocity(system, port.id, 30));
			expect(solid.pos.y).toBe(pos.y);
		}
		const drum = own.filter((s) => s.radiusKm === 3.6);
		expect(drum).toHaveLength(11);
		for (const [index, solid] of drum.entries()) {
			expect(solid.pos.x).toBe(pos.x);
			expect(solid.pos.z - pos.z).toBeCloseTo(-31.4 + 3 * index, 5);
		}
		const bridges = own.filter((s) => s.radiusKm === 2.55);
		expect(bridges).toHaveLength(2);
		for (const [index, solid] of bridges.entries()) {
			expect(solid.pos.x - pos.x).toBeCloseTo(-port.meridian! * 2.5, 5);
			expect(solid.pos.z - pos.z + 16.4).toBeCloseTo(index ? 15.59 : -15.59, 5);
		}
	}
	expect(avoidanceSolids(system, 30, [{ x: 9e9, y: 0, z: 0 }])).toEqual([]);
});
