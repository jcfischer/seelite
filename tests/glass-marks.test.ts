import { describe, expect, test } from "bun:test";
import {
	type BodyMarksInput,
	type GlassBody,
	type GlassView,
	type SelectedTarget,
	bodyMarks,
	cargoMarks,
	placeOnGlass,
} from "../src/glass-marks";
import { MarkerLabelDeclutter } from "../src/hud";
import type { BodyKind } from "../src/sim";
import { v3 } from "../src/vec3";

const VIEW: GlassView = {
	camPos: v3(0, 0, 0),
	camRot: { x: 0, y: 0, z: 0, w: 1 },
	fovYRad: Math.PI / 2,
	aspect: 1.6,
	w: 1600,
	h: 1000,
};
const pixel = (x: number, y: number, km = 100) =>
	v3(((x - 800) / 500) * km, ((500 - y) / 500) * km, -km);
const body = (
	id: string,
	x: number,
	y: number,
	kind: BodyKind = "ship",
): GlassBody => ({ id, name: id, kind, pos: pixel(x, y) });
const select = (
	target: GlassBody,
	over: Partial<SelectedTarget> = {},
): SelectedTarget => ({
	body: target,
	tone: null,
	km: 100,
	onTarget: false,
	condition: null,
	divertCue: null,
	...over,
});
const TEN_PX_A_CHARACTER = (text: string) => text.length * 10;
const plan = (
	over: Partial<BodyMarksInput>,
	labels = new MarkerLabelDeclutter(),
) =>
	bodyMarks(
		VIEW,
		{
			bodies: [],
			selected: null,
			ship: { rotation: VIEW.camRot, nose: v3(0, 0, -1) },
			core: null,
			reserved: [],
			gameTime: 0,
			...over,
		},
		labels,
		TEN_PX_A_CHARACTER,
	);
const contextLabels = (result: ReturnType<typeof plan>) =>
	result.marks.map((mark) => mark.kind === "context" && mark.label !== null);

test("a direction lands in overlay pixels, off the canvas or behind the camera", () => {
	expect(placeOnGlass(VIEW, v3(0, 0, -1))).toEqual({
		x: 800,
		y: 500,
		on: true,
	});
	expect(placeOnGlass(VIEW, v3(0, 2, -1))?.on).toBe(false);
	expect(placeOnGlass(VIEW, v3(0, 0, 1))).toBeNull();
});

describe("cargo marks", () => {
	const canister = (id: string, x: number, km: number, commodity = "Food") => ({
		id,
		commodity,
		pos: pixel(x, 500, km),
	});

	test("canisters on one spot share a diamond, counted, at the nearest range", () => {
		const marks = cargoMarks(
			VIEW,
			[canister("a", 800, 9), canister("b", 813, 4), canister("c", 814, 7)],
			null,
		);
		expect(marks.map((mark) => [Math.round(mark.x), mark.label])).toEqual([
			[800, "CARGO ×2  4.0 km"],
			[814, "CARGO FOOD  7.0 km"],
		]);
	});

	test("the selected canister and those off the glass get none", () => {
		const canisters = [
			canister("picked", 800, 5),
			canister("outside", 1700, 5),
			{ id: "astern", commodity: "Ore", pos: v3(0, 0, 5) },
		];
		expect(cargoMarks(VIEW, canisters, "picked")).toEqual([]);
	});
});

describe("body marks", () => {
	test("names go on stations, ships and relays alone", () => {
		const kinds: BodyKind[] = ["station", "ship", "relay", "planet", "wreck"];
		const bodies = kinds.map((kind, i) => body(kind, 200, 100 + i * 100, kind));
		expect(contextLabels(plan({ bodies }))).toEqual([
			true,
			true,
			true,
			false,
			false,
		]);
	});

	test("the selected label is kept, and a name on it gives way however early it is listed", () => {
		const target = body("target", 400, 500);
		const result = plan({
			bodies: [body("other", 410, 505), target],
			selected: select(target),
		});
		expect(result.marks).toMatchObject([
			{ kind: "context", label: null },
			{ kind: "selected", label: { text: "target  100.0 km" } },
		]);
	});

	test("the selected label says what the shot and the carrier are doing", () => {
		const target = body("target", 400, 500);
		const result = plan({
			bodies: [target],
			selected: select(target, {
				km: 4.2,
				onTarget: true,
				divertCue: "DIVERTING",
			}),
		});
		expect(result.marks).toMatchObject([
			{
				label: { text: "target  4.2 km  ON TARGET  DIVERTING" },
				onTarget: true,
			},
		]);
	});

	test("the condition line keeps room for its widest reading", () => {
		const target = body("t", 400, 500);
		const right = body("n", 660, 517);
		const condition = {
			fore: 1,
			aft: 1,
			shieldMax: 100,
			hull: 1,
			hullMax: 100,
		};
		const bodies = [target, right];
		expect(contextLabels(plan({ bodies, selected: select(target) }))).toEqual([
			false,
			true,
		]);
		const lined = plan({ bodies, selected: select(target, { condition }) });
		expect(contextLabels(lined)).toEqual([false, false]);
		const [mark] = lined.marks;
		if (mark.kind !== "selected" || !mark.condition)
			throw new Error("no condition line");
		const lineEnds = mark.condition.x + TEN_PX_A_CHARACTER(mark.condition.text);
		expect(lineEnds).toBeCloseTo(640);
	});

	test("a name gives way to room already taken", () => {
		const bodies = [body("ship", 400, 500)];
		const reserved = { left: 420, top: 490, right: 500, bottom: 510 };
		expect(contextLabels(plan({ bodies }))).toEqual([true]);
		expect(contextLabels(plan({ bodies, reserved: [reserved] }))).toEqual([
			false,
		]);
	});

	test("the earlier body wins, and the loser waits before it returns", () => {
		const labels = new MarkerLabelDeclutter();
		const first = body("first", 400, 500);
		const second = body("second", 405, 505);
		const at = (gameTime: number) =>
			contextLabels(plan({ bodies: [first, second], gameTime }, labels));
		expect(at(0)).toEqual([true, false]);
		second.pos = pixel(400, 800);
		expect(at(0.1)).toEqual([true, false]);
		expect(at(0.4)).toEqual([true, true]);
	});

	test("a name that would leave the canvas is withheld and its brackets stay", () => {
		const bodies = [
			body("right", 1500, 500),
			body("top", 400, 3),
			body("bottom", 400, 998),
		];
		expect(plan({ bodies }).marks).toMatchObject([
			{ kind: "context", label: null },
			{ kind: "context", label: null },
			{ kind: "context", label: null },
		]);
	});

	test("cargo is marked only when it is selected", () => {
		const cargo = body("can", 400, 500, "cargo");
		expect(plan({ bodies: [cargo] }).marks).toEqual([]);
		expect(
			plan({ bodies: [cargo], selected: select(cargo) }).marks,
		).toMatchObject([{ kind: "selected" }]);
	});

	test("off the glass, the selected target gets an edge arrow and others nothing", () => {
		const abeam: GlassBody = { ...body("abeam", 0, 0), pos: v3(100, 0, 0) };
		const other: GlassBody = { ...body("other", 0, 0), pos: v3(-100, 0, 0) };
		const [arrow, ...rest] = plan({
			bodies: [abeam, other],
			selected: select(abeam),
		}).marks;
		expect(rest).toEqual([]);
		expect(arrow).toMatchObject({
			kind: "edge",
			angleRad: 0,
			label: { text: "abeam  90° off", x: 1480, y: 522 },
		});
	});

	test("the Core's name gives way to a body's and to the edge arrow's", () => {
		const core = v3(-1, 0, -1);
		expect(plan({ core }).core?.label?.text).toBe("CORE");
		expect(plan({ core, bodies: [body("ship", 300, 500)] })).toMatchObject({
			marks: [{ label: { text: "ship  141.4 km" } }],
			core: { label: null },
		});
		const below: GlassBody = { ...body("below", 0, 0), pos: v3(0, -100, 1) };
		const underEdge = v3(0, -0.96, -1);
		expect(plan({ core: underEdge }).core?.label).toBeTruthy();
		expect(
			plan({ core: underEdge, bodies: [below], selected: select(below) }).core
				?.label,
		).toBeNull();
		expect(plan({ core: v3(0, 0, 1) }).core).toBeNull();
	});
});
