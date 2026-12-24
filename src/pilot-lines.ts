import type { Speaker, SpeakerKind, TopicRow } from "./conversation";
import { VICINITY_KM } from "./docking";
import type { HullId } from "./hull";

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
	tender: {
		kind: "raider",
		opening: "{name}. We're working here. Move along.",
		goodbye: "Move along.",
		attacked: "You shot at us. We're not talking to you.",
		fight: "You shot at us. We're not talking to you.",
		transit: "We're working here. Move along.",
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

export type VoiceId = keyof typeof PILOT_VOICES;

/** The trade a hull is flown for, as the pilot is introduced, and whose lines they speak. */
export const HULL_TRADES: Partial<
	Record<HullId, { readonly voice: VoiceId; readonly does: string }>
> = {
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

/** The answer to `Request docking` where no clearance is given, because `c` says nothing there. */
export const TOO_FAR_TO_DOCK = `You're too far out. Ask again inside ${VICINITY_KM.toLocaleString("en-US")} km.`;

/** The words of the block itself, which nobody says. */
export const GLASS_WORDS = {
	answer: "Answer",
	ignore: "Ignore",
	calling: "is calling",
	waits: "waits",
	by: { pilot: "YOU", ship: "SHIP", speaker: null },
	choose: "choose",
	hurry: "next line",
	dismiss: "close",
	next: "next",
	previous: "previous",
} as const;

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
export const tradeOf = (
	hull: HullId | undefined,
): { readonly voice: VoiceId; readonly does: string } =>
	(hull && HULL_TRADES[hull]) ?? {
		voice: "freighter",
		does: hull ?? "ship",
	};
