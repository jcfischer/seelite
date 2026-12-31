import { CommsControl } from "../../src/comms-control";
import type { Presence } from "../../src/conversation";
import { forceEncounter } from "../../src/encounter";
import { newFlightLeg } from "../../src/flight-leg";
import type { HoldOutcome, Holdings } from "../../src/holdings";
import { PLAYER_BASELINE_HULL } from "../../src/hull";
import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import { emptyRequests } from "../../src/requests";
import { fullCondition } from "../../src/ship-condition";
import { makeWorld, steadyFrame } from "../../src/sim";
import { newCommander } from "../../src/station-commerce";
import { add, scale, v3 } from "../../src/vec3";
import { idleWitchspace } from "../../src/witchspace";
import { newWorld } from "../../src/world-state";
import { loadGame } from "./relay-game";

export const DT = 1 / 20;
const nothing = () => {};
const unreached = Object.fromEntries(
	[
		"applyCarrierTransition",
		"carrierCondition",
		"carrierParty",
		"carrierStruck",
		"detonate",
		"drawnName",
		"encounterFit",
		"nameOfStation",
		"ordinaryPilot",
		"provokeRaider",
		"takeDamage",
		"tenderStruck",
		"trafficHomeRecord",
		"trafficManifest",
		"trafficRouteByKey",
		"trafficVoyage",
		"victimFreed",
		"victimLost",
	].map((name) => [name, nothing]),
);

/** `Game`'s shipped demand methods and the real radio, with a pilot in cruise
 *  far from everything and a raider that is about to appear. */
export async function demandGame(
	over: {
		cargo?: Record<string, number>;
		asks?: boolean;
		state?: Record<string, unknown>;
	} = {},
) {
	const world = makeWorld(47);
	const { record } = world.system;
	world.ship.pos = v3(0, 9e9, 0);
	const holdings: Holdings = {
		commander: {
			...newCommander(PLAYER_BASELINE_HULL),
			cargo: over.cargo ?? { Food: 9, Machinery: 6 },
		},
		requests: emptyRequests(),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
	};
	const leg = newFlightLeg();
	leg.regime = "cruise";
	leg.encounter = forceEncounter(
		() => true,
		record.index,
		record.government,
		"ahead",
		world.gameTime,
		30,
		over.asks ?? true,
	);
	const contacts: { id: string }[] = [];
	const heard = { drops: [] as string[], tones: 0, warned: false };
	const glass = { onScreen: true, missile: false };
	const game = await loadGame(
		[
			"stepRaider",
			"hearDemand",
			"raiderAsks",
			"answerDemand",
			"talkFacts",
			"endEncounter",
			"commsPresence",
			"contactOfParty",
			"stationOfParty",
			"reachParty",
			"hailTarget",
			"listRaider",
			"earshotStations",
			"raiderHuntsPilot",
		],
		{
			...unreached,
			world,
			commerceWorld: newWorld(47),
			leg,
			commander: holdings.commander,
			dead: false,
			condition: fullCondition("courier"),
			trafficEngagements: new Map(),
			trafficContacts: new Map(),
			trafficActorByKey: (key: string) => ({ key, hullId: "patrol" }),
			raiderListed: false,
			raiderContact: { id: "", name: "", pos: v3(), velocity: v3() },
			tenderContact: { id: "tender" },
			registerContact: (contact: { id: string }) => contacts.push(contact),
			bodyFor: (id: string) => contacts.find((c) => c.id === id) ?? null,
			stoppedFreighter: () => null,
			stationKey: ({ id }: { id: string }) => id,
			holdings: () => ({ ...holdings, commander: game.commander }),
			adoptHoldings(outcome: HoldOutcome) {
				game.commander = outcome.holdings.commander;
			},
			nose: () => v3(0, 0, -1),
			beamAim: () => v3(0, 0, -1),
			weaponOrigin: () => world.ship.pos,
			assistFrameMotion: () => steadyFrame(v3()),
			dropOut(why: string) {
				heard.drops.push(why);
				game.leg.regime = "normal";
			},
			witchspace: idleWitchspace(),
			...over.state,
		},
	);
	const radio = new CommsControl({
		gameTime: () => world.gameTime,
		fitted: () => true,
		inFlight: () => true,
		onScreen: () => glass.onScreen,
		missileIncoming: () => glass.missile,
		who: (id): Presence => game.commsPresence(id),
		targetId: () => null,
		target: () => null,
		reach: (id) => game.reachParty(id),
		facts: (party) => game.talkFacts(party),
		requestDocking: () => "",
		offerAid: () => "",
		answerDemand: (reply) => game.answerDemand(reply),
		hearReport: nothing,
		shipSays: nothing,
		tone: () => {
			heard.tones += 1;
		},
	});
	game.comms = radio;
	const step = (seconds: number) => {
		for (let i = 0; i < Math.round(seconds / DT); i++) {
			world.gameTime += DT;
			world.ship.pos = add(world.ship.pos, scale(v3(0, 0, -1), 50));
			if (heard.warned) radio.warningSounded();
			radio.step(DT);
			game.stepRaider(DT, { fired: false, damage: 0 }, []);
		}
	};
	return {
		game,
		radio,
		heard,
		glass,
		step,
		phase: () => game.leg.encounter?.phase ?? null,
		line: () => radio.screen()?.line?.text ?? null,
		replies: () => radio.screen()?.rows.map(({ say }) => say) ?? [],
		say(text: string) {
			const row = radio.screen()?.rows.find((each) => each.say === text);
			if (!row) throw new Error(`the pilot cannot say ${text}`);
			radio.choose(row.id);
		},
	};
}
