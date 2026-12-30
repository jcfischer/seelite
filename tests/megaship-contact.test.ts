import { afterAll, describe, expect, test } from "bun:test";
import { LAUNCH_EXIT_KMS } from "../src/arrival";
import { impactDamage, type Primitive } from "../src/collision";
import { apertureFrame, corridorHalfWidthKm } from "../src/docking";
import { HULL_REACH_KM } from "../src/ship-mesh";
import { installAuthoredHull } from "../src/ship-mesh";
import type { BerthedSolid } from "../src/sim";
import { SHIPYARD_FORMS } from "../src/shipyard-flight";
import { formsInPlay, STATION_GEOMETRY } from "../src/station";
import { projectActivity } from "../src/station-activity";
import { admittedHulls } from "../src/station-interior";
import { stationSilhouetteKm } from "../src/station-mesh";
import {
	type ProxyBox,
	proxyListDistanceKm,
	stationProxyOf,
} from "../src/station-proxy";
import { add, length, scale, sub, type Vec3, v3 } from "../src/vec3";
import {
	FIXTURE_AXIS,
	FIXTURE_REFERENCE,
	flyTheComputer,
} from "./helpers/fly-the-computer";
import { depthKm, hullFit } from "./helpers/hull-fit";
import { coast, type StagedPort, stagedPort } from "./helpers/staged-yard";

type Box = Extract<Primitive, { kind: "box" }>;

type Form = (typeof SHIPYARD_FORMS)[number];

const CLOSING_KMS = 0.12;
const APPROACHES: readonly Vec3[] = [
	v3(1, 0, 0),
	v3(-1, 0, 0),
	v3(0, 1, 0),
	v3(0, -1, 0),
	v3(0, 0, 1),
	v3(0, 0, -1),
];

afterAll(() => {
	installAuthoredHull("dreadnought", undefined);
	installAuthoredHull("carrier", undefined);
});

const berthOf = (form: Form) => {
	const { pos } = projectActivity({
		type: "shipyard",
		seed: 0,
		time: 0,
		distanceKm: 1,
		silhouetteKm: stationSilhouetteKm("shipyard", form),
		traffic: [],
		authoredYard: form,
	}).find((m) => m.kind === "yard")!;
	return v3(pos.x, pos.y, pos.z);
};

const RUN_IN_KM = 0.3;
const flyAt = (port: StagedPort, target: Vec3, from: Vec3, solid: boolean) =>
	coast(
		port,
		add(target, scale(from, RUN_IN_KM)),
		scale(from, -CLOSING_KMS),
		RUN_IN_KM / CLOSING_KMS,
		{ solid },
	);

const openApproaches = (port: StagedPort, berth: Vec3) =>
	APPROACHES.filter(
		(from) => flyAt(port, berth, from, false).impacts.length === 0,
	);

describe("a pilot who flies into the megaship staged in a shipyard", () => {
	test.each([...SHIPYARD_FORMS])(
		"form %s: hits its hull, as they hit the station's own structure",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			const berth = berthOf(form);
			const open = openApproaches(port, berth);
			expect(open.length).toBeGreaterThan(1);
			for (const from of open) {
				const { impacts, end } = flyAt(port, berth, from, true);
				expect({ from, met: impacts.map((i) => i.bodyId) }).toEqual({
					from,
					met: [port.id],
				});
				const [{ closingKms, damage }] = impacts;
				expect(closingKms).toBeCloseTo(CLOSING_KMS, 2);
				expect(damage).toBe(impactDamage(closingKms));
				const { x, y, z } = sub(end, berth);
				expect(Math.hypot(x, y, z)).toBeGreaterThan(0.03);
			}
		},
	);
});

const boxAt = (port: StagedPort): BerthedSolid => {
	port.draw();
	const [solid, ...rest] = port.game.stationActivity.drawnSolids();
	expect(rest).toEqual([]);
	return solid;
};
const atRest = v3();
const beside = (berth: Vec3) => add(berth, v3(0, 0, 0.25));

describe("the megaship's solid shape", () => {
	test.each([...SHIPYARD_FORMS])(
		"form %s: follows the hull that is drawn, where it is drawn",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			port.place(beside(berthOf(form)), atRest);
			const { primitives, id } = boxAt(port);
			expect(id).toBe(port.id);
			const fit = hullFit(port.root.getObjectByName("yard")!, primitives);
			expect(fit.samples).toBeGreaterThan(10_000);
			expect(fit.drawnOutsideKm).toBeLessThan(0.006);
			expect(fit.emptyKm).toBeLessThan(0.01);
		},
	);

	test.each([...SHIPYARD_FORMS])(
		"form %s: is there only while the ship is drawn",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			const berth = berthOf(form);
			const solids = () => port.game.stationActivity.drawnSolids().length;
			expect(solids()).toBe(0);
			port.place(beside(berth), atRest);
			port.draw();
			expect(solids()).toBe(1);

			const { pos } = port.world.system.byId.get(port.id)!;
			port.contacts.set("carrier", {
				pos: add(pos, port.turn(beside(berth))),
				shipType: "freighter",
				radiusKm: HULL_REACH_KM.freighter,
			});
			port.draw();
			expect(port.root.getObjectByName("yard")!.visible).toBe(false);
			expect(solids()).toBe(0);
			port.contacts.clear();
			port.draw();
			expect(solids()).toBe(1);

			port.game.stationActivity.detach();
			expect(solids()).toBe(0);
		},
	);

	test("waits for the finished model, and a procedural stand-in has none", async () => {
		installAuthoredHull("dreadnought", undefined);
		const port = await stagedPort("shipyard", "a", false);
		port.place(beside(berthOf("a")), atRest);
		port.draw();
		expect(port.root.getObjectByName("yard")!.visible).toBe(true);
		expect(port.game.stationActivity.drawnSolids()).toEqual([]);
	});

	test("belongs to no other staged craft", async () => {
		for (const type of ["trade", "refinery", "outpost"] as const) {
			const port = await stagedPort(type, formsInPlay(type)[0]);
			port.draw();
			expect(port.game.stationActivity.drawnSolids()).toEqual([]);
		}
	});
});

describe("a pilot already inside the megaship", () => {
	test.each([...SHIPYARD_FORMS])(
		"form %s: flies out unharmed, and hits it on the way back",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			const berth = berthOf(form);
			const [out] = APPROACHES.filter(
				(from) =>
					coast(
						port,
						berth,
						scale(from, CLOSING_KMS),
						RUN_IN_KM / CLOSING_KMS,
						{ solid: false },
					).impacts.length === 0 &&
					flyAt(port, berth, from, false).impacts.length === 0,
			);
			const leaving = coast(
				port,
				berth,
				scale(out, CLOSING_KMS),
				RUN_IN_KM / CLOSING_KMS,
			);
			expect(leaving.ghosts).toBeGreaterThan(0);
			expect(leaving.impacts).toEqual([]);
			expect(length(sub(leaving.end, berth))).toBeCloseTo(RUN_IN_KM, 1);
			expect(flyAt(port, berth, out, true).impacts).toHaveLength(1);
		},
	);

	test.each([...SHIPYARD_FORMS])(
		"form %s: cannot get through by pressing and turning against the hull",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			const berth = berthOf(form);
			const { primitives } = boxAt(port);
			const open = openApproaches(port, berth);
			for (const from of open)
				for (const phase of [0, 1, 2]) {
					const { impacts, track } = coast(
						port,
						add(berth, scale(from, RUN_IN_KM)),
						scale(from, -CLOSING_KMS),
						12,
						{
							press: (t) => ({
								pitch: (phase * Math.sin(t + phase)) / 2,
								yaw: 0,
								roll: 1,
							}),
						},
					);
					expect(impacts.length).toBeGreaterThan(0);
					expect(depthKm(track, primitives)).toBeLessThan(0.03);
				}
		},
	);
});

describe("the megaship keeps out of the way of ships that dock and launch", () => {
	const HULLS = admittedHulls("shipyard");
	const proxyBox = ({ centre, half, axes }: Box): ProxyBox => ({
		kind: "box",
		cx: centre.x,
		cy: centre.y,
		cz: centre.z,
		hx: half[0],
		hy: half[1],
		hz: half[2],
		axes,
	});
	const stagedBoxes = async (form: Form) => {
		const port = await stagedPort("shipyard", form);
		const { primitives } = boxAt(port);
		return primitives.filter((p): p is Box => p.kind === "box").map(proxyBox);
	};

	test.each([...SHIPYARD_FORMS])(
		"form %s: clear of the corridor, and of every line from a Traffic hold",
		async (form) => {
			const boxes = await stagedBoxes(form);
			const { aperturePlaneKm: plane } = STATION_GEOMETRY.shipyard;
			const frame = apertureFrame("shipyard", v3(0, 0, 1), 0, v3(1, 0, 0));
			const clearance = (radiusAt: (z: number) => number, to: number) => {
				let least = Number.POSITIVE_INFINITY;
				for (let z = plane; z <= to; z += 0.02)
					for (let turn = 0; turn < 32; turn++) {
						const angle = (turn * Math.PI) / 16;
						const r = radiusAt(z);
						least = Math.min(
							least,
							proxyListDistanceKm(
								boxes,
								r * Math.cos(angle),
								r * Math.sin(angle),
								z,
							),
						);
					}
				return least;
			};
			expect(
				clearance((z) => corridorHalfWidthKm(frame, z), 2),
			).toBeGreaterThan(HULL_REACH_KM.freighter);
			for (const holdKm of [1.5, 3])
				expect(
					clearance((z) => (holdKm * (z - plane)) / (5 - plane), 5),
				).toBeGreaterThan(HULL_REACH_KM.freighter);
		},
	);

	test.each([...SHIPYARD_FORMS])(
		"form %s: the docking computer still docks every hull the yard takes",
		async (form) => {
			const boxes = await stagedBoxes(form);
			const stationPlan = {
				type: "shipyard",
				formId: form,
				berthSeed: 1,
				assemblySeed: 0,
			} as const;
			const bare = stationProxyOf(stationPlan);
			const proxy = { ...bare, static: [...bare.static, ...boxes] };
			const docked = new Set<string>();
			for (const hull of HULLS)
				for (const from of [v3(0, 12, 20), v3(9, -4, 6), v3(-3, -8, 4)]) {
					const flown = {
						type: "shipyard",
						hull,
						axis: FIXTURE_AXIS,
						reference: FIXTURE_REFERENCE,
						spinRpm: 0,
						stationPlan,
						from,
					} as const;
					const without = flyTheComputer({ ...flown, proxy: bare });
					const withShip = flyTheComputer({ ...flown, proxy });
					expect(withShip).toEqual(without);
					if (withShip.docked) docked.add(hull);
				}
			expect([...docked]).toEqual([...HULLS]);
		},
	);

	test.each([...SHIPYARD_FORMS])(
		"form %s: a launched ship flies out past it",
		async (form) => {
			const port = await stagedPort("shipyard", form);
			const mouth = v3(0, 0, STATION_GEOMETRY.shipyard.aperturePlaneKm);
			for (const hull of ["courier", "freighter"] as const) {
				const { impacts } = coast(
					port,
					mouth,
					v3(0, 0, LAUNCH_EXIT_KMS),
					2 / LAUNCH_EXIT_KMS,
					{ hull },
				);
				expect(impacts).toEqual([]);
			}
		},
	);
});
