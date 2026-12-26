import { describe, expect, test } from "bun:test";
import {
	cancelHeldLaunch,
	heldLaunchStep,
	type PlayerLaneRequest,
	pressLaunch,
} from "../src/launch-hold";

const STATION = "station-a";
const refused = () => "carrier-in-lane" as const;
const admitted = () => null;

describe("pressLaunch", () => {
	test("a press the lane admits clears from its own time and leaves no request", () => {
		const requests = new Map<string, PlayerLaneRequest>();
		const press = pressLaunch(requests, STATION, 5, admitted);
		expect(press).toEqual({ kind: "clear", readyAt: 5 });
		expect(requests.has(STATION)).toBe(false);
	});

	test("a refused press is held with its reason and keeps its request", () => {
		const requests = new Map<string, PlayerLaneRequest>();
		const press = pressLaunch(requests, STATION, 5, refused);
		expect(press).toEqual({
			kind: "held",
			hold: { stationId: STATION, refusal: "carrier-in-lane" },
		});
		expect(requests.get(STATION)).toEqual({
			readyAt: 5,
			movement: "launch",
			priority: true,
		});
	});

	test("a retry asks Traffic from the first press's time (#314)", () => {
		const requests = new Map<string, PlayerLaneRequest>();
		pressLaunch(requests, STATION, 5, refused);
		const asked: number[] = [];
		const press = pressLaunch(requests, STATION, 9, (readyAt) => {
			asked.push(readyAt);
			return null;
		});
		expect(asked).toEqual([5]);
		expect(press).toEqual({ kind: "clear", readyAt: 5 });
	});

	test("an arrival turn at the station is not a launch's place", () => {
		const requests = new Map<string, PlayerLaneRequest>([
			[STATION, { readyAt: 1, movement: "arrival" }],
		]);
		pressLaunch(requests, STATION, 5, refused);
		expect(requests.get(STATION)).toEqual({
			readyAt: 5,
			movement: "launch",
			priority: true,
		});
	});
});

describe("cancelHeldLaunch", () => {
	const hold = { stationId: STATION, refusal: "carrier-in-lane" as const };

	test("drops the hold's launch request", () => {
		const requests = new Map<string, PlayerLaneRequest>([
			[STATION, { readyAt: 5, movement: "launch" }],
		]);
		cancelHeldLaunch(requests, hold);
		expect(requests.has(STATION)).toBe(false);
	});

	test("leaves an arrival turn at the station", () => {
		const requests = new Map<string, PlayerLaneRequest>([
			[STATION, { readyAt: 5, movement: "arrival" }],
		]);
		cancelHeldLaunch(requests, hold);
		expect(requests.get(STATION)).toEqual({ readyAt: 5, movement: "arrival" });
	});

	test("does nothing when the request is already gone", () => {
		const requests = new Map<string, PlayerLaneRequest>();
		expect(() => cancelHeldLaunch(requests, hold)).not.toThrow();
		expect(requests.size).toBe(0);
	});
});

describe("heldLaunchStep", () => {
	const hold = { stationId: STATION, refusal: "carrier-in-lane" as const };

	test("retries while docked at the station that refused it", () => {
		expect(heldLaunchStep(hold, { phase: "docked", stationId: STATION })).toBe(
			"retry",
		);
	});

	test("cancels docked at another station", () => {
		expect(
			heldLaunchStep(hold, { phase: "docked", stationId: "station-b" }),
		).toBe("cancel");
	});

	test("cancels on the rails at the same station", () => {
		expect(
			heldLaunchStep(hold, { phase: "arriving", stationId: STATION }),
		).toBe("cancel");
		expect(
			heldLaunchStep(hold, { phase: "launching", stationId: STATION }),
		).toBe("cancel");
	});

	test("cancels in flight", () => {
		expect(heldLaunchStep(hold, { phase: "flying", stationId: null })).toBe(
			"cancel",
		);
	});
});
