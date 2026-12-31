import { installCockpitTextProbe } from "./lib/cockpit-text-probe.mjs";
/**
 * Chase view's weapons and cues (#607), in the running game.
 *
 *   npm run probe:one probe-chase-view
 *
 * Every row is taken with the chase camera **orbited** off the ship's axis.
 * Unorbited, the camera's rotation and the ship's are the same, so a row
 * there passes on the build that confused them.
 *
 * Each pixel is checked against **Three.js's own projection** of what the
 * renderer drew, through the camera that drew it, as `probe-hud.mjs` does.
 * The overlay places cues by direction with `hud.ts`'s arithmetic. Two
 * independent routes to one pixel catch a cue that is self-consistently in
 * the wrong place.
 *
 * - **every placed cue holds its body while the chase camera orbits** (F1):
 *   with a control that projects the same directions through the ship's
 *   frame, the pre-#607 arithmetic, and must miss by far more.
 * - **the gun is bolted to the hull** (D1): orbiting does not move the aim,
 *   which is the ship's nose, from the ship.
 * - **the ship-fixed cues are the cockpit's** (D2) and **chase draws a
 *   boresight pip on the nose's pixel** (D4).
 * - **the beam starts on each muzzle's pixel** (D3, D5): one beam per
 *   hardpoint, from the muzzle projected off the drawn hull.
 * - **the cues hold above and below the hull too** (node #691): the same
 *   projection row at a raised and a lowered orbit, where the camera's frame
 *   is turned off the ship's on two axes rather than one.
 *
 * This is a default-layout probe (#381 D11): `v` is the view toggle and
 * Space the trigger in the shipped layout. The rows check the view changed and
 * a beam was drawn, so a dead key fails them rather than passes.
 */
import {
	bootBudgetMs,
	bootedGame,
	guardedOrigin,
	installCamSim,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { courierDeckLoaded } from "./lib/courier-deck-probe.mjs";

const ORIGIN =
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
const URL = gameUrl(
	ORIGIN,
	{ seed: 42, raider: "off" },
	{ override: process.env.PROBE_URL },
);

/** A pixel's tolerance in NDC: 0.004 of a 900-pixel viewport is under two
 *  pixels. The failure this catches is a tenth of the screen. */
const EPS_NDC = 4e-3;
/** The chase orbit every row is taken at, radians: well off the axis. */
const ORBIT = 0.7;
/** The pip's orbit: off the axis, with the nose still in frame. At `ORBIT`
 *  the nose is 40° off the camera, at the frame's edge at this aspect. */
const PIP_ORBIT = 0.35;
/** The elevations the full orbit's rows are taken at (node #691), radians,
 *  at `PIP_ORBIT`'s yaw: above and below the hull with the target still in
 *  a 60° frame — the cue row needs a body on screen to say anything. */
const ELEVATIONS = [0.3, -0.35];

await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, exit } = tally();
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
watch(page);
await installCamSim(page);
await page.goto(URL, { waitUntil: "load" });
await bootedGame(page);
await installCockpitTextProbe(page);
await courierDeckLoaded(page);

// Into flight, facing the selected target, then the view key.
await page.evaluate(async () => {
	const g = window.__seelite;
	g.resetFlightToStart();
	g.faceTarget();
	await new Promise((r) => requestAnimationFrame(() => r()));
});
await page.keyboard.press("v");

/** Wait two frames, so what is read was drawn after the last write. */
const frames = () =>
	page.evaluate(async () => {
		for (let i = 0; i < 2; i++)
			await new Promise((r) => requestAnimationFrame(() => r()));
	});

const measure = (orbit, elevation = 0) =>
	page.evaluate(
		async ([orbit, elevation]) => {
			const g = window.__seelite;
			g.chaseYaw = orbit;
			g.chaseElevation = elevation;
			for (let i = 0; i < 2; i++)
				await new Promise((r) => requestAnimationFrame(() => r()));
			const { projectDirection } = await import("/src/hud.ts");
			const cam = window.__recoverCamSim();
			const fov = (g.nearCamera.fov * Math.PI) / 180;
			const bodies = [];
			for (const body of g.world.system.bodies) {
				const nearMesh = g.nearScene.getObjectByName(body.id);
				const mesh = nearMesh ?? g.farScene.getObjectByName(body.id);
				if (!mesh) continue;
				const three = mesh.position
					.clone()
					.project(nearMesh ? g.nearCamera : g.farCamera);
				const d = {
					x: body.pos.x - cam.x,
					y: body.pos.y - cam.y,
					z: body.pos.z - cam.z,
				};
				const cue = g.markerNdc(d);
				// The pre-#607 arithmetic: the same direction through the ship.
				const old = projectDirection(
					d,
					g.orientation,
					fov,
					g.nearCamera.aspect,
				);
				if (cue.behind || !cue.onScreen || three.z > 1) continue;
				bodies.push({
					id: body.id,
					err: Math.hypot(cue.ndcX - three.x, cue.ndcY - three.y),
					oldErr: Math.hypot(old.ndcX - three.x, old.ndcY - three.y),
				});
			}
			return {
				view: g.view,
				chaseYaw: g.chaseYaw,
				bodies,
				aim: g.weaponAim(),
				nose: g.nose(),
				origin: g.weaponOrigin(),
				ship: { ...g.world.ship.pos },
			};
		},
		[orbit, elevation],
	);

const at0 = await measure(0);
const orbited = await measure(ORBIT);
check(
	"the probe is in chase view, orbited off the axis",
	orbited.view === "chase" && orbited.chaseYaw === ORBIT,
	`${orbited.view}, chaseYaw ${orbited.chaseYaw}`,
);
{
	const worst = Math.max(...orbited.bodies.map((b) => b.err));
	const oldBest = Math.min(...orbited.bodies.map((b) => b.oldErr));
	check(
		"every placed cue lands on its body's drawn pixel while the chase camera orbits (#607 F1)",
		orbited.bodies.length > 0 && worst < EPS_NDC,
		`${orbited.bodies.length} bodies on screen; worst ${worst.toExponential(2)} NDC against ${EPS_NDC}`,
	);
	check(
		"control: the ship-frame projection misses every one of them by far more",
		orbited.bodies.length > 0 && oldBest > 25 * EPS_NDC,
		`closest miss ${oldBest.toFixed(3)} NDC`,
	);
}
{
	const diff = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
	check(
		"the gun is bolted to the hull: orbiting does not turn it, and it fires from the ship (#607 D1)",
		diff(at0.aim, orbited.aim) < 1e-9 &&
			diff(orbited.aim, orbited.nose) < 1e-9 &&
			diff(orbited.origin, orbited.ship) < 1e-9,
		`aim moved ${diff(at0.aim, orbited.aim).toExponential(2)}; off the nose ${diff(orbited.aim, orbited.nose).toExponential(2)}; origin ${diff(orbited.origin, orbited.ship).toExponential(2)} km from the ship`,
	);
}

// Node #691: the same two rows off the level, above and below the hull.
for (const elevation of ELEVATIONS) {
	const raised = await measure(PIP_ORBIT, elevation);
	const worst = Math.max(...raised.bodies.map((b) => b.err));
	const diff = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
	check(
		`every placed cue lands on its body's drawn pixel at an elevation of ${elevation} (node #691)`,
		raised.bodies.length > 0 && worst < EPS_NDC,
		`${raised.bodies.length} bodies on screen; worst ${worst.toExponential(2)} NDC against ${EPS_NDC}`,
	);
	check(
		`and the gun stays on the nose at that elevation (node #691)`,
		diff(at0.aim, raised.aim) < 1e-9 && diff(raised.origin, raised.ship) < 1e-9,
		`aim moved ${diff(at0.aim, raised.aim).toExponential(2)}`,
	);
}

// The ship-fixed cues, and the pip on the nose.
const cues = await page.evaluate(async (pipOrbit) => {
	const g = window.__seelite;
	g.chaseYaw = pipOrbit;
	g.chaseElevation = 0;
	for (let i = 0; i < 2; i++)
		await new Promise((r) => requestAnimationFrame(() => r()));
	const ship = g.nearScene.getObjectByName("ship");
	const overlay = document.getElementById("overlay");
	const { ndcToPx } = await import("/src/hud.ts");
	const nose = ship.position.clone();
	const forward = ship.position
		.clone()
		.set(0, 0, -1)
		.applyQuaternion(ship.quaternion);
	// A point far down the nose: its pixel is the nose's direction.
	const far = nose.add(forward.multiplyScalar(1e4)).project(g.nearCamera);
	return {
		floor: g.floorRender,
		pip: g.boresightRender,
		three: ndcToPx({ ndcX: far.x, ndcY: far.y }, overlay.width, overlay.height),
		width: overlay.width,
	};
}, PIP_ORBIT);
check(
	"chase draws no flight floor (#607 D2)",
	cues.floor === null,
	`floorRender ${cues.floor === null ? "null" : "drawn"}`,
);
{
	const off = cues.pip
		? Math.hypot(cues.pip.x - cues.three.x, cues.pip.y - cues.three.y)
		: Number.POSITIVE_INFINITY;
	check(
		"chase draws the boresight pip on the drawn nose's pixel (#607 D4)",
		off < (EPS_NDC / 2) * cues.width,
		cues.pip
			? `pip ${off.toFixed(2)} px from the nose's projected pixel`
			: "no pip drawn",
	);
}

// The beam: the trigger held, through the game's own keys.
await page.keyboard.down("Space");
await page.waitForTimeout(250);
const beam = await page.evaluate(async () => {
	const g = window.__seelite;
	const { shipMuzzlesKm } = await import("/src/ship-mesh.ts");
	const { HULL_SPECS } = await import("/src/hull.ts");
	const ship = g.nearScene.getObjectByName("ship");
	ship.updateMatrixWorld(true);
	const overlay = document.getElementById("overlay");
	const { ndcToPx } = await import("/src/hud.ts");
	const muzzles = shipMuzzlesKm(
		g.flownHull,
		HULL_SPECS[g.flownHull].variant,
	).map((m) => {
		const p = ship
			.localToWorld(ship.position.clone().set(m.x, m.y, m.z))
			.project(g.nearCamera);
		return ndcToPx({ ndcX: p.x, ndcY: p.y }, overlay.width, overlay.height);
	});
	// The route that does not share the muzzles' data: a ray from the camera
	// through each drawn start must strike the drawn hull. A beam starting in
	// empty space beside the ship misses it. The optimised dep, the app's own
	// instance (`measure-mouth-flicker.mjs`).
	const THREE = await import("/node_modules/.vite/deps/three.js");
	const caster = new THREE.Raycaster();
	const onHull = (g.beamRender ?? []).map((s) => {
		caster.setFromCamera(
			new THREE.Vector2(
				(s.from.x / overlay.width) * 2 - 1,
				1 - (s.from.y / overlay.height) * 2,
			),
			g.nearCamera,
		);
		return caster.intersectObject(ship, true).some((h) => h.face);
	});
	return {
		hull: g.flownHull,
		hardpoints: HULL_SPECS[g.flownHull].hardpoints,
		drawn: g.beamRender,
		muzzles,
		onHull,
		width: overlay.width,
	};
});
await page.keyboard.up("Space");
{
	const starts = beam.drawn ?? [];
	const offs = beam.muzzles.map((m) =>
		Math.min(...starts.map((s) => Math.hypot(s.from.x - m.x, s.from.y - m.y))),
	);
	check(
		"the chase beam starts on each muzzle's drawn pixel, one per hardpoint (#607 D3, D5)",
		starts.length === beam.hardpoints &&
			offs.every((o) => o < (EPS_NDC / 2) * beam.width),
		beam.drawn
			? `${beam.hull}: ${starts.length} beams for ${beam.hardpoints} hardpoints; ${offs.map((o) => o.toFixed(2)).join(", ")} px from the muzzles`
			: "no beam drawn",
	);
	// Independent of the muzzle data the draw and the row above both read: a
	// ray from the camera through each drawn start strikes the drawn hull.
	// This is **image overlap**, not position: a start floating in front of
	// the nose on the same camera ray passes it (sage round 3). Position on
	// the metal is `tests/ship-muzzles.test.ts`'s ray row.
	check(
		"each beam starts on the drawn hull's image (sage round 2 on #608)",
		beam.onHull.length === beam.hardpoints && beam.onHull.every(Boolean),
		`ray through each start hits the hull: ${JSON.stringify(beam.onHull)}`,
	);
}

// And the cockpit is as it was.
await page.keyboard.press("v");
await frames();
const cockpit = await page.evaluate(() => {
	const g = window.__seelite;
	return {
		view: g.view,
		floor: window.__cockpitSourcePainted("status"),
		pip: g.boresightRender,
	};
});
check(
	"back in the cockpit, status is painted on its face and there is no pip",
	cockpit.view === "cockpit" && cockpit.floor && cockpit.pip === null,
	JSON.stringify(cockpit),
);

await page.close();
await probeChaseControls({ browser, check, watch, origin: ORIGIN });

await browser.close();
exit();

async function probeChaseControls({ browser, check, watch, origin }) {
	const VIEWPORTS = [
		{ name: "desktop", width: 1280, height: 760 },
		{ name: "narrow", width: 390, height: 844 },
	];
	async function state() {
		const { COURIER_FRAME_NAME } = await import("/src/courier-hull.ts");
		const game = window.__seelite;
		const ship = game.shipMesh;
		const cockpit = document.querySelector("[data-live-cockpit]");
		return {
			view: game.view,
			shipVisible: ship.visible,
			hullId: ship.userData.hullId,
			variant: ship.userData.variant,
			chaseYaw: game.chaseYaw,
			chaseElevation: game.chaseElevation,

			shipOffset: ship.position.toArray(),

			courierCore:
				ship.userData.authored === true &&
				Boolean(ship.getObjectByName(COURIER_FRAME_NAME)) &&
				Boolean(ship.getObjectByName("canopy-glass")),
			exhausts: (() => {
				let found = 0;
				ship.traverse((child) => {
					if (child.name.endsWith("-exhaust")) found += 1;
				});
				return found;
			})(),

			hulls: (() => {
				let found = 0;
				game.nearScene.traverse((child) => {
					if (child.userData.hullId !== undefined) found += 1;
				});
				return found;
			})(),
			fleet:
				game.nearScene.getObjectByName("fleet-review")?.children.length ?? 0,
			liveCockpit:
				cockpit instanceof HTMLElement &&
				getComputedStyle(cockpit).display !== "none",
			physicalCockpit:
				Boolean(game.cabinScene.getObjectByName("cockpit")?.visible) &&
				["flight-instrument", "target-instrument", "scanner"].every((name) =>
					Boolean(game.cabinScene.getObjectByName(name)),
				),
			duplicateDomFloor: Boolean(document.querySelector("[data-live-floor]")),
		};
	}

	for (const viewport of VIEWPORTS) {
		const page = await browser.newPage({ viewport });
		watch(page, viewport.name);
		await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
		await page.waitForFunction(() => window.__seelite?.frames > 1, null, {
			timeout: bootBudgetMs(page),
		});
		const cockpit = await page.evaluate(state);
		check(
			`${viewport.name}: cockpit keeps the hull out of the flight view`,
			cockpit.view === "cockpit" &&
				!cockpit.shipVisible &&
				cockpit.liveCockpit &&
				cockpit.physicalCockpit &&
				!cockpit.duplicateDomFloor,
		);
		await page.evaluate(() => window.__seelite.loadAuthoredHullsAfterBoot());
		await page.keyboard.press("v");
		await page.waitForFunction(
			() =>
				window.__seelite?.view === "chase" && window.__seelite.shipMesh.visible,
		);
		const chase = await page.evaluate(state);
		const patches = await page.evaluate(() => {
			const logs = [];
			window.__seelite.shipMesh.traverseVisible((o) => {
				const log = o.material?.userData?.liverySplices;
				if (log) logs.push(Object.values(log));
			});
			return logs;
		});
		check(
			`${viewport.name}: both courier livery shader patches landed in chase`,
			patches.length > 0 &&
				patches.every((hits) => hits.length === 2 && hits.every(Boolean)),
			JSON.stringify(patches),
		);
		check(
			`${viewport.name}: chase exposes the named courier silhouette`,
			chase.view === "chase" &&
				chase.shipVisible &&
				chase.hullId === "courier" &&
				chase.variant === "a" &&
				chase.courierCore &&
				chase.exhausts === 2 &&
				chase.hulls === 1 &&
				!chase.liveCockpit,
		);
		await page.keyboard.down("1");
		const orbitMoved = await page
			.waitForFunction(() => window.__seelite?.chaseYaw < -0.6, null, {
				timeout: 4000,
			})
			.then(
				() => true,
				() => false,
			);
		await page.keyboard.up("1");
		const orbited = await page.evaluate(state);
		const length = (v) => Math.hypot(v[0], v[1], v[2]);
		const alignment =
			orbited.shipOffset.reduce(
				(sum, n, i) => sum + n * chase.shipOffset[i],
				0,
			) /
			(length(orbited.shipOffset) * length(chase.shipOffset));
		check(
			`${viewport.name}: chase orbit turns the camera round the hull at a fixed range`,
			orbitMoved &&
				orbited.view === "chase" &&
				orbited.shipVisible &&
				orbited.chaseYaw < -0.6 &&
				alignment < 0.95 &&
				Math.abs(length(orbited.shipOffset) - length(chase.shipOffset)) < 1e-6,
		);

		await page.evaluate(() => {
			window.__seelite.chaseElevation = 0.6;
		});
		await page.keyboard.press("2");
		await page.waitForFunction(
			(offset) =>
				window.__seelite.chaseYaw === 0 &&
				window.__seelite.chaseElevation === 0 &&
				window.__seelite.shipMesh.position
					.toArray()
					.every((n, i) => Math.abs(n - offset[i]) < 1e-6),
			chase.shipOffset,
		);
		const centred = await page.evaluate(state);
		check(
			`${viewport.name}: 2 returns the chase camera astern`,
			centred.chaseYaw === 0 &&
				centred.chaseElevation === 0 &&
				centred.shipOffset.every(
					(n, i) => Math.abs(n - chase.shipOffset[i]) < 1e-6,
				),
		);

		await page.keyboard.press("v");
		await page.waitForFunction(() => window.__seelite?.view === "cockpit");
		await page.keyboard.down("1");
		await page.waitForTimeout(220);
		await page.keyboard.up("1");
		const returned = await page.evaluate(state);
		check(
			`${viewport.name}: the orbit key does not move the camera in cockpit view`,
			returned.chaseYaw === 0,
		);
		check(
			`${viewport.name}: returning to cockpit restores instrument priority`,
			returned.view === "cockpit" &&
				!returned.shipVisible &&
				returned.liveCockpit &&
				returned.physicalCockpit &&
				!returned.duplicateDomFloor,
		);
		await page.close();
	}

	for (const viewport of VIEWPORTS.slice(0, 1)) {
		const page = await browser.newPage({ viewport });
		watch(page, `${viewport.name} fleet`);
		await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
		await page.waitForFunction(() => window.__seelite?.frames > 1, null, {
			timeout: bootBudgetMs(page),
		});
		const ungated = await page.evaluate(state);
		check(
			`${viewport.name}: the default game carries no review fleet`,
			ungated.fleet === 0 && ungated.hulls === 1,
		);

		await page.close();
		const fleetPage = await browser.newPage({ viewport });
		watch(fleetPage, `${viewport.name} gated fleet`);
		await fleetPage.goto(gameUrl(origin, { seed: 42, fleet: true }), {
			waitUntil: "load",
		});
		await fleetPage.waitForFunction(() => window.__seelite?.frames > 2, null, {
			timeout: bootBudgetMs(fleetPage),
		});
		const gated = await fleetPage.evaluate(() => {
			const game = window.__seelite;
			const fleet = game.nearScene.getObjectByName("fleet-review");
			const ship = game.world.ship.pos;
			const intoShipFrame = game.orientation.clone().invert();
			const hulls = fleet.children.map((hull) => ({
				name: hull.name,
				ahead: hull.position.clone().applyQuaternion(intoShipFrame).z,
				range: Math.hypot(...hull.position.toArray()),
			}));
			return {
				count: fleet.children.length,
				displayOnly: fleet.userData.displayOnly === true,
				simBodies: game.world.system.bodies.filter((body) =>
					String(body.id).startsWith("fleet"),
				).length,
				nearest: Math.min(...hulls.map((hull) => hull.range)),
				farthest: Math.max(...hulls.map((hull) => hull.range)),
				allAhead: hulls.every((hull) => hull.ahead < 0),
				shipMoved: ship,
			};
		});
		check(
			`${viewport.name}: the gate parks every hull ahead of the player`,
			gated.count === 36 &&
				gated.displayOnly &&
				gated.simBodies === 0 &&
				gated.allAhead &&
				gated.nearest > 0.1 &&
				gated.farthest > 20,
		);
		await fleetPage.close();
	}
}
