/**
 * One attack on a freighter, flown across the boundary between the timeline and
 * local flight in both directions, twice, with a save between. Runs in the page
 * through the shipped `step`, and reads what the pilot is shown.
 * https://github.com/jcfischer/seelite/issues/1447
 */
export async function crossIncident(ending) {
	const g = window.__seelite;
	const ws = await import("/src/world-state.ts");
	const { causeOf } = await import("/src/incident-cause.ts");
	const { advanceSystem } = await import("/src/sim.ts");
	const { wreckFramePose } = await import("/src/derelict.ts");
	const { attackedPose } = await import("/src/incident-attack-pose.ts");
	const traffic = await import("/src/station-traffic.ts");
	const { INCIDENT_ATTACK_S } = await import("/src/incident-attack.ts");
	const dt = g.units.MAX_DT;
	g.launch();
	for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++) g.step(dt);
	g.shipmentSelection?.close();
	g.shipmentSelection = null;
	const { record } = g.world.system;
	const heard = {
		...g.commerceWorld,
		galaxies: g.commerceWorld.galaxies.map((env) =>
			env.galaxyIndex === record.galaxy
				? {
						...env,
						missingShipments: [],
						shipmentCadence: { heard: 1, jumpsLeft: 0 },
					}
				: env,
		),
	};
	const rowOf = (w) => w.galaxies[record.galaxy].missingShipments[0];
	let armed = null;
	for (let n = 0; n < 60 && !armed; n++) {
		const next = ws.reserveMissingShipment(
			ws.recordShipmentDeparture(
				ws.advanceTo(heard, heard.gameTime + n * 300),
				record.galaxy,
				record.index,
			),
			record,
			g.trafficActors,
		);
		const row = rowOf(next);
		if (row?.attack && causeOf(row) === "piracy") armed = next;
	}
	if (!armed) return null;
	const { binding } = rowOf(armed);
	const row = () => rowOf(g.commerceWorld);
	const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
	const beacon = () =>
		g.wreckReadings().find((w) => w.key.endsWith(":missing-freighter"));
	const local = () => g.trafficContacts.get(binding.key);
	const at = () =>
		g.trafficEngagements.get(binding.key)?.flight.ship.pos ??
		local()?.pos ??
		beacon()?.pose.pos ??
		null;
	const { bodyId } = attackedPose(
		armed.seed,
		g.world.system,
		rowOf(ws.advanceTo(armed, binding.lossAtS)),
		binding.lossAtS,
	);
	const inFrame = () => {
		const pos = at();
		if (!pos) return null;
		const frame = wreckFramePose(g.world.system, bodyId, g.world.gameTime).pos;
		return { x: pos.x - frame.x, y: pos.y - frame.y, z: pos.z - frame.z };
	};
	const seen = () => {
		const flying = g.trafficEngagements.get(binding.key);
		const kept = row()?.attack?.scene?.freighter;
		const frame = wreckFramePose(g.world.system, bodyId, g.world.gameTime);
		const { ship, nose } = flying?.flight ?? {};
		const vel = ship && {
			x: ship.vel.x - frame.vel.x,
			y: ship.vel.y - frame.vel.y,
			z: ship.vel.z - frame.vel.z,
		};
		return {
			pos: inFrame(),
			nose: nose ?? beacon()?.pose.nose ?? null,
			vel: vel ?? kept?.vel ?? { x: 0, y: 0, z: 0 },
			condition: flying?.condition ?? kept?.condition ?? null,
		};
	};
	const pools = ["fore", "aft", "hull"];
	const between = (a, b) =>
		a?.nose && b?.nose && a.pos && b.pos
			? {
					movedKm: apart(a.pos, b.pos),
					turned: apart(a.nose, b.nose),
					spedKms: apart(a.vel, b.vel),
					worn:
						a.condition && b.condition
							? Math.max(
									...pools.map((k) =>
										Math.abs(a.condition[k] - b.condition[k]),
									),
								)
							: 0,
				}
			: { movedKm: 0, turned: 0, spedKms: 0, worn: 0 };
	const ordinary = { movedKm: 0, turned: 0, spedKms: 0, worn: 0 };
	const conditionOf = (key) => g.carrierCondition(key);
	const log = [];
	const note = (step, change = null) => {
		const { phase, clock, attack } = row() ?? {};
		const e = g.leg.encounter;
		const raider = e?.raider ? e.slot.key : null;
		const entry = {
			step,
			atS: g.world.gameTime,
			phase,
			owner: clock?.local ? "local" : "timeline",
			leftS: clock ? clock.leftS : null,
			slot: attack?.slot ?? null,
			freighterShown: (local() ? 1 : 0) + (beacon() ? 1 : 0),
			victim: local()?.id ?? null,
			raider,
			hull: g.trafficEngagements.get(binding.key)?.condition.hull ?? null,
			freighter: conditionOf(binding.key).condition,
			instance: conditionOf(binding.key).instanceOrdinal,
			change,
		};
		log.push(entry);
		return entry;
	};
	const beside = (km) => {
		const pos = at();
		g.world.ship.pos = { x: pos.x + km, y: pos.y, z: pos.z };
		g.world.ship.vel = { x: 0, y: 0, z: 0 };
	};
	const cross = (step, km) => {
		const before = seen();
		beside(km);
		g.step(dt);
		return note(step, between(before, seen()));
	};
	const fly = (seconds) => {
		for (let s = 0; s < seconds && row()?.phase === "attacked"; s += dt) {
			g.setThrottle(0);
			const before = seen();
			g.step(dt);
			const change = between(before, seen());
			for (const k of Object.keys(ordinary))
				ordinary[k] = Math.max(ordinary[k], change[k]);
		}
	};
	const near = traffic.TRAFFIC_MATERIALIZE_KM - 1000;
	const far = traffic.TRAFFIC_DEMATERIALIZE_KM + 1000;
	const start = binding.lossAtS + 30;
	g.world.gameTime = start;
	advanceSystem(g.world.system, start);
	g.adoptWorld(ws.advanceTo(armed, start));
	g.world.ship.pos = {
		...attackedPose(armed.seed, g.world.system, row(), start).pos,
	};
	g.world.ship.pos.x += far;
	g.step(dt);
	note("the timeline has it");
	cross("first arrival", near);
	fly(20);
	note("first fight");
	const kept = seen();
	const saved = JSON.parse(JSON.stringify(ws.serializeWorld(g.worldAtClock())));
	g.endAttackFlight();
	g.adoptWorld(ws.parseWorld(saved));
	g.step(dt);
	note("loaded from the save", between(kept, seen()));
	cross("first departure", far);
	fly(10);
	note("away");
	cross("interrupted approach", (near + far) / 2);
	cross("second arrival", near);
	fly(20);
	note("second fight");
	if (ending === "freed") {
		for (let i = 0; i < 100 && g.leg.encounter?.raider; i++) {
			const { ship } = g.leg.encounter.raider.flight;
			g.landMissile(
				{ pos: { ...g.world.ship.pos } },
				{ id: g.leg.encounter.slot.key, pos: ship.pos, vel: ship.vel },
			);
		}
	} else {
		cross("second departure", far);
		fly(INCIDENT_ATTACK_S);
	}
	g.step(dt);
	const end = note("end");
	for (let s = 0; s < 5; s += dt) g.step(dt);
	const later = note("later");
	return {
		key: binding.key,
		instance: binding.instance,
		log,
		ordinary,
		end,
		later,
		raiderAfter: conditionOf(end.slot).condition,
		canReload: (() => {
			ws.parseWorld(
				JSON.parse(JSON.stringify(ws.serializeWorld(g.worldAtClock()))),
			);
			return true;
		})(),
	};
}
