import type { CommsHost } from "../../src/comms-control";

/** A Courier in open flight with nobody around and nothing to hear. A test
 *  gives the few answers it is about. */
export const quietCommsHost = (over: Partial<CommsHost> = {}): CommsHost => ({
	gameTime: () => 0,
	fitted: () => true,
	inFlight: () => true,
	onScreen: () => true,
	missileIncoming: () => false,
	who: () => "gone",
	targetId: () => null,
	target: () => null,
	reach: () => null,
	facts: () => ({ own: {}, record: {}, reports: [], found: new Set() }),
	requestDocking: () => "",
	offerAid: () => "",
	answerDemand: () => "",
	hearReport: () => {},
	talkBegins: () => {},
	shipSays: () => {},
	tone: () => {},
	...over,
});
