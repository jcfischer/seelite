/**
 * Fly to the freighter's contact as a pilot does: select it, face it, cruise,
 * then close at normal speed until the hull is identified.
 * https://github.com/jcfischer/seelite/issues/1661
 */
export async function flyToFreighter(page) {
	return page.evaluate(async () => {
		const g = window.__seelite;
		const dt = g.units.MAX_DT;
		const { RELAY_IDENTIFY_RANGE_KM } = await import("/src/pirate-relay.ts");
		const contact = () =>
			g.wreckReadings().find((w) => w.key.endsWith(":missing-freighter"));
		if (!contact()) return { found: false, why: "no contact" };
		const id = contact().key;
		if (g.targetId !== id) return { found: false, why: "not selected" };
		const away = () => {
			const { pos } = contact().pose;
			const ship = g.world.ship.pos;
			return {
				x: pos.x - ship.x,
				y: pos.y - ship.y,
				z: pos.z - ship.z,
			};
		};
		const km = () => Math.hypot(away().x, away().y, away().z);
		const startKm = km();
		let cruiseS = 0;
		let legs = 0;
		while (km() > 50 * RELAY_IDENTIFY_RANGE_KM && legs++ < 4) {
			g.setAttitude(away(), g.shipUp());
			g.engageCruise();
			for (let i = 0; i < 20_000; i++) {
				g.step(dt);
				cruiseS += dt;
				if (g.regime !== "cruise" && cruiseS > 10 && g.leg.spoolLeftS <= 0)
					break;
			}
		}
		const droppedKm = km();
		const exit = g.leg.lastExit;
		let closingS = 0;
		while (closingS < 1200 && !contact()?.identified) {
			g.setAttitude(away(), g.shipUp());
			g.setThrottle(km() > 50 ? 0.6 : 0.1);
			g.step(dt);
			closingS += dt;
		}
		g.setThrottle(0);
		g.render(dt);
		g.updateCockpit();
		return {
			found: contact()?.identified === true,
			id,
			startKm,
			droppedKm,
			identifiedKm: km(),
			identifyRangeKm: RELAY_IDENTIFY_RANGE_KM,
			cruiseS,
			closingS,
			legs,
			exit,
			target: g.targetId,
			name: g.targetBody()?.name ?? null,
			kind: g.targetBody()?.kind ?? null,
		};
	});
}
