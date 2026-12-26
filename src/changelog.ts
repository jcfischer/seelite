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
		text: "Freighters are now lost far out on their routes, and once you hear of a loss its distress beacon is on the Navigation list, so you can select it and fly there.",
		node: 1661,
	},
	{
		date: "2026-12-25",
		text: "Freighters can now be lost to pirates, a collision or a failed drive, and in the Courier you can hail a disabled one from close by and offer help with its repair.",
		node: 1443,
	},
	{
		date: "2026-12-25",
		text: "The Comms page now lists the people you can talk to and what was said, and keeps events in a view of their own.",
		node: 1576,
	},
	{
		date: "2026-12-25",
		text: "On approach, you can now see shuttles ferry passengers, tugs haul cargo and drones weld hulls in the shipyard.",
		node: 1651,
	},
	{
		date: "2026-12-25",
		text: "The ship sounds bigger and heavier: drives, lasers, hits, switches and radio are fuller, and the cruise and jump drives now sound like heavy machinery.",
	},
	{
		date: "2026-12-25",
		text: "Some systems now play piano music, in four different styles.",
	},
	{
		date: "2026-12-25",
		text: "The flight music sounds fuller and changes more from system to system.",
	},
	{
		date: "2026-12-25",
		text: "Melt water from the ice in a gas giant’s rings with a Mining Laser and sell it, at its best price to a refinery.",
		node: 1619,
	},
	{
		date: "2026-12-24",
		text: "In the Courier, you can now hail any ship or station and ask for docking clearance on the right screen while you fly.",
		node: 1575,
	},
	{
		date: "2026-12-24",
		text: "Fit a rescue berth and transfer a survivor out of their sealed pod to free a tonne of cargo space.",
		node: 1445,
	},
	{
		date: "2026-12-24",
		text: "Mine ore in a gas giant’s icy rings, scan for distant asteroids in a stellar belt or fly through 768 km of lunar debris.",
		node: 1600,
	},
	{
		date: "2026-12-24",
		text: "A new long-range tank carries fuel for two full-range jumps and half of a third, and unlocks at rung 5 of the exploration ladder.",
		node: 1579,
	},
	{
		date: "2026-12-24",
		text: "Salvagers now take a lost freighter’s unclaimed wreck eight game hours after the loss if you have heard about it, and once a case is closed another freighter can go missing.",
		node: 1438,
	},
	{
		date: "2026-12-23",
		text: "In the Courier’s new three-screen cockpit, you can zoom into either console, select contacts on the radar and fly with the throttle, stick and pedals.",
		node: 1547,
	},
	{
		date: "2026-12-22",
		text: "Asteroid fields now have distinct rock types, and metallic-looking rocks are more likely to yield a rich survey.",
		node: 1555,
	},
	// https://github.com/jcfischer/seelite/pull/1549 — sentence approved by the principal, 2026-12-22.
	{
		date: "2026-12-22",
		text: "Combat lasers now glow and pulse along their length, and flare where they hit your target.",
	},
	// https://github.com/jcfischer/seelite/pull/1542 — sentence approved by the principal, 2026-12-22.
	{
		date: "2026-12-22",
		text: "Your ship now warns you when its hull drops below half, with an alarm while you are under fire, and hits flash more clearly in both views.",
	},
	{
		date: "2026-12-22",
		text: "Banked career ratings open optional market, beacon and damage investigations on missing-freighter reports.",
		node: 1435,
	},
	{
		date: "2026-12-21",
		text: "Recover sealed survivor pods, claimed freight and flight recorders from a missing freighter with your cargo scoop.",
		node: 1436,
	},
	{
		date: "2026-12-20",
		text: "Ejecting sends you away from your whole, dark ship before your beacon calls for rescue.",
		node: 1414,
	},
	{
		date: "2026-12-17",
		text: "When your ship is lost, its panels go dark before you see the hull explode from outside; a fresh press skips to the dark frame.",
		node: 1413,
	},
	{
		date: "2026-12-16",
		text: "After a ship is lost, the cause stays on a dark frame until the pilot wakes at a dock or opens Commander when no rescue comes.",
		node: 1412,
	},
	// https://github.com/jcfischer/seelite/issues/771 — sentence approved by the principal, 2026-11-27.
	{
		date: "2026-11-27",
		text: "Classical music marks the big moments: Also sprach Zarathustra when you start, then Dvořák, Bruckner and Holst’s Mars the first time you fly a new ship, scan a capital ship and fight.",
		node: 771,
	},
	// https://github.com/jcfischer/seelite/issues/1197 — sentence approved by the principal, 2026-11-07.
	{
		date: "2026-11-16",
		text: "Mine asteroids with Mining Lasers or the Longwall’s drill, sell raw ore, or leave it with refineries for processing and later collection.",
		node: 1197,
	},
	{
		date: "2026-11-14",
		text: "The Warden, Shiv, Sluice, Bastion and Rampart fly their authored hulls, with turning habitats on the two capitals.",
		node: 1035,
	},
	{
		date: "2026-11-13",
		text: "Commodity trading rank now reflects profit after purchase and processing costs, with unrecovered costs carried forward.",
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
		text: "Rare asteroid fields appear on your instruments once you fly within 1,000 km of their centres, with regional Long-Range Scanner leads helping you find them.",
		node: 1191,
	},
	// https://github.com/jcfischer/seelite/issues/1152 — sentence approved by the principal, 2026-11-06.
	{
		date: "2026-11-06",
		text: "Drum stations show more detail, and plate seams on Ring, Drum and Wheel stations stay closed.",
		node: 1152,
	},
	// https://github.com/jcfischer/seelite/issues/1155 — sentence approved by the principal, 2026-11-02.
	{
		date: "2026-11-02",
		text: "Choose a normal or wide cockpit view, with your choice remembered between flights.",
		node: 1155,
	},
	// https://github.com/jcfischer/seelite/issues/1142 — sentence approved by the principal, 2026-10-30.
	{
		date: "2026-10-30",
		text: "Coriolis stations show more details.",
		node: 1142,
	},
	// https://github.com/jcfischer/seelite/issues/1151 — sentence approved by the principal, 2026-10-30.
	{
		date: "2026-10-30",
		text: "Cockpit text now draws on the cabin’s screens, not over the windscreen.",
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
	// https://github.com/jcfischer/seelite/issues/1073 — proposed copy; principal approval and main date pending.
	{
		date: "2026-10-23",
		text: "Assembly trade stations keep their seeded layouts, now built from detailed habitat, truss and service modules around a rotating docking hub.",
		node: 1073,
	},
	// https://github.com/jcfischer/seelite/issues/875 — proposed copy; principal approval and main date pending.
	{
		date: "2026-10-22",
		text: "Salvaged modules can carry a special trait with a tradeoff, and armed ships fight with varied fittings you can recover from their wreckage.",
		node: 875,
	},
	// https://github.com/jcfischer/seelite/issues/1033 — proposed copy; principal approval required before merge.
	{
		date: "2026-10-20",
		text: "Ring, Drum and Wheel trade stations have authored exteriors, with docking bays inside their hubs.",
		node: 1033,
	},
	// Node #968: sentence approved by the principal, 2026-10-19.
	{
		date: "2026-10-19",
		text: "Asteroid fields are drawn: every system with one shows its rocks, drifting and turning, and a field far away reads as a scatter of points.",
		node: 968,
	},
	// Node #1031: sentence approved by the principal, 2026-10-19.
	{
		date: "2026-10-19",
		text: "The Salvage outposts have a new exterior: a freighter section welded to cargo pods, a ship's bow and a dish, round a landing deck lit by work lamps.",
		node: 1031,
	},
	// Node #748: proposed sentence for the principal's approval before merge.
	{
		date: "2026-10-18",
		text: "The twin-rim Wheel joins the trade stations you can dock at across the galaxy.",
		node: 748,
	},
	// Node #971: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-17",
		text: "You can target asteroid fields and cruise to a safe distance from their centre.",
		node: 971,
	},
	// Node #747: proposed sentence for the principal's approval before merge.
	{
		date: "2026-10-16",
		text: "Trade stations now vary between systems: dock at a Coriolis, Ring, Drum or modular Assembly.",
		node: 747,
	},
	// Node #977: sentence approved by the principal, 2026-10-14.
	{
		date: "2026-10-14",
		text: "Scanner and escape pod grades now matter: better scanners reach farther and scan faster, and a better escape pod brings part of your cargo home when you eject.",
		node: 977,
	},
	// Node #927: sentence approved by the principal, 2026-10-14.
	{
		date: "2026-10-14",
		text: "Armour plating and shield boosters now work: a plate adds hull, a booster adds shield to each side and draws energy while your shields recharge, and the Equipment tab shows every change a module makes before you buy it.",
		node: 927,
	},
	{
		date: "2026-10-14",
		text: "Rose and blue nebulae now mark the galaxy: their shapes and bearings change as you jump, and nearby clouds surround your ship and light its hull.",
		node: 685,
	},
	// Node #819: sentence approved by the principal, 2026-10-13.
	{
		date: "2026-10-13",
		text: "The four refineries have new exteriors: the terraced Warren, the belted Collar, the Spar's processing spine and the quarried Works, each with its landing pad set in a framed mouth in the rock.",
		node: 819,
	},
	// Node #818: sentence approved by the principal, 2026-10-12.
	{
		date: "2026-10-12",
		text: "The three shipyards have new exteriors: the open gantry of Gantry Works, the twin enclosed halls of Foundry Hangar and the open semicircle of Crescent Slipway.", // glossary-ignore: Hangar
		node: 818,
	},
	// Node #932: sentence approved by the principal, 2026-10-12.
	{
		date: "2026-10-12",
		text: "Fuel scoops now work: cruise close past a star and a fitted scoop refills your hyperspace tank, faster the closer you pass, while a SCOOPING line shows the tank rising.",
		node: 932,
	},
	// Node #926: sentence approved by the principal, 2026-10-12.
	{
		date: "2026-10-12",
		text: "Fitted fuel tanks now carry extra fuel, so you can chain more jumps between refuels; the longest single jump still depends on your ship.",
		node: 926,
	},
	// Node #931: sentence approved by the principal, 2026-10-12.
	{
		date: "2026-10-12",
		text: "Stars now heat your hull: fly close and a TEMP gauge climbs, and a hull kept too hot for too long starts to fail.",
		node: 931,
	},
	// Node #925: sentence approved by the principal, 2026-10-12.
	{
		date: "2026-10-12",
		text: "Power plants and Extra Energy Units now set the size of your energy bank, and a better plant also recharges it faster.",
		node: 925,
	},
	// Node #814: approved by the principal on 2026-10-11 with the merge.
	{
		date: "2026-10-11",
		text: "The salvage tug has a new hull: the Bollard, a 57-metre open-frame tug with twin barrel drives, a reinforced towing collar and a dorsal winch.",
		node: 814,
	},
	{
		date: "2026-10-11",
		text: "Fitted lasers now set your firepower, energy draw and heat, and stronger weapon fits earn less combat credit per kill.",
		node: 870,
	},
	{
		date: "2026-10-11",
		text: "Cycle fire groups with B and see which weapons or scanner your trigger has armed.",
		node: 893,
	},
	// Node #869: sentence approved by the principal, 2026-10-11.
	{
		date: "2026-10-11",
		text: "Outfit your ship slot by slot, compare the change before buying, and carry or sell the modules you remove.",
		node: 869,
	},
	// Node #876: sentence approved by the principal, 2026-10-10.
	{
		date: "2026-10-10",
		text: "Equipment has weight: fitted modules affect handling, and changing ships keeps spare fittings in the hold.",
		node: 876,
	},
	// Node #865: approved by the principal on 2026-10-10; main date pending.
	{
		date: "2026-10-10",
		text: "Cargo has weight: a full hold makes a ship slower to accelerate and to turn, and an empty one flies as before.",
		node: 865,
	},
	// Node #815: approved by the principal on 2026-10-09; main date pending.
	{
		date: "2026-10-09",
		text: "The miner has a new hull: the Longwall, an 84-metre mining ship with three sealed ore cassettes, a two-seat bridge, four folded asteroid anchors and a cutter on an extending boom.",
		node: 815,
	},
	// Node #812: approved by the principal on 2026-10-09; main date pending.
	{
		date: "2026-10-09",
		text: "The courier has a new hull: a long tapered body between twin drive nacelles, with seated hatches, slope-aligned grilles and a pilot visible under the canopy.",
		node: 812,
	},
	// Node #792: approved by the principal on 2026-10-08.
	{
		date: "2026-10-08",
		text: "The cockpit is rebuilt: a low industrial dashboard under a tapered canopy, with the scanner, flight and navigation readouts on worn instrument screens.",
		node: 792,
	},
	// Node #790: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-08",
		text: "Coriolis stations now have weathered industrial hulls, crowded machinery and illuminated approach collars around their docking bays.",
		node: 790,
	},
	// Node #705: approved by the principal on 2026-10-08.
	{
		date: "2026-10-08",
		text: "A death can now leave a wreck where it happened: fly back and scoop up whatever share of your lost cargo and fittings survived.",
		node: 705,
	},
	// Node #746: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-08",
		text: "Shipyards now vary between systems: dock at a gantry with booms, a hangar slab with a floodlit bay, or a broken ring around its slip.", // glossary-ignore: Hangar
		node: 746,
	},
	// Node #734: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-08",
		text: "A station that loses a ship can post a Salvage job: recover its named container and hand it over at home for 1.5 times its value there when you accept.",
		node: 734,
	},
	// Node #733: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-07",
		text: "Sweep for derelict regions with a Long-Range Scanner, follow its return, or identify a wreck by flying within 10 km.",
		node: 733,
	},
	// Node #482: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-07",
		text: "The Long-Range Scanner can sweep a system from its own console tab, recording regions to search with a sensor source and an age.",
		node: 482,
	},
	// Node #732: proposed copy; principal approval and main date pending.
	{
		date: "2026-10-07",
		text: "Dark derelicts carry tethered salvage: scoop their cargo and recover fittings to sell or fit at a station.",
		node: 732,
	},
	// Node #745: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-07",
		text: "Refineries now vary between systems: land on a terraced rock, a collar around an asteroid, a processing spar, or a quarried industrial plant.",
		node: 745,
	},
	// Node #719: copy approved by the principal on 2026-10-07.
	{
		date: "2026-10-07",
		text: "Stars are now small, sharp points of light, and the nearby systems you can fly to glow a little brighter than the rest.",
		node: 719,
	},
	// Node #728: copy approved by the principal on 2026-10-06 (#231's rig B).
	{
		date: "2026-10-06",
		text: "The star's light is stronger and the fill light softer, so ships and stations cast real shadows and hulls show their shape against the light.",
		node: 728,
	},
	// Node #691: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-06",
		text: "Photo mode pauses the world so you can orbit around your ship, zoom with the scroll wheel, and save the view as a postcard image or link.",
		node: 691,
	},
	// Node #664: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-05",
		text: "Your ship is now solid to other ships: ram a raider or a passing freighter and you both take the hit, the lighter ship is thrown further, and a freighter struck through its shields is taken home for repair.",
		node: 664,
	},
	// Node #478: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-05",
		text: "A faint CORE mark on the cockpit glass now shows which way the centre of the star cluster lies from the system you are in.",
		node: 478,
	},
	// Node #491: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-04",
		text: "The most lawless systems now hold a raider outpost, a station of its own out along a planet's orbit; its berths are not open to anyone yet.",
		node: 491,
	},
	// Node #213: proposed copy; principal approval and the main date are pending.
	{
		date: "2026-10-04",
		text: "Airless moons now show broad dark basins and bright rays from young craters.",
		node: 213,
	},
	{
		date: "2026-10-04",
		text: "Stations are now solid: your ship bounces off hulls, landing decks and shipyard booms, so a docking approach must keep the whole ship clear of the rim.",
		node: 663,
	},
	{
		date: "2026-10-03",
		text: "Moons and stars are now solid: fly into one and your ship bounces off its surface, and a fast enough hit destroys it.",
		node: 661,
	},
	{
		date: "2026-10-03",
		text: "Dying no longer resets the world: what you did on your last flight stays done, and you restart at your last dock with what you had there.",
		node: 654,
	},
	{
		date: "2026-10-03",
		text: "Settings now offers a Mouse flight keyboard layout: W and S thrust forward and back, A and D slide sideways, Ctrl and Space lift and drop the ship, so you can thrust on all three at once while the mouse steers; on Windows and Linux, Chrome closes the tab on Ctrl+W, and Settings warns you.",
		node: 639,
	},
	{
		date: "2026-10-03",
		text: "You can now see your ship's thrusters fire, and the velocity and nose markers pulse when the flight assist cannot keep up.",
		node: 621,
	},
	{
		date: "2026-10-03",
		text: "The arrow keys now slide the ship sideways, up and down; with flight assist off, Shift and Ctrl fire the main drive and the retro thrusters while you hold them, and each of a ship's thrusters can be bound to a key of your own.",
		node: 620,
	},
	{
		date: "2026-10-02",
		text: "Ships now fly on their thrusters: with flight assist off a spin keeps going until you stop it, and a saved game keeps the spin.",
		node: 619,
	},
	{
		date: "2026-10-02",
		text: "The cockpit now tells you why an entry into a station failed, and why the docking computer let go.",
		node: 597,
	},
	{
		date: "2026-10-01",
		text: "The radio can now speak with a natural voice, made in your browser by a speech model you download once if you want it; the game asks at the start, and Settings can change your answer.",
		node: 604,
	},
	{
		date: "2026-10-01",
		text: "The docking computer now plays the Blue Danube.",
		node: 603,
	},
	{
		date: "2026-10-01",
		text: "Stations now answer docking requests over the radio, a ship under fire calls for a cease-fire, and the music has a new, faster sound of sequencers and sweeping noise.",
		node: 600,
	},
	{
		date: "2026-09-30",
		text: "Some distant planets are now rocky ice worlds, and rocky planets can have moons.",
		node: 590,
	},
	{
		date: "2026-09-30",
		text: "Shipyards now sell ships: trade in the one you fly for a freighter, an explorer or one of the others.",
		node: 583,
	},
	{
		date: "2026-09-30",
		text: "Music now plays: every star system has its own theme, and it darkens and quickens when a fight begins.",
		node: 548,
	},
	{
		date: "2026-09-29",
		text: "Three ladders now rank a pilot in combat, trade and exploration, and some ships and equipment wait for a higher rung.",
		node: 564,
	},
	{
		date: "2026-09-28",
		text: "The Far Between is live at farbetween.ch, free to play in the browser.",
		node: 569,
	},
	{
		date: "2026-09-28",
		text: "The ship can be heard now: the drive, the thrusters, the consoles and the guns.",
		node: 552,
	},
	{
		date: "2026-09-26",
		text: "A jump now passes through witchspace before the ship arrives in the new system.",
		node: 532,
	},
	{
		date: "2026-09-25",
		text: "A new pilot starts docked, with a first day of short local runs to learn the work.",
		node: 408,
	},
	{
		date: "2026-09-25",
		text: "Postcards save the view as an image, or as a link that rebuilds the scene.",
		node: 406,
	},
	{
		date: "2026-09-24",
		text: "Some systems harbour a pirate relay, and their stations post a bounty on it.",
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
