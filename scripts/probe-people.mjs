/**
 * People who remember the pilot, on the Comms page and the Courier's right screen: a
 * survivor aboard, brought home and met again, a buyer of a flight recording with a live
 * promise and after a breach, and a station that got its cargo back
 * (`docs/specs/communications.md` §5). Pictures go to `PEOPLE_SHOTS`.
 * A default-layout probe (#381 D11).
 * https://github.com/jcfischer/seelite/issues/1578
 */
import { courierDeckDrawn } from "./lib/courier-deck-probe.mjs";
import { installFakePad } from "./lib/fake-pad.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const { check, watch, exit } = tally();
const browser = await launchChromium();
const SHOTS = process.env.PEOPLE_SHOTS;

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await page.addInitScript(installFakePad);
	await page.goto(gameUrl(origin, { seed: 47, system: 2, raider: "off" }), {
		waitUntil: "load",
	});
	await bootedGame(page);
	await courierDeckDrawn(page);
	const frames = (n = 6) => page.evaluate((count) => window.__frames(count), n);
	const shot = async (name) => {
		if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
	};

	const cast = await page.evaluate(async () => {
		const g = window.__seelite;
		const ws = await import("/src/world-state.ts");
		const { advanceSystem } = await import("/src/sim.ts");
		const { handOverEnvelope } = await import("/src/holdings.ts");
		const { memoryIncidentId } = await import("/src/missing-shipment-rows.ts");
		const { survivorId, buyerId } = await import("/src/known-people.ts");
		const { newCommanderRecord } = await import("/src/save-envelope.ts");
		const lines = await import("/src/pilot-lines.ts");
		const { record } = g.world.system;
		const armed = ws.reserveMissingShipment(
			ws.newWorld(g.world.seed),
			record,
			g.trafficActors,
		);
		const [{ binding }] = armed.galaxies[0].missingShipments;
		const id = memoryIncidentId({ binding });
		const at = ws.shortageDueAtS(binding) + 120;
		const world = structuredClone(
			ws.identifyMissingShipment(ws.advanceTo(armed, at), 0, id, at, "visual"),
		);
		const [row] = world.galaxies[0].missingShipments;
		for (const item of Object.values(row.items)) item.state = "held";
		row.claim = { rewardCr: 1 };
		const start = { world, commander: newCommanderRecord("courier") };
		const act = (save, item, stationId = binding.to) => {
			const port = { galaxy: 0, system: record.index, stationId };
			const next = handOverEnvelope(save, {
				galaxy: 0,
				incidentId: id,
				item,
				port: { ...port, hostile: false },
			});
			if (next.world === save.world) throw new Error(`${item} was refused`);
			return next;
		};
		const taken = act(act(start, "pod"), "passage-accept");
		const promised = act(act(start, "recording-copy"), "recording-exclusive");
		const broken = structuredClone(act(promised, "recording-breach"));
		const [{ breach }] =
			broken.world.galaxies[0].missingShipments[0].memory.promises;
		breach.via = {
			system: record.index,
			stationId: binding.from,
			atS: breach.atS,
		};
		breach.heardAtS = broken.world.gameTime;
		const worlds = {
			taken,
			home: act(taken, "passage-arrive", binding.from),
			promised,
			broken,
			returned: act(start, "cargo"),
		};
		const station = (stationId) =>
			g.world.system.contents.stations.find((s) => s.id === stationId);
		const refinery = g.stationKey(station(binding.to));
		window.__people = {
			async stand(name, stationId) {
				g.comms.leaveFlight();
				const next = ws.parseWorld(ws.serializeWorld(worlds[name].world));
				g.world.gameTime = next.gameTime;
				advanceSystem(g.world.system, next.gameTime);
				g.adoptWorld(next);
				window.__people.beside(stationId);
				await window.__frames(4);
			},
			beside(stationId) {
				const { pos, velocity } = g.world.system.byId.get(stationId);
				g.world.ship.pos = { ...pos, y: pos.y + 60 };
				g.world.ship.vel = { ...(velocity ?? g.world.ship.vel) };
				g.targetId = stationId;
			},
			reload() {
				g.adoptWorld(ws.parseWorld(ws.serializeWorld(g.commerceWorld)));
			},
		};
		const { contents } = g.world.system;
		const name = (stationId) =>
			contents.stations.find((s) => s.id === stationId).name;
		return {
			from: binding.from,
			to: binding.to,
			fromName: name(binding.from),
			toName: name(binding.to),
			good: binding.good.toLowerCase(),
			survivor: survivorId(id, row.items.pod.name),
			merchant: buyerId(refinery, "merchant"),
			lines: {
				survivor: lines.SURVIVOR_LINES,
				buyer: lines.BUYER_LINES,
				thanks: lines.STATION_THANKS,
			},
		};
	});

	const read = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			g.mfd.last = 0;
			await window.__frames(3);
			const face = document.querySelector("#radio");
			const root = document.querySelector("[data-live-comms]");
			const shown = face.checkVisibility();
			const set = face.querySelector(".set");
			const screen = g.comms.screen();
			return {
				line: shown ? face.querySelector("p")?.textContent : null,
				far: shown ? (face.querySelector(".far")?.textContent ?? "") : null,
				over: set ? set.scrollHeight - set.clientHeight : null,
				distance: screen?.distance,
				rows: screen?.rows.map(({ say }) => say) ?? [],
				said:
					g.comms.radio.talk?.heard.map(({ by, text }) => `${by}: ${text}`) ??
					[],
				people: [...(root?.querySelectorAll("[data-live-comms-person]") ?? [])]
					.map((e) => [e.dataset.liveCommsPerson, e.textContent])
					.map(([id, text]) => ({ id, text })),
			};
		});
	const press = async (kind, id) => {
		await page.locator(`[data-live-comms-${kind}="${id}"]`).first().click();
		await frames();
	};
	const openPage = async () => {
		await page.evaluate(() => window.__seelite.mfd.openPage("right", "Comms"));
		await page.waitForTimeout(900);
	};
	const forward = async () => {
		await page.evaluate(() => window.__seelite.setHeadLook("forward"));
		await page.waitForTimeout(900);
		return read();
	};
	const hail = async (id, name) => {
		await openPage();
		await press("person", id);
		if (name) await shot(`${name}-page`);
		await press("reply", "hail");
		return forward();
	};
	const hush = async () => {
		await page.evaluate(() => {
			const { comms } = window.__seelite;
			for (let i = 0; i < 4; i++)
				comms.pickOnPage(comms.radio.talk?.speaker.party.id ?? "", "next");
		});
		await frames();
	};
	const ends = async (id) => {
		await hush();
		await page.evaluate(
			(who) => window.__seelite.comms.pickOnPage(who, "end"),
			id,
		);
		await frames();
	};
	const stand = (name, id) =>
		page.evaluate(([n, s]) => window.__people.stand(n, s), [name, id]);
	const fits = ({ over }) => over !== null && over <= 0;
	const opens = (line, words = {}) =>
		line.split(/\{\w+\}/).every((part) => words.line?.includes(part));

	const { survivor, buyer } = cast.lines;
	await stand("taken", cast.from);
	const aboard = await hail(cast.survivor, "survivor-aboard");
	await shot("survivor-aboard");
	check(
		"a passenger can be hailed, counts on the pilot, and shows no distance",
		aboard.line === survivor.promised.replace("{home}", cast.fromName) &&
			aboard.distance === null &&
			aboard.far === "" &&
			fits(aboard),
		JSON.stringify(aboard),
	);
	await ends(cast.survivor);

	await stand("home", cast.from);
	const home = await hail(cast.survivor, "survivor-home");
	await shot("survivor-brought-home");
	check(
		"a survivor who was brought home thanks the pilot",
		opens(survivor.broughtHome, home) && fits(home),
		JSON.stringify(home),
	);
	await hush();
	const asked = await read();
	await shot("survivor-topics");
	check(
		"and can be asked how they are and about work",
		asked.rows.join("|") === "How are you?|Heard of any work?|End the call",
		JSON.stringify(asked),
	);
	await ends(cast.survivor);
	await page.evaluate(() => window.__people.reload());
	await frames();
	const again = await hail(cast.survivor);
	await shot("survivor-met-again");
	check(
		"after a reload the same person greets a pilot they have already thanked",
		again.line === survivor.again &&
			again.people.filter(({ id }) => id === cast.survivor).length === 1,
		JSON.stringify(again),
	);
	await ends(cast.survivor);
	await page.evaluate(async (id) => {
		const { HAIL_RANGE_KM } = await import("/src/conversation.ts");
		const g = window.__seelite;
		const { pos } = g.world.system.byId.get(id);
		g.world.ship.pos = { ...pos, y: pos.y + 2 * HAIL_RANGE_KM };
	}, cast.from);
	await openPage();
	await press("person", cast.survivor);
	const beyond = await read();
	const offered = await page.locator('[data-live-comms-reply="hail"]').count();
	await shot("survivor-out-of-range");
	check(
		"out of radio range they stay listed, once, and cannot be hailed",
		offered === 0 &&
			beyond.people.filter(({ id }) => id === cast.survivor).length === 1,
		JSON.stringify({ offered, people: beyond.people }),
	);

	await stand("promised", cast.to);
	const bound = await hail(cast.merchant, "buyer-promise");
	await shot("buyer-live-promise");
	check(
		"a merchant with a running promise holds the pilot to it",
		opens(buyer.binding, bound) && fits(bound),
		JSON.stringify(bound),
	);
	await ends(cast.merchant);

	await stand("broken", cast.to);
	const broken = await hail(cast.merchant);
	await shot("buyer-after-breach");
	await hush();
	const cold = await read();
	await shot("buyer-no-tips");
	check(
		"after the breach they say so, promise no tips and offer nothing",
		broken.line === buyer.broken.replace("{buyer}", "authority") &&
			cold.line === buyer.noTips &&
			cold.rows.join() === "End the call" &&
			fits(broken),
		JSON.stringify({ broken, cold }),
	);
	await ends(cast.merchant);

	await stand("returned", cast.to);
	const thanks = cast.lines.thanks["cargo-returned"]
		.replace("{name}", cast.toName)
		.replace("{does}", "approach control")
		.replace("{good}", cast.good);
	const hailStation = async () => {
		await page.evaluate(() => window.__seelite.comms.leaveFlight());
		await page.keyboard.press("o");
		await frames();
		return read();
	};
	const greeted = await hailStation();
	await shot("station-thanks");
	const later = await hailStation();
	check(
		"a station thanks the pilot for its cargo once, in place of its greeting",
		greeted.line === thanks &&
			fits(greeted) &&
			later.line === `${cast.toName} approach control. Go ahead.`,
		JSON.stringify({ greeted, later, thanks }),
	);
} finally {
	await browser.close();
}
exit();
