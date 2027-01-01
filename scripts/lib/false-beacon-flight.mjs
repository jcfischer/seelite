/**
 * One distress call, real or false, in the page through the shipped `step`. Both
 * kinds start from one voyage at one time, so what the pilot meets can be laid
 * side by side. https://github.com/jcfischer/seelite/issues/1452
 */
export async function startCall(lure) {
	const g = window.__seelite;
	const ws = await import("/src/world-state.ts");
	const { selectMissingShipment } = await import("/src/missing-shipment.ts");
	const { advanceSystem } = await import("/src/sim.ts");
	const { attackedPose } = await import("/src/incident-attack-pose.ts");
	const { clockDueS, INCIDENT_ATTACK_S } = await import(
		"/src/incident-attack.ts"
	);
	const traffic = await import("/src/station-traffic.ts");
	const { pairedIncidentTime } = await import(
		"/scripts/lib/paired-incident-time.mjs"
	);
	const dt = g.units.MAX_DT;
	cancelAnimationFrame(g.animationFrame);
	g.launch();
	for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++) g.step(dt);
	g.shipmentSelection?.close();
	g.shipmentSelection = null;
	const { record } = g.world.system;
	const rowOf = (w) => w.galaxies[record.galaxy].missingShipments[0];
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
	const AWAY_S = 4 * INCIDENT_ATTACK_S;
	const from = pairedIncidentTime(heard.gameTime, AWAY_S);
	let armed = null;
	for (let n = 0; n < 400 && !armed; n++) {
		const at = from + n * (INCIDENT_ATTACK_S / 4);
		const left = ws.recordShipmentDeparture(
			{ ...heard, gameTime: Math.max(0, at - AWAY_S) },
			record.galaxy,
			record.index,
		);
		const world = ws.advanceTo(left, at);
		const search = ws.shipmentSearch(world, record, g.trafficActors);
		const voyage = search && selectMissingShipment(search);
		if (!voyage) continue;
		const arm = (trapMode) =>
			ws.armMissingShipment(world, search, voyage, trapMode);
		const row = rowOf(arm("trap-may-come"));
		if (row?.attack?.trap && clockDueS(row.clock) - at > INCIDENT_ATTACK_S / 2)
			armed = arm(lure ? "trap-may-come" : "always-real");
	}
	if (!armed) return null;
	const start = armed.gameTime;
	g.world.gameTime = start;
	advanceSystem(g.world.system, start);
	g.adoptWorld(armed);
	const { pos } = attackedPose(armed.seed, g.world.system, rowOf(armed), start);
	const far = traffic.TRAFFIC_DEMATERIALIZE_KM + 1000;
	g.world.ship.pos = { ...pos, x: pos.x + far };
	g.world.ship.vel = { x: 0, y: 0, z: 0 };
	g.setThrottle(0);
	const plays = [];
	const play = g.play;
	g.play = function (cue) {
		plays.push(cue.kind);
		return play.call(this, cue);
	};
	const run = (seconds, until = () => false) => {
		for (let s = 0; s < seconds && !until(); s += dt) g.step(dt);
	};
	window.__call = {
		run,
		rowOf: () => rowOf(g.commerceWorld),
		seen() {
			g.mfd.last = 0;
			g.render(dt);
			g.updateCockpit();
			const radio = document.querySelector("#radio");
			const beacon = g
				.wreckReadings()
				.find((w) => w.key.endsWith(":missing-freighter"));
			return {
				atS: g.world.gameTime,
				radio: radio && !radio.hidden ? radio.textContent : null,
				events: g.commsEvents().map((e) => [e.at, e.text]),
				sounds: plays.filter((kind) => kind === "distress").length,
				beacon: beacon?.pose.pos ?? null,
				listed: g
					.selectable()
					.filter((c) => c.kind === "beacon")
					.map((c) => c.name),
				journal: g
					.currentShipmentReports()
					.map(({ incidentId: _, ...report }) => report),
				hostiles: g.leg.encounter ? 1 : 0,
			};
		},
	};
	const { lossAtS, key, good } = rowOf(armed).binding;
	return {
		trap: rowOf(armed).attack.trap === true,
		leftS: lossAtS + INCIDENT_ATTACK_S - start,
		key,
		good,
	};
}

/** What the pilot meets who answers, hails twice more and never flies there. */
export async function declineCall() {
	const g = window.__seelite;
	const { run, seen, rowOf } = window.__call;
	const { BEACON_REPEAT_S } = await import("/src/distress-call.ts");
	const { clockDueS } = await import("/src/incident-attack.ts");
	const moments = [];
	const mark = () => moments.push(seen());
	run(1);
	mark();
	g.comms.choose("answer");
	for (let i = 0; i < 12; i++) {
		run(1);
		mark();
	}
	g.targetId = g
		.wreckReadings()
		.find((w) => w.key.endsWith(":missing-freighter")).key;
	for (let i = 0; i < 2; i++) {
		run(BEACON_REPEAT_S);
		const end = g.comms.screen()?.rows?.[0];
		if (end) g.comms.choose(end.id);
		run(BEACON_REPEAT_S);
		g.comms.talk();
		run(1);
		mark();
	}
	const again = g.comms.screen()?.line?.text ?? null;
	const dueS = clockDueS(rowOf().clock);
	while (g.world.gameTime < dueS - 5) {
		run(5);
		mark();
	}
	run(7);
	const after = seen();
	const row = rowOf();
	return {
		moments,
		again,
		after: {
			phase: row?.phase ?? null,
			beacon: after.beacon !== null,
			hostiles: after.hostiles,
			radio: after.radio,
			shortages: Object.keys(
				g.commerceWorld.galaxies[g.world.system.record.galaxy].deficits,
			).length,
			jumpsLeft:
				g.commerceWorld.galaxies[g.world.system.record.galaxy].shipmentCadence
					.jumpsLeft,
		},
	};
}

/** A false call after a reload: what was kept, and what is there on arrival. */
export async function answerFalseCall() {
	const g = window.__seelite;
	const dt = g.units.MAX_DT;
	cancelAnimationFrame(g.animationFrame);
	const { attackedPose } = await import("/src/incident-attack-pose.ts");
	const { clockDueS } = await import("/src/incident-attack.ts");
	const { DISTRESS_LINES } = await import("/src/pilot-lines.ts");
	const traffic = await import("/src/station-traffic.ts");
	const row = g.commerceWorld.galaxies[
		g.world.system.record.galaxy
	].missingShipments.find((r) => r.attack?.trap);
	if (!row) return { kept: null };
	const kept = {
		called: row.attack.called === true,
		slot: row.attack.slot,
		dueS: clockDueS(row.clock),
		calls: g.hails.length,
	};
	for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++) {
		if (g.dock.phase === "docked") g.launch();
		g.step(dt);
	}
	const { pos } = attackedPose(
		g.commerceWorld.seed,
		g.world.system,
		row,
		g.world.gameTime,
	);
	const start = traffic.TRAFFIC_MATERIALIZE_KM * 3;
	const s = g.world.ship;
	const from = { x: s.pos.x - pos.x, y: s.pos.y - pos.y, z: s.pos.z - pos.z };
	const span = Math.hypot(from.x, from.y, from.z);
	s.pos = {
		x: pos.x + (from.x / span) * start,
		y: pos.y + (from.y / span) * start,
		z: pos.z + (from.z / span) * start,
	};
	g.step(dt);
	const beacon = g
		.wreckReadings()
		.find((w) => w.key.endsWith(":missing-freighter"));
	g.targetId = beacon.key;
	const away = () => {
		const to = g.targetBody()?.pos ?? pos;
		return {
			x: to.x - g.world.ship.pos.x,
			y: to.y - g.world.ship.pos.y,
			z: to.z - g.world.ship.pos.z,
		};
	};
	const km = () => Math.hypot(away().x, away().y, away().z);
	g.setAttitude(away(), g.shipUp());
	g.engageCruise();
	const origins = [];
	let cruiseS = 0;
	let sprungKm = null;
	while (cruiseS < 300) {
		g.setAttitude(away(), g.shipUp());
		g.step(dt);
		cruiseS += dt;
		const origin = g.leg.encounter?.origin ?? null;
		if (origins.at(-1) !== origin) origins.push(origin);
		if (origin && sprungKm === null) sprungKm = km();
		if (g.leg.regime !== "cruise" && cruiseS > 10 && g.leg.spoolLeftS <= 0)
			break;
	}
	const drop = { km: km(), exit: g.leg.lastExit, target: g.targetId };
	g.render(dt);
	g.updateCockpit();
	let fightS = 0;
	const whole = { ...g.condition };
	const hurt = () =>
		g.condition.hull < whole.hull ||
		g.condition.fore < whole.fore ||
		g.condition.aft < whole.aft;
	while (fightS < 180 && !hurt() && !g.dead) {
		g.setAttitude(away(), g.shipUp());
		g.step(dt);
		fightS += dt;
		const origin = g.leg.encounter?.origin ?? null;
		if (origins.at(-1) !== origin) origins.push(origin);
	}
	return {
		kept,
		cruiseS,
		sprungKm,
		reachKm: traffic.TRAFFIC_MATERIALIZE_KM,
		drop,
		origins,
		hurt: hurt(),
		fightS,
		raider: g.leg.encounter?.slot.key ?? null,
		site: g.leg.attackSite,
		freighterFights: g.trafficEngagements.has(row.binding.key),
		beacon: g.wreckReadings().some((w) => w.key.endsWith(":missing-freighter")),
		rows: g.commerceWorld.galaxies[g.world.system.record.galaxy]
			.missingShipments.length,
		said: g.hails
			.slice(kept.calls)
			.filter((h) => h.name === DISTRESS_LINES.name).length,
	};
}

/** After another reload: whether the trap or its raider came back. */
export function afterTrap() {
	const g = window.__seelite;
	cancelAnimationFrame(g.animationFrame);
	for (let i = 0; i < 100; i++) g.step(g.units.MAX_DT);
	const env = g.commerceWorld.galaxies[g.world.system.record.galaxy];
	return {
		traps: env.missingShipments.filter((r) => r.attack?.trap).length,
		fighting: g.leg.encounter?.phase === "duel",
		jumpsLeft: env.shipmentCadence.jumpsLeft,
	};
}
