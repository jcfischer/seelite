import { afterAll, describe, expect, test } from "bun:test";
import { impactDamage } from "../src/collision";
import { installAuthoredHull } from "../src/ship-mesh";
import { LAUNCH_EXIT_KMS } from "../src/arrival";
import { HULL_REACH_KM } from "../src/ship-mesh";
import {
	formsInPlay,
	STATION_GEOMETRY,
	type StationFormId,
} from "../src/station";
import { admittedHulls, stationInterior } from "../src/station-interior";
import { depthKm, hullFit } from "./helpers/hull-fit";
import { add, length, scale, sub, type Vec3, v3 } from "../src/vec3";
import {
	berthOf,
	coast,
	laneClearanceKm,
	proxyBoxes,
	ringClearanceKm,
	stagedShip,
	type StagedPort,
	STEP_S,
	stagedPort,
} from "./helpers/staged-yard";

const FORMS = formsInPlay("trade");
const CLOSING_KMS = 0.12;
const RUN_IN_KM = 0.3;
const APPROACHES: readonly Vec3[] = [
	v3(1, 0, 0),
	v3(-1, 0, 0),
	v3(0, 1, 0),
	v3(0, -1, 0),
	v3(0, 0, 1),
	v3(0, 0, -1),
];

afterAll(() => {
	for (const hull of ["dreadnought", "carrier", "interceptor"] as const)
		installAuthoredHull(hull, undefined);
});

const flyAt = (port: StagedPort, target: Vec3, from: Vec3, solid = true) =>
	coast(
		port,
		add(target, scale(from, RUN_IN_KM)),
		scale(from, -CLOSING_KMS),
		RUN_IN_KM / CLOSING_KMS,
		{ solid },
	);

describe("a pilot who flies into the trade carrier staged at a trade station", () => {
	test.each([...FORMS])(
		"form %s: hits its hull from every side, with the station's own damage",
		async (form) => {
			const port = await stagedPort("trade", form);
			const berth = berthOf("trade", form);
			for (const from of APPROACHES) {
				expect(flyAt(port, berth, from, false).impacts).toEqual([]);
				const { impacts, end } = flyAt(port, berth, from);
				expect({ from, met: impacts.map((i) => i.bodyId) }).toEqual({
					from,
					met: [port.id],
				});
				const [{ closingKms, damage }] = impacts;
				expect(closingKms).toBeCloseTo(CLOSING_KMS, 2);
				expect(damage).toBe(impactDamage(closingKms));
				expect(length(sub(end, berth))).toBeGreaterThan(0.03);
			}
		},
	);

	test.each([...FORMS])(
		"form %s: does not pass through it between two ticks",
		async (form) => {
			const port = await stagedPort("trade", form);
			const berth = berthOf("trade", form);
			const out = v3(1, 0, 0);
			const tickKm = 0.3;
			const speed = tickKm / STEP_S;
			for (const phase of [0, 0.25, 0.5, 0.75]) {
				const { impacts, end } = coast(
					port,
					add(berth, scale(out, (4 + phase) * tickKm)),
					scale(out, -speed),
					5 * STEP_S,
				);
				expect({ phase, met: impacts.length }).toEqual({ phase, met: 1 });
				expect(impacts[0].damage).toBe(impactDamage(impacts[0].closingKms));
				expect(impacts[0].closingKms).toBeCloseTo(speed, 1);
				expect(sub(end, berth).x).toBeGreaterThan(0);
			}
		},
	);
});

const berthed = async (form: StationFormId) => {
	const port = await stagedPort("trade", form);
	const berth = berthOf("trade", form);
	const solids = () => {
		port.draw();
		return port.game.stationActivity.drawnSolids();
	};
	const stand = (at: Vec3 = v3(0.25, 0, 0)) => port.place(add(berth, at), v3());
	return { port, berth, solids, stand };
};

describe("the trade carrier's solid shape", () => {
	test.each([...FORMS])(
		"form %s: follows the hull that is drawn, where it is drawn",
		async (form) => {
			const { port, solids, stand } = await berthed(form);
			stand();
			const [{ primitives, id }, ...rest] = solids();
			expect(rest).toEqual([]);
			expect(id).toBe(port.id);
			const drawn = port.root.getObjectByName("carrier")!;
			expect(drawn.getObjectByName("parked-lance")).toBeDefined();
			const fit = hullFit(drawn, primitives);
			expect(fit.samples).toBeGreaterThan(10_000);
			expect(fit.drawnOutsideKm).toBeLessThan(0.0048);
			expect(fit.emptyKm).toBeLessThan(0.01);
		},
	);

	test.each([...FORMS])(
		"form %s: is there only while the ship is drawn",
		async (form) => {
			const { port, solids, stand } = await berthed(form);
			expect(port.game.stationActivity.drawnSolids()).toEqual([]);
			stand();
			expect(solids()).toHaveLength(1);

			port.contacts.set("passer-by", {
				pos: port.world.ship.pos,
				shipType: "freighter",
				radiusKm: HULL_REACH_KM.freighter,
			});
			expect(solids()).toEqual([]);
			expect(port.root.getObjectByName("carrier")!.visible).toBe(false);
			port.contacts.clear();
			expect(solids()).toHaveLength(1);

			port.game.trafficEngagements.set("raid", {});
			expect(solids()).toEqual([]);
			port.game.trafficEngagements.clear();
			expect(solids()).toHaveLength(1);

			port.game.stationActivity.detach();
			expect(port.game.stationActivity.drawnSolids()).toEqual([]);
		},
	);

	test("goes with the carrier when it leaves for the surface run", () => {
		const parent = v3(0, 0, -1);
		const present = [0, 200, 299, 301, 400, 599, 601].map(
			(time) =>
				stagedShip("trade", "a", { seed: 0, time, parent }) !== undefined,
		);
		expect(present).toEqual([true, true, true, false, false, false, true]);
	});

	test("has the parked Lance in it only while the Lance is drawn", async () => {
		const { berth, port, solids, stand } = await berthed("a");
		const deck = add(berth, v3(-0.056, 0.1, 0.017));
		const solidThere = () => depthKm([deck], solids()[0].primitives) > 0;
		stand();
		expect(solidThere()).toBe(true);
		stand(v3(4, 0, 0));
		expect(solidThere()).toBe(false);
		expect(port.root.getObjectByName("carrier")!.visible).toBe(true);
	});

	test("waits for the finished model, and a procedural stand-in has none", async () => {
		installAuthoredHull("carrier", undefined);
		const port = await stagedPort("trade", "a", false);
		port.place(add(berthOf("trade", "a"), v3(0.25, 0, 0)), v3());
		port.draw();
		expect(port.root.getObjectByName("carrier")!.visible).toBe(true);
		expect(port.game.stationActivity.drawnSolids()).toEqual([]);
	});
});

describe("a pilot already inside the trade carrier", () => {
	const SECONDS = RUN_IN_KM / CLOSING_KMS;
	test.each([...FORMS])(
		"form %s: flies out unharmed when placed there, and hits it on the way back",
		async (form) => {
			const { port, berth } = await berthed(form);
			for (const out of APPROACHES) {
				const leaving = coast(port, berth, scale(out, CLOSING_KMS), SECONDS);
				expect(leaving.ghosts).toBeGreaterThan(0);
				expect(leaving.impacts).toEqual([]);
				expect(length(sub(leaving.end, berth))).toBeCloseTo(RUN_IN_KM, 1);
				expect(flyAt(port, berth, out).impacts).toHaveLength(1);
			}
		},
	);

	test.each([...FORMS])(
		"form %s: flies out unharmed when it appears around them",
		async (form) => {
			const { port, berth } = await berthed(form);
			const away = v3(0, 0, 0.4);
			for (const out of APPROACHES) {
				const hidden = coast(port, add(berth, away), scale(away, -1), 1, {
					solid: false,
				});
				expect(hidden.impacts).toEqual([]);
				const leaving = coast(port, berth, scale(out, CLOSING_KMS), SECONDS, {
					placed: false,
				});
				expect(leaving.ghosts).toBeGreaterThan(0);
				expect(leaving.impacts).toEqual([]);
			}
		},
	);

	test.each([...FORMS])(
		"form %s: cannot get through by pressing and turning against the hull",
		async (form) => {
			const { port, berth, solids, stand } = await berthed(form);
			stand();
			const [{ primitives }] = solids();
			for (const from of APPROACHES)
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

describe("the trade carrier keeps out of the way of ships that dock and launch", () => {
	const HULLS = admittedHulls("trade");
	const WIDEST_KM = Math.max(...HULLS.map((hull) => HULL_REACH_KM[hull]));
	const boxesAt = async (form: StationFormId) => {
		const { solids, stand } = await berthed(form);
		stand();
		return proxyBoxes(solids()[0].primitives);
	};

	test.each([...FORMS])(
		"form %s: clear of the corridor, and of every line from a Traffic hold",
		async (form) => {
			const boxes = await boxesAt(form);
			for (const km of Object.values(laneClearanceKm("trade", boxes)))
				expect(km).toBeGreaterThan(WIDEST_KM);
		},
	);

	test.each([...FORMS])(
		"form %s: clear of every berth, where a held launch waits, and of the way out",
		async (form) => {
			const boxes = await boxesAt(form);
			const { aperturePlaneKm } = STATION_GEOMETRY.trade;
			const bay = stationInterior("trade", aperturePlaneKm, 1);
			const cornerKm = Math.hypot(bay.halfAcrossKm, bay.halfUpKm);
			const span = { from: bay.endAxialKm, to: bay.mouthAxialKm };
			expect(ringClearanceKm(boxes, () => cornerKm, span)).toBeGreaterThan(
				WIDEST_KM,
			);
			const wayOut = { from: aperturePlaneKm, to: 5 };
			expect(ringClearanceKm(boxes, () => 0, wayOut)).toBeGreaterThan(
				WIDEST_KM,
			);
		},
	);

	test.each([...FORMS])(
		"form %s: a launched ship flies out past it",
		async (form) => {
			const { port } = await berthed(form);
			const mouth = v3(0, 0, STATION_GEOMETRY.trade.aperturePlaneKm);
			for (const hull of HULLS) {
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
