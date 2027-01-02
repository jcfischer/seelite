/**
 * The public changelog: the major changes a returning player would notice,
 * newest first. The home threshold prints the latest `HOME_CHANGELOG_COUNT`,
 * and Field Notes prints them all (#573).
 *
 * **What counts as major.** A player-visible change that a returning player
 * would notice: a new ship, system, kind of work, mechanic or screen. Not a
 * refactor, probe work, performance tuning or an internal fix. #573 adds this
 * question to the delivery SOP in the Notes of the machine map (#1): a node
 * that answers yes adds its entry here in the same pull request, and the
 * principal approves the sentence before the merge.
 *
 * **The canon boundary holds here too.** An entry names a thing a pilot can
 * do or see. It does not name a story fact, a discovery or a resolution
 * (`docs/specs/product-and-website-direction.md`, "Voice and canon boundary").
 *
 * `node` is provenance only. The repo is private, so the page never prints it.
 *
 * This module imports nothing, so the headless tier can read it whole.
 */
export type ChangelogEntry = {
	/** `YYYY-MM-DD`, the day the change reached `main`. */
	readonly date: string;
	/** One plain sentence. No markup: it is printed as it stands. */
	readonly text: string;
	/** The work-graph node that shipped it. Never rendered. */
	readonly node?: number;
};

export const CHANGELOG: readonly ChangelogEntry[] = [
	{
		date: "2027-01-02",
		text: "In a few populous, high-tech systems, you can dock at either of two giant habitats spinning in opposite directions.",
		node: 1834,
	},
	{
		date: "2027-01-02",
		text: "You can now tell the rescue pod, cargo and flight recorder apart as you approach a wreck.",
		node: 1832,
	},
	{
		date: "2027-01-02",
		text: "You can see soot around the engines and streaks trailing back from the vents.",
		node: 1835,
	},
	{
		date: "2027-01-02",
		text: "Your Courier or Explorer now carries a three-digit number and amber stripes on its engine housings.",
		node: 1831,
	},
	{
		date: "2027-01-02",
		node: 1830,
		text: "In chase view, you can see shadows where the engines meet the hull.",
	},
	{
		date: "2027-01-02",
		text: "The station screen no longer blinks out for a moment while you're docked.",
		node: 1807,
	},
	{
		date: "2027-01-01",
		text: "The interceptor, freighter, explorer, tug and prospector now have the Courier's three-screen cockpit, and you can talk to ships and stations from all of them.",
		node: 1716,
	},
	{
		date: "2027-01-01",
		text: "Survivors you rescued and buyers of your flight recordings now remember you when you call them, and a station thanks you for bringing back its cargo.",
		node: 1578,
	},
	{
		date: "2027-01-01",
		text: "You can now supply your own materials for equipment and deliver them over several trips to build a ship.",
		node: 1470,
	},
	{
		date: "2026-12-31",
		text: "The Bastion parked at a trade station is now solid, so flying into it damages your ship.",
		node: 1768,
	},
	{
		date: "2026-12-31",
		text: "A missed freight delivery can now leave a refinery short of supplies and a shipyard short of Alloys.",
		node: 1469,
	},
	{
		date: "2026-12-31",
		text: "You can now spot a courier by its turquoise band and a Longwall miner by its orange stripes.",
		node: 1544,
	},
	{
		date: "2026-12-31",
		text: "On a close pass by a Coriolis station, you can now see steel frames around the radiators and service bridges over the pipes.",
		node: 1543,
	},
	{
		date: "2026-12-31",
		text: "Some raiders now ask for your cargo before they attack, and you can hand over your largest load, refuse, or claim a patrol is on its way.",
		node: 1577,
	},
	{
		date: "2026-12-31",
		text: "At a shipyard, you can watch a drone bring a new armour plate to the Rampart and a welding arm seal it in place.",
		node: 1693,
	},
	{
		date: "2026-12-31",
		text: "You can now ask other pilots where they are headed, what they carry and what news they have, and ask a station what it is short of.",
		node: 1577,
	},
	{
		date: "2026-12-30",
		text: "Fly alongside the Rampart in a shipyard and you can see two crew members working beside an open section of armour.",
		node: 1692,
	},
	{
		date: "2026-12-30",
		text: "Fly alongside a parked Bastion and you can spot a Lance on deck and a crew member working outside.",
		node: 1680,
	},
	{
		date: "2026-12-29",
		text: "The docking computer now flies around the station and any megaship parked there, and lets go when it finds no clear way out.",
		node: 1753,
	},
	{
		date: "2026-12-29",
		text: "The megaship in a shipyard is now solid, so flying into it damages your ship.",
		node: 1712,
	},
	{
		date: "2026-12-29",
		text: "A captain you rescued, or a buyer of your flight recording, may now tip you off to work in another system.",
		node: 1456,
	},
	{
		date: "2026-12-28",
		text: "A merchant will now pay double for a flight recording if you promise not to give it to anyone else.",
		node: 1450,
	},
	{
		date: "2026-12-28",
		text: "The Rampart now shows its armour, pressure locks and service trenches as you fly past it.",
		node: 1688,
	},
	{
		date: "2026-12-28",
		text: "Distress calls now come about twice as often.",
		node: 1719,
	},
	{
		date: "2026-12-27",
		text: "You can now sell copies of a freighter’s flight recording to different buyers.",
		node: 1446,
	},
	{
		date: "2026-12-27",
		text: "When you fight off a freighter's attacker, your Journal now keeps a line about it.",
		node: 1720,
	},
	{
		date: "2026-12-27",
		text: "Some distress calls are now pirate traps.",
		node: 1452,
	},
	{
		date: "2026-12-27",
		text: "When you finish a rescue, it now leaves the Board and stays in your Journal as one line.",
		node: 1664,
	},
	{
		date: "2026-12-27",
		text: "Stations now report the distress calls they hear, and your ship carries each report on to the next dock.",
		node: 1442,
	},
	{
		date: "2026-12-26",
		text: "Freighters under attack now call you for help, and you can hear their distress beacon.",
		node: 1451,
	},
	{
		date: "2026-12-26",
		text: "When pirates attack a freighter, you now have a few minutes to reach its distress beacon and chase them off.",
		node: 1447,
	},
	{
		date: "2026-12-26",
		text: "A recovered tonne of freight can now be returned, taken as a rescued captain's payment, kept once its claim lapses, or sold to a fence.",
		node: 1448,
	},
	{
		date: "2026-12-26",
		text: "At some of the richest industrial worlds, you can dock between the two turning wheels of an Orbital Metropolis.",
		node: 1676,
	},
	{
		date: "2026-12-25",
		text: "Freighters now go missing far out on their routes, and once you hear about one you can pick its distress beacon in Navigation and fly there.",
		node: 1661,
	},
	{
		date: "2026-12-25",
		text: "Freighters can now be lost to pirates, crash or break down, and in the Courier you can fly up to a broken-down one, hail it and offer to help with the repair.",
		node: 1443,
	},
	{
		date: "2026-12-25",
		text: "The Comms page now shows who you can talk to and what was said, with events in their own view.",
		node: 1576,
	},
	{
		date: "2026-12-25",
		text: "As you fly in, you can now watch shuttles, tugs and welding drones at work.",
		node: 1651,
	},
	{
		date: "2026-12-25",
		text: "Your ship sounds bigger and heavier, and the cruise and jump drives now sound like heavy machinery.",
	},
	{
		date: "2026-12-25",
		text: "Some systems now have piano music, in four styles.",
	},
	{
		date: "2026-12-25",
		text: "The flight music sounds fuller and changes more from system to system.",
	},
	{
		date: "2026-12-25",
		text: "You can now melt ice from a gas giant's rings with a Mining Laser and sell the water, and refineries pay the most for it.",
		node: 1619,
	},
	{
		date: "2026-12-24",
		text: "In the Courier, the right screen now lets you hail any ship or station and ask for docking clearance.",
		node: 1575,
	},
	{
		date: "2026-12-24",
		text: "With a rescue berth fitted, you can take a survivor out of their pod and get a tonne of cargo space back.",
		node: 1445,
	},
	{
		date: "2026-12-24",
		text: "You can now mine ore in a gas giant's icy rings, look for far-off asteroids in a stellar belt, or fly through 768 km of lunar debris.",
		node: 1600,
	},
	{
		date: "2026-12-24",
		text: "A new long-range tank holds enough fuel for two and a half full jumps, and unlocks at rung 5 of the exploration ladder.",
		node: 1579,
	},
	{
		date: "2026-12-24",
		text: "If you have heard about a lost freighter, get to the wreck within eight game hours of the loss or salvagers will take it.",
		node: 1438,
	},
	{
		date: "2026-12-23",
		text: "The Courier has a new three-screen cockpit where you can zoom in on the consoles, pick contacts on the radar and fly with throttle, stick and pedals.",
		node: 1547,
	},
	{
		date: "2026-12-22",
		text: "Asteroid fields now have different kinds of rock, and the metallic-looking ones are more likely to give a rich survey.",
		node: 1555,
	},
	// https://github.com/jcfischer/seelite/pull/1549
	{
		date: "2026-12-22",
		text: "Combat lasers now glow and pulse, and flare where they hit.",
	},
	// https://github.com/jcfischer/seelite/pull/1542
	{
		date: "2026-12-22",
		text: "Your ship now warns you when half its hull is gone, and sounds an alarm if you are still being shot at.",
	},
	{
		date: "2026-12-22",
		text: "With a banked career rating, you can now look further into a missing freighter through the market, its beacon or the damage.",
		node: 1435,
	},
	{
		date: "2026-12-21",
		text: "You can now scoop up survivor pods, claimed freight and flight recorders from a missing freighter.",
		node: 1436,
	},
	{
		date: "2026-12-20",
		text: "When you eject, you now drift away from your dark ship before your beacon calls for rescue.",
		node: 1414,
	},
	{
		date: "2026-12-17",
		text: "When your ship is destroyed, the panels now go dark and you see it blow up from outside.",
		node: 1413,
	},
	{
		date: "2026-12-16",
		text: "After you lose a ship, the screen now stays dark and tells you why until you wake up at a dock, or until you open Commander if nobody comes to rescue you.",
		node: 1412,
	},
	{
		date: "2026-11-27",
		text: "Classical music now plays at the big moments, from Also sprach Zarathustra when you start to Holst's Mars in your first fight.",
		node: 771,
	},
	{
		date: "2026-11-16",
		text: "You can now mine asteroids with Mining Lasers or the Longwall's drill, then sell the ore raw or have a refinery process it.",
		node: 1197,
	},
	{
		date: "2026-11-14",
		text: "The Warden, Shiv, Sluice, Bastion and Rampart have new hulls, and the habitats on the two capital ships turn.",
		node: 1035,
	},
	{
		date: "2026-11-13",
		text: "Your trading rank now counts what you really earned, after the cost of buying and processing.",
		node: 1192,
	},
	// https://github.com/jcfischer/seelite/issues/1229
	{
		date: "2026-11-12",
		text: "The Longwall's drill camera shows a live view of the drill.",
		node: 1229,
	},
	// https://github.com/jcfischer/seelite/issues/1198
	{
		date: "2026-11-09",
		text: "The Longwall has its own two-seat bridge.",
		node: 1198,
	},
	// https://github.com/jcfischer/seelite/issues/1043 — sentence approved by the principal, 2026-11-07.
	{
		date: "2026-11-09",
		text: "Asteroid fields spread into irregular clusters and gaps.",
		node: 1209,
	},
	{
		date: "2026-11-07",
		text: "Rare asteroid fields now show up once you are within 1,000 km of them, and the Long-Range Scanner can point you to the right region.",
		node: 1191,
	},
	{
		date: "2026-11-06",
		text: "Drum stations show more detail, and the gaps between hull plates on Ring, Drum and Wheel stations are gone.",
		node: 1152,
	},
	{
		date: "2026-11-02",
		text: "You can now choose a normal or a wide cockpit view, and the game remembers your choice.",
		node: 1155,
	},
	// https://github.com/jcfischer/seelite/issues/1142 — sentence approved by the principal, 2026-10-30.
	{
		date: "2026-10-30",
		text: "Coriolis stations show more details.",
		node: 1142,
	},
	{
		date: "2026-10-30",
		text: "Cockpit text is now on the cabin's screens instead of over the windscreen.",
		node: 1151,
	},
	// https://github.com/jcfischer/seelite/issues/969 — sentence approved by the principal, 2026-10-27.
	{
		date: "2026-10-27",
		text: "Asteroids are solid: you can crash into a rock, or come to rest against it.",
		node: 969,
	},
	// https://github.com/jcfischer/seelite/issues/1034 — sentence approved by the principal, 2026-10-26.
	{
		date: "2026-10-26",
		text: "New 3d model: The Interceptor.",
		node: 1034,
	},
	{
		date: "2026-10-23",
		text: "Assembly stations are now built from detailed habitat, truss and service modules around a rotating docking hub.",
		node: 1073,
	},
	{
		date: "2026-10-22",
		text: "Salvaged modules can now have a special trait with a downside, and armed ships carry different gear that you can take from their wrecks.",
		node: 875,
	},
	{
		date: "2026-10-20",
		text: "Ring, Drum and Wheel stations have new exteriors, and you dock inside the hub.",
		node: 1033,
	},
	{
		date: "2026-10-19",
		text: "You can now see the rocks in an asteroid field drift and turn, and from far away the field is a scatter of points.",
		node: 968,
	},
	{
		date: "2026-10-19",
		text: "Salvage outposts have a new exterior: a freighter section welded to cargo pods, with a ship's bow, a dish and a lit landing deck.",
		node: 1031,
	},
	{
		date: "2026-10-18",
		text: "You can now dock at a new kind of trade station, the twin-rim Wheel.",
		node: 748,
	},
	// Node #971: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-17",
		text: "You can target asteroid fields and cruise to a safe distance from their centre.",
		node: 971,
	},
	{
		date: "2026-10-16",
		text: "Trade stations now differ from system to system: you may dock at a Coriolis, a Ring, a Drum or an Assembly.",
		node: 747,
	},
	{
		date: "2026-10-14",
		text: "Better scanners now reach farther and scan faster, and a better escape pod saves part of your cargo when you eject.",
		node: 977,
	},
	{
		date: "2026-10-14",
		text: "Armour plating and shield boosters now work, and the Equipment tab shows what a module changes before you buy it.",
		node: 927,
	},
	{
		date: "2026-10-14",
		text: "The sky now has rose and blue nebulae that change as you jump, and nearby clouds light up your hull.",
		node: 685,
	},
	{
		date: "2026-10-13",
		text: "The four refineries, Warren, Collar, Spar and Works, each have a new exterior with a landing pad set into the rock.",
		node: 819,
	},
	{
		date: "2026-10-12",
		text: "The three shipyards, Gantry Works, Foundry Hangar and Crescent Slipway, each have a new exterior.", // glossary-ignore: Hangar
		node: 818,
	},
	{
		date: "2026-10-12",
		text: "Fuel scoops now work: cruise close past a star to refill your hyperspace tank, faster the closer you get.",
		node: 932,
	},
	{
		date: "2026-10-12",
		text: "Extra fuel tanks now let you make more jumps before you refuel, but your longest single jump still depends on the ship.",
		node: 926,
	},
	{
		date: "2026-10-12",
		text: "Stars now heat your hull, so watch the TEMP gauge when you fly close, because a hull that stays too hot starts to fail.",
		node: 931,
	},
	{
		date: "2026-10-12",
		text: "A better power plant or an Extra Energy Unit now gives you more energy, and a better plant also recharges it faster.",
		node: 925,
	},
	{
		date: "2026-10-11",
		text: "The salvage tug is now the Bollard, a 57-metre open-frame tug with twin drives, a towing collar and a winch.",
		node: 814,
	},
	{
		date: "2026-10-11",
		text: "The lasers you fit now decide your firepower, energy use and heat, and kills with stronger weapons earn less combat credit.",
		node: 870,
	},
	{
		date: "2026-10-11",
		text: "Press B to switch fire groups and see which weapon or scanner your trigger will use.",
		node: 893,
	},
	{
		date: "2026-10-11",
		text: "You can now fit out your ship slot by slot, compare modules before you buy, and keep or sell the ones you take out.",
		node: 869,
	},
	{
		date: "2026-10-10",
		text: "Modules now have weight and change how your ship handles, and your spare ones stay in the hold when you change ships.",
		node: 876,
	},
	{
		date: "2026-10-10",
		text: "Cargo now has weight, so a full hold makes your ship slower to speed up and turn.",
		node: 865,
	},
	{
		date: "2026-10-09",
		text: "The miner is now the Longwall, an 84-metre ship with a two-seat bridge, three ore cassettes, folding asteroid anchors and a cutter on a boom.",
		node: 815,
	},
	{
		date: "2026-10-09",
		text: "The courier has a new hull: a long, tapered body between two drives, with the pilot visible under the canopy.",
		node: 812,
	},
	{
		date: "2026-10-08",
		text: "The cockpit is rebuilt, with a low industrial dashboard and worn instrument screens under a tapered canopy.",
		node: 792,
	},
	{
		date: "2026-10-08",
		text: "Coriolis stations now look weathered and crowded with machinery, with lights around their docking bays.",
		node: 790,
	},
	{
		date: "2026-10-08",
		text: "When you die, your wreck may now stay where it happened, so you can fly back and scoop up what survived.",
		node: 705,
	},
	{
		date: "2026-10-08",
		text: "Shipyards now look different from system to system.",
		node: 746,
	},
	{
		date: "2026-10-08",
		text: "Stations that lose a ship can now post a Salvage job that pays 1.5 times the value of the container you bring home.",
		node: 734,
	},
	{
		date: "2026-10-07",
		text: "You can now find derelicts by sweeping with a Long-Range Scanner and following the signal, or fly within 10 km of a wreck to identify it.",
		node: 733,
	},
	{
		date: "2026-10-07",
		text: "The Long-Range Scanner now has its own console tab, where you can sweep a system and keep a list of regions to search.",
		node: 482,
	},
	{
		date: "2026-10-07",
		text: "Dark derelicts now have salvage tied to them, so you can scoop up the cargo and take fittings to sell or use.",
		node: 732,
	},
	{
		date: "2026-10-07",
		text: "Refineries now look different from system to system.",
		node: 745,
	},
	{
		date: "2026-10-07",
		text: "Stars are now small and sharp, and the ones you can fly to are a little brighter.",
		node: 719,
	},
	{
		date: "2026-10-06",
		text: "Starlight is stronger now, so ships and stations cast real shadows.",
		node: 728,
	},
	{
		date: "2026-10-06",
		text: "Photo mode now pauses the game so you can look around your ship, zoom, and save the view as a postcard.",
		node: 691,
	},
	{
		date: "2026-10-05",
		text: "Ships are now solid: ram one and you both take the hit, and the lighter ship gets thrown further.",
		node: 664,
	},
	{
		date: "2026-10-05",
		text: "A faint CORE mark on the cockpit glass now shows the way to the centre of the star cluster.",
		node: 478,
	},
	{
		date: "2026-10-04",
		text: "The most lawless systems now have a raider outpost, but you cannot dock there yet.",
		node: 491,
	},
	{
		date: "2026-10-04",
		text: "Airless moons now have dark basins and bright rays around young craters.",
		node: 213,
	},
	{
		date: "2026-10-04",
		text: "Stations are now solid, so keep your whole ship clear of the rim when you dock.",
		node: 663,
	},
	{
		date: "2026-10-03",
		text: "Moons and stars are now solid: hit one slowly and you bounce off, hit one fast and you are destroyed.",
		node: 661,
	},
	{
		date: "2026-10-03",
		text: "Dying no longer resets the world: you restart at your last dock, and what you did on your last flight stays done.",
		node: 654,
	},
	{
		date: "2026-10-03",
		text: "Settings now has a Mouse flight layout: steer with the mouse, thrust with W, A, S and D, and use Ctrl and Space to move up and down.",
		node: 639,
	},
	{
		date: "2026-10-03",
		text: "You can now see your thrusters fire, and the velocity and nose markers pulse when the flight assist cannot keep up.",
		node: 621,
	},
	{
		date: "2026-10-03",
		text: "The arrow keys now slide your ship sideways, up and down, and you can give each thruster a key of its own.",
		node: 620,
	},
	{
		date: "2026-10-02",
		text: "Ships now fly on their thrusters, so with flight assist off a spin goes on until you stop it.",
		node: 619,
	},
	{
		date: "2026-10-02",
		text: "The cockpit now tells you why an entry into a station failed, and why the docking computer let go.",
		node: 597,
	},
	{
		date: "2026-10-01",
		text: "The radio can now speak with a natural voice if you download the speech model, and you can change your mind in Settings.",
		node: 604,
	},
	{
		date: "2026-10-01",
		text: "The docking computer now plays the Blue Danube.",
		node: 603,
	},
	{
		date: "2026-10-01",
		text: "Stations now answer docking requests over the radio, ships under fire call for a cease-fire, and the music is faster.",
		node: 600,
	},
	{
		date: "2026-09-30",
		text: "Some distant planets are now rocky ice worlds, and rocky planets can have moons.",
		node: 590,
	},
	{
		date: "2026-09-30",
		text: "Shipyards now sell ships, so you can trade yours in for a freighter, an explorer or another one.",
		node: 583,
	},
	{
		date: "2026-09-30",
		text: "Every star system now has its own music, which gets darker and faster when a fight starts.",
		node: 548,
	},
	{
		date: "2026-09-29",
		text: "You now have a rank in combat, trade and exploration, and some ships and equipment need a higher one.",
		node: 564,
	},
	{
		date: "2026-09-28",
		text: "The Far Between is live at farbetween.ch, free to play in the browser.",
		node: 569,
	},
	{
		date: "2026-09-28",
		text: "You can now hear your ship: the drive, the thrusters, the consoles and the guns.",
		node: 552,
	},
	{
		date: "2026-09-26",
		text: "Jumps now take you through witchspace before you arrive in the new system.",
		node: 532,
	},
	{
		date: "2026-09-25",
		text: "New pilots now start docked, with a first day of short local runs to learn the work.",
		node: 408,
	},
	{
		date: "2026-09-25",
		text: "You can now save the view as a postcard, either as an image or as a link that rebuilds the scene.",
		node: 406,
	},
	{
		date: "2026-09-24",
		text: "Some systems now have a pirate relay, and their stations post a bounty on it.",
		node: 351,
	},
];

/** How many entries the home threshold shows. The rest are on Field Notes. */
export const HOME_CHANGELOG_COUNT = 3;

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/**
 * `2026-09-28` as `28 Sep 2026`, read off the string. `new Date` parses a bare
 * date as UTC and `toLocale*` prints it in the reader's zone and language, so
 * the same entry could read as the 27th, or in German.
 */
export function changelogDate(date: string): string {
	const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	const name = parts ? MONTHS[Number(parts[2]) - 1] : undefined;
	if (!parts || !name) throw new Error(`Not a changelog date: ${date}`);
	const [, year, , day] = parts;
	return `${Number(day)} ${name} ${year}`;
}

/** The entries as a list the public pages print. */
export function changelogList(entries: readonly ChangelogEntry[]): string {
	return `<ol class="changelog">${entries
		.map(
			(entry) =>
				`<li><time datetime="${entry.date}">${changelogDate(entry.date)}</time><span class="changelog-text">${entry.text}</span></li>`,
		)
		.join("")}</ol>`;
}
