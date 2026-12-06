/** Installs `window.__dest`, the page-side rigs the destination measurement drives. */
export async function installDestinationHooks() {
	const g = window.__seelite;
	const dt = g.units.MAX_DT;
	const frame = () => {
		g.step(dt);
		g.render(dt);
	};
	const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
	const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
	const len = (a) => Math.hypot(a.x, a.y, a.z);
	const unit = (a) => {
		const l = len(a) || 1;
		return { x: a.x / l, y: a.y / l, z: a.z / l };
	};
	const scale = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });

	const law = await import("/src/legal.ts");
	const engagement = await import("/src/traffic-engagement.ts");
	const standing = await import("/src/carrier-standing.ts");
	const trafficModule = await import("/src/station-traffic.ts");
	const distress = await import("/src/distress.ts");
	const { frameAcross } = await import("/src/vec3.ts");

	window.__dest = {
		dt,
		frame,
		state() {
			const record = g.commanderRecord();
			return {
				system: g.world.system.record.index,
				systemName: g.world.system.record.name,
				phase: g.dockPhase,
				stationId: g.dock.stationId,
				credits: g.commander.credits,
				hold: { ...g.commander.cargo },
				holdT: g.commander.loadout
					? Object.keys(g.commander.loadout).length
					: 0,
				rungs: g.rungs(),
				banked: { ...record.ladders?.banked },
				computer: g.hasDockingComputer,
				standing: g.legalStanding(),
				gameTime: g.world.gameTime,
				requests: Object.values(record.requests?.byId ?? {}).map((r) => ({
					id: r.terms.id,
					family: r.terms.family,
					status: r.status,
					reason: r.outcomeReason ?? null,
				})),
			};
		},
		equipment(slot) {
			g.setHeadLook("forward");
			g.stationConsoleTab = "Equipment";
			g.outfittingSlot = slot;
			g.outfittingCandidate = "";
			g.stationConsoleRevision++;
			g.updateCockpit();
			const screen = g.stationConsoleState();
			const rows = (screen.outfitting?.stock ?? []).map((candidate) => ({
				id: candidate.id,
				kind: candidate.row?.kind ?? null,
				size: candidate.row?.size ?? null,
				grade: candidate.row?.grade ?? null,
				priceCr: candidate.row?.priceCr ?? null,
				locked: candidate.locked ? { ...candidate.locked } : null,
			}));
			return { tab: screen.tab, slot, rows };
		},
		async derelictPlan(limit) {
			const { derelictSlots, derelictNextLossAt } = await import(
				"/src/derelict-slots.ts"
			);
			const { generateContents } = await import("/src/system.ts");
			const { salvageTargetsOf } = await import("/src/salvage-jobs.ts");
			const record = g.world.system.record;
			const systems = g.world.galaxy.systems
				.filter((s) => s.galaxy === record.galaxy)
				.map((s) => ({
					record: s,
					dist: len(sub(s.pos, record.pos)),
				}))
				.filter((s) => s.dist <= 7)
				.sort((a, b) => a.dist - b.dist)
				.slice(0, limit);
			const candidates = [];
			for (const { record: system, dist } of systems)
				for (const slot of derelictSlots(system.index, system.government))
					candidates.push({
						systemIndex: system.index,
						systemName: system.name,
						dist,
						slotKey: slot.key,
						at: derelictNextLossAt(system.seed, slot.key, g.world.gameTime),
					});
			candidates.sort((a, b) => a.at - b.at);
			const nearest = candidates[0] ?? null;
			return {
				now: g.world.gameTime,
				systemsSearched: systems.length,
				candidates: candidates.slice(0, 3),
				nearest,
				live: salvageTargetsOf(
					g.commerceWorld,
					g.world.system,
					g.world.gameTime,
				).length,
			};
		},
		async salvageHome(slotKey) {
			const { salvageTargetsOf } = await import("/src/salvage-jobs.ts");
			const targets = salvageTargetsOf(
				g.commerceWorld,
				g.world.system,
				g.world.gameTime,
			);
			const hit = targets.find((t) => t.slotKey === slotKey) ?? null;
			if (!hit) return { target: null, stationId: null };
			const station = g.world.system.contents.stations.find((s) =>
				hit.homeStationKey.endsWith(`:${s.localCarrierId}`),
			);
			return {
				stationId: station?.id ?? null,
				stationName: station?.name ?? null,
				target: {
					slotKey: hit.slotKey,
					instanceOrdinal: hit.instanceOrdinal,
					lostAt: hit.lostAt,
					containers: hit.containers.map((c) => ({
						kind: c.kind,
						id: c.id,
						left: c.left,
					})),
				},
			};
		},
		async wreckScoop(slotKey, containerId) {
			const { tetherPose } = await import("/src/derelict.ts");
			const { LEGACY_MODULES } = await import("/src/module-identities.ts");
			const g2 = window.__seelite;
			const wreck = g2.derelictsAt().find((w) => w.key === slotKey);
			if (!wreck) return { found: false };
			const log = [];
			for (let tether = 0; tether < 5; tether++) {
				const pose = tetherPose(wreck.pose, tether);
				g2.world.ship.pos = { ...pose.pos };
				g2.world.ship.vel = { ...pose.vel };
				g2.throttle = 0;
				for (let i = 0; i < 30; i++) g2.stepDerelictScoops(dt);
				log.push({
					tether,
					hold: { ...g2.commander.cargo },
					energy: Math.round(g2.condition.energy),
					exit: g2.lastExit ?? null,
				});
				if (
					(g2.commander.cargo[containerId] ?? 0) > 0 ||
					(g2.commander.recoveredFittings ?? []).length > 0
				)
					break;
			}
			const carried = (g2.commander.recoveredFittings ?? [])
				.map((item) => item.module ?? item.id)
				.filter(Boolean);
			const wanted = LEGACY_MODULES[containerId] ?? containerId;
			const after = g2.derelictsAt().find((w) => w.key === slotKey);
			return {
				found: true,
				hold: { ...g2.commander.cargo },
				log,
				recovered: carried,
				left: (after?.row?.containers ?? []).map((c) => ({
					id: c.id,
					left: c.left,
				})),
				reached:
					(g2.commander.cargo[containerId] ?? 0) > 0 ||
					carried.includes(wanted) ||
					(after?.row?.containers ?? []).some(
						(c) => c.id === containerId && c.left === 0,
					),
			};
		},
		async dock(stationId) {
			const g2 = window.__seelite;
			const { migrateEquipment, equipmentNames } = await import(
				"/src/loadout.ts"
			);
			if (!g2.world.system.contents.stations.some((st) => st.id === stationId))
				return {
					phase: g2.dockPhase,
					stationId: g2.dockedAt,
					missing: true,
					system: g2.world.system.record.index,
				};
			const fitComputer = () => {
				if (g2.hasDockingComputer) return;
				g2.commander = {
					...g2.commander,
					loadout: {
						...migrateEquipment(g2.commander.hull, [
							...equipmentNames(g2.commander.loadout ?? {}),
							g2.dockingComputerName,
						]).loadout,
						...Object.fromEntries(
							Object.entries(g2.commander.loadout ?? {}).filter(
								([, m]) => m.module === "cargo-scoop",
							),
						),
					},
				};
			};
			const place = async () => {
				const snap = g2.dockingSnapshot(stationId);
				await window.__viewAlongAxis(stationId, snap.planeKm + 4.5, {
					comoving: true,
				});
			};
			for (let i = 0; i < 900 && g2.dockPhase !== "flying"; i++) {
				if (g2.dockPhase === "docked") g2.launch();
				g2.skipDockTraversal();
				g2.step(1 / 60);
			}
			if (g2.dockPhase !== "flying")
				return { phase: g2.dockPhase, stationId: g2.dockedAt, stuck: true };
			await place();
			g2.targetId = stationId;
			let refusal = null;
			for (let attempt = 0; attempt < 60; attempt++) {
				if (g2.dockPhase === "docked") break;
				const requested = g2.requestDockingClearance();
				refusal = requested.state?.clearance ?? null;
				if (refusal?.kind === "granted") break;
				for (let i = 0; i < 60; i++) g2.step(1 / 60);
				if (attempt % 10 === 9) await place();
			}
			if (refusal?.kind === "granted") {
				fitComputer();
				if (!g2.dockingComputer.engaged) g2.toggleDockingComputer();
				for (let i = 0; i < 60 * 240; i++) {
					g2.step(1 / 60);
					const now = g2.dockingSnapshot(stationId);
					if (now.dockPhase === "docked") break;
					if (now.dockPhase === "flying" && !now.computerEngaged) {
						if (!now.grantLive) g2.requestDockingClearance();
						fitComputer();
						if (!g2.dockingComputer.engaged) g2.toggleDockingComputer();
					}
				}
			}
			g2.setHeadLook("forward");
			g2.updateCockpit();
			return {
				phase: g2.dockPhase,
				stationId: g2.dockedAt,
				refusal: refusal?.kind === "granted" ? null : refusal,
			};
		},
		relayBeside(km) {
			for (let i = 0; i < 3600 && g.dockPhase !== "flying"; i++) {
				if (g.dockPhase === "docked") g.launch();
				g.skipDockTraversal();
				g.step(1 / 60);
			}
			if (g.dockPhase !== "flying")
				throw new Error(`could not leave the dock (${g.dockPhase})`);
			g.dropOut("measure-destination");
			g.encounter = null;
			frame();
			const r = g.relayReadout();
			g.targetId = r.view.key;
			g.world.ship.pos = {
				x: r.view.pos.x + km,
				y: r.view.pos.y,
				z: r.view.pos.z,
			};
			g.world.ship.vel = { ...r.view.vel };
			g.throttle = 0;
			g.setAttitude({ x: -1, y: 0, z: 0 }, g.shipUp());
			g.setHeadLook("forward");
			for (let i = 0; i < 10; i++) frame();
			return {
				condition: g.relayReadout().view.condition,
				key: r.view.key,
			};
		},
		shootRelay(maxSteps) {
			const r0 = g.relayReadout();
			g.targetId = r0.view.key;
			g.holdKey(" ");
			let steps = 0;
			for (; steps < maxSteps; steps++) {
				const r = g.relayReadout();
				if (r.view.condition !== "operational") break;
				const p = g.world.ship.pos;
				const t = r.view.pos;
				g.setAttitude({ x: t.x - p.x, y: t.y - p.y, z: t.z - p.z }, g.shipUp());
				frame();
			}
			g.releaseKey(" ");
			return {
				steps,
				condition: g.relayReadout().view.condition,
				key: r0.view.key,
			};
		},
		killShip() {
			setTimeout(() => g.takeDamage(1e6, "fore", "measure-destination"), 0);
			return true;
		},
		warmTraffic(maxFrames) {
			for (let i = 0; i < maxFrames; i++) {
				frame();
				if (
					Number.isFinite(g.trafficTick) &&
					g.trafficWarmIndex >= g.trafficCandidates().length &&
					g.trafficRoutes.length > 0
				)
					return {
						ready: true,
						frames: i,
						warm: g.trafficWarmIndex,
						candidates: g.trafficCandidates().length,
						routes: g.trafficRoutes.length,
					};
			}
			return {
				ready: false,
				frames: maxFrames,
				warm: g.trafficWarmIndex,
				candidates: g.trafficCandidates().length,
				routes: g.trafficRoutes.length,
				tick: g.trafficTick,
			};
		},
		witnessSearch(want, maxSeconds) {
			const REFRESH = 100;
			const record = g.world.system.record;
			const tally = {
				carriers: 0,
				armed: 0,
				leg: 0,
				standing: 0,
				untetherable: 0,
				noStation: 0,
				distance: 0,
			};
			const scan = () => {
				for (const route of g.trafficRoutes) {
					if (!g.trafficContacts.has(route.key)) continue;
					tally.carriers++;
					const actor = g.trafficActors.find((a) => a.key === route.key);
					if (!actor) continue;
					if (engagement.ARMED_TRAFFIC_HULLS.has(actor.hullId) !== want.armed) {
						tally.armed++;
						continue;
					}
					if (
						!new Set(["local-departure", "local-approach"]).has(route.phase)
					) {
						tally.leg++;
						continue;
					}
					const { instanceOrdinal } = g.carrierCondition(route.key);
					const now = standing.carrierStanding(
						record.seed,
						route.key,
						instanceOrdinal,
						g.world.gameTime,
					);
					if (want.standing === "clean" ? now !== "clean" : now === "clean") {
						tally.standing++;
						continue;
					}
					if (!window.__dest.tether(route.key, 1.2)) {
						tally.untetherable++;
						continue;
					}
					frame();
					const body = g.frameBody;
					if (!body || body.kind !== "station") {
						tally.noStation++;
						continue;
					}
					const km = len(sub(body.pos, route.pos));
					if (km < body.radiusKm * 4 || km > g.units.NEAR_FAR_KM * 0.5) {
						tally.distance++;
						continue;
					}
					return { key: route.key, stationId: body.id, km, standing: now };
				}
				return null;
			};
			const progress = [];
			for (let t = 0; t < maxSeconds; t += REFRESH * dt) {
				if (progress.length < 6 && t % 300 < REFRESH * dt)
					progress.push({
						t: Math.round(t),
						routes: g.trafficRoutes.length,
						contacts: g.trafficContacts.size,
						warm: g.trafficWarmIndex,
						candidates: g.trafficCandidates().length,
						tick: g.trafficTick,
						phase: g.dockPhase,
						clockHeld: g.clockHeld,
						dead: g.dead,
						time: Math.round(g.world.gameTime),
					});
				const found = scan();
				if (found) return { found, tally, progress };
				for (let i = 0; i < REFRESH; i++) g.step(dt);
				const nearest = g.world.system.bodies
					.filter((b) => b.kind === "station")
					.sort(
						(a, b) =>
							len(sub(a.pos, g.world.ship.pos)) -
							len(sub(b.pos, g.world.ship.pos)),
					)[0];
				if (nearest) window.__dest.holdBeside(nearest.id, 5e3);
				frame();
			}
			return { found: null, tally, progress };
		},
		tether(key, km) {
			const contact = g.trafficContacts.get(key);
			if (!contact) return false;
			const route = g.trafficRoutes.find((r) => r.key === key);
			const across = frameAcross(route?.nose ?? { x: 0, y: 0, z: 1 });
			window.__dest.offset = scale(across, km);
			g.targetId = key;
			window.__dest.parkShip(
				add(contact.pos, window.__dest.offset),
				contact.pos,
				{ ...contact.velocity },
			);
			return true;
		},
		parkShip(at, toward, vel) {
			if (g.dead || !(g.condition.hull > 0))
				throw new Error("the offence rig needs a live pilot");
			g.world.ship.pos = at;
			g.world.ship.vel = vel;
			g.throttle = 0;
			g.setAttitude(unit(sub(toward, at)), g.shipUp());
			g.setHeadLook("forward");
		},
		holdBeside(stationId, km) {
			const body = g.world.system.byId.get(stationId);
			if (!body) return false;
			window.__dest.parkShip(add(body.pos, { x: 0, y: 0, z: km }), body.pos, {
				x: 0,
				y: 0,
				z: 0,
			});
			frame();
			return true;
		},
		followFiring(key) {
			const contact = g.trafficContacts.get(key);
			if (!contact) return false;
			window.__dest.parkShip(
				add(contact.pos, window.__dest.offset),
				contact.pos,
				{ ...contact.velocity },
			);
			g.holdKey(" ");
			frame();
			g.releaseKey(" ");
			return true;
		},
		strike(key, maxFrames) {
			if (!window.__dest.tether(key, 1.2))
				return { tethered: false, strike: null, frames: 0, trace: [] };
			const charge = {
				frame: -1,
				painted: null,
				comms: null,
				heat: null,
				victim: null,
			};
			for (let i = 0; i < maxFrames; i++) {
				if (!window.__dest.followFiring(key))
					return { tethered: true, strike: null, frames: i };
				const engagementNow = g.trafficEngagements.get(key);
				if (charge.frame < 0 && engagementNow?.assaultCharged === true) {
					charge.frame = i;
					charge.heat = g.trafficReadout().legal.heatNow;
					charge.victim = { ...(g.trafficContacts.get(key)?.pos ?? {}) };
				}
				if (g.carrierCondition(key).condition === "repairing")
					return {
						tethered: true,
						charge,
						frames: i,
						diverted: true,
						condition: g.carrierCondition(key).condition,
					};
			}
			return {
				tethered: true,
				charge,
				frames: maxFrames,
				diverted: false,
				condition: g.carrierCondition(key).condition,
			};
		},
		lawReadout() {
			const readout = g.trafficReadout();
			return {
				gameTime: g.world.gameTime,
				wantedHeat: law.WANTED_HEAT,
				heat: readout.legal.heatNow,
				standing: g.legalStanding(),
				stations: readout.stations.map((st) => ({
					id: st.id,
					type: st.type,
					witnessed: st.witnessed,
					pos: st.pos,
				})),
			};
		},
		chargeVoice() {
			g.view = "cockpit";
			g.leftTab = "Communications";
			g.render(dt);
			g.updateCockpit();
			const log = document.querySelector("[data-live-raider-log]");
			const lines = log
				? [...log.querySelectorAll("li")].map((li) => li.textContent ?? "")
				: [];
			return {
				charged: g.chargedRender ? { ...g.chargedRender } : null,
				standing: g.chargeNotice ?? null,
				lines,
			};
		},
		async arcOpening() {
			const { openArc } = await import("/src/arcs.ts");
			const { generateContents } = await import("/src/system.ts");
			const play = g.arcPlay(g.world.system.contents.stations[0], 40);
			for (const offer of g.requestsView().offers) {
				const index = Number(offer.reportAt.carrierKey.split(":")[0]);
				const record = g.world.galaxy.systems.find((s) => s.index === index);
				const station = generateContents(record).stations.find(
					(s) =>
						`${record.index}:${s.localCarrierId}` === offer.reportAt.carrierKey,
				);
				if (!station) continue;
				if (openArc(play.world, record, station).ok)
					return {
						offer: { ...offer, reportAt: offer.reportAt.carrierKey },
						reportAt: offer.reportAt.carrierKey,
					};
			}
			return { offer: null };
		},
		arcState(id) {
			const arc = g.commanderRecord().requests.arcsById[id] ?? null;
			return arc ? { ...arc, current: { ...arc.current } } : null;
		},
		arcStep() {
			const found = g.arcStepOffers(g.dockedStationContext(), 40)[0];
			return found
				? {
						offer: {
							...found.offer,
							reportAt: found.offer.reportAt.carrierKey,
						},
					}
				: null;
		},
		killCarrier(key) {
			g.applyCarrierTransition(
				key,
				{
					kind: "destroy",
					occurredAt: g.world.gameTime,
					cause: {
						causeKind: "player-weapons",
						actorId: "player",
						playerRole: "direct",
					},
				},
				null,
			);
		},
		distressRangeKm: distress.DISTRESS_RANGE_KM,
		nearFarKm: g.units.NEAR_FAR_KM,
		dematerializeKm: trafficModule.TRAFFIC_DEMATERIALIZE_KM,
		assaultFireS: engagement.ASSAULT_FIRE_S,
		wantedHeat: law.WANTED_HEAT,
	};
}
