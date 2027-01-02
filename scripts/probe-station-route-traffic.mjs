import { loadFreightProbe } from "./lib/load-freight-probe.mjs";
/** #266: one live Traffic Carrier keeps its route and presentation identity. */
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { installTrafficSettle } from "./lib/traffic-meshes.mjs";

const ORIGIN =
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, exit } = tally();

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await installTrafficSettle(page);
	await page.goto(gameUrl(ORIGIN, { seed: 54 }), { waitUntil: "load" });
	await bootedGame(page);
	const result = await page.evaluate(async () => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const route = await import("/src/station-route.ts");
		const sim = await import("/src/sim.ts");
		const station = await import("/src/station.ts");
		const traffic = await import("/src/station-traffic.ts");
		const docking = await import("/src/docking.ts");
		const hull = await import("/src/hull.ts");
		let maxWarmTicksPerCall = 0;
		const cachedWork = () =>
			[...g.trafficCruiseCache.values()].reduce(
				(total, state) => total + state.workTicks,
				0,
			);
		const refreshTraffic = () => {
			let attempts = 0;
			do {
				g.trafficTick = Number.NaN;
				const wasWarming =
					g.trafficWarmIndex < g.trafficActors.length + g.trafficInbound.length;
				const beforeWork = cachedWork();
				g.updateTrafficAuthority();
				if (wasWarming)
					maxWarmTicksPerCall = Math.max(
						maxWarmTicksPerCall,
						cachedWork() - beforeWork,
					);
				attempts++;
			} while (!g.trafficAuthorityReady() && attempts <= 2_000);
			return attempts;
		};
		const coldProbeAt = 4;
		// The dev server can finish its first real animation tick before the probe
		// cancels the loop. Recreate an actual cold authority state so this check
		// measures bounded warm-up rather than whatever HMR/browser timing left us.
		g.clearTrafficPresentation();
		g.trafficSystemIndex = -1;
		g.trafficActors = [];
		g.trafficInbound = [];
		g.world.gameTime = coldProbeAt;
		sim.advanceSystem(g.world.system, coldProbeAt);
		g.updateTrafficAuthority();
		const coldStartIndex = g.trafficWarmIndex;
		const coldRoutes = g.trafficRoutes.map((projection) => ({
			key: projection.key,
			phase: projection.phase,
			berthId: projection.berthId,
			stationId: projection.terminalStationId,
		}));
		const coldRoutesArePreDeparture = coldRoutes.every((projection) => {
			const actor = g.trafficActors.find(
				(candidate) => candidate.key === projection.key,
			);
			return actor && g.world.gameTime < actor.schedule.departureAtS;
		});
		const coldStationId = g.world.system.contents.stations.some(
			(candidate) => candidate.id === "station-trade",
		)
			? "station-trade"
			: g.trafficActors[0]?.homeStationId;
		const coldBerthCount = coldStationId
			? g.berthIdsOfStation(coldStationId).length
			: 0;
		const coldOccupiedCount = coldStationId
			? g.occupiedAt(coldStationId).size
			: 0;
		const coldLaneAvailable = coldStationId
			? g.playerWinsTrafficLane(coldStationId, coldProbeAt, "arrival")
			: true;
		const savedShipPos = { ...g.world.ship.pos };
		const savedTargetId = g.targetId;
		const coldStationBody = coldStationId
			? g.world.system.byId.get(coldStationId)
			: null;
		if (coldStationBody) {
			const frame = g.apertureFrameOf(coldStationId);
			Object.assign(g.world.ship.pos, {
				x: coldStationBody.pos.x + frame.axis.x * 40,
				y: coldStationBody.pos.y + frame.axis.y * 40,
				z: coldStationBody.pos.z + frame.axis.z * 40,
			});
			g.targetId = coldStationId;
			await window.__settleTrafficMeshes();
			g.view = "cockpit";
			g.headLook = "forward";
			g.faceTarget();
		}
		const coldStationRoutes = coldRoutes.filter(
			(projection) => projection.stationId === coldStationId,
		);
		const coldAttachedMeshes = coldStationRoutes.filter(
			(projection) => g.trafficMeshes.get(projection.key)?.parent,
		).length;
		const coldShipNames = coldStationRoutes
			.map((projection) => {
				const actor = g.trafficActors.find(
					(each) => each.key === projection.key,
				);
				return actor && g.drawnName(actor);
			})
			.filter(Boolean);
		const drawnLabelFrames = [];
		const originalFillText = g.overlayCtx.fillText.bind(g.overlayCtx);
		g.overlayCtx.fillText = (text, ...args) => {
			drawnLabelFrames.at(-1)?.push(String(text));
			return originalFillText(text, ...args);
		};
		for (let frame = 0; frame < 8; frame++) {
			drawnLabelFrames.push([]);
			g.drawMarkers(g.world.ship.pos);
		}
		g.overlayCtx.fillText = originalFillText;
		const selectedLabelName = g.targetBody()?.name;
		const selectedLabelPriority = drawnLabelFrames.every((labels) =>
			labels.some((label) => label.startsWith(`${selectedLabelName}  `)),
		);
		const contextLabelSets = drawnLabelFrames.map((labels) =>
			coldShipNames.filter((name) =>
				labels.some((label) => label.startsWith(`${name}  `)),
			),
		);
		const coldLabelsDecluttered = contextLabelSets.every(
			(labels) => labels.length < coldShipNames.length,
		);
		const coldLabelsStable = contextLabelSets.every(
			(labels) =>
				JSON.stringify(labels) === JSON.stringify(contextLabelSets[0]),
		);
		g.setHeadLook("left");
		g.updateCockpit();
		const navContact = [...g.trafficContacts.values()].find((contact) =>
			coldShipNames.includes(contact.name),
		);
		const navBefore = [
			...document.querySelectorAll("[data-live-nav-target]"),
		].find((element) => element.dataset.liveNavTarget === navContact?.id);
		navBefore?.focus();
		const navTextBefore = navBefore?.textContent;
		if (navContact) navContact.pos.x += 0.75;
		g.updateCockpit();
		const navAfter = [
			...document.querySelectorAll("[data-live-nav-target]"),
		].find((element) => element.dataset.liveNavTarget === navContact?.id);
		const navRowIdentity = {
			present: Boolean(navBefore && navAfter),
			sameNode: navBefore === navAfter,
			focusRetained: document.activeElement === navAfter,
			textChanged: navTextBefore !== navAfter?.textContent,
		};
		g.setHeadLook("forward");
		const coldClearance = coldStationId
			? g.requestDockingClearance().state?.clearance
			: null;
		const coldPlayerBerth = coldStationId
			? g.dockingStates.get(coldStationId)?.berthId
			: null;
		/**
		 * The same request again with the **visitor berth taken too** — since
		 * #277 that is the only way a station is full for a player, because
		 * Traffic's roster is the catalogue minus one and a cold station
		 * therefore always has one berth free.
		 *
		 * This arm exists because the row above used to be the queued case: a
		 * cold station was full by construction, every berth having a home
		 * carrier parked on it, and the player was queued at capacity for ever.
		 * That was #277's regression rather than a station being busy, so the
		 * queue needs a fixture that makes a station genuinely full instead of
		 * one that reads a defect as traffic.
		 *
		 * `berthOccupancy` is documented as writable for exactly this. The
		 * injection is undone immediately, and `refreshTraffic()` below rebuilds
		 * the map from the projections either way.
		 */
		let fullClearance = null;
		let fullPlayerBerth = null;
		if (coldStationId) {
			const before = g.berthOccupancy.get(coldStationId);
			g.berthOccupancy.set(
				coldStationId,
				new Set(g.berthIdsOfStation(coldStationId)),
			);
			g.dockingStates.delete(coldStationId);
			fullClearance = g.requestDockingClearance().state?.clearance ?? null;
			fullPlayerBerth = g.dockingStates.get(coldStationId)?.berthId ?? null;
			g.dockingStates.delete(coldStationId);
			if (before) g.berthOccupancy.set(coldStationId, before);
			else g.berthOccupancy.delete(coldStationId);
			g.requestDockingClearance();
		}
		const coldWarmCalls = refreshTraffic();
		const warmPlayerReserved = Boolean(
			coldStationId &&
				coldPlayerBerth &&
				g.occupiedAt(coldStationId).has(coldPlayerBerth),
		);
		const warmTrafficConflict = g.trafficRoutes.some(
			(projection) =>
				projection.terminalStationId === coldStationId &&
				projection.berthId === coldPlayerBerth &&
				(projection.phase === "parked-home" ||
					projection.phase === "docked-away"),
		);
		const warmSettled = g.trafficRoutes.find(
			(projection) =>
				projection.terminalStationId === coldStationId &&
				(projection.phase === "parked-home" ||
					projection.phase === "docked-away"),
		);
		let trafficAnchorDriftKm = Number.POSITIVE_INFINITY;
		let parkedAttitudeStepRatio = Number.POSITIVE_INFINITY;
		if (warmSettled && coldStationBody) {
			await window.__settleTrafficMeshes();
			const contact = g.trafficContacts.get(warmSettled.key);
			const mesh = g.trafficMeshes.get(warmSettled.key);
			if (contact && mesh) {
				const initial = {
					x: contact.pos.x - coldStationBody.pos.x,
					y: contact.pos.y - coldStationBody.pos.y,
					z: contact.pos.z - coldStationBody.pos.z,
				};
				trafficAnchorDriftKm = 0;
				const attitudeSteps = [];
				let priorAttitude = mesh.quaternion.clone();
				for (let frame = 1; frame <= 12; frame++) {
					g.world.gameTime = 4 + frame / 60;
					sim.advanceSystem(g.world.system, g.world.gameTime);
					g.updateTrafficAuthority();
					g.updateTrafficPresentation(g.world.ship.pos);
					trafficAnchorDriftKm = Math.max(
						trafficAnchorDriftKm,
						Math.hypot(
							contact.pos.x - coldStationBody.pos.x - initial.x,
							contact.pos.y - coldStationBody.pos.y - initial.y,
							contact.pos.z - coldStationBody.pos.z - initial.z,
						),
					);
					attitudeSteps.push(priorAttitude.angleTo(mesh.quaternion));
					priorAttitude = mesh.quaternion.clone();
				}
				const movingSteps = attitudeSteps.filter((step) => step > 1e-9);
				parkedAttitudeStepRatio =
					movingSteps.length > 0
						? Math.max(...movingSteps) /
							(movingSteps.reduce((sum, step) => sum + step, 0) /
								movingSteps.length)
						: 1;
			}
			g.world.gameTime = 4;
			sim.advanceSystem(g.world.system, 4);
			g.trafficTick = Number.NaN;
			g.updateTrafficAuthority();
		}
		if (coldStationId) g.dockingStates.delete(coldStationId);
		Object.assign(g.world.ship.pos, savedShipPos);
		g.targetId = savedTargetId;
		g.trafficTick = Number.NaN;
		g.updateTrafficAuthority();
		const coldActorCount = g.trafficActors.length + g.trafficInbound.length;
		const settledBerths = g.trafficRoutes
			.filter(
				(item) =>
					item.berthId &&
					(item.phase === "parked-home" || item.phase === "docked-away"),
			)
			.map((item) =>
				[
					item.phase === "parked-home"
						? g.trafficActors.find((candidate) => candidate.key === item.key)
								?.homeStationId
						: item.destinationStationId,
					item.berthId,
				].join("|"),
			);
		const duplicateSettledBerths = settledBerths.filter(
			(key, index) => settledBerths.indexOf(key) !== index,
		);
		const actor = g.trafficActors.find(
			(candidate) =>
				candidate.homeStationId === "station-trade" && candidate.ordinal === 0,
		);
		if (!actor) throw new Error("seed 54 produced no routable Traffic actor");
		const departure = actor.schedule.departureAtS;
		const samples = new Map();
		let destination = null;
		for (let t = departure; t < departure + 900; t += 0.25) {
			const projected = route.projectSystemTrafficActor({
				record: g.world.system.record,
				actor,
				gameTime: t,
			});
			destination ??= projected.destinationStationId;
			if (!samples.has(projected.phase))
				samples.set(projected.phase, { t, projected });
			if (projected.phase === "docked-away") break;
		}
		// Measure a real cold flight replay, separately from the pre-departure
		// parked fixture: a parked query legitimately integrates no cruise ticks.
		g.clearTrafficPresentation();
		g.world.gameTime = samples.get("cruise").t;
		sim.advanceSystem(g.world.system, g.world.gameTime);
		const replayWarmCalls = refreshTraffic();
		// Prime and measure a short 10 Hz window inside every physical phase while
		// both home and inbound candidates and their real arbitration remain active. This includes the
		// cruise replay and terminal contention work that parked startup ticks omit.
		const authorityTickSamples = [];
		for (const [phase, sample] of [...samples].sort(
			(a, b) => a[1].t - b[1].t,
		)) {
			const firstTick = Math.ceil(sample.t * 10 - 1e-8);
			g.world.gameTime = (firstTick - 1) / 10;
			sim.advanceSystem(g.world.system, g.world.gameTime);
			g.updateTrafficAuthority();
			for (let offset = 0; offset < 6; offset++) {
				g.world.gameTime = (firstTick + offset) / 10;
				sim.advanceSystem(g.world.system, g.world.gameTime);
				const started = performance.now();
				g.updateTrafficAuthority();
				authorityTickSamples.push({
					phase,
					ms: performance.now() - started,
				});
			}
		}
		const authorityTickMs = authorityTickSamples.map((sample) => sample.ms);
		const sortedAuthorityTickMs = [...authorityTickMs].sort((a, b) => a - b);
		const authorityP95Ms =
			sortedAuthorityTickMs[Math.ceil(sortedAuthorityTickMs.length * 0.95) - 1];
		const authorityMaxMs = Math.max(...authorityTickMs);

		// The remaining presentation checks watch one route through the real Game
		// integration. Keeping the cache focused avoids unrelated generated actors
		// deciding which frame the named actor enters a shared queue; player
		// contention is injected below.
		g.trafficActors = [actor];
		g.trafficInbound = [];
		g.clearTrafficPresentation();
		g.trafficSystemIndex = g.world.system.record.index;

		const angleBetween = (a, b) =>
			Math.acos(
				Math.max(
					-1,
					Math.min(
						1,
						(a.x * b.x + a.y * b.y + a.z * b.z) /
							(Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z)),
					),
				),
			);
		let worstTurn = null;
		let departureBoundaryRelativeStepKm = Number.POSITIVE_INFINITY;
		let lastLocalDepartureRangeKm = 0;
		let firstCruiseRangeKm = 0;
		const stationRelativeAt = (projection, t, stationId) => {
			const system = sim.makeSystem(g.world.system.record);
			sim.advanceSystem(system, t);
			const body = system.byId.get(stationId);
			if (!body) throw new Error(`missing station ${stationId}`);
			return {
				x: projection.pos.x - body.pos.x,
				y: projection.pos.y - body.pos.y,
				z: projection.pos.z - body.pos.z,
			};
		};
		const movingPhase = new Set([
			"departing",
			"local-departure",
			"cruise",
			"local-approach",
			"arriving",
		]);
		const firstAuthorityTick = Math.ceil(departure * 10);
		let priorTurnProjection = route.projectSystemTrafficActor({
			record: g.world.system.record,
			actor,
			gameTime: firstAuthorityTick / 10,
		});
		for (
			let tick = firstAuthorityTick + 1;
			tick <= firstAuthorityTick + 9_000;
			tick++
		) {
			const t = tick / 10;
			const projected = route.projectSystemTrafficActor({
				record: g.world.system.record,
				actor,
				gameTime: t,
			});
			if (
				movingPhase.has(priorTurnProjection.phase) &&
				movingPhase.has(projected.phase) &&
				priorTurnProjection.nose &&
				projected.nose
			) {
				const angleRad = angleBetween(priorTurnProjection.nose, projected.nose);
				const positionStepKm = Math.hypot(
					projected.pos.x - priorTurnProjection.pos.x,
					projected.pos.y - priorTurnProjection.pos.y,
					projected.pos.z - priorTurnProjection.pos.z,
				);
				// A proximity-stop guidance tick may rotate in place. The interpolation
				// check below promises both translation and attitude, so select its
				// authority correction from a tick that actually carries both.
				if (
					positionStepKm > 1e-6 &&
					(!worstTurn || angleRad > worstTurn.angleRad)
				)
					worstTurn = {
						t,
						angleRad,
						fromPhase: priorTurnProjection.phase,
						toPhase: projected.phase,
					};
			}
			if (
				priorTurnProjection.phase === "departing" &&
				projected.phase === "local-departure"
			) {
				const beforeRel = stationRelativeAt(
					priorTurnProjection,
					t - 0.1,
					actor.homeStationId,
				);
				const afterRel = stationRelativeAt(projected, t, actor.homeStationId);
				departureBoundaryRelativeStepKm = Math.hypot(
					afterRel.x - beforeRel.x,
					afterRel.y - beforeRel.y,
					afterRel.z - beforeRel.z,
				);
			}
			if (projected.phase === "local-departure") {
				const rel = stationRelativeAt(projected, t, actor.homeStationId);
				lastLocalDepartureRangeKm = Math.hypot(rel.x, rel.y, rel.z);
			}
			if (
				priorTurnProjection.phase === "local-departure" &&
				projected.phase === "cruise"
			) {
				const rel = stationRelativeAt(projected, t, actor.homeStationId);
				firstCruiseRangeKm = Math.hypot(rel.x, rel.y, rel.z);
			}
			priorTurnProjection = projected;
			if (projected.phase === "docked-away") break;
		}
		let flyingAttitudeStepRatio = Number.POSITIVE_INFINITY;
		let flyingPositionStepRatio = Number.POSITIVE_INFINITY;
		let flyingAttitudeSteps = [];
		let flyingPositionSteps = [];
		let flyingAttitudeMovingSteps = 0;
		let flyingPositionMovingSteps = 0;
		let flyingPositionMinDirectionDot = -1;
		if (worstTurn && worstTurn.angleRad > 1e-6) {
			const startT = worstTurn.t - 0.1;
			g.world.gameTime = startT;
			sim.advanceSystem(g.world.system, startT);
			const startProjection = route.projectSystemTrafficActor({
				record: g.world.system.record,
				actor,
				gameTime: startT,
			});
			g.world.ship.pos = {
				x: startProjection.pos.x + 100,
				y: startProjection.pos.y,
				z: startProjection.pos.z,
			};
			refreshTraffic();
			await window.__settleTrafficMeshes();
			const contact = g.trafficContacts.get(actor.key);
			const mesh = g.trafficMeshes.get(actor.key);
			if (contact && mesh) {
				// Establish the new authority tick first. The following six samples
				// are six render frames inside that interval; counting the deliberately
				// skipped 0.1 s from `startT` as one frame would measure the probe's
				// time jump rather than presentation smoothness.
				g.world.gameTime = worstTurn.t;
				sim.advanceSystem(g.world.system, g.world.gameTime);
				g.updateTrafficAuthority();
				g.updateTrafficPresentation(g.world.ship.pos);
				const positions = [{ ...contact.pos }];
				const attitudes = [mesh.quaternion.clone()];
				for (let frame = 1; frame <= 6; frame++) {
					g.world.gameTime = worstTurn.t + frame / 60;
					sim.advanceSystem(g.world.system, g.world.gameTime);
					g.updateTrafficAuthority();
					g.updateTrafficPresentation(g.world.ship.pos);
					positions.push({ ...contact.pos });
					attitudes.push(mesh.quaternion.clone());
				}
				flyingAttitudeSteps = attitudes
					.slice(1)
					.map((value, index) => attitudes[index].angleTo(value));
				const positionDeltas = positions.slice(1).map((value, index) => ({
					x: value.x - positions[index].x,
					y: value.y - positions[index].y,
					z: value.z - positions[index].z,
				}));
				flyingPositionSteps = positionDeltas.map((value) =>
					Math.hypot(value.x, value.y, value.z),
				);
				flyingPositionMinDirectionDot = Math.min(
					...positionDeltas.slice(1).map((value, index) => {
						const prior = positionDeltas[index];
						const product =
							Math.hypot(prior.x, prior.y, prior.z) *
							Math.hypot(value.x, value.y, value.z);
						return product > 0
							? (prior.x * value.x + prior.y * value.y + prior.z * value.z) /
									product
							: -1;
					}),
				);
				const spread = (values) => {
					const moving = values.filter((value) => value > 1e-9).length;
					const mean =
						values.reduce((sum, value) => sum + value, 0) / values.length;
					return {
						moving,
						ratio:
							mean > 0 ? Math.max(...values) / mean : Number.POSITIVE_INFINITY,
					};
				};
				const attitudeSpread = spread(flyingAttitudeSteps);
				const positionSpread = spread(flyingPositionSteps);
				flyingAttitudeStepRatio = attitudeSpread.ratio;
				flyingPositionStepRatio = positionSpread.ratio;
				flyingAttitudeMovingSteps = attitudeSpread.moving;
				flyingPositionMovingSteps = positionSpread.moving;
			}
		}

		// A world-space interpolation check cannot catch a pose that is smoothly
		// one authority tick behind a fast-orbiting station. Observe a natural
		// arrival from a station-relative camera and compare the presented contact
		// with the canonical projector at the actual render time. The supplied
		// recording showed the old error as two alternating screen positions.
		let stationFrameMaxErrorKm = Number.POSITIVE_INFINITY;
		const stationFrameSample = samples.get("arriving");
		if (stationFrameSample?.projected.terminalStationId) {
			const stationId = stationFrameSample.projected.terminalStationId;
			const startT = Math.ceil(stationFrameSample.t * 10) / 10 + 0.2;
			g.world.gameTime = startT;
			sim.advanceSystem(g.world.system, startT);
			g.clearTrafficPresentation();
			g.trafficSystemIndex = g.world.system.record.index;
			refreshTraffic();
			stationFrameMaxErrorKm = 0;
			for (let frame = 0; frame < 60; frame++) {
				const t = startT + frame / 60;
				g.world.gameTime = t;
				sim.advanceSystem(g.world.system, t);
				const body = g.world.system.byId.get(stationId);
				const aperture = g.apertureFrameOf(stationId);
				g.world.ship.pos = {
					x: body.pos.x + aperture.axis.x * 4,
					y: body.pos.y + aperture.axis.y * 4,
					z: body.pos.z + aperture.axis.z * 4,
				};
				g.updateTrafficAuthority();
				g.updateTrafficPresentation(g.world.ship.pos);
				const contact = g.trafficContacts.get(actor.key);
				const exact = route.projectSystemTrafficActor({
					record: g.world.system.record,
					actor,
					gameTime: t,
				});
				if (!contact) {
					stationFrameMaxErrorKm = Number.POSITIVE_INFINITY;
					break;
				}
				stationFrameMaxErrorKm = Math.max(
					stationFrameMaxErrorKm,
					Math.hypot(
						contact.pos.x - exact.pos.x,
						contact.pos.y - exact.pos.y,
						contact.pos.z - exact.pos.z,
					),
				);
			}
		}

		const present = async (
			t,
			distanceKm,
			events = [],
			resetVisibility = false,
			resetAuthority = false,
		) => {
			if (resetAuthority) {
				g.trafficPreviousRoutes.clear();
				g.trafficRoutes.length = 0;
				g.trafficCarrierTimeline.length = 0;
				g.trafficBerthCache.clear();
				g.trafficTick = Number.NaN;
			}
			g.trafficPlayerTimeline.length = 0;
			g.trafficPlayerTimeline.push(...events);
			g.world.gameTime = t;
			sim.advanceSystem(g.world.system, t);
			const expected = route.projectSystemTrafficActor({
				record: g.world.system.record,
				actor,
				gameTime: t,
				playerTimeline: events,
			});
			g.world.ship.pos = {
				x: expected.pos.x + distanceKm,
				y: expected.pos.y,
				z: expected.pos.z,
			};
			refreshTraffic();
			g.updateTrafficPresentation(g.world.ship.pos);
			const anchored = g.trafficContacts.get(actor.key);
			if (anchored) {
				const anchor = { ...anchored.pos };
				if (resetVisibility) {
					g.clearTrafficPresentation();
					g.trafficSystemIndex = g.world.system.record.index;
				}
				g.world.ship.pos = {
					x: anchor.x + distanceKm,
					y: anchor.y,
					z: anchor.z,
				};
				refreshTraffic();
			}
			await window.__settleTrafficMeshes();
			g.render(0);
			g.updateCockpit();
			const contact = g.trafficContacts.get(actor.key);
			const mesh = g.trafficMeshes.get(actor.key);
			const liveProjection = g.trafficRoutes.find(
				(item) => item.key === actor.key,
			);
			let attitude = null;
			if (mesh && liveProjection?.nose && liveProjection.up) {
				mesh.updateMatrixWorld(true);
				const e = mesh.matrixWorld.elements;
				const worldForward = { x: -e[8], y: -e[9], z: -e[10] };
				const worldUp = { x: e[4], y: e[5], z: e[6] };
				const cosine = (a, b) =>
					(a.x * b.x + a.y * b.y + a.z * b.z) /
					(Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z));
				attitude = {
					noseDot: cosine(worldForward, liveProjection.nose),
					upDot: cosine(worldUp, liveProjection.up),
				};
			}
			return {
				expectedPhase: expected.phase,
				phase: g.trafficRoutes.find((item) => item.key === actor.key)?.phase,
				contact: contact
					? { id: contact.id, name: contact.name, shipType: contact.shipType }
					: null,
				meshName: mesh?.name ?? null,
				meshAttached: Boolean(mesh?.parent),
				contactCount: g.contacts.filter((item) => item.id === actor.key).length,
				meshCount: [...g.trafficMeshes.keys()].filter(
					(key) => key === actor.key,
				).length,
				scanner: g.scannerContacts.some((item) => item.id === actor.key),
				attitude,
			};
		};

		// Tick-aligned so the exact 10,000 km boundary is not perturbed by the
		// sub-tick prediction error this visibility test is not about.
		const cruiseAt = Math.ceil(samples.get("cruise").t * 10) / 10;
		const cruise = await present(cruiseAt, 100);
		const retained = await present(cruiseAt, 10_000.01);
		const outside = await present(cruiseAt, 12_000.01);
		const absentBand = await present(cruiseAt, 11_000, [], true);
		const boundary = await present(cruiseAt, 10_000);
		const insideAgain = await present(cruiseAt, 100);
		const arrivingSample = samples.get("arriving");
		const clearanceEvent = {
			stationId: destination,
			kind: "clearance",
			fromS: departure,
			toS: departure + 1_000,
			participant: { kind: "player" },
			hull: hull.HULL_SPECS.explorer.env,
		};
		const arrivalAt = arrivingSample.t + 0.2;
		const clearance = await present(
			arrivalAt,
			100,
			[clearanceEvent],
			false,
			true,
		);
		const incompatibleClearance = await present(
			arrivalAt,
			100,
			[{ ...clearanceEvent, hull: hull.HULL_SPECS.carrier.env }],
			false,
			true,
		);
		const laneEvent = {
			stationId: destination,
			kind: "lane",
			fromS: departure,
			toS: arrivalAt + 30,
			participant: { kind: "player" },
			movement: "launch",
		};
		const lane = await present(arrivalAt, 100, [laneEvent], false, true);
		const arriving = await present(arrivalAt, 100, [], false, true);
		const docked = await present(
			samples.get("docked-away").t + 0.2,
			100,
			[],
			false,
			true,
		);
		let returned = null;
		for (
			let t = departure + actor.schedule.awayS;
			t < departure + actor.schedule.awayS + 900;
			t += 0.5
		) {
			const projected = route.projectSystemTrafficActor({
				record: g.world.system.record,
				actor,
				gameTime: t,
			});
			if (projected.phase === "parked-home") {
				returned = { t, berthId: projected.berthId };
				break;
			}
		}
		const returnedLive = returned
			? await present(returned.t, 100, [], false, true)
			: null;

		g.trafficPlayerTimeline.length = 0;
		g.trafficPlayerTimeline.push({
			stationId: actor.homeStationId,
			kind: "lane",
			fromS: -2_000_000,
			toS: -1_000_000,
			participant: { kind: "player" },
			movement: "arrival",
		});
		g.world.gameTime = samples.get("cruise").t;
		g.trafficTick = Number.NaN;
		g.updateTrafficAuthority();
		const retainedPlayerEvents = g.trafficPlayerTimeline.length;

		const planetId = g.world.system.contents.planets[0]?.id;
		if (!planetId) throw new Error("seed 54 produced no planet target");
		g.regime = "normal";
		g.spoolLeftS = 0;
		g.chargeAu = 1;
		g.targetId = planetId;
		g.engageCruise();
		const planetCruise = {
			spoolLeftS: g.spoolLeftS,
			lastExit: g.lastExit,
			detour: g.detour,
		};

		const holdProjection = route.projectSystemTrafficActor({
			record: g.world.system.record,
			actor,
			gameTime: arrivingSample.t,
			playerTimeline: [clearanceEvent],
		});
		const destinationBody = g.world.system.byId.get(destination);
		const destinationStation = sim.stationOf(g.world.system, destination);
		const holdDistance = Math.hypot(
			holdProjection.pos.x - destinationBody.pos.x,
			holdProjection.pos.y - destinationBody.pos.y,
			holdProjection.pos.z - destinationBody.pos.z,
		);
		const throttleAfterOneSecondAt = (rangeKm) => {
			const body = g.world.system.byId.get(destination);
			const frame = g.apertureFrameOf(destination);
			Object.assign(g.world.ship.pos, {
				x: body.pos.x + frame.axis.x * rangeKm,
				y: body.pos.y + frame.axis.y * rangeKm,
				z: body.pos.z + frame.axis.z * rangeKm,
			});
			Object.assign(
				g.world.ship.vel,
				sim.bodyVelocity(g.world.system, destination, g.world.gameTime),
			);
			g.regime = "normal";
			g.spoolLeftS = 0;
			g.detour = null;
			g.dockingComputer.disengage();
			g.dock = {
				phase: "flying",
				stationId: null,
				berthId: null,
				law: null,
			};
			g.throttle = 0;
			g.keys.clearAll();
			g.holdKey("shift");
			g.step(1);
			g.releaseKey("shift");
			return g.throttle;
		};
		const stationThrottle = {
			inside: throttleAfterOneSecondAt(4),
			outside: throttleAfterOneSecondAt(6),
		};

		return {
			stationCount: g.world.system.contents.stations.length,
			coldWarmCalls,
			replayWarmCalls,
			coldActorCount,
			coldStartIndex,
			coldRoutes,
			coldRoutesArePreDeparture,
			coldAttachedMeshes,
			selectedLabelPriority,
			coldLabelsDecluttered,
			coldLabelsStable,
			contextLabelSets,
			coldDrawnLabels: drawnLabelFrames[0],
			navRowIdentity,
			coldBerthCount,
			coldOccupiedCount,
			fullClearance,
			fullPlayerBerth,
			coldLaneAvailable,
			coldClearance,
			coldPlayerBerth,
			warmPlayerReserved,
			warmTrafficConflict,
			trafficAnchorDriftKm,
			parkedAttitudeStepRatio,
			worstAuthorityTurnDeg: worstTurn
				? (worstTurn.angleRad * 180) / Math.PI
				: null,
			worstAuthorityTurnPhases: worstTurn
				? [worstTurn.fromPhase, worstTurn.toPhase]
				: null,
			departureBoundaryRelativeStepKm,
			lastLocalDepartureRangeKm,
			firstCruiseRangeKm,
			trafficStationExclusionKm: traffic.TRAFFIC_STATION_EXCLUSION_KM,
			flyingAttitudeStepRatio,
			flyingPositionStepRatio,
			flyingAttitudeSteps,
			flyingPositionSteps,
			flyingAttitudeMovingSteps,
			flyingPositionMovingSteps,
			flyingPositionMinDirectionDot,
			stationFrameMaxErrorKm,
			maxWarmTicksPerCall,
			settledBerths,
			duplicateSettledBerths,
			authorityP95Ms,
			authorityMaxMs,
			authorityTickMs,
			authorityTickSamples,
			actor: {
				key: actor.key,
				name: g.drawnName(actor),
				hull: actor.hullId,
				home: actor.homeStationId,
			},
			destination,
			phases: [...samples.keys()],
			sampleTimes: Object.fromEntries(
				[...samples].map(([phase, sample]) => [phase, sample.t]),
			),
			cruise,
			retained,
			outside,
			absentBand,
			boundary,
			insideAgain,
			clearance,
			incompatibleClearance,
			lane,
			arriving,
			docked,
			returned,
			returnedLive,
			retainedPlayerEvents,
			planetCruise,
			holdDistance,
			stationThrottle,
			stationRadius:
				station.STATION_GEOMETRY[destinationStation.type].coreRadiusKm,
			...(() => {
				const stationId = destination;
				const frame = g.apertureFrameOf(stationId);
				const berthId = g.berthIdsOfStation(stationId)[0];
				g.trafficWarmIndex = g.trafficActors.length + g.trafficInbound.length;
				g.trafficRoutes.length = 0;
				g.trafficRoutes.push({
					...holdProjection,
					terminalStationId: stationId,
					phase: "launch-queued",
					laneRequest: {
						participant: { kind: "carrier", key: actor.key },
						readyAt: g.world.gameTime - 1,
						kind: "launch",
					},
				});
				g.playerLaneRequests.set(stationId, {
					readyAt: g.world.gameTime,
					movement: "launch",
				});
				const playerBeatsOlderQueuedLaunch = g.playerWinsTrafficLane(
					stationId,
					g.world.gameTime,
					"launch",
				);
				g.trafficRoutes[0] = {
					...g.trafficRoutes[0],
					phase: "docked-away",
				};
				const playerIgnoresSettledLaneHistory = g.playerWinsTrafficLane(
					stationId,
					g.world.gameTime,
					"launch",
				);
				const activeRoute = {
					...holdProjection,
					terminalStationId: stationId,
					phase: "departing",
					apertureBusyUntilS: g.world.gameTime + 60,
				};
				g.trafficRoutes.length = 0;
				g.trafficRoutes.push(activeRoute);
				g.dock = {
					phase: "flying",
					stationId: null,
					berthId: null,
					law: null,
				};
				g.dockingStates.set(stationId, {
					clearance: { kind: "granted", expiresAtS: g.world.gameTime + 60 },
					hostile: false,
					hostileUntilS: null,
					berthId,
				});
				g.resolveCrossing(stationId, frame, {
					rel: {
						x: frame.axis.x * (frame.planeKm + 1e-6),
						y: frame.axis.y * (frame.planeKm + 1e-6),
						z: frame.axis.z * (frame.planeKm + 1e-6),
					},
					vRel: {
						x: frame.axis.x * -0.05,
						y: frame.axis.y * -0.05,
						z: frame.axis.z * -0.05,
					},
					nose: {
						x: -frame.axis.x,
						y: -frame.axis.y,
						z: -frame.axis.z,
					},
					up: docking.slotBasis(frame).up,
				});
				const playerArrivalGuard = {
					docked: g.lastEntry?.docked,
					laneBlocked: g.lastEntry?.laneBlocked,
					damage: g.lastEntry?.damage,
					dockPhase: g.dock.phase,
				};
				g.dock = {
					phase: "docked",
					stationId,
					berthId,
					law: null,
				};
				g.playerLaneRequests.clear();
				const launched = g.launch();
				const refusedLaunch = {
					launched,
					dockPhase: g.dock.phase,
					requestCount: g.playerLaneRequests.size,
					holding: Boolean(g.launchHold),
				};
				g.berthOccupancy.set(stationId, new Set([berthId]));
				g.clearTrafficPresentation();
				const staleOccupancyCleared = g.berthOccupancy.size === 0;
				g.trafficSystemIndex = g.world.system.record.index;
				g.trafficActors = [];
				g.trafficTick = 42;
				g.render(0);
				const renderLeavesAuthorityAlone = g.trafficTick === 42;
				return {
					playerBeatsOlderQueuedLaunch,
					playerIgnoresSettledLaneHistory,
					playerArrivalGuard,
					refusedLaunch,
					staleOccupancyCleared,
					renderLeavesAuthorityAlone,
				};
			})(),
		};
	});

	check(
		"fixture has alternatives and never selects the home station",
		result.stationCount >= 2 &&
			result.destination &&
			result.destination !== result.actor.home,
		JSON.stringify(result),
	);
	for (const phase of [
		"departing",
		"local-departure",
		"cruise",
		"local-approach",
		"arriving",
		"docked-away",
	])
		check(`route reaches ${phase}`, result.phases.includes(phase));
	check(
		"local flight and cruise are live scanner contacts",
		result.cruise.contact?.id === result.actor.key &&
			result.cruise.scanner &&
			result.cruise.meshAttached,
		JSON.stringify(result.cruise),
	);
	check(
		"materialization uses a 10,000/12,000 km visibility hysteresis",
		result.retained.contact?.id === result.actor.key &&
			result.retained.meshAttached &&
			!result.outside.contact &&
			!result.outside.meshAttached &&
			!result.absentBand.contact &&
			result.boundary.contact?.id === result.actor.key &&
			result.boundary.meshAttached,
		JSON.stringify({
			retained: result.retained,
			outside: result.outside,
			absentBand: result.absentBand,
			boundary: result.boundary,
		}),
	);
	check(
		"repeated crossings retain one contact, mesh, name, and hull",
		result.insideAgain.contact?.name === result.actor.name &&
			result.insideAgain.contact?.shipType === result.actor.hull &&
			result.insideAgain.contactCount === 1 &&
			result.insideAgain.meshCount === 1,
		JSON.stringify(result.insideAgain),
	);
	check(
		"settled generated actors never share a berth",
		result.duplicateSettledBerths.length === 0,
		JSON.stringify({
			settledBerths: result.settledBerths,
			duplicates: result.duplicateSettledBerths,
		}),
	);
	check(
		"cold route replay is split across fixed-budget presentation calls",
		result.replayWarmCalls > 1 &&
			result.replayWarmCalls <= 2_000 &&
			result.maxWarmTicksPerCall > 0 &&
			result.maxWarmTicksPerCall <= 100,
		JSON.stringify({
			calls: result.replayWarmCalls,
			actors: result.coldActorCount,
			start: result.coldStartIndex,
			maxTicks: result.maxWarmTicksPerCall,
		}),
	);
	check(
		"cold authority shows only never-departed parked occupancy before replay finishes",
		result.coldRoutes.length > 0 &&
			result.coldRoutesArePreDeparture === true &&
			result.coldRoutes.every(
				(projection) =>
					projection.phase === "parked-home" && projection.berthId,
			) &&
			result.coldOccupiedCount ===
				result.coldRoutes.filter(
					(projection) => projection.stationId === "station-trade",
				).length &&
			result.coldAttachedMeshes === result.coldOccupiedCount,
		JSON.stringify({
			berths: result.coldBerthCount,
			occupied: result.coldOccupiedCount,
			routes: result.coldRoutes,
			preDeparture: result.coldRoutesArePreDeparture,
			attachedMeshes: result.coldAttachedMeshes,
		}),
	);
	check(
		"a cold station keeps the visitor berth free and grants it (#277)",
		result.coldOccupiedCount === result.coldBerthCount - 1 &&
			result.coldClearance?.kind === "granted" &&
			Boolean(result.coldPlayerBerth) &&
			!result.warmTrafficConflict,
		JSON.stringify({
			berths: result.coldBerthCount,
			occupied: result.coldOccupiedCount,
			laneAvailable: result.coldLaneAvailable,
			clearance: result.coldClearance,
			playerBerth: result.coldPlayerBerth,
			warmTrafficConflict: result.warmTrafficConflict,
		}),
	);
	check(
		"a truthful full station queues the player without inventing a reservation",
		result.fullClearance?.kind === "queued" &&
			// The position is the occupancy the allocator was handed, so a full
			// station's reply is its capacity. Asserting the kind alone would pass a
			// queue that named any number at all.
			result.fullClearance.position === result.coldBerthCount &&
			!result.fullPlayerBerth,
		JSON.stringify({
			berths: result.coldBerthCount,
			clearance: result.fullClearance,
			playerBerth: result.fullPlayerBerth,
		}),
	);
	check(
		"selected label wins while overlapping context stays stably decluttered",
		result.selectedLabelPriority === true &&
			result.coldLabelsDecluttered === true &&
			result.coldLabelsStable === true,
		JSON.stringify({
			selectedLabelPriority: result.selectedLabelPriority,
			decluttered: result.coldLabelsDecluttered,
			stable: result.coldLabelsStable,
			context: result.contextLabelSets,
			drawn: result.coldDrawnLabels,
		}),
	);
	check(
		"settled Traffic stays attached between 10 Hz authority ticks",
		result.trafficAnchorDriftKm < 0.01,
		JSON.stringify({ driftKm: result.trafficAnchorDriftKm }),
	);
	check(
		"parked Traffic follows berth rotation without authority-tick attitude snaps",
		result.parkedAttitudeStepRatio < 1.2,
		JSON.stringify({ maxToMeanStep: result.parkedAttitudeStepRatio }),
	);
	check(
		"flying Traffic spreads authority course corrections across render frames",
		(result.worstAuthorityTurnDeg ?? 0) > 0.1 &&
			result.flyingAttitudeMovingSteps >= 4 &&
			result.flyingPositionMovingSteps >= 4 &&
			result.flyingAttitudeStepRatio < 1.5 &&
			result.flyingPositionStepRatio < 2.5 &&
			result.flyingPositionMinDirectionDot > 0.95,
		JSON.stringify({
			authorityTurnDeg: result.worstAuthorityTurnDeg,
			phases: result.worstAuthorityTurnPhases,
			attitudeMovingSteps: result.flyingAttitudeMovingSteps,
			positionMovingSteps: result.flyingPositionMovingSteps,
			attitudeMaxToMeanStep: result.flyingAttitudeStepRatio,
			positionMaxToMeanStep: result.flyingPositionStepRatio,
			positionMinDirectionDot: result.flyingPositionMinDirectionDot,
		}),
	);
	check(
		"Traffic attitude changes by at most 3 degrees per 10 Hz authority tick",
		result.worstAuthorityTurnDeg > 0 && result.worstAuthorityTurnDeg <= 3,
		JSON.stringify({
			degrees: result.worstAuthorityTurnDeg,
			phases: result.worstAuthorityTurnPhases,
		}),
	);
	check(
		"launch hands off to local departure in the same station-relative frame",
		result.departureBoundaryRelativeStepKm < 0.25,
		JSON.stringify({ stepKm: result.departureBoundaryRelativeStepKm }),
	);
	check(
		"Traffic remains in local flight until outside the station exclusion bubble",
		result.lastLocalDepartureRangeKm >=
			result.trafficStationExclusionKm - 0.2 &&
			result.firstCruiseRangeKm >= result.trafficStationExclusionKm,
		JSON.stringify({
			lastLocalKm: result.lastLocalDepartureRangeKm,
			firstCruiseKm: result.firstCruiseRangeKm,
			exclusionKm: result.trafficStationExclusionKm,
		}),
	);
	check(
		"held throttle keys use fine control inside the station exclusion bubble",
		Math.abs(result.stationThrottle.inside - 0.1) < 1e-9 &&
			Math.abs(result.stationThrottle.outside - 1) < 1e-9,
		JSON.stringify(result.stationThrottle),
	);
	check(
		"station-relative Traffic never falls one orbital authority tick behind",
		result.stationFrameMaxErrorKm < 0.025,
		JSON.stringify({ maxErrorKm: result.stationFrameMaxErrorKm }),
	);
	check(
		"Navigation updates a changing range without replacing or defocusing its row",
		result.navRowIdentity.present &&
			result.navRowIdentity.sameNode &&
			result.navRowIdentity.focusRetained &&
			result.navRowIdentity.textChanged,
		JSON.stringify(result.navRowIdentity),
	);
	check(
		"representative warm 10 Hz Traffic authority stays inside one 60 Hz frame at p95",
		result.authorityP95Ms < 1000 / 60,
		JSON.stringify({
			p95Ms: result.authorityP95Ms,
			maxMs: result.authorityMaxMs,
			phases: Object.fromEntries(
				result.authorityTickSamples.map((sample) => [sample.phase, true]),
			),
		}),
	);
	check(
		"an incompatible player request does not block a fitting Traffic berth",
		result.incompatibleClearance.phase === "arriving",
		JSON.stringify(result.incompatibleClearance),
	);
	check(
		"explicit player events delay Traffic through shared queue arbitration",
		result.clearance.phase === "clearance-queued" &&
			result.lane.phase === "lane-queued" &&
			result.arriving.phase === "arriving",
		JSON.stringify({
			clearance: result.clearance,
			lane: result.lane,
			arriving: result.arriving,
		}),
	);
	check(
		"Traffic hold remains outside destination geometry",
		result.holdDistance > result.stationRadius,
		JSON.stringify({
			holdDistance: result.holdDistance,
			stationRadius: result.stationRadius,
		}),
	);
	check(
		"arrival reserves a berth without duplicating presentation",
		result.docked.phase === "docked-away" &&
			result.docked.contactCount === 1 &&
			result.docked.meshCount === 1 &&
			result.docked.meshAttached,
		JSON.stringify(result.docked),
	);
	check(
		"parked Traffic meshes preserve the projected nose and roll",
		result.docked.attitude?.noseDot > 0.999 &&
			result.docked.attitude?.upDot > 0.999,
		JSON.stringify(result.docked.attitude),
	);
	check(
		"a settled actor retains its own occupied berth",
		result.returned?.berthId &&
			result.returnedLive?.phase === "parked-home" &&
			result.returnedLive.contact?.id === result.actor.key,
		JSON.stringify({
			returned: result.returned,
			live: result.returnedLive,
		}),
	);
	check(
		"completed player arbitration history is pruned beyond the replay horizon",
		result.retainedPlayerEvents === 0,
		JSON.stringify({ retainedPlayerEvents: result.retainedPlayerEvents }),
	);
	check(
		"planet targets preserve pre-#266 cruise without station-only detours",
		result.planetCruise.spoolLeftS > 0 &&
			!result.planetCruise.lastExit.startsWith("detour unavailable") &&
			result.planetCruise.detour === null,
		JSON.stringify(result.planetCruise),
	);
	check(
		"an older queued Traffic launch wins the live player lane check",
		result.playerBeatsOlderQueuedLaunch === false,
		JSON.stringify({
			playerBeatsOlderQueuedLaunch: result.playerBeatsOlderQueuedLaunch,
		}),
	);
	check(
		"settled route history is not a live Transit-lane contender",
		result.playerIgnoresSettledLaneHistory === true,
		JSON.stringify({
			playerIgnoresSettledLaneHistory: result.playerIgnoresSettledLaneHistory,
		}),
	);
	check(
		"a real player crossing yields to an active Traffic lane",
		result.playerArrivalGuard.docked === false &&
			result.playerArrivalGuard.laneBlocked === true &&
			result.playerArrivalGuard.damage === 0 &&
			result.playerArrivalGuard.dockPhase === "flying",
		JSON.stringify(result.playerArrivalGuard),
	);
	check(
		"a refused player launch keeps one actionable lane request",
		result.refusedLaunch.launched === false &&
			result.refusedLaunch.dockPhase === "docked" &&
			result.refusedLaunch.requestCount === 1 &&
			result.refusedLaunch.holding === true,
		JSON.stringify(result.refusedLaunch),
	);
	check(
		"system cleanup drops stale berth occupancy before warm-up",
		result.staleOccupancyCleared === true,
		JSON.stringify({ staleOccupancyCleared: result.staleOccupancyCleared }),
	);
	check(
		"rendering presentation does not advance Traffic authority",
		result.renderLeavesAuthorityAlone === true,
		JSON.stringify({
			renderLeavesAuthorityAlone: result.renderLeavesAuthorityAlone,
		}),
	);
	const block = await page.evaluate(async () => {
		const g = window.__seelite;
		const sim = await import("/src/sim.ts");
		const W = await import("/src/world-state.ts");
		g.world = sim.makeWorldAtSystem(47, 2);
		g.commerceWorld = W.newWorld(g.world.seed);
		g.clearTrafficPresentation();
		g.trafficSystemIndex = -1;
		let longestMs = 0;
		let last = performance.now();
		const beat = setInterval(() => {
			const now = performance.now();
			longestMs = Math.max(longestMs, now - last);
			last = now;
		}, 4);
		await new Promise((done) => setTimeout(done, 100));
		longestMs = 0;
		last = performance.now();
		const started = last;
		g.updateTrafficAuthority();
		const arrivalMs = performance.now() - started;
		const pending = g.shipmentSelection !== null;
		while (g.shipmentSelection)
			await new Promise((done) => setTimeout(done, 20));
		const chosenMs = performance.now() - started;
		await new Promise((done) => setTimeout(done, 20));
		clearInterval(beat);
		const armed = g.commerceWorld.galaxies[0].missingShipments.length;
		const before = performance.now();
		W.reserveMissingShipment(
			W.newWorld(g.world.seed),
			g.world.system.record,
			g.trafficActors,
		);
		const onMainThreadMs = performance.now() - before;
		const round = (ms) => Math.round(ms);
		return {
			pending,
			armed,
			longestBlockBeforeMs: round(onMainThreadMs),
			longestBlockAfterMs: round(longestMs),
			arrivalCallMs: round(arrivalMs),
			chosenAfterMs: round(chosenMs),
		};
	});
	console.log(`shipment arrival main-thread block: ${JSON.stringify(block)}`);
	check(
		"an arrival arms an incident without blocking on the selection",
		block.pending &&
			block.armed === 1 &&
			block.longestBlockAfterMs < block.longestBlockBeforeMs / 2,
		JSON.stringify(block),
	);
	const loss = await page.evaluate(async () => {
		const g = window.__seelite;
		const sim = await import("/src/sim.ts");
		const W = await import("/src/world-state.ts");
		g.world = sim.makeWorldAtSystem(47, 2);
		g.commerceWorld = W.newWorld(g.world.seed);
		g.clearTrafficPresentation();
		g.trafficSystemIndex = -1;
		g.updateTrafficAuthority();
		while (g.shipmentSelection)
			await new Promise((done) => setTimeout(done, 50));
		const row =
			g.commerceWorld.galaxies[g.world.system.record.galaxy]
				.missingShipments[0];
		if (!row) throw new Error("local entry did not reserve a shipment");
		const key = row.binding.key;
		const control = g.trafficActors.find((a) => a.key !== key).key;
		const before = g.trafficOperational(key);
		const pilotState = () =>
			JSON.stringify(
				[g.commander, g.ladders, g.ladderPending],
				(_key, value) => (typeof value === "bigint" ? value.toString() : value),
			);
		const pilotBefore = pilotState();
		sim.advanceWorldClock(g.world, row.binding.lossAtS - g.world.gameTime);
		g.updateTrafficAuthority();
		const once = g.commerceWorld.galaxies[row.binding.galaxy];
		const episode = once.episodes[key];
		const absent =
			!g.trafficOperational(key) &&
			!g.flyingTraffic().some((a) => a.key === key) &&
			!g.trafficRoutes.some((r) => r.key === key);
		sim.advanceWorldClock(g.world, 1);
		g.updateTrafficAuthority();
		return {
			before,
			pilotUnchanged: pilotBefore === pilotState(),
			absent,
			lost: once.missingShipments[0].phase,
			cause: episode.initiating.cause,
			once:
				JSON.stringify(episode) ===
				JSON.stringify(
					g.commerceWorld.galaxies[row.binding.galaxy].episodes[key],
				),
			control: g.trafficOperational(control),
			clock: g.world.gameTime > row.binding.lossAtS,
		};
	});
	check(
		"the game clock removes one distant shipment while unrelated traffic continues",
		loss.before &&
			loss.pilotUnchanged &&
			loss.absent &&
			loss.lost === "lost" &&
			loss.once &&
			loss.control &&
			loss.clock &&
			loss.cause.playerRole === "none",
		JSON.stringify(loss),
	);
	const nearby = await page.evaluate(async () => {
		const g = window.__seelite;
		const sim = await import("/src/sim.ts");
		const W = await import("/src/world-state.ts");
		const shipment = await import("/src/missing-shipment.ts");
		g.world = sim.makeWorldAtSystem(47, 2);
		g.commerceWorld = W.newWorld(g.world.seed);
		g.trafficSystemIndex = -1;
		g.updateTrafficAuthority();
		while (g.shipmentSelection)
			await new Promise((done) => setTimeout(done, 50));
		const row = g.commerceWorld.galaxies[0].missingShipments[0];
		const actor = g.trafficActors.find((a) => a.key === row.binding.key);
		g.world.ship.pos = shipment.replayMissingShipment(
			g.world.system.record,
			actor,
			row.binding,
			row.binding.lossAtS,
		).pos;
		sim.advanceWorldClock(g.world, row.binding.lossAtS);
		g.updateTrafficAuthority();
		return {
			cancelled: !g.commerceWorld.galaxies[0].missingShipments[0],
			operational: g.trafficOperational(actor.key),
			noEpisode: !g.commerceWorld.galaxies[0].episodes[actor.key],
		};
	});
	check(
		"a nearby pilot cancels the loss without destroying the freighter",
		nearby.cancelled && nearby.operational && nearby.noEpisode,
		JSON.stringify(nearby),
	);
	for (const field of ["trafficEngagements", "trafficContacts"]) {
		const retained = await page.evaluate(async (field) => {
			const g = window.__seelite;
			const sim = await import("/src/sim.ts");
			const W = await import("/src/world-state.ts");
			const shipment = await import("/src/missing-shipment.ts");
			g.world = sim.makeWorldAtSystem(47, 2);
			g.commerceWorld = W.newWorld(g.world.seed);
			g.clearTrafficPresentation();
			g.trafficSystemIndex = -1;
			g.updateTrafficAuthority();
			while (g.shipmentSelection)
				await new Promise((done) => setTimeout(done, 50));
			const row = g.commerceWorld.galaxies[0].missingShipments[0];
			const actor = g.trafficActors.find((a) => a.key === row.binding.key);
			const pos = shipment.replayMissingShipment(
				g.world.system.record,
				actor,
				row.binding,
				row.binding.lossAtS,
			).pos;
			const { TRAFFIC_DEMATERIALIZE_KM: radius } = await import(
				"/src/station-traffic.ts"
			);
			g.world.ship.pos = { ...pos, x: pos.x + radius * 2 };
			g.trafficEngagements.clear();
			g.trafficContacts.clear();
			g[field].set(actor.key, {});
			sim.advanceWorldClock(g.world, row.binding.lossAtS);
			g.advanceShipmentClock();
			const galaxy = g.commerceWorld.galaxies[row.binding.galaxy];
			const carrier = galaxy.missingShipments.find(
				(item) => item.binding.key === actor.key,
			);
			return {
				distant: g.world.ship.pos.x - pos.x > radius,
				phase: carrier?.phase,
				cancelled: !carrier,
				operational: g.trafficOperational(actor.key),
				episode: !!galaxy.episodes[actor.key],
			};
		}, field);
		if (field === "trafficEngagements") {
			check(
				"a distant engaged carrier cancels the loss and keeps flying",
				retained.distant &&
					retained.cancelled &&
					retained.operational &&
					!retained.episode,
				JSON.stringify(retained),
			);
		} else {
			check(
				"a distant display contact alone does not prevent the scheduled loss",
				retained.distant &&
					retained.phase === "lost" &&
					!retained.operational &&
					retained.episode,
				JSON.stringify(retained),
			);
		}
	}
	await page.close();
	const freightPage = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(freightPage);
	await loadFreightProbe(freightPage, ORIGIN, check);
} finally {
	await browser.close();
}
exit();
