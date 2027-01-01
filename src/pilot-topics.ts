import type { SpeakerFacts, SpeakerKind, TopicRow } from "./conversation";
import {
	DEMAND_REPLIES,
	OFFER_AID,
	REQUEST_DOCKING,
	STATION_REPORTS,
} from "./pilot-lines";

/** The kinds of news a pilot or a station can pass on. */
export type NewsKind = "overdue" | "mayday" | "unanswered";

type NewsLines = Readonly<Partial<Record<NewsKind, readonly [string]>>>;

interface Topic extends Omit<TopicRow, "id" | "speaker" | "rank"> {
	readonly topic: string;
	readonly news?: NewsLines;
}

const inOrder = (
	speaker: SpeakerKind,
	from: number,
	topics: readonly Topic[],
): TopicRow[] =>
	topics.map(({ topic, ...row }, at) => ({
		...row,
		id: `${speaker}-${topic}`,
		speaker,
		rank: from + at,
	}));

const HEADED = "Where are you headed?";
const CARRYING = "What are you carrying?";
const NEWS = "Any news?";
const RECORD = "Is my record clean?";

const underWay = ({ own }: SpeakerFacts) => own.voyage !== undefined;
const declines = ({ own }: SpeakerFacts) => own.declines !== undefined;
const hears = { kind: "hear-report" } as const;

/**
 * What ordinary pilots and stations say about their own voyage and what they
 * have heard. The principal approved every line, and a change to any of them
 * needs a new yes: `docs/specs/communications.md` §11.
 */
export const PILOT_TOPICS: readonly TopicRow[] = [
	...inOrder("freighter", 10, [
		{
			topic: "route",
			say: HEADED,
			answer: ["{destination}. I'm due there in {time}."],
			again: ["Still {destination}. Nothing has changed."],
		},
		{
			topic: "cargo",
			say: CARRYING,
			answer: ["Mostly {good}."],
			again: ["Still {good}. It's the same load."],
		},
		{
			topic: "cargo-declined",
			say: CARRYING,
			answer: ["That's between me and the buyer."],
			again: ["I told you, that's between me and the buyer."],
			when: declines,
		},
		{
			topic: "news",
			say: NEWS,
			answer: ["I've heard nothing. I only talk to the dock."],
			again: ["You've had all my news."],
			news: {
				overdue: [
					"{source} says a load of {good} from {origin} never arrived. That was {age} ago.",
				],
				mayday: [
					"{source} heard a freighter call for help near {system}. That was {age} ago.",
				],
				unanswered: [
					"{source} heard a Mayday near {system}, and then it stopped. That was {age} ago.",
				],
			},
			when: underWay,
			effect: hears,
		},
	]),
	...inOrder("patrol", 10, [
		{
			topic: "record-clean",
			say: RECORD,
			answer: ["Your record is clean. Keep it that way."],
			again: ["Still clean."],
			when: ({ record }) => record.clean !== undefined,
		},
		{
			topic: "record-wanted",
			say: RECORD,
			answer: [
				"No. You're wanted here, and the shipyards won't take you until that passes.",
			],
			again: ["You're still wanted here."],
			when: ({ record }) => record.wanted !== undefined,
		},
		{
			topic: "trouble",
			say: "Any trouble about?",
			answer: ["Nothing reported. I'd like it to stay that way."],
			again: ["Nothing new since you last asked."],
			news: {
				overdue: [
					"{source} reported a load of {good} overdue, {age} ago. I have nothing newer.",
				],
				mayday: [
					"{source} heard a freighter call for help near {system}, {age} ago. I have nothing newer.",
				],
				unanswered: [
					"{source} heard a Mayday near {system} go silent, {age} ago. Nobody had answered it.",
				],
			},
			when: underWay,
			effect: hears,
		},
		{
			topic: "route",
			say: HEADED,
			answer: ["I'm on patrol. I don't give out my route."],
			again: ["I told you, I don't give out my route."],
			when: underWay,
		},
	]),
	...inOrder("miner", 10, [
		{
			topic: "route",
			say: HEADED,
			answer: ["{destination}. I'll sleep when I've docked."],
			again: ["Still {destination}, and I still haven't slept."],
		},
		{
			topic: "cargo",
			say: CARRYING,
			answer: ["Mostly {good}. Nothing worth stealing, if that's why you ask."],
			again: ["Still {good}, same as before."],
		},
		{
			topic: "cargo-declined",
			say: CARRYING,
			answer: ["I'd sooner not say. Nothing personal."],
			again: ["I'd still sooner not say."],
			when: declines,
		},
		{
			topic: "news",
			say: NEWS,
			answer: ["No news here. I've had nobody to talk to."],
			again: ["That's all I know."],
			news: {
				overdue: [
					"A load of {good} is late. I have that from {source}, and it's {age} old.",
				],
				mayday: [
					"Somebody called Mayday near {system}. I have that from {source}, and it's {age} old.",
				],
				unanswered: [
					"There was a Mayday near {system}, then nothing. That's from {source}, {age} ago.",
				],
			},
			when: underWay,
			effect: hears,
		},
	]),
	...inOrder("prospector", 10, [
		{
			topic: "route",
			say: HEADED,
			answer: ["{destination}. I don't talk about where I go after that."],
			again: ["{destination}, as I said."],
		},
		{
			topic: "rock",
			say: "Know any good rock?",
			answer: ["There's a charted field near {body}. Everyone knows that one."],
			again: ["Only the one near {body}."],
			when: underWay,
		},
		{
			topic: "cargo",
			say: CARRYING,
			answer: ["If I told you, you'd go and look for it."],
			again: ["No. Go and find your own."],
			when: underWay,
		},
		{
			topic: "news",
			say: NEWS,
			answer: ["Nobody tells me anything, and I don't ask."],
			again: ["I've nothing new for you."],
			news: {
				overdue: [
					"{source} was still waiting for a load of {good}, {age} ago.",
				],
				mayday: [
					"{source} heard a Mayday near {system}, {age} ago. I'd be careful there.",
				],
				unanswered: [
					"{source} heard a Mayday near {system}, {age} ago. It went quiet, and nobody had answered.",
				],
			},
			when: underWay,
			effect: hears,
		},
	]),
	...inOrder("station", 10, [
		{
			topic: "shortage",
			say: "What are you short of?",
			answer: ["{good}. We'll buy what you bring."],
			again: ["Still {good}."],
		},
		{
			topic: "news",
			say: NEWS,
			answer: ["Nothing overdue that we know of."],
			again: ["Nothing new to report."],
			news: {
				overdue: [
					"{source} reported a load of {good} overdue, {age} ago. Nothing since.",
				],
			},
			when: ({ own }) => own.answersNews !== undefined,
			effect: hears,
		},
	]),
];

const WORK = "Heard of any work?";

/** What the people an incident left behind can be asked. The principal approved
 *  every line: `docs/specs/communications.md` §11. */
export const PEOPLE_TOPICS: readonly TopicRow[] = [
	...inOrder("survivor", 10, [
		{
			topic: "home",
			say: "How are you?",
			answer: ["Better. I'm glad to be home."],
			when: ({ own }) => own.home !== undefined,
		},
		{
			topic: "ashore",
			say: "How are you?",
			answer: ["I'm all right here. It's quiet."],
			when: ({ own }) => own.ashore !== undefined,
		},
		{
			topic: "work",
			say: WORK,
			answer: ["{source} was short of {good}, {age} ago. I thought of you."],
		},
		{
			topic: "no-work",
			say: WORK,
			answer: ["Nothing yet. I'll tell you when I do."],
			when: ({ own }) => own.listening !== undefined,
		},
	]),
	...inOrder("merchant", 10, [
		{
			topic: "work",
			say: WORK,
			answer: ["{source} had courier work, {age} ago. You might ask there."],
		},
	]),
];

/** Every topic a pilot can raise on the radio. */
export const RADIO_TOPICS: readonly TopicRow[] = [
	REQUEST_DOCKING,
	STATION_REPORTS,
	OFFER_AID,
	...DEMAND_REPLIES,
	...PILOT_TOPICS,
	...PEOPLE_TOPICS,
];
