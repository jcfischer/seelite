import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	InstancedMesh,
	Matrix4,
	Mesh,
	type Object3D,
	Sphere,
	Vector3,
} from "three";
import { installShippedSevenShip } from "../scripts/lib/shipped-seven-ships";
import {
	installShippedShipyards,
	uninstallShipyards,
} from "../scripts/lib/shipped-shipyards";
import {
	shipyardTriangles,
	TriangleGrid,
} from "../scripts/lib/shipyard-proxies";
import { refitEnvelope } from "./helpers/refit-envelope";
import { HABITAT_ROTOR_NAME } from "../src/ship-detail";
import { HULL_REACH_KM, installAuthoredHull } from "../src/ship-mesh";
import { SHIPYARD_FORMS } from "../src/shipyard-flight";
import { STATION_GEOMETRY } from "../src/station";
import {
	projectActivity,
	StationActivity,
	TENDER_PERIOD_S,
} from "../src/station-activity";
import { buildStationForm, stationSilhouetteKm } from "../src/station-mesh";
import {
	proxyDistanceKm,
	proxyListDistanceKm,
	stationProxy,
} from "../src/station-proxy";
import { TRAFFIC_HULL_POOLS } from "../src/station-traffic";

type Form = (typeof SHIPYARD_FORMS)[number];
const WORKING_ROOM_M = { a: 23, b: 10, c: 35 } as const;
const TENDER_RANGE_M = 150;
const SAMPLE_M = 6;
const CORE_KM = STATION_GEOMETRY.shipyard.coreRadiusKm;
const PLANE_KM = STATION_GEOMETRY.shipyard.aperturePlaneKm;
const TRAFFIC_REACH_KM = Math.max(
	...TRAFFIC_HULL_POOLS.shipyard.map((hull) => HULL_REACH_KM[hull]),
);

const input = (form: Form, time: number, authoredYard?: Form) => ({
	type: "shipyard" as const,
	seed: 0,
	time,
	distanceKm: 0.5,
	silhouetteKm: stationSilhouetteKm("shipyard", form),
	traffic: [],
	authoredYard,
});

function sampleTriangle(
	[a, b, c]: Vector3[],
	into: Map<string, Vector3>,
	p = new Vector3(),
) {
	const n = Math.max(
		1,
		Math.ceil(
			Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / SAMPLE_M,
		),
	);
	for (let u = 0; u <= n; u++)
		for (let v = 0; v <= n - u; v++) {
			p.set(0, 0, 0)
				.addScaledVector(a, u / n)
				.addScaledVector(b, v / n)
				.addScaledVector(c, (n - u - v) / n);
			const key = `${Math.round(p.x / 3)},${Math.round(p.y / 3)},${Math.round(p.z / 3)}`;
			if (!into.has(key)) into.set(key, p.clone());
		}
}

function surfaceM(root: Object3D, into = new Map<string, Vector3>()) {
	const m = new Matrix4();
	const corners = [new Vector3(), new Vector3(), new Vector3()];
	root.traverseVisible((part) => {
		if (!(part instanceof Mesh)) return;
		const { position } = part.geometry.attributes;
		const { index } = part.geometry;
		const count = index ? index.count : position.count;
		for (
			let copy = 0;
			copy < (part instanceof InstancedMesh ? part.count : 1);
			copy++
		) {
			m.identity();
			if (part instanceof InstancedMesh) part.getMatrixAt(copy, m);
			m.premultiply(part.matrixWorld);
			for (let i = 0; i < count; i += 3) {
				corners.forEach((corner, k) =>
					corner
						.fromBufferAttribute(position, index ? index.getX(i + k) : i + k)
						.applyMatrix4(m)
						.multiplyScalar(1000),
				);
				sampleTriangle(corners, into);
			}
		}
	});
	return into;
}

function craftSurface(form: Form) {
	const built = buildStationForm("shipyard", form, 0x888888, 0, 0);
	built.root.scale.setScalar(CORE_KM);
	const work = new StationActivity();
	const points = new Map<string, Vector3>();
	for (const [i, time] of [0, 2.5, 5, 7.8, 9.6].entries()) {
		work.update(built.root, input(form, time, form));
		built.root.updateMatrixWorld(true);
		const ship = built.root.getObjectByName("yard")!;
		if (i === 0) {
			surfaceM(ship, points);
			const frame = ship.getObjectByName("dreadnought-hull-frame");
			if (frame) {
				const size = refitEnvelope.getSize(new Vector3());
				const n = size.divideScalar(3).ceil();
				for (let x = 0; x <= n.x; x++)
					for (let y = 0; y <= n.y; y++)
						for (let z = 0; z <= n.z; z++) {
							const p = refitEnvelope.min
								.clone()
								.add(new Vector3(x, y, z).multiplyScalar(3));
							points.set(
								"rig" + [x, y, z].join(),
								p.applyMatrix4(frame.matrixWorld).multiplyScalar(1000),
							);
						}
			}
		} else
			ship.traverseVisible((part) => {
				if (part.name === HABITAT_ROTOR_NAME) surfaceM(part, points);
			});
	}
	work.detach();
	built.dispose();
	return [...points.values()];
}

describe.each(["authored", "stand-in"] as const)(
	"the megaship in the shipyard, %s hull",
	(hull) => {
		const staged = new Map<Form, ReturnType<typeof stage>>();
		async function stage(form: Form) {
			const { yard, drum } = await shipyardTriangles(form);
			return {
				grid: new TriangleGrid(yard, WORKING_ROOM_M[form]),
				drum: drum.flat(),
				surface: craftSurface(form),
			};
		}
		function stagedYard(form: Form) {
			if (!staged.has(form)) staged.set(form, stage(form));
			return staged.get(form)!;
		}
		beforeAll(async () => {
			await installShippedShipyards();
			if (hull === "authored") await installShippedSevenShip("dreadnought");
		});
		afterAll(() => {
			staged.clear();
			installAuthoredHull("dreadnought", undefined);
			uninstallShipyards();
		});
		test.each([...SHIPYARD_FORMS])(
			"form %s: hull and moving tools keep working room from the drawn yard, its solid and the drum",
			async (form) => {
				const { grid, drum, surface: points } = await stagedYard(form);
				const room = WORKING_ROOM_M[form];
				const built = buildStationForm("shipyard", form, 0x888888, 0, 0);
				built.root.scale.setScalar(CORE_KM);
				built.root.updateMatrixWorld(true);
				const rack = built.root.getObjectByName("yard-refit-supplies")!;
				expect(rack).toBeDefined();
				const mount = rack.getWorldPosition(new Vector3()).multiplyScalar(1000);
				expect(grid.within(mount, 0.6)).toBe(true);
				for (const point of surfaceM(rack).values())
					if (!grid.within(point, 5))
						throw Error("unsupported rack " + point.toArray());
				built.dispose();
				const { center, radius } = new Sphere().setFromPoints(points);
				const [x, y, z] = center.clone().divideScalar(1000).toArray();
				const solid = stationProxy("shipyard", form, 0, 0)!.static.filter(
					(p) => proxyDistanceKm(p, x, y, z) * 1000 <= radius + 2 * room,
				);
				expect(solid.length).toBeGreaterThan(0);
				let drumRadiusM = 0;
				let drumRearM = Number.POSITIVE_INFINITY;
				for (const v of drum) {
					drumRadiusM = Math.max(drumRadiusM, Math.hypot(v.x, v.y));
					drumRearM = Math.min(drumRearM, v.z);
				}
				expect(points.length).toBeGreaterThan(5_000);
				for (const p of points) {
					const at = () => `${form} ${p.toArray().map(Math.round)}`;
					if (grid.within(p, room)) throw Error(`drawn yard ${at()}`);
					if (
						proxyListDistanceKm(solid, p.x / 1000, p.y / 1000, p.z / 1000) *
							1000 <
						room - 1
					)
						throw Error(`yard solid ${at()}`);
					if (
						p.z > drumRearM - room &&
						Math.hypot(p.x, p.y) < drumRadiusM + room
					)
						throw Error(`drum ${at()}`);
				}
			},
			60_000,
		);
		test.each([...SHIPYARD_FORMS])(
			"form %s: the tender works close by the hull and touches neither it nor the drawn yard",
			async (form) => {
				const { grid, surface } = await stagedYard(form);
				for (let time = 0; time < TENDER_PERIOD_S; time += 4) {
					const tender = projectActivity(input(form, time, form)).find(
						(m) => m.berthed && m.kind === "tug",
					)!;
					const at = tender.pos.clone().multiplyScalar(1000);
					const reachM = tender.reachKm * 1000;
					let hullM = Number.POSITIVE_INFINITY;
					for (const p of surface) hullM = Math.min(hullM, p.distanceTo(at));
					expect(hullM).toBeGreaterThan(reachM);
					expect(hullM).toBeLessThan(TENDER_RANGE_M);
					expect(grid.within(at, reachM)).toBe(false);
				}
			},
			60_000,
		);
	},
);

describe("the craft that work a shipyard", () => {
	const craft = (form: Form) => {
		const out = [];
		for (let time = 0; time < 480; time += 0.5)
			out.push(...projectActivity(input(form, time, form)));
		return out;
	};

	test.each([...SHIPYARD_FORMS])(
		"form %s: the megaship and its tender are drawn all the time, the ship inside the yard's own reach",
		(form) => {
			const reachKm = stationSilhouetteKm("shipyard", form);
			for (let time = 0; time < 480; time += 0.5) {
				const fleet = projectActivity(input(form, time, form));
				expect(fleet.map((m) => m.kind)).toEqual([
					"yard",
					"tug",
					"tug",
					"orbital",
					"utility",
				]);
				const [ship] = fleet;
				expect(ship.pos.length() + ship.reachKm).toBeLessThan(reachKm);
			}
		},
	);

	test.each([...SHIPYARD_FORMS])(
		"form %s: tugs and launches cross no structure",
		(form) => {
			const solid = stationProxy("shipyard", form, 0, 0)!;
			for (const m of craft(form)) {
				if (m.kind === "yard") continue;
				const { x, y, z } = m.pos;
				if (proxyListDistanceKm(solid.static, x, y, z) < m.reachKm)
					throw Error(`${m.kind} ${form} ${m.pos.toArray()}`);
			}
		},
		60_000,
	);

	test.each([...SHIPYARD_FORMS])(
		"form %s: every craft stands clear of the holds and the lines Traffic and the player fly",
		(form) => {
			const lines: Vector3[] = [];
			for (let turn = 0; turn < 24; turn++) {
				const angle = (turn / 24) * 2 * Math.PI;
				const out = new Vector3(Math.cos(angle), Math.sin(angle), 0);
				for (const holdKm of [1.5, 3])
					for (let u = 0; u <= 1; u += 0.02)
						lines.push(
							out
								.clone()
								.multiplyScalar(holdKm * u)
								.setZ(PLANE_KM + (5 - PLANE_KM) * u),
						);
				for (let z = 0; z < 5; z += 0.1)
					lines.push(out.clone().multiplyScalar(0.15).setZ(z));
			}
			const spots = new Map<string, ReturnType<typeof craft>[number]>();
			for (const m of craft(form))
				spots.set(m.kind + m.pos.toArray().map((v) => Math.round(v * 50)), m);
			for (const m of spots.values())
				for (const p of lines)
					if (p.distanceTo(m.pos) < m.reachKm + TRAFFIC_REACH_KM + 0.035)
						throw Error(`${form} ${m.kind} ${m.pos.toArray()}`);
		},
		60_000,
	);

	test("a stand-in yard shows its tugs and launches and no megaship", async () => {
		for (const form of SHIPYARD_FORMS) {
			const standIn = buildStationForm("shipyard", form, 0x888888, 0, 0);
			expect(standIn.authoredYard).toBeUndefined();
			expect(
				projectActivity(input(form, 0, standIn.authoredYard)).map(
					(m) => m.kind,
				),
			).toEqual(["tug", "tug", "orbital", "utility"]);
			standIn.dispose();
		}
		await installShippedShipyards();
		for (const form of SHIPYARD_FORMS) {
			const authored = buildStationForm("shipyard", form, 0x888888, 0, 0);
			expect(authored.authoredYard).toBe(form);
			authored.dispose();
		}
		uninstallShipyards();
	});
});
