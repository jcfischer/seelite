import type { StopId } from "./trail";

export interface Line {
	readonly who: string;
	readonly text: string;
}
const say = (who: string, text: string): Line => ({ who, text });

export interface StopScript {
	readonly marker: string;
	readonly found: string;
	readonly title: string;
	readonly log: (next: string) => readonly Line[];
	readonly pointer: (next: string) => string;
	readonly refuels: boolean;
}

export const OPENING = (home: string, first: string): readonly Line[] => [
	say(
		"HARBOUR",
		`${home}. Last berth with a light on. After this you're your own harbour.`,
	),
	say(
		"HARBOUR",
		"Three ships went out from here thirty-one years ago. Long Spoon, Tuesday, Second Opinion. They still owe us for the berths.",
	),
	say(
		"HARBOUR",
		`Long Spoon got one position back to us before the radio gave out. ${first}. That's all anyone's got.`,
	),
];

export const OPENING_POINTER = (first: string): string =>
	`Long Spoon last called from ${first}, thirty-one years ago.`;

export const STOPS: Readonly<Record<StopId, StopScript>> = {
	"long-spoon": {
		marker: "SOMETHING COLD",
		found: "A hull. No lights. It has been turning for a long time.",
		title: "LONG SPOON, DAY 19",
		log: (next) => [
			say(
				"ACHTERBERG",
				"Long Spoon, day nineteen. The pump's gone and I'm not going to be brave about it.",
			),
			say(
				"ACHTERBERG",
				"We've put the fuel into Tuesday and the food into Pim.",
			),
			say(
				"ACHTERBERG",
				"Teo is naming the stars after himself. He's up to four. I've asked him to stop at ten.",
			),
			say(
				"ACHTERBERG",
				`If you came after us, we've left things at his fourth. On your chart it'll be ${next}. He'd like it known as Lind 4.`,
			),
		],
		pointer: () => "Achterberg says they left things at LIND 4.",
		refuels: false,
	},
	"lind-4": {
		marker: "A DRUM, LASHED TO A DRUM",
		found:
			"Two fuel drums and a crate, tied together with a dressing-gown cord.",
		title: "CACHE AT LIND 4",
		log: (next) => [
			say("LIND", "Hello from Lind 4. Fuel, sealant, eleven tins of peaches."),
			say(
				"LIND",
				"Runa says leave the peaches for whoever's behind us. There's no one behind us. I've looked.",
			),
			say(
				"LIND",
				"Up ahead the stars go dim for a long way. Too cold to drink from. You fly right up to one and it gives you nothing.",
			),
			say(
				"LIND",
				`So we're stopping at the last warm one until Pim has done the sums. ${next}. Bring a spoon.`,
			),
		],
		pointer: (next) =>
			`Lind says they stopped at the last warm star, ${next}, so that Pim could do sums.`,
		refuels: true,
	},
	tuesday: {
		marker: "A SHIP, DOOR OPEN",
		found:
			"Tuesday. Nothing wrong with it. The door is open and the bunks are made.",
		title: "TUESDAY, DAY 61",
		log: (next) => [
			say(
				"OSEI",
				"Pim Osei, day sixty-one. Tuesday stays here. One ship gets across on the fuel of two.",
			),
			say(
				"OSEI",
				"I've put two cans out in the dark, a full tank in each. I went out and came back twice. I told Runa afterwards.",
			),
			say(
				"OSEI",
				`Fill up here first, right to the top. The first can's at ${next}.`,
			),
			say(
				"OSEI",
				"Don't go looking at things on the way. I did. It's a long way.",
			),
		],
		pointer: (next) =>
			`Osei's first can is at ${next}. Fill the tank here before you go: nothing ahead can be scooped.`,
		refuels: false,
	},
	"dark-one": {
		marker: "OSEI'S FIRST CAN",
		found: "One can, one lamp. The lamp comes on when you get close.",
		title: "THE FIRST CAN",
		log: (next) => [
			say("OSEI", "First can. You filled up when I said. Good."),
			say(
				"OSEI",
				"It's quiet, isn't it. I sang on the way back. I'm not saying what.",
			),
			say("OSEI", `Second can's at ${next}. Straight there.`),
		],
		pointer: (next) => `Osei's second can is at ${next}. Straight there.`,
		refuels: true,
	},
	"dark-two": {
		marker: "OSEI'S SECOND CAN",
		found: "Another can. Someone has drawn a spoon on it.",
		title: "THE SECOND CAN",
		log: (next) => [
			say("LIND", "Teo here. Pim's asleep, so you get me."),
			say(
				"LIND",
				"Last night Runa got music on the radio. Not ours. A dance band, miles off, and somebody counting them in.",
			),
			say("LIND", "We've played it back about forty times."),
			say(
				"LIND",
				"Nobody's said anything about going home since. I noticed that this morning.",
			),
			say(
				"LIND",
				`The stars warm up again after this. It's loudest over by ${next}, so that's where we're going.`,
			),
		],
		pointer: (next) => `They heard a dance band. It was loudest at ${next}.`,
		refuels: true,
	},
	"second-opinion": {
		marker: "A LAMP",
		found:
			"Second Opinion. The lamp is still on. The cradle for the small boat is empty.",
		title: "SECOND OPINION, DAY 212",
		log: () => [
			say(
				"ACHTERBERG",
				"Day two hundred and twelve. From here the music has words in it. There are people over there. I can hear them arguing about parking.",
			),
			say(
				"ACHTERBERG",
				"We'd fuel left for the small boat and two in it. Teo said draw lots. So I held the lots, and I cheated.",
			),
			say(
				"ACHTERBERG",
				"Day two hundred and thirty. The band stopped in the middle of a tune and somebody read out two names. Lind. Osei. They said both of them wrong.",
			),
			say("ACHTERBERG", "Then they went back to the top of the tune."),
			say(
				"ACHTERBERG",
				"Day two hundred and forty-four. There's a boat coming for me on Thursday. Teo's in it. He says there are peaches.",
			),
			say(
				"ACHTERBERG",
				"I'm leaving the lamp on. We never named this one. Teo wanted to, and I said no, leave it for whoever comes.",
			),
		],
		pointer: () => "",
		refuels: true,
	},
};

export const ENDING = (
	star: string,
	jumps: number,
	charted: number,
): readonly Line[] => [
	say("CHART", `The star is ${star} now.`),
	say(
		"CHART",
		`${jumps} jumps out. ${charted} ${charted === 1 ? "star has" : "stars have"} your name.`,
	),
];

export const LAST_MAIL: Line = say(
	"ILSE",
	"It's Ilse. Some port I can't pronounce says it can get this to you if I'm quick. There are two flowers now. That's all. Two.",
);

export interface Mail {
	readonly atJump: number;
	readonly age: string;
	readonly line: Line;
}
export const MAIL: readonly Mail[] = [
	{
		atJump: 1,
		age: "sent 2 hours ago",
		line: say(
			"ILSE",
			"It's Ilse from downstairs. I've got your key, I've got the plant, and I've got your instructions for the plant, which are longer than I expected.",
		),
	},
	{
		atJump: 3,
		age: "sent yesterday",
		line: say(
			"ILSE",
			"Plant's fine. A man came about the boiler. He says it isn't the boiler.",
		),
	},
	{
		atJump: 5,
		age: "sent 4 days ago",
		line: say(
			"ILSE",
			"It was the boiler. Also there's a flower on your plant. Did you know it did that?",
		),
	},
	{
		atJump: 8,
		age: "sent 11 days ago",
		line: say(
			"ILSE",
			"They say these take a while to reach you now, so I don't know when you'll be hearing this. The flower came off. I've kept it for you, it's on the windowsill in the",
		),
	},
];

export const ENCOUNTER_IDS = [
	"apology",
	"band",
	"rock",
	"recording",
	"race",
] as const;
export type EncounterId = (typeof ENCOUNTER_IDS)[number];

export interface Reply {
	readonly label: string;
	readonly lines: readonly Line[];
	readonly fuelLy?: number;
}
export interface EncounterScript {
	readonly marker: string;
	readonly fromLy: number;
	readonly hint: (at: string) => string;
	readonly overheard: readonly Line[];
	readonly close: readonly Line[];
	readonly replies?: readonly [Reply, Reply];
	readonly stillS?: number;
	readonly stirred?: Line;
	readonly after?: readonly Line[];
}

export const ENCOUNTERS: Readonly<Record<EncounterId, EncounterScript>> = {
	apology: {
		marker: "FOUR SHIPS, ONE DARK",
		fromLy: 3,
		hint: (at) =>
			`There is an argument going on at ${at}. Too faint to follow. Somebody says "cake".`,
		overheard: [
			say(
				"HANNO",
				"He can hear us. He's put his lights off. That's how I know.",
			),
			say("PETRA", "Dov. Dov, we brought the cake."),
		],
		close: [
			say("HANNO", "He won't come out till Petra says sorry."),
			say("PETRA", "I've said sorry."),
			say(
				"DOV",
				"You, in the new ship. You heard that. Did that sound like sorry to you?",
			),
		],
		replies: [
			{
				label: "It sounded like sorry",
				lines: [
					say("DOV", "Hm."),
					say("DOV", "What kind of cake."),
					say(
						"HANNO",
						"He's put his lights on. Petra, he's put his lights on.",
					),
				],
			},
			{
				label: "It did not",
				lines: [
					say("DOV", "Thank you."),
					say("PETRA", "Oh, for... all right. I'm sorry I sold the boat, Dov."),
					say("DOV", "See, that was one. What kind of cake?"),
				],
			},
		],
	},
	band: {
		marker: "A HAULER, HUMMING",
		fromLy: 20,
		hint: (at) => `Something low and slow from ${at}. It might be a tuba.`,
		overheard: [
			say("CONDUCTOR", "From the top, then. Not you, Willem."),
			say(
				"CONDUCTOR",
				"Hello, anyone? Upper Marrow Silver Band. We are between engagements. We are also between stars.",
			),
		],
		close: [
			say("CONDUCTOR", "We had plenty of fuel. Then there was an encore."),
			say(
				"WILLEM",
				"Two light years would do it. We'd play you something, but you'd have to like the tuba.",
			),
		],
		replies: [
			{
				label: "Give them 2 LY of fuel",
				fuelLy: -2,
				lines: [
					say("CONDUCTOR", "Oh, you lovely person. Willem, the good one."),
					say("WILLEM", "I only know the one."),
					say(
						"CONDUCTOR",
						"There's a port out past the cold stars that's mad for brass. Always has been. We go round the long way.",
					),
				],
			},
			{
				label: "I need it myself",
				lines: [
					say("CONDUCTOR", "No, no. You've further to go than us."),
					say(
						"WILLEM",
						"My cousin's coming with a can. We'll do the slow one.",
					),
				],
			},
		],
	},
	rock: {
		marker: "WRECKAGE, AND A POD",
		fromLy: 38,
		hint: (at) =>
			`One voice at ${at}, saying the same four words, stopping, and saying them again.`,
		overheard: [
			say("PELL", "The rock moved. I want that written down."),
			say("PELL", "The rock. Moved."),
		],
		close: [
			say(
				"PELL",
				"Casimir Pell. That was my ship. That, and that, and that bit.",
			),
			say(
				"PELL",
				"Can you see a rock? No. You can't, can you. Because it's left.",
			),
			say("PELL", "You'll back me up on this."),
		],
		replies: [
			{
				label: "The rock moved",
				lines: [
					say(
						"PELL",
						"Thank you. Could you say it again, slower? I'm recording.",
					),
					say(
						"PELL",
						"My sister's an hour away. She's going to say rocks don't move.",
					),
				],
			},
			{
				label: "Rocks don't move",
				lines: [
					say("PELL", "You sound exactly like my sister."),
					say("PELL", "She's an hour away. Go on, then. Mind the rock."),
				],
			},
		],
	},
	recording: {
		marker: "A SMALL SHIP, LISTENING",
		fromLy: 60,
		hint: (at) =>
			`Nothing from ${at}. No static, even. As if somebody had asked it to be quiet.`,
		overheard: [
			say("A WOMAN", "Could you bring your engine down, please."),
			say("A WOMAN", "Not off. Down."),
		],
		close: [
			say(
				"A WOMAN",
				"I'm recording the star. When they get this cold they tick.",
			),
			say("A WOMAN", "You have to wait for it. Could you stop there?"),
		],
		stillS: 40,
		stirred: say("A WOMAN", "That was you. It's all right. We'll go again."),
		after: [
			say("A WOMAN", "There. Did you... no, you wouldn't have. Listen."),
			say("RECORDING", "...tick.          ...tick."),
			say("A WOMAN", "And that thump at the start is you, arriving."),
			say("A WOMAN", "I think I'll leave it in."),
		],
	},
	race: {
		marker: "TWO SHIPS, NOT MOVING MUCH",
		fromLy: 82,
		hint: (at) => `Two people counting at ${at}. Not together.`,
		overheard: [
			say("ABEL", "I was ahead on Tuesday."),
			say("CONSTANCE", "You were ahead because I let you."),
		],
		close: [
			say("CONSTANCE", "It's a race. Engines off, first one past the star."),
			say("ABEL", "Six years in June."),
			say("CONSTANCE", "You've got eyes. Who's in front?"),
		],
		replies: [
			{
				label: "Constance",
				lines: [
					say("CONSTANCE", "Ha!"),
					say("ABEL", "It's the angle. They're at an angle."),
					say("CONSTANCE", "Come by in four years. That's when it gets good."),
				],
			},
			{
				label: "Abel",
				lines: [
					say("ABEL", "Thank you. Write that down, Constance."),
					say("CONSTANCE", "I'm not writing it down."),
					say("ABEL", "She's writing it down."),
				],
			},
		],
	},
};

export const MULE_COMING: readonly Line[] = [
	say("MULE", "MULE HEARD YOU. MULE IS ON ITS ROUND. HOLD STILL."),
];
export const MULE_HERE: readonly Line[] = [
	say("MULE", "ONE JUMP. MULE ALWAYS GIVES ONE JUMP."),
	say(
		"MULE",
		"SOMEBODY ASKED MULE TO KEEP COMING ROUND. NOBODY HAS ASKED MULE TO STOP.",
	),
];

export const COLD_ARRIVAL =
	"The star is the colour of a stove somebody has turned off. There is nothing here to scoop.";

const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven"];
const ORDINAL = [
	"first",
	"second",
	"third",
	"fourth",
	"fifth",
	"sixth",
	"seventh",
];
const NOTES = [
	"Nobody has counted them before.",
	"You are the first to write that down.",
	"It has gone on like this without anybody looking.",
	"No one was here, and now someone was.",
];

/** What the chart says of a star once the pilot has charted it, from its bodies. */
export function chartNote(
	index: number,
	planets: readonly { moons: number }[],
): string {
	const n = planets.length;
	const worlds = `${COUNT[n] ?? n} ${n === 1 ? "world" : "worlds"}.`;
	const most = planets.reduce(
		(b, p, i) => (p.moons > planets[b].moons ? i : b),
		0,
	);
	const moons = planets[most]?.moons ?? 0;
	const detail = moons
		? ` The ${ORDINAL[most] ?? "last"} has ${COUNT[moons]?.toLowerCase() ?? moons} ${moons === 1 ? "moon" : "moons"}.`
		: "";
	return `${worlds}${detail} ${NOTES[index % NOTES.length]}`;
}
