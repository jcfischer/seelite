import type {
	Speaker,
	SpeakerFacts,
	SpeakerKind,
	TopicRow,
} from "./conversation";
import { VICINITY_KM } from "./docking";
import type { HullId } from "./hull";
import type { AidAnswer } from "./incident-aid";
import { INCIDENT_REPAIR_S } from "./incident-time";

/** What one kind of speaker says before and after its topics. `{name}` and `{does}` come from the speaker. */
export interface PilotVoice {
	readonly kind: SpeakerKind;
	readonly opening: string;
	readonly goodbye: string;
	readonly attacked: string;
	readonly fight: string;
	readonly transit: string;
}

const RAIDER_REFUSAL = "I've nothing to say to you.";
const DEMAND_REFUSED = "Your choice.";

/**
 * Every line a pilot or a station says to open, refuse or end a conversation.
 * Openings and goodbyes are the samples of `docs/specs/communications.md` §11.
 * The principal edits the words here.
 */
export const PILOT_VOICES = {
	freighter: {
		kind: "freighter",
		opening: "{name}, {does}. I'm on a schedule, so be quick.",
		goodbye: "Right. {name} out.",
		attacked: "You shot at me. I'm not talking to you.",
		fight: "Not now. I have to get clear first.",
		transit: "Not now. I'm in the station's lane.",
	},
	disabled: {
		kind: "freighter",
		opening: "{name}, {does}. Our drive has failed. Can you come alongside?",
		goodbye: "We'll be here. {name} out.",
		attacked: "You shot at me. I'm not talking to you.",
		fight: "Not now. I have to get clear first.",
		transit: "Not now. I'm in the station's lane.",
	},
	repairing: {
		kind: "freighter",
		opening: "{name}, {does}. The repair is going well. Thank you again.",
		goodbye: "Right. {name} out.",
		attacked: "You shot at me. I'm not talking to you.",
		fight: "Not now. I have to get clear first.",
		transit: "Not now. I'm in the station's lane.",
	},
	patrol: {
		kind: "patrol",
		opening: "{name}, {does}. Go ahead.",
		goodbye: "Patrol out.",
		attacked: "Not now. I'm in a fight.",
		fight: "Not now. I'm in a fight.",
		transit: "Not now. I'm in the station's lane.",
	},
	miner: {
		kind: "miner",
		opening: "Hello there. {name}, {does}. It's nice to hear a voice.",
		goodbye: "Good talking to you. Fly safe.",
		attacked: "You shot at me. Why would I talk to you?",
		fight: "I can't talk. I have to get clear first.",
		transit: "Give me a while. I'm in the station's lane.",
	},
	prospector: {
		kind: "prospector",
		opening: "{name}, {does}. What do you need?",
		goodbye: "All right. {name} out.",
		attacked: "You shot at me. Leave me alone.",
		fight: "Not now. I have to get clear first.",
		transit: "Not now. I'm in the station's lane.",
	},
	raider: {
		kind: "raider",
		opening: RAIDER_REFUSAL,
		goodbye: RAIDER_REFUSAL,
		attacked: RAIDER_REFUSAL,
		fight: RAIDER_REFUSAL,
		transit: RAIDER_REFUSAL,
	},
	demand: {
		kind: "raider",
		opening: "Drop your cargo, pilot, and I'll let you go. Don't take long.",
		goodbye: DEMAND_REFUSED,
		attacked: RAIDER_REFUSAL,
		fight: RAIDER_REFUSAL,
		transit: RAIDER_REFUSAL,
	},
	tender: {
		kind: "raider",
		opening: "{name}. We're working here. Move along.",
		goodbye: "Move along.",
		attacked: "You shot at us. We're not talking to you.",
		fight: "You shot at us. We're not talking to you.",
		transit: "We're working here. Move along.",
	},
	survivor: {
		kind: "survivor",
		opening: "Hello again. It's good to hear from you.",
		goodbye: "Take care out there.",
		attacked: "You shot at me. I'm not talking to you.",
		fight: "",
		transit: "",
	},
	buyer: {
		kind: "merchant",
		opening: "You sold me a flight recording. What can I do for you?",
		goodbye: "{name} {does} out.",
		attacked: "",
		fight: "",
		transit: "",
	},
	station: {
		kind: "station",
		opening: "{name} approach control. Go ahead.",
		goodbye: "{name} out.",
		attacked: "",
		fight: "",
		transit: "",
	},
} as const satisfies Record<string, PilotVoice>;

/** What a rescued survivor says when the pilot meets them again. The principal
 *  approved every line: `docs/specs/communications.md` §11. */
export const SURVIVOR_LINES = {
	broughtHome:
		"It's you. You brought me home from the {ship}. I haven't forgotten.",
	ashore: "You got me out of the {ship}. I'm safe here, and that's your doing.",
	promised: "I'm still counting on you to get me to {home}.",
	broken:
		"You got me out of the {ship}, but you never took me home as you promised.",
	tipDeclined: "You turned down my tip. No hard feelings.",
	again: PILOT_VOICES.survivor.opening,
} as const;

/** What the buyer of a flight recording says, by how the deal stands (§11). */
export const BUYER_LINES = {
	binding:
		"The recording is mine alone for another {time}. I'm holding you to that.",
	broken:
		"That recording was meant for me alone, and now the {buyer} has it too.",
	noTips: "You'll get no tips from me for a while.",
	forgiven:
		"I haven't forgotten about that recording, but we can do business again.",
	kept: "As far as I know, you kept that recording between us. Thank you.",
	sold: PILOT_VOICES.buyer.opening,
	shared: "You gave me that recording for nothing. Thank you.",
	onFile: "Your flight recording is on file. Thank you for bringing it in.",
} as const;

/** What approach control thanks a pilot for (§11). */
export const STATION_THANKS = {
	"cargo-returned": "{name} {does}. Thanks for returning our {good}. Go ahead.",
	"report-carried":
		"{name} {does}. Thanks for the report you carried in. Go ahead.",
} as const;

/** What the Comms page keeps of a remark. */
export const REMARK_LINES = {
	"cargo-returned": "You returned their {good}.",
	"report-carried": "You carried in a distress report.",
	"tip-declined": "You turned down their tip.",
} as const;

export type VoiceId = keyof typeof PILOT_VOICES;

interface Trade {
	readonly voice: VoiceId;
	readonly does: string;
}

/** The trade a hull is flown for, as the pilot is introduced, and whose lines they speak. */
export const HULL_TRADES: Partial<Record<HullId, Trade>> = {
	freighter: { voice: "freighter", does: "freighter" },
	courier: { voice: "freighter", does: "courier" },
	tug: { voice: "freighter", does: "tug" },
	patrol: { voice: "patrol", does: "patrol" },
	interceptor: { voice: "patrol", does: "interceptor" },
	miner: { voice: "miner", does: "mining ship" },
	prospector: { voice: "prospector", does: "prospector" },
	explorer: { voice: "prospector", does: "explorer" },
};

/** What a station's radio is called when it is introduced (T18). */
export const STATION_DOES = "approach control";

/** The first topic at every station (T35). Its answer comes from the clearance protocol. */
export const REQUEST_DOCKING: TopicRow = {
	id: "request-docking",
	speaker: "station",
	rank: 1,
	say: "Request docking",
	answer: [],
	effect: { kind: "request-docking" },
};

/** What a station has heard, passed on under the time it was heard. */
export const STATION_REPORTS: TopicRow = {
	id: "distress-calls",
	speaker: "station",
	rank: 2,
	say: "Any distress calls?",
	answer: ["{heard}. Heard by {source}, {age} ago."],
};

/** The offer to a disabled freighter, made only inside scoop range. */
export const OFFER_AID: TopicRow = {
	id: "offer-aid",
	speaker: "freighter",
	rank: 1,
	say: "Offer help with the repair",
	answer: [],
	when: ({ own }) => own.disabled !== undefined,
	effect: { kind: "offer-aid" },
};

const demanded = ({ own }: SpeakerFacts) => own.demand !== undefined;

/** The replies to a raider that asks for cargo (T37). */
export const DEMAND_REPLIES: readonly TopicRow[] = [
	{
		id: "demand-refuse",
		speaker: "raider",
		rank: 1,
		say: "I'm keeping my cargo.",
		answer: [],
		when: demanded,
		effect: { kind: "refuse-demand" },
	},
	{
		id: "demand-give",
		speaker: "raider",
		rank: 2,
		say: "Take the {tonnes} t of {good}.",
		answer: [],
		when: demanded,
		effect: { kind: "give-cargo" },
	},
	{
		id: "demand-bluff",
		speaker: "raider",
		rank: 3,
		say: "There's a patrol on its way.",
		answer: [],
		when: demanded,
		effect: { kind: "bluff" },
	},
];

/** The raider's last word, by what became of its demand. */
export const DEMAND_ANSWERS = {
	refused: DEMAND_REFUSED,
	given: "Good. Now keep flying.",
	believed: "I see them. Another time.",
	caught: "I've looked. There's nobody there.",
	silent: "No answer? Have it your way.",
} as const;

/** What a freighter under attack says, and what it is called: it names itself
 *  no further. https://github.com/jcfischer/seelite/issues/1451 */
export const DISTRESS_LINES = {
	name: "Unknown freighter",
	mayday:
		"Mayday. We're a freighter, and someone's shooting at us. Can anyone help?",
	follow: "Follow our beacon. Please hurry.",
	again: "We're still here. Please hurry.",
	safe: "They're gone. Thank you. We can make port from here.",
} as const;

/** What one side said, in one line, where no screen shows who is speaking. */
export const spokenLine = (name: string, text: string): string =>
	`${name}: ${text}`;

/** What the freighter says to the offer. */
export const AID_ANSWERS: Readonly<Record<AidAnswer, string>> = {
	accepted: `Thank you. With your help we'll be under way in ${INCIDENT_REPAIR_S / 60} minutes.`,
	"under-way": "We have what we need. Thank you.",
	"out-of-reach": "You're too far out. Come alongside and match our speed.",
	nobody: "We don't need help. Thank you.",
};

/** The answer to `Request docking` where no clearance is given, because `c` says nothing there. */
export const TOO_FAR_TO_DOCK = `You're too far out. Ask again inside ${VICINITY_KM.toLocaleString("en-US")} km.`;

/** The words of the screen itself, which nobody says. */
export const RADIO_WORDS = {
	answer: "Answer",
	ignore: "Ignore",
	calling: "is calling",
	waits: "waits",
	onRadio: "is on the radio",
	berth: "Berth",
	ship: "SHIP",
	choose: "choose",
	hurry: "next line",
	dismiss: "close",
	hail: "hail",
} as const;

/** The words of the Comms page itself, which nobody says (T41 to T44). */
export const PAGE_WORDS = {
	people: "People",
	events: "Events",
	calling: "Calling you",
	range: "In range",
	missed: "Missed",
	met: "You have met",
	hail: "Hail",
	next: "Next line",
	missedCall: "missed call",
	target: "target",
	you: "You",
	survivorOf: "Survivor of the",
	nobody: "Nobody is in range.",
	noEvents: "No signals",
	noRadio: "This cabin has no screen for calls.",
} as const;

/** A missed call as the Events view records it (T44). */
export const missedCallLine = (name: string): string =>
	`Missed call from ${name}`;

/** A caller in one line, on the screen's hold bar, in its header and where the screen cannot be seen. */
export const callingLine = ({ name }: { readonly name: string }): string =>
	`${name} ${RADIO_WORDS.calling}`;

const said = (line: string, name: string, does: string | null) =>
	line.replaceAll("{name}", name).replaceAll("{does}", does ?? "");

/** One party's speaker and refusals, with its name put into the authored lines. */
export function voiced(
	id: VoiceId,
	party: Speaker["party"],
): {
	readonly speaker: Speaker;
	readonly refusals: Readonly<Record<"attacked" | "fight" | "transit", string>>;
} {
	const voice = PILOT_VOICES[id];
	const say = (line: string) => said(line, party.name, party.does);
	return {
		speaker: {
			party,
			kind: voice.kind,
			opening: [say(voice.opening)],
			goodbye: say(voice.goodbye),
		},
		refusals: {
			attacked: say(voice.attacked),
			fight: say(voice.fight),
			transit: say(voice.transit),
		},
	};
}

/** An ordinary ship's trade, or a freighter's lines under its own hull's name. */
export const tradeOf = (hull: HullId): Trade =>
	HULL_TRADES[hull] ?? { voice: "freighter", does: hull };
