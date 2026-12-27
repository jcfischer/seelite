/**
 * One attack on a freighter, flown to one of three endings from one fixture:
 * the pilot destroys the raider, destroys the freighter, or stays away. Runs in
 * the page through the shipped `step`, with the shipped guns.
 * https://github.com/jcfischer/seelite/issues/1451
 */
export async function flyIntercept(ending) {
	const g = window.__seelite;
	const ws = await import("/src/world-state.ts");
	const { causeOf } = await import("/src/incident-cause.ts");
	const { advanceSystem } = await import("/src/sim.ts");
	const { attackedPose } = await import("/src/incident-attack-pose.ts");
	const { INCIDENT_ATTACK_S } = await import("/src/incident-attack.ts");
	const { readDeficit } = await import("/src/deficits.ts");
	const { carrierKey } = await import("/src/carrier-key.ts");
	const { recordDestinationReport } = await import(
		"/src/missing-shipment-clues.ts"
	);
	const { heatAt } = await import("/src/legal.ts");
	const { BEACON_REPEAT_S } = await import("/src/distress-call.ts");
	const { DISTRESS_LINES } = await import("/src/pilot-lines.ts");
	const traffic = await import("/src/station-traffic.ts");
	const dt = g.units.MAX_DT;
	cancelAnimationFrame(g.animationFrame);
	g.launch();
	for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++) g.step(dt);
	g.shipmentSelection?.close();
	g.shipmentSelection = null;
	const { record } = g.world.system;
	const env = (w) => w.galaxies[record.galaxy];
	const heard = {
		...g.commerceWorld,
		galaxies: g.commerceWorld.galaxies.map((e) =>
			e.galaxyIndex === record.galaxy
				? {
						...e,
						missingShipments: [],
						shipmentCadence: { heard: 1, jumpsLeft: 0 },
					}
				: e,
		),
	};
	const rowOf = (w) => env(w).missingShipments[0];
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
	const plays = [];
	const play = g.play;
	g.play = function (cue) {
		plays.push({ kind: cue.kind, atS: g.world.gameTime });
		return play.call(this, cue);
	};
	const signals = () => plays.filter((p) => p.kind === "distress");
	const face = () => {
		g.mfd.last = 0;
		g.render(dt);
		g.updateCockpit();
		const radio = document.querySelector("#radio");
		return radio && !radio.hidden ? radio.textContent : null;
	};
	const unfit = () => {
		const set = document.querySelector("#radio .set");
		const cut = [...set.querySelectorAll(".who span")]
			.filter((e) => e.scrollWidth > e.clientWidth + 1)
			.map((e) => e.textContent);
		return { cut, over: set.scrollHeight - set.clientHeight };
	};
	const run = (seconds, until = () => false) => {
		for (let s = 0; s < seconds && !until(); s += dt) g.step(dt);
	};
	const start = binding.lossAtS + 1;
	g.world.gameTime = start;
	advanceSystem(g.world.system, start);
	g.adoptWorld(ws.advanceTo(armed, start));
	const { pos } = attackedPose(armed.seed, g.world.system, row(), start);
	const far = traffic.TRAFFIC_DEMATERIALIZE_KM + 1000;
	g.world.ship.pos = { ...pos, x: pos.x + far };
	g.world.ship.vel = { x: 0, y: 0, z: 0 };
	g.setThrottle(0);
	run(1);
	const call = {
		face: face(),
		unfit: unfit(),
		state: g.comms.screen()?.state,
		line: null,
		follow: null,
		called: row().attack.called === true,
		signals: signals().length,
	};
	g.comms.choose("answer");
	run(0.5);
	call.line = face();
	run(6);
	call.follow = face();
	const beaconId = g
		.wreckReadings()
		.find((w) => w.key.endsWith(":missing-freighter"))?.key;
	const heardBefore = signals().length;
	g.targetId = beaconId;
	run(2 * BEACON_REPEAT_S + 1);
	const beacon = {
		name: g.targetBody()?.name,
		plays: signals()
			.slice(heardBefore)
			.map((p) => p.atS),
		repeatS: BEACON_REPEAT_S,
	};
	const freighter = () => g.trafficEngagements.get(binding.key)?.flight.ship;
	const raider = () =>
		g.leg.encounter?.origin === "attack"
			? g.leg.encounter.raider?.flight.ship
			: null;
	const tether = (ship) => {
		g.world.ship.pos = { ...ship.pos, x: ship.pos.x + 2 };
		g.world.ship.vel = { ...ship.vel };
		g.setAttitude({ x: -1, y: 0, z: 0 }, g.shipUp());
	};
	const fireOn = (shipOf, id, seconds) => {
		let firedS = 0;
		for (; firedS < seconds && shipOf() && !g.dead; firedS += dt) {
			g.targetId = id;
			tether(shipOf());
			g.holdKey(" ");
			g.step(dt);
			g.releaseKey(" ");
		}
		return firedS;
	};
	const slot = row().attack.slot;
	const heatOf = () =>
		heatAt(env(g.commerceWorld).legalStatus, g.world.gameTime);
	const heatBefore = heatOf();
	let firedS = 0;
	if (ending !== "none") {
		const near = traffic.TRAFFIC_MATERIALIZE_KM - 1000;
		g.world.ship.pos = { ...pos, x: pos.x + near };
		run(1);
		firedS =
			ending === "defence"
				? fireOn(raider, slot, 120)
				: fireOn(freighter, binding.key, 120);
	} else run(INCIDENT_ATTACK_S);
	run(1);
	const words = face();
	const wordsUnfit = words === null ? null : unfit();
	const end = {
		phase: row()?.phase,
		firedS,
		dead: g.dead,
		words,
		wordsUnfit,
		thanked: g.hails.some((h) => h.line.text.endsWith(DISTRESS_LINES.safe)),
		calls: g.hails.filter((h) => h.line.text.endsWith(DISTRESS_LINES.mayday))
			.length,
		heat: heatOf() - heatBefore,
		charge: g.charges.map((c) => c.text),
		witnesses: [...env(g.commerceWorld).legalStatus.witnesses],
		canisters: g.leg.canisters.map((c) => [c.commodity, c.tonnes]),
		items: Object.fromEntries(
			Object.entries(row()?.items ?? {}).map(([k, v]) => [k, v.state]),
		),
		byPilot: row()?.attack?.byPilot === true,
		cause: env(g.commerceWorld).episodes[binding.key]?.latest?.cause ?? null,
		target: g.targetId,
		beaconId,
		slotCause: env(g.commerceWorld).episodes[slot]?.latest?.cause ?? null,
	};
	const saved = ws.parseWorld(
		JSON.parse(JSON.stringify(ws.serializeWorld(g.worldAtClock()))),
	);
	const refinery = carrierKey(
		binding.system,
		g.world.system.contents.stations.find((s) => s.id === binding.to)
			.localCarrierId,
	);
	const checkAtS = binding.lossAtS + 2 * INCIDENT_ATTACK_S;
	if (saved.gameTime > checkAtS || ws.shortageDueAtS(binding) > checkAtS)
		throw new Error("the endings no longer share a time to compare at");
	const later = ws.advanceTo(saved, checkAtS);
	const short = readDeficit(
		env(later).deficits,
		refinery,
		binding.good,
		checkAtS / 60,
	);
	const told = recordDestinationReport(
		later,
		{ galaxy: record.galaxy, system: record.index, stationId: binding.to },
		checkAtS,
	);
	return {
		binding: { good: binding.good, tonnes: binding.tonnes },
		call,
		lines: DISTRESS_LINES,
		beacon,
		end,
		market: {
			shortTonnes: short,
			reports: (rowOf(told)?.observations ?? []).filter(
				(o) => o.channel === "report",
			).length,
			identified: rowOf(told)?.identifiedAtS !== undefined,
		},
	};
}
