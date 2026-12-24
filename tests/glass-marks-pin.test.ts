import { expect, test } from "bun:test";
import * as THREE from "three";
import { newFlightLeg } from "../src/flight-leg";
import { MarkerLabelDeclutter } from "../src/hud";
import type { BodyKind } from "../src/sim";
import { v3 } from "../src/vec3";
import { canvasTrace } from "./lib/canvas-trace";
import { liveGame } from "./lib/game-methods";

const CAMERA = v3(4e7, 1e5, -2e7);
const ahead = (right: number, up: number, km: number) =>
	v3(CAMERA.x + right * km, CAMERA.y + up * km, CAMERA.z - km);
const body = (
	id: string,
	kind: BodyKind,
	pos: ReturnType<typeof v3>,
	name = id.toUpperCase(),
) => ({ id, kind, name, pos });
type Marked = ReturnType<typeof body>;

const nothing = () => {};

async function drawn(
	scene: {
		view?: "cockpit" | "chase";
		bodies?: Marked[];
		target?: Marked;
		canisters?: { id: string; commodity: string; pos: Marked["pos"] }[];
		raider?: "holding" | "firing";
		onTarget?: boolean;
		condition?: Record<string, number>;
		divertCue?: string;
		rangeKm?: number;
		prompt?: string;
		core?: ReturnType<typeof v3>;
	},
	times: [gameTime: number, move?: () => void][] = [[100]],
) {
	const { target } = scene;
	const game = await liveGame("drawMarkers", {
		leg: {
			...newFlightLeg(),
			canisters: scene.canisters ?? [],
			raiderFiring: scene.raider === "firing",
			gunFeedback: { tracerLeftS: scene.onTarget ? 1 : 0 },
		},
		view: scene.view ?? "cockpit",
		overlay: { width: 1440, height: 900 },
		world: { gameTime: 0, ship: { pos: CAMERA, vel: v3(0, 0, 0) } },
		orientation: new THREE.Quaternion(),
		cameraRotation: () => new THREE.Quaternion(),
		nearCamera: { fov: 60, aspect: 1.6 },
		cockpit: { text: { begin: nothing } },
		cockpitPrompt: { reset: nothing, setCenteredPrompt: nothing },
		markerLabels: new MarkerLabelDeclutter(),
		missileCombat: { missiles: [] },
		saturationCue: { linear: null, angular: null },
		coreDir: scene.core ?? null,
		targetId: target?.id ?? null,
		selectable: () => scene.bodies ?? [],
		targetBody: () => target ?? null,
		displayTargetKm: (_: unknown, km: number) => scene.rangeKm ?? km,
		raiderSelected: () => scene.raider !== undefined,
		relayShootable: () => false,
		tenderSelected: () => false,
		trafficOnTarget: () => scene.onTarget ?? false,
		selectedTargetCondition: () => scene.condition ?? null,
		selectedDivertCue: () => scene.divertCue ?? null,
		weaponOrigin: () => CAMERA,
		weaponAim: () => v3(0, 0, -1),
		beamAim: () => v3(0, 0, -1),
		playerBeamPx: () => [],
		cruisePrompt: () => scene.prompt ?? "",
		flightGlassShown: () => true,
		presentCockpitReadouts: nothing,
		drawDeepDepositCue: nothing,
		drawImpact: nothing,
		drawFragments: nothing,
		drawDrill: nothing,
		drawEjectNotice: nothing,
		drawReadoutNotice: nothing,
		drawDockingDirector: nothing,
		drawMissileHud: nothing,
		drawFirstDayControls: nothing,
	});
	return times.map(([gameTime, move]) => {
		move?.();
		const { context, paint, measured } = canvasTrace();
		game.overlayCtx = context;
		game.world.gameTime = gameTime;
		game.drawMarkers(CAMERA);
		return {
			paint,
			measured,
			selected: game.selectedRender,
			cue: game.cueRender,
			core: game.coreRender,
		};
	});
}

const STATION = body("station", "station", ahead(0.2, 0.1, 900));
const PLANET = body("planet", "planet", ahead(-0.4, 0.2, 9e6));
const CORE = v3(-0.3, -0.2, -1);

test("unselected bodies, with names on the ones that carry them", async () => {
	const relay = body("relay", "relay", ahead(-0.2, -0.3, 60));
	const astern = body("astern", "ship", ahead(0, 0, -50));
	const offCanvas = body("edge", "ship", ahead(0.92, 0, 50));
	expect(
		await drawn({
			bodies: [STATION, PLANET, relay, astern, offCanvas],
			core: CORE,
		}),
	).toMatchSnapshot();
});

test("a name that gives way to the selected target, and returns late", async () => {
	const ship = body("ship", "ship", ahead(0.21, 0.1, 40));
	expect(
		await drawn({ bodies: [STATION, ship], target: STATION }, [
			[100],
			[100.1, () => Object.assign(ship.pos, ahead(-0.5, 0.1, 40))],
			[100.5],
		]),
	).toMatchSnapshot();
});

test("a raider under fire, with its condition line over a ship's name", async () => {
	const raider = body("raider", "ship", ahead(0, 0.02, 6));
	const under = body("under", "ship", ahead(0, -0.01, 30));
	for (const tone of ["holding", "firing"] as const)
		expect(
			await drawn({
				bodies: [raider, under],
				target: raider,
				raider: tone,
				onTarget: true,
				condition: { fore: 0, aft: 30, shieldMax: 60, hull: 50, hullMax: 100 },
			}),
		).toMatchSnapshot();
});

test("a diverting carrier", async () => {
	const carrier = body("carrier", "ship", ahead(0.1, 0, 12));
	expect(
		await drawn({
			bodies: [carrier],
			target: carrier,
			condition: { fore: 60, aft: 60, shieldMax: 60, hull: 90, hullMax: 100 },
			divertCue: "DIVERTING · HOME 412.0 km",
		}),
	).toMatchSnapshot();
});

test("a target off the glass, with the Core under its edge label", async () => {
	const astern = body("astern", "station", ahead(0, 1, -800));
	const abeam = body("abeam", "station", ahead(3, 0.2, 800));
	expect(
		await drawn({
			bodies: [astern],
			target: astern,
			core: v3(-0.038, -0.554, -1),
		}),
	).toMatchSnapshot();
	expect(await drawn({ bodies: [abeam], target: abeam })).toMatchSnapshot();
});

test("canisters clustered, apart, selected and off the glass", async () => {
	const canisters = [
		{ id: "a", commodity: "Food", pos: ahead(0.1, 0.1, 5) },
		{ id: "b", commodity: "Machinery", pos: ahead(0.11, 0.1, 4) },
		{ id: "c", commodity: "Ore", pos: ahead(-0.3, 0.1, 7) },
		{ id: "d", commodity: "Food", pos: ahead(0.4, -0.1, 3) },
		{ id: "e", commodity: "Food", pos: ahead(0, 0, -3) },
	];
	const contacts = canisters.map(({ id, pos }) => body(id, "cargo", pos));
	expect(
		await drawn({ bodies: contacts, target: contacts[3], canisters }),
	).toMatchSnapshot();
});

test("the chase prompt's plate takes room from a name", async () => {
	const ship = body("ship", "ship", ahead(0, -0.09, 40));
	expect(
		await drawn({
			view: "chase",
			bodies: [ship, STATION],
			prompt: "press j to jump to ERBILE",
			core: CORE,
		}),
	).toMatchSnapshot();
});

test("a selected rock, which the body list does not hold", async () => {
	const rock = body("rock:field:3", "rock", ahead(0.1, 0.1, 5), "ROCK 3");
	expect(
		await drawn({ bodies: [STATION], target: rock, rangeKm: 4.2 }),
	).toMatchSnapshot();
});
