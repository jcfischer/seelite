/**
 * Talking to a ship and a station on the Courier's right screen, on the running page
 * (`docs/specs/communications.md`). A default-layout probe (#381 D11): it presses
 * keys by name, as the shipped layout binds them.
 * https://github.com/jcfischer/seelite/issues/1575
 */
import { STANDARD_INDEX, installFakePad } from "./lib/fake-pad.mjs";
import { courierDeckDrawn } from "./lib/courier-deck-probe.mjs";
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
const SHOTS = process.env.COMMS_SHOTS;

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await page.addInitScript(installFakePad);
	await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
	await bootedGame(page);
	await courierDeckDrawn(page);

	const frames = (n = 6) => page.evaluate((count) => window.__frames(count), n);
	const press = async (key) => {
		await page.keyboard.press(key);
		await frames();
	};
	const pad = async (button) => {
		await page.evaluate((i) => window.__pad.hold(i), STANDARD_INDEX[button]);
		await frames(2);
		await page.evaluate((i) => window.__pad.release(i), STANDARD_INDEX[button]);
		await frames();
	};
	const shot = async (name) => {
		if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
	};
	const read = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			g.mfd.last = 0;
			await window.__frames(2);
			const face = document.querySelector("#radio");
			const text = (s) =>
				[...face.querySelectorAll(s)].map((e) => e.textContent ?? "");
			const shown = !face.hidden && face.checkVisibility();
			const strip = document.querySelector('#mfd-alerts [data-source="radio"]');
			return {
				shown,
				state: shown ? face.dataset.state : null,
				name: text(".name")[0] ?? null,
				does: text(".does")[0] ?? null,
				far: text(".far")[0] ?? null,
				held: text(".held")[0] ?? null,
				line: text("p")[0] ?? null,
				berth: text(".berth")[0] ?? null,
				rows: text("[data-comms-row] .say"),
				marked: text("[data-marked] .say")[0] ?? null,
				hints: text(".keys")[0] ?? "",
				strip: strip?.checkVisibility() ? strip.textContent : null,
				target: document.querySelector("#starboard").innerText,
				note: g.comms.shipNote,
				prompt: g.cruisePrompt(null),
				gameTime: g.world.gameTime,
				throttle: g.throttle,
				clearance: g.dockingStateOf(g.stationsByRange()[0].id).clearance.kind,
				focus: document.activeElement?.tagName ?? null,
				waiting: g.comms.radio.calls.length,
				waitS: g.comms.radio.calls[0]?.waitS ?? null,
				talking: g.comms.radio.talk?.speaker.party.name ?? null,
			};
		});
	const until = async (ok, tries = 200) => {
		let last = await read();
		for (let i = 0; i < tries && !ok(last); i++) {
			await frames(6);
			last = await read();
		}
		return last;
	};
	const aside = async (key) => {
		await press(key);
		await page.waitForTimeout(700);
		await frames();
	};
	const talkTo = async () => {
		await press("o");
		const first = await read();
		if (first.rows.length === 0) await press("o");
		return { first, ...(await read()) };
	};
	const closeAll = async () => {
		for (let i = 0; i < 12 && (await read()).shown; i++) {
			const { state } = await read();
			if (state === "talk") await markRow("End the call");
			await press("o");
		}
		return read();
	};
	const markRow = async (say) => {
		for (let i = 0; i < 8; i++) {
			if ((await read()).marked === say) return true;
			await press("p");
		}
		return false;
	};
	const ask = async (say) => {
		const found = await markRow(say);
		if (!found) return { found, line: null };
		await press("o");
		const { line } = await read();
		await press("o");
		return { found, line, ...(await offered()) };
	};
	const offered = () =>
		page.evaluate(() => {
			const { comms } = window.__seelite;
			return {
				topics: (comms.screen()?.rows ?? []).map((row) => row.say),
			};
		});

	await page.evaluate(async () => {
		const g = window.__seelite;
		const { frameAcross } = await import("/src/vec3.ts");
		const { COMMS_LINES } = await import("/src/comms.ts");
		window.__comms = {
			launch() {
				g.launch();
				for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++)
					g.step(g.units.MAX_DT);
			},
			pressC() {
				for (const type of ["keydown", "keyup"])
					window.dispatchEvent(
						new KeyboardEvent(type, { key: "c", code: "KeyC" }),
					);
			},
			beside(id, km) {
				const body = g.bodyFor(id);
				const away = frameAcross({ x: 0, y: 0, z: 1 });
				g.world.ship.pos = {
					x: body.pos.x + away.x * km,
					y: body.pos.y + away.y * km,
					z: body.pos.z + away.z * km,
				};
				g.world.ship.vel = { ...(body.velocity ?? g.world.ship.vel) };
				g.setAttitude({ x: -away.x, y: -away.y, z: -away.z }, g.shipUp());
				g.targetId = id;
			},
			hearVoice() {
				const said = [];
				const spoken = g.sayComms.bind(g);
				g.sayComms = (line, ...rest) => {
					said.push(COMMS_LINES[line].text);
					return spoken(line, ...rest);
				};
				return {
					said,
					restore: () => {
						g.sayComms = spoken;
					},
				};
			},
			metShip: (id) => ({
				galaxy: g.world.galaxy,
				record: g.world.system.record,
				actor: g.trafficActorByKey(id),
				route: g.trafficRouteByKey(id),
				plan: [...g.traffic.haulers].find((p) => p.actor.key === id),
				contentsFor: (i) => g.traffic.contentsFor(i),
			}),
			ships: () =>
				[...g.trafficContacts.keys()].filter((id) => g.hailTarget(id)?.crewed),
			talker() {
				return this.ships().find((id) => {
					const at = g.hailTarget(id);
					return !at.attacked && !at.busy;
				});
			},
		};
		g.targetId = null;
	});
	await frames(10);

	const phase = await page.evaluate(() => window.__seelite.dock.phase);
	check("the ship is flying", phase === "flying", phase);

	await press("o");
	const nobody = await read();
	check(
		"a hail with nothing selected gets the ship's own words, on the glass",
		!nobody.shown && !!nobody.note && nobody.prompt === nobody.note,
		`${nobody.note}`,
	);

	const station = await page.evaluate(() => {
		const g = window.__seelite;
		const id = g.stationsByRange()[0].id;
		window.__comms.beside(id, 40);
		return { id, name: g.nameOfStation(id) };
	});
	const opened = await talkTo();
	check(
		"a selected station answers in words",
		opened.state === "talk" &&
			opened.name === station.name &&
			!!opened.line &&
			opened.rows.includes("Request docking"),
		JSON.stringify(opened),
	);
	await shot("cockpit-station-talk");
	const before = await read();
	await page.keyboard.down("Shift");
	await frames(20);
	await page.keyboard.up("Shift");
	const after = await read();
	check(
		"the throttle and the clock keep going while they talk",
		after.shown &&
			after.throttle !== before.throttle &&
			after.gameTime > before.gameTime,
		`throttle ${before.throttle} → ${after.throttle}, clock ${before.gameTime} → ${after.gameTime}`,
	);
	await press("p");
	const walked = await read();
	await press("i");
	const back = await read();
	check(
		"P and I walk the mark, with no console in focus",
		walked.marked !== after.marked && back.marked === after.marked,
		`${after.marked} → ${walked.marked} → ${back.marked}; focus ${back.focus}`,
	);

	const both = await page.evaluate(async () => {
		const g = window.__seelite;
		const { COMMS_LINES } = await import("/src/comms.ts");
		const { id } = g.stationsByRange()[0];
		const fresh = g.dockingStateOf(id);
		const voice = window.__comms.hearVoice();
		const told = () => g.comms.radio.talk.heard.at(-1).text;
		g.comms.choose("topic:request-docking");
		const asked = { state: g.dockingStateOf(id), told: told() };
		g.dockingStates.set(id, fresh);
		window.__comms.pressC();
		voice.restore();
		return {
			fresh: fresh.clearance.kind,
			said: voice.said,
			asked,
			keyed: { state: g.dockingStateOf(id), told: told() },
		};
	});
	check(
		"Request docking and C give the same clearance, berth and words",
		both.fresh === "none" &&
			both.asked.state.clearance.kind !== "none" &&
			JSON.stringify(both.asked) === JSON.stringify(both.keyed) &&
			both.said.length === 2 &&
			both.said.every((text) => text === both.asked.told),
		JSON.stringify(both),
	);
	await frames();
	const cleared = await read();
	check(
		"and the station's words are on the screen, with the berth it cleared",
		cleared.line === both.asked.told &&
			cleared.berth === `Berth ${both.asked.state.berthId}` &&
			opened.berth === null,
		JSON.stringify({ line: cleared.line, berth: cleared.berth }),
	);
	await shot("cockpit-station-cleared");
	await closeAll();

	await page.evaluate((id) => window.__comms.beside(id, 40), station.id);
	await talkTo();
	await shot("station-topics");
	const stationNews = await ask("Any news?");
	await shot("station-news");
	check(
		"the station answers about its own overdue loads",
		stationNews.line === "Nothing overdue that we know of." &&
			!stationNews.topics.includes("Any news?"),
		JSON.stringify(stationNews),
	);
	await closeAll();
	await talkTo();
	const newsAgain = await ask("Any news?");
	check(
		"and it notices a second question in the next call",
		newsAgain.line === "Nothing new to report.",
		JSON.stringify(newsAgain),
	);
	await closeAll();

	const ship = await page.evaluate(async () => {
		const g = window.__seelite;
		for (let i = 0; i < 4000 && !window.__comms.talker(); i++) {
			g.step(g.units.MAX_DT);
			if (i % 50 === 0) g.render(g.units.MAX_DT);
		}
		const id = window.__comms.talker();
		if (!id) return null;
		window.__comms.beside(id, 6);
		const { name } = g.hailTarget(id).speaker.party;
		return { id, name };
	});
	check(
		"a ship that can talk is in the system",
		ship !== null,
		JSON.stringify(ship),
	);
	await frames();
	const readBeside = async () => {
		const beside = () =>
			page.evaluate((id) => window.__comms.beside(id, 6), ship.id);
		await beside();
		await page.waitForTimeout(1500);
		await beside();
		return read();
	};
	await page.evaluate(() => {
		window.__seelite.leg.throttle = 0;
	});
	const unhailed = await readBeside();
	const hailed = await talkTo();
	check(
		"a selected ship answers in words",
		hailed.state === "talk" &&
			hailed.name === ship.name &&
			hailed.target.includes(ship.name) &&
			!!hailed.line,
		JSON.stringify(hailed),
	);
	await shot("cockpit-ship-talk");
	await closeAll();
	const gone = await readBeside();
	check(
		"after the call the target readout is back, word for word",
		!gone.shown &&
			gone.talking === null &&
			gone.target === unhailed.target &&
			unhailed.target.includes("TARGET"),
		JSON.stringify({ before: unhailed.target, after: gone.target }),
	);

	const everyone = await page.evaluate(async () => {
		const g = window.__seelite;
		const { HAIL_RANGE_KM } = await import("/src/conversation.ts");
		const hail = (id, km) => {
			g.comms.leaveFlight();
			window.__comms.beside(id, km);
			g.command("comms.talk");
			const block = g.comms.screen();
			return {
				state: block?.state ?? null,
				words: block?.line?.text ?? null,
				note: g.comms.shipNote,
			};
		};
		const ships = window.__comms.ships().map((id) => hail(id, 6));
		const [first] = window.__comms.ships();
		const fought = g.trafficEngagements.get(first);
		g.trafficEngagements.set(first, { ...fought, struckOnce: true });
		const struck = hail(first, 6);
		g.trafficEngagements.set(first, { ...fought, struckOnce: false });
		const busy = hail(first, 6);
		if (fought) g.trafficEngagements.set(first, fought);
		else g.trafficEngagements.delete(first);
		const far = hail(first, HAIL_RANGE_KM + 1);
		window.__comms.beside(first, 6);
		g.comms.leaveFlight();
		return { ships, struck, busy, far };
	});
	check(
		"every crewed ship in the sky answers or refuses when it is hailed",
		everyone.ships.length > 0 &&
			everyone.ships.every(({ state, words }) => state !== null && words),
		JSON.stringify(everyone.ships),
	);
	check(
		"a struck ship, a fighting ship and a far one each give their reason",
		everyone.struck.state === "ended" &&
			everyone.busy.state === "ended" &&
			everyone.struck.words !== everyone.busy.words &&
			everyone.far.state === null &&
			/out of radio range/i.test(everyone.far.note ?? ""),
		JSON.stringify(everyone),
	);

	const ringFor = async () => {
		await page.evaluate((id) => window.__comms.beside(id, 6), ship.id);
		const rang = await page.evaluate(
			(id) => window.__seelite.ringFrom(id),
			ship.id,
		);
		await frames();
		return { rang, ...(await read()) };
	};
	const call = await ringFor();
	check(
		"a call names the caller, the distance and the wait, and clears the ship's last refusal",
		call.rang &&
			call.state === "call" &&
			call.name === ship.name &&
			call.note === null &&
			everyone.far.note !== null &&
			/^[\d.]+ km$/.test(call.far) &&
			/^is calling · waits \d+ s$/.test(call.line) &&
			call.rows.length === 2,
		JSON.stringify(call),
	);
	await shot("cockpit-call");
	await press("o");
	const answered = await read();
	check("O answers it", answered.state === "talk", JSON.stringify(answered));

	await page.evaluate(() => {
		const g = window.__seelite;
		window.__hull = g.condition;
		g.condition = {
			...g.condition,
			hull: g.condition.hullMax * 0.2,
			sinceStruckS: 0,
		};
	});
	await frames(4);
	const held = await read();
	check(
		"a warning puts the conversation on hold in one line, over the target readout",
		held.state === "hold" &&
			held.held === `${ship.name}, on hold` &&
			held.rows.length === 0 &&
			held.target.includes("TARGET"),
		JSON.stringify(held),
	);
	await shot("cockpit-hold");
	await page.evaluate(() => {
		window.__seelite.condition = window.__hull;
	});
	const resumed = await until((r) => r.state === "talk", 120);
	check(
		"and it is still there afterwards",
		resumed.state === "talk" && resumed.talking === answered.talking,
		JSON.stringify(resumed),
	);
	await closeAll();

	await ringFor();
	await pad("down");
	const padMark = await read();
	await pad("a");
	const padIgnored = await until((r) => !r.shown);
	check(
		"the pad marks Ignore and ignores the call, and the hints name the device in use",
		padMark.marked === "Ignore" &&
			/^A or|^A /.test(padMark.hints) &&
			!/\bo\b/.test(padMark.hints) &&
			call.hints.startsWith("o choose") &&
			!call.hints.includes("d-pad") &&
			!padIgnored.shown &&
			padIgnored.waiting === 0,
		JSON.stringify({ padMark, padIgnored, keys: call.hints }),
	);
	await ringFor();
	await pad("a");
	const padAnswered = await read();
	check(
		"the pad answers a call",
		padAnswered.state === "talk",
		JSON.stringify(padAnswered),
	);
	await closeAll();

	await ringFor();
	const ignore = await page.locator('[data-comms-row="ignore"]').boundingBox();
	await page.mouse.move(
		ignore.x + ignore.width / 2,
		ignore.y + ignore.height / 2,
	);
	await page.mouse.down();
	await page.waitForTimeout(1200);
	await page.mouse.up();
	const clicked = await until((r) => !r.shown);
	check(
		"a slow click ignores a call, though the screen redraws under it",
		!clicked.shown && clicked.waiting === 0,
		JSON.stringify(clicked),
	);

	await page.mouse.click(1000, 300);
	const locked = await page
		.waitForFunction(() => document.pointerLockElement !== null, null, {
			timeout: 5000,
		})
		.then(
			() => true,
			() => false,
		);
	await ringFor();
	await page.mouse.wheel(0, 100);
	await frames();
	const wheeled = await read();
	await page.mouse.wheel(0, -100);
	await frames();
	const unwheeled = await read();
	await page.mouse.click(1000, 300, { button: "middle" });
	await frames();
	const middled = await read();
	check(
		"with the mouse steering, the wheel walks and the middle button answers",
		locked &&
			wheeled.marked === "Ignore" &&
			unwheeled.marked === "Answer" &&
			middled.state === "talk",
		JSON.stringify({
			locked,
			wheeled: wheeled.marked,
			unwheeled: unwheeled.marked,
			middled: middled.state,
		}),
	);
	await closeAll();
	await page.evaluate(() => document.exitPointerLock());

	const longest = await page.evaluate(async () => {
		const g = window.__seelite;
		const { ROWS_SHOWN } = await import("/src/courier-deck/radio.ts");
		const face = document.querySelector("#radio");
		const says = [0, 1, 2, 3, 4, 5].map((n) =>
			`${n} forty characters of an authored reply`.padEnd(40, "?"),
		);
		const line =
			"This line has ninety characters, which is the longest line that any pilot may say out loud";
		const berth = g.dockingStateOf(g.stationsByRange()[0].id).berthId;
		const read = async (family, marked) => {
			face.style.fontFamily = family;
			g.berthClearedBy = () => berth;
			g.comms.screen = () => ({
				state: "talk",
				partyId: "nobody",
				name: "ARTEQUGE",
				does: "approach control",
				distance: 987_654.3,
				waitS: null,
				line: { by: "speaker", text: line },
				rows: says.map((say, i) => ({
					id: `x${i}`,
					say,
					marked: i === marked,
				})),
				calling: [],
				talk: "choose",
			});
			g.mfd.radioDrawn = "";
			g.mfd.last = 0;
			await window.__frames(3);
			const set = face.querySelector(".set");
			const parts = [...set.querySelectorAll("*")];
			const rows = [...set.querySelectorAll(".say")];
			return {
				family,
				narrow: getComputedStyle(face).getPropertyValue("--narrow"),
				over: set.scrollHeight - set.clientHeight,
				wide: parts
					.filter(
						(e) =>
							e.scrollWidth > e.clientWidth + 1 &&
							getComputedStyle(e).display !== "inline",
					)
					.map((e) => e.className),
				ends: Math.max(...parts.map((e) => e.offsetTop + e.offsetHeight)),
				faceEnds: set.offsetTop + set.offsetHeight,
				rows: rows.map((e) => e.textContent),
				rowLines: rows.map((e) => Math.round(e.offsetHeight / 21)),
				hintLines: Math.round(set.querySelector(".hints").offsetHeight / 19),
				smallest: Math.min(
					...parts.map((e) => parseFloat(getComputedStyle(e).fontSize)),
				),
				berth: set.querySelector(".berth")?.textContent ?? null,
				gap:
					set.querySelector(".far").offsetLeft -
					set.querySelector(".name").offsetLeft -
					set.querySelector(".name").offsetWidth,
				count: set.querySelector(".at").textContent,
			};
		};
		const seen = [];
		for (const family of ["", "Arial", "Verdana", "Menlo"])
			for (const marked of [0, 5]) seen.push(await read(family, marked));
		face.style.fontFamily = "";
		delete g.comms.screen;
		delete g.berthClearedBy;
		g.mfd.radioDrawn = "";
		return { seen, line: line.length, says: says[0].length, ROWS_SHOWN };
	});
	check(
		"ninety characters, a berth, 987654.3 km and three of six replies fit, also without Arial Narrow",
		longest.line === 90 &&
			longest.says === 40 &&
			longest.seen.every(
				(s) =>
					s.over <= 0 &&
					s.wide.length === 0 &&
					s.ends <= s.faceEnds &&
					s.rows.length === longest.ROWS_SHOWN &&
					s.rowLines.every((lines) => lines === 1) &&
					s.hintLines === 1 &&
					s.berth?.startsWith("Berth ") &&
					s.smallest >= 17 &&
					s.gap >= 8,
			) &&
			longest.seen[0].count === "1/6" &&
			longest.seen[1].count === "6/6" &&
			longest.seen[1].rows.at(-1).startsWith("5"),
		JSON.stringify(longest),
	);

	const approved = await page.evaluate(async () => {
		const g = window.__seelite;
		const { PEOPLE_TOPICS, PILOT_TOPICS } = await import(
			"/src/pilot-topics.ts"
		);
		const { BUYER_LINES, STATION_THANKS, SURVIVOR_LINES } = await import(
			"/src/pilot-lines.ts"
		);
		const { COMMODITIES } = await import("/src/market.ts");
		const long = (names) =>
			names.reduce((a, b) => (b.length > a.length ? b : a), "");
		const { systems } = g.world.galaxy;
		const stations = systems.flatMap(({ index }) =>
			g.traffic.contentsFor(index).stations.map(({ name }) => name),
		);
		const words = {
			source: long(stations),
			origin: long(stations),
			destination: long(stations),
			body: long(stations),
			system: long(systems.map(({ name }) => name)),
			good: long(COMMODITIES.map(({ name }) => name)).toLowerCase(),
			time: "59 minutes",
			age: "59 minutes",
			ship: long(stations),
			home: long(stations),
			name: long(stations),
			does: "approach control",
			buyer: "authority",
		};
		const tips = {
			...words,
			source: `${words.source} (${words.system})`,
		};
		const face = document.querySelector("#radio");
		const seen = [];
		for (const { speaker, answer, again = [], news = {} } of PILOT_TOPICS)
			for (const line of [...answer, ...again, ...Object.values(news).flat()]) {
				const text = line.replace(/\{(\w+)\}/g, (_, name) => words[name]);
				seen.push({ speaker, text });
			}
		const people = [
			...PEOPLE_TOPICS.flatMap(({ speaker, answer }) =>
				answer.map((line) => [speaker, line]),
			),
			...Object.values(SURVIVOR_LINES).map((line) => ["survivor", line]),
			...Object.values(BUYER_LINES).map((line) => ["merchant", line]),
			...Object.values(STATION_THANKS).map((line) => ["station", line]),
		];
		for (const [speaker, line] of people)
			seen.push({
				speaker,
				text: line.replace(/\{(\w+)\}/g, (_, name) => tips[name]),
			});
		const show = async ({ speaker, text }, family) => {
			face.style.fontFamily = family;
			g.berthClearedBy = () => (speaker === "station" ? "overhead-deep" : null);
			g.comms.screen = () => ({
				state: "talk",
				partyId: "nobody",
				name: words.source,
				does: speaker,
				distance: 987_654.3,
				waitS: null,
				line: { by: "speaker", text },
				rows: PILOT_TOPICS.filter((row) => row.speaker === speaker)
					.slice(0, 5)
					.map(({ id, say }, i) => ({ id, say, marked: i === 0 })),
				calling: [],
				talk: "choose",
			});
			g.mfd.radioDrawn = "";
			g.mfd.last = 0;
			await window.__frames(2);
			const set = face.querySelector(".set");
			const parts = [...set.querySelectorAll("*")];
			return {
				text,
				family,
				over: Math.max(
					set.scrollHeight - set.clientHeight,
					Math.max(...parts.map((e) => e.offsetTop + e.offsetHeight)) -
						set.offsetTop -
						set.offsetHeight,
				),
			};
		};
		const shown = [];
		for (const each of seen)
			for (const family of ["", "Verdana"])
				shown.push(await show(each, family));
		const longest = seen.reduce((a, b) =>
			b.text.length > a.text.length ? b : a,
		);
		await show(longest, "");
		return {
			words,
			lines: seen.length,
			longest: longest.text,
			over: shown.filter(({ over }) => over > 0),
		};
	});
	await shot("longest-approved-line");
	await page.evaluate(() => {
		const g = window.__seelite;
		document.querySelector("#radio").style.fontFamily = "";
		delete g.comms.screen;
		delete g.berthClearedBy;
		g.mfd.radioDrawn = "";
	});
	check(
		"every approved line fits with the longest names in the galaxy, also without Arial Narrow",
		approved.lines > 0 && approved.over.length === 0,
		JSON.stringify(approved),
	);

	for (const [place, key] of [
		["at the right console", "3"],
		["at the left console", "1"],
		["at the radar", "8"],
	]) {
		await aside(key);
		const rung = await ringFor();
		await press("p");
		await press("o");
		await pad("a");
		const later = await until((r) => r.waitS < rung.waitS - 1);
		await shot(`aside-${key}`);
		await aside("2");
		const back = await read();
		check(
			`a call that comes while the pilot is ${place} is one line in the strip, runs on, and waits for them`,
			rung.rang &&
				rung.strip?.includes(`${ship.name} is calling`) === true &&
				later.waitS < rung.waitS - 1 &&
				later.waiting === 1 &&
				later.talking === null &&
				back.shown &&
				back.state === "call" &&
				back.marked === "Answer" &&
				back.strip === null,
			JSON.stringify({ rung, later, back }),
		);
		await closeAll();
	}

	const painted = () =>
		page.evaluate(async () => {
			const ctx = window.__seelite.overlay.getContext("2d");
			const shipped = ctx.fillText.bind(ctx);
			const drawn = [];
			ctx.fillText = (text, x, y) => {
				const { width } = ctx.measureText(text);
				const share = { center: 0.5, right: 1 }[ctx.textAlign] ?? 0;
				const left = x - width * share;
				drawn.push({
					text,
					left,
					top: y - 10,
					right: left + width,
					bottom: y + 3,
				});
				shipped(text, x, y);
			};
			await window.__frames(2);
			delete ctx.fillText;
			return drawn;
		});
	await page.evaluate((id) => {
		const g = window.__seelite;
		window.__comms.beside(id, 12);
		g.requestDockingClearance();
	}, station.id);
	await press("v");
	const chaseView = await page.evaluate(() => window.__seelite.view);
	await page.evaluate((id) => window.__seelite.ringFrom(id), ship.id);
	const unanswered = await read();
	for (const key of ["o", "p", "i"]) await press(key);
	await pad("down");
	await pad("a");
	const chased = await until((r) => r.waitS < unanswered.waitS - 1);
	const texts = await painted();
	await shot("chase-call");
	const notice = texts.find(({ text }) => text === `${ship.name} is calling`);
	const meets = (a, b) =>
		a.left < b.right &&
		b.left < a.right &&
		a.top < b.bottom &&
		b.top < a.bottom;
	check(
		"in chase view a call is one line that meets no other text, and its time runs with the controls off",
		chaseView === "chase" &&
			!!notice &&
			texts.some(({ text }) => text.startsWith("CLEARED")) &&
			texts.every((t) => t.text === notice.text || !meets(t, notice)) &&
			texts.every(({ text }) => text !== "Answer") &&
			chased.waiting === 1 &&
			chased.talking === null &&
			chased.waitS < unanswered.waitS - 1,
		JSON.stringify({ chaseView, texts, chased, unanswered }),
	);
	await press("v");
	const answerable = await read();
	await press("o");
	const inCockpit = await read();
	for (let i = 0; i < 3 && (await read()).rows.length === 0; i++)
		await press("o");
	await press("v");
	const talkBefore = await read();
	for (const key of ["o", "p", "o"]) await press(key);
	await pad("a");
	const talkAfter = await read();
	const talkTexts = await painted();
	await press("v");
	check(
		"the pilot answers in the cockpit, and in chase view cannot end the talk unseen",
		answerable.state === "call" &&
			inCockpit.talking === ship.name &&
			talkBefore.talking === ship.name &&
			talkAfter.talking === ship.name &&
			talkTexts.some(({ text }) => text === `${ship.name} is on the radio`),
		JSON.stringify({ answerable, inCockpit, talkBefore, talkAfter, talkTexts }),
	);
	await closeAll();

	const refuse = async () => {
		const heard = await page.evaluate((id) => {
			const g = window.__seelite;
			window.__comms.beside(id, 6);
			const fought = g.trafficEngagements.get(id);
			g.trafficEngagements.set(id, { ...fought, struckOnce: false });
			for (const type of ["keydown", "keyup"])
				window.dispatchEvent(
					new KeyboardEvent(type, { key: "o", code: "KeyO" }),
				);
			if (fought) g.trafficEngagements.set(id, fought);
			else g.trafficEngagements.delete(id);
			const screen = g.comms.screen();
			return screen && { state: screen.state, text: screen.line?.text };
		}, ship.id);
		for (const key of ["o", "p", "i"]) await press(key);
		await pad("a");
		return heard;
	};
	const unopened = (r) =>
		r.talking === null && r.name === null && r.strip === null;
	const refusedWords = `${ship.name}: ${everyone.busy.words}`;
	await press("v");
	const chaseHeard = await refuse();
	const chaseRefusal = await painted();
	await shot("chase-refusal");
	await page.waitForFunction(
		() => window.__seelite.comms.screen() === null,
		null,
		{ timeout: 30_000 },
	);
	const chaseAfter = await painted();
	const plateOf = (texts, words) => texts.find(({ text }) => text === words);
	const refusalAt = plateOf(chaseRefusal, refusedWords);
	check(
		"in chase view a refusal is read in the line, with the name, and leaves by itself",
		chaseHeard?.state === "ended" &&
			!!refusalAt &&
			chaseRefusal.every(
				(t) => t.text === refusedWords || !meets(t, refusalAt),
			) &&
			!plateOf(chaseAfter, refusedWords),
		JSON.stringify({ chaseHeard, chaseRefusal, chaseAfter }),
	);

	const widest = await page.evaluate(async () => {
		const { PILOT_VOICES } = await import("/src/pilot-lines.ts");
		const { systemName } = await import("/src/names.ts");
		const { seededRand } = await import("/src/rng.ts");
		const { RELAY_TENDER_NAME } = await import("/src/relay-tender.ts");
		const longer = (a, b) => (b.length > a.length ? b : a);
		const drawn = Array.from({ length: 20_000 }, (_, i) =>
			systemName(seededRand(i)),
		);
		return {
			name: [...drawn, RELAY_TENDER_NAME.toUpperCase()].reduce(longer),
			text: Object.values(PILOT_VOICES)
				.flatMap((v) => [v.attacked, v.fight, v.transit])
				.reduce(longer),
		};
	});
	const fakeRefusal = (on) =>
		page.evaluate(
			({ on, widest }) => {
				const g = window.__seelite;
				if (!on) {
					delete g.comms.screen;
					return;
				}
				g.comms.screen = () => ({
					state: "ended",
					partyId: "nobody",
					name: widest.name,
					does: null,
					distance: null,
					waitS: null,
					line: { by: "speaker", text: widest.text },
					rows: [],
					calling: [],
					talk: "close",
				});
			},
			{ on, widest },
		);
	const widestWords = `${widest.name}: ${widest.text}`;
	const size = page.viewportSize();
	const fits = [];
	for (const width of [size.width, 1024]) {
		await page.setViewportSize({ width, height: size.height });
		await fakeRefusal(true);
		await frames(12);
		const texts = await painted();
		const at = plateOf(texts, widestWords);
		fits.push({
			place: "chase",
			width,
			at,
			fits:
				!!at &&
				at.left >= 0 &&
				at.right <= width &&
				texts.every((t) => t.text === widestWords || !meets(t, at)),
		});
		await press("v");
		for (const key of ["3", "8"]) {
			await aside(key);
			const strip = await page.evaluate(() => {
				const cells = [...document.querySelectorAll("#mfd-alerts > div")].map(
					(e) => {
						const { left, top, right, bottom } = e.getBoundingClientRect();
						const text = e.textContent;
						return { text, left, top, right, bottom, source: e.dataset.source };
					},
				);
				return cells;
			});
			const cell = strip.find(({ source }) => source === "radio");
			fits.push({
				place: key,
				width,
				cell,
				fits:
					cell?.text === widestWords &&
					cell.left >= 0 &&
					cell.right <= width &&
					cell.bottom - cell.top < 40 &&
					strip.every((c) => c === cell || !meets(c, cell)),
			});
			await shot(`widest-refusal-${key}-${width}`);
			await aside("2");
		}
		await press("v");
		await fakeRefusal(false);
	}
	await page.setViewportSize(size);
	await press("v");
	await frames(12);
	check(
		"the longest name with the longest refusal fits on one line in both places",
		fits.every((f) => f.fits),
		JSON.stringify({ widest, fits }),
	);

	for (const [place, key] of [
		["the right console", "3"],
		["the left console", "1"],
		["the radar", "8"],
	]) {
		await aside(key);
		const heard = await refuse();
		const during = await read();
		await page.waitForFunction(
			() => window.__seelite.comms.screen() === null,
			null,
			{ timeout: 30_000 },
		);
		await frames();
		const after = await read();
		check(
			`at ${place} the strip reads the refusal, and it leaves by itself`,
			heard?.state === "ended" &&
				during.strip === refusedWords &&
				unopened(after),
			JSON.stringify({ heard, during, after }),
		);
		await aside("2");
	}

	const other = await page.evaluate(
		async ({ stationId, shipId }) => {
			const g = window.__seelite;
			const flown = g.flownHull;
			g.comms.leaveFlight();
			g.setFlownHull("patrol");
			await window.__frames(4);
			window.__comms.beside(shipId, 6);
			g.command("comms.talk");
			const rang = g.ringFrom(shipId);
			const hailed = g.comms.screen();
			g.targetId = null;
			g.command("comms.talk");
			const note = g.comms.shipNote;
			window.__comms.beside(stationId, 40);
			g.dockingStates.delete(stationId);
			const voice = window.__comms.hearVoice();
			window.__comms.pressC();
			voice.restore();
			await window.__frames(4);
			const seen = {
				deck: g.courierDeckActive,
				rang,
				hailed,
				note,
				clearance: g.dockingStateOf(stationId).clearance.kind,
				said: voice.said,
				after: g.comms.screen(),
				moment: g.padMoment(),
				face: document.querySelector("#radio").checkVisibility(),
			};
			g.setFlownHull(flown);
			await window.__frames(4);
			return { ...seen, back: g.courierDeckActive };
		},
		{ stationId: station.id, shipId: ship.id },
	);
	check(
		"another ship's cabin has no radio: nobody is hailed, nobody rings, and C still asks for clearance",
		!other.deck &&
			!other.rang &&
			other.hailed === null &&
			other.note === null &&
			other.after === null &&
			other.moment === "scripted" &&
			!other.face &&
			other.clearance !== "none" &&
			other.said.length === 1 &&
			other.back,
		JSON.stringify(other),
	);

	await page.evaluate(async (id) => {
		const g = window.__seelite;
		const { equipmentNames, migrateEquipment } = await import(
			"/src/loadout.ts"
		);
		g.commander = {
			...g.commander,
			loadout: migrateEquipment(g.commander.hull, [
				...equipmentNames(g.commander.loadout),
				g.dockingComputerName,
			]).loadout,
		};
		g.dockingStates.delete(id);
		window.__comms.beside(id, 12);
	}, station.id);
	await frames();
	const approach = await talkTo();
	await press("o");
	const granted = await read();
	await press("o");
	const flown = await page.evaluate(async (id) => {
		const g = window.__seelite;
		const facts = () => ({
			km: g.stationsByRange().find((s) => s.id === id).km,
			talking: g.comms.radio.talk?.speaker.party.name ?? null,
			phase: g.dock.phase,
			engaged: g.dockingComputer.engaged,
		});
		g.toggleDockingComputer();
		const start = facts();
		let last = start;
		let steps = 0;
		const face = document.querySelector("#radio");
		const seen = { frames: 0, blank: 0 };
		for (; steps < 60_000 && g.dock.phase === "flying"; steps++) {
			g.step(g.units.MAX_DT);
			if (steps % 60 === 0 && g.dock.phase === "flying") {
				g.mfd.last = 0;
				g.render(g.units.MAX_DT);
				await new Promise((done) => setTimeout(done));
				const name = face.querySelector(".name")?.textContent;
				if (g.dock.phase !== "flying") continue;
				seen.frames++;
				if (!face.checkVisibility() || name !== g.comms.screen()?.name)
					seen.blank++;
			}
			if (g.dock.phase === "flying") last = facts();
		}
		const arriving = facts();
		for (let i = 0; i < 60_000 && g.dock.phase !== "docked"; i++)
			g.step(g.units.MAX_DT);
		return { start, last, arriving, seen, end: facts(), at: g.dockedAt };
	}, station.id);
	await frames(10);
	const docked = await read();
	check(
		"a whole docking is flown with approach control still on the screen, and the call ends at the dock",
		approach.rows.includes("Request docking") &&
			granted.clearance === "granted" &&
			!!granted.berth &&
			flown.start.engaged &&
			flown.last.talking === station.name &&
			flown.last.km < flown.start.km &&
			flown.seen.frames > 5 &&
			flown.seen.blank === 0 &&
			flown.end.talking === null &&
			flown.at === station.id &&
			!docked.shown,
		JSON.stringify({ granted, flown, docked }),
	);
	await page.evaluate(() => window.__comms.launch());
	await frames(10);

	const struck = await page.evaluate(async (first) => {
		const g = window.__seelite;
		const { hailText } = await import("/src/distress.ts");
		const { COMMS_LINES } = await import("/src/comms.ts");
		const voice = window.__comms.hearVoice();
		const tones = [];
		const notify = g.consoleNotify.bind(g);
		g.consoleNotify = (tone, source) => {
			tones.push([tone, source ?? null]);
			return notify(tone, source);
		};
		g.view = "cockpit";
		window.__comms.beside(first, 6);
		const actor = g.trafficActors.find((a) => a.key === first);
		g.hailTrafficCarrier(actor);
		voice.restore();
		g.consoleNotify = notify;
		const store = g.trafficReadout().hails.at(-1);
		return {
			said: voice.said,
			tones,
			store,
			want: hailText(g.hailTarget(first).speaker.party.name),
			ceaseFire: COMMS_LINES.ceaseFire.text,
			block: g.comms.screen(),
		};
	}, ship.id);
	check(
		"a struck carrier's hail keeps its words and its sound, and rings no call",
		JSON.stringify(struck.store ?? "").includes(struck.want) &&
			struck.said.join() === struck.ceaseFire &&
			JSON.stringify(struck.tones) === '[["message","hail"]]' &&
			struck.block === null,
		JSON.stringify(struck),
	);

	const lostAt = await page.evaluate(async (stationId) => {
		const g = window.__seelite;
		const { TRAFFIC_DEMATERIALIZE_KM } = await import(
			"/src/station-traffic.ts"
		);
		window.__comms.beside(stationId, 6);
		for (let i = 0; i < 4000 && !window.__comms.talker(); i++) {
			g.step(g.units.MAX_DT);
			if (i % 50 === 0) g.render(g.units.MAX_DT);
		}
		const id = window.__comms.talker();
		const at = async (km) => {
			window.__comms.beside(id, km);
			g.render(g.units.MAX_DT);
			g.step(g.units.MAX_DT);
			await window.__frames(4);
			const screen = g.comms.screen();
			return {
				state: screen?.state ?? null,
				line: screen?.line?.text ?? null,
				contact: g.trafficContacts.has(id),
			};
		};
		g.comms.leaveFlight();
		await at(6);
		g.command("comms.talk");
		return {
			near: await at(TRAFFIC_DEMATERIALIZE_KM - 100),
			gone: await at(TRAFFIC_DEMATERIALIZE_KM + 100),
		};
	}, station.id);
	check(
		"a ship that stops being a contact ends the talk with Signal lost",
		lostAt.near.state === "talk" &&
			lostAt.near.contact &&
			!lostAt.gone.contact &&
			lostAt.gone.state === "ended" &&
			lostAt.gone.line === "Signal lost.",
		JSON.stringify(lostAt),
	);

	const goFar = (km) =>
		page.evaluate(
			({ id, km }) => {
				const g = window.__seelite;
				g.comms.leaveFlight();
				g.dockingStates.delete(id);
				g.leg.throttle = 0;
				window.__comms.beside(id, km);
			},
			{ id: station.id, km },
		);
	const { HAIL, LOST, TOO_FAR } = await page.evaluate(async () => {
		const talk = await import("/src/conversation.ts");
		const lines = await import("/src/pilot-lines.ts");
		return {
			HAIL: talk.HAIL_RANGE_KM,
			LOST: talk.CALL_LOST_KM,
			TOO_FAR: lines.TOO_FAR_TO_DOCK,
		};
	});
	for (const lens of ["normal", "wide"]) {
		await page.evaluate(
			(fov) => window.__seelite.settings.set("cockpitFov", fov),
			lens,
		);
		await goFar(987_654);
		await frames();
		const opened = await talkTo();
		const dockingBefore = await page.evaluate(
			(id) => JSON.stringify(window.__seelite.dockingStateOf(id)),
			station.id,
		);
		await press("o");
		const told = await read();
		const dockingAfter = await page.evaluate(
			(id) => JSON.stringify(window.__seelite.dockingStateOf(id)),
			station.id,
		);
		check(
			`${lens} lens: a station a million km away answers, and refuses docking without starting a clearance`,
			opened.state === "talk" &&
				/^98\d{4}\.\d km$/.test(opened.far) &&
				opened.marked === "Request docking" &&
				told.line === TOO_FAR &&
				told.berth === null &&
				told.clearance === "none" &&
				dockingAfter === dockingBefore,
			JSON.stringify({ opened, told, dockingBefore, dockingAfter }),
		);
		await shot(`far-station-${lens}`);
		await closeAll();
	}
	await page.evaluate(() =>
		window.__seelite.settings.set("cockpitFov", "normal"),
	);

	await goFar(HAIL + 1000);
	await press("o");
	const refused = await read();
	const clockAt = Date.now();
	const quiet = await until((r) => r.note === null, 600);
	check(
		"past a million km the ship says so, and the line leaves by itself",
		/Close to 1 million km\.$/.test(refused.note ?? "") &&
			refused.talking === null &&
			quiet.note === null,
		JSON.stringify({ refused, waitedMs: Date.now() - clockAt }),
	);
	await press("o");
	const again = await read();
	await page.evaluate(() => {
		window.__seelite.targetId = null;
	});
	await frames(3);
	const reselected = await read();
	check(
		"and it leaves when the pilot selects something else",
		again.note !== null &&
			reselected.note === null &&
			reselected.gameTime - again.gameTime < 2,
		JSON.stringify({ again, reselected }),
	);

	await goFar(HAIL - 10_000);
	await page.evaluate(() => window.__seelite.engageCruise());
	await page.waitForFunction(() => window.__seelite.regime === "cruise", null, {
		timeout: 60_000,
	});
	await press("o");
	const inCruise = await read();
	const regime = await page.evaluate(() => window.__seelite.regime);
	check(
		"a station can be hailed in cruise",
		regime === "cruise" &&
			inCruise.talking === station.name &&
			inCruise.state === "talk",
		JSON.stringify({ regime, inCruise }),
	);
	await page.evaluate(() => window.__seelite.dropOut("probe"));
	await goFar(HAIL - 10_000);
	await press("o");
	const edge = await page.evaluate(
		async ({ id, limit }) => {
			const g = window.__seelite;
			const at = async (km) => {
				window.__comms.beside(id, km);
				await window.__frames(4);
				return g.comms.screen()?.line?.text ?? null;
			};
			return {
				inside: await at(limit - 1000),
				outside: await at(limit + 1000),
			};
		},
		{ id: station.id, limit: LOST },
	);
	check(
		"an open talk outlasts the hailing range and is lost past its own limit",
		edge.inside !== "Signal lost." && edge.outside === "Signal lost.",
		JSON.stringify(edge),
	);

	const readPage = (on = page) =>
		on.evaluate(async () => {
			await window.__frames(3);
			const root = document.querySelector("[data-live-comms]");
			const part = (name) => root.querySelector(`[data-comms-part="${name}"]`);
			const list = part("list");
			const lines = part("lines");
			const events = part("events");
			const replies = part("replies");
			const ring = root.querySelector("[data-live-focus]")?.dataset ?? {};
			const box = (el) => el.getBoundingClientRect();
			const groups = [];
			for (const el of list.children)
				if (el.matches("h3")) groups.push({ title: el.textContent, rows: [] });
				else if (el.dataset.liveCommsPerson)
					groups.at(-1).rows.push({
						id: el.dataset.liveCommsPerson,
						name: el.querySelector("strong").textContent,
						mark: el.querySelector("i").textContent,
					});
			const scroller = (el) => ({
				top: el.scrollTop,
				long: el.scrollHeight > el.clientHeight + 1,
			});
			return {
				view: root.querySelector('[data-live-comms-view][aria-pressed="true"]')
					.dataset.liveCommsView,
				groups,
				who: part("who").querySelector("strong")?.textContent ?? null,
				said: [...lines.querySelectorAll("p")].map((p) => p.textContent),
				lines: scroller(lines),
				events: { ...scroller(events), rows: events.children.length },
				replies: [...replies.querySelectorAll("button")].map(
					(b) => b.textContent,
				),
				repliesInside:
					replies.checkVisibility() &&
					box(replies).bottom <= box(root).bottom + 1 &&
					box(lines).bottom <= box(replies).top + 1,
				note: replies.querySelector("p")?.textContent ?? null,
				ring:
					ring.liveCommsView ??
					ring.liveCommsPerson ??
					ring.liveCommsReply ??
					ring.liveCommsScroll ??
					null,
			};
		});
	const pressOn = async (kind, id, on = page) => {
		await on.locator(`[data-live-comms-${kind}="${id}"]`).first().click();
		return readPage(on);
	};
	const walkTo = async (step, id, on = page) => {
		let at = await readPage(on);
		const trail = [at.ring];
		for (let i = 0; i < 60 && at.ring !== id; i++) {
			await step();
			at = await readPage(on);
			trail.push(at.ring);
		}
		return { ...at, trail };
	};

	await closeAll();
	const cast = await page.evaluate(async (stationId) => {
		const g = window.__seelite;
		g.comms.leaveFlight();
		window.__comms.beside(stationId, 40);
		const free = () =>
			window.__comms.ships().filter((id) => {
				const at = g.hailTarget(id);
				return !at.attacked && !at.busy;
			});
		for (let i = 0; i < 6000 && free().length < 3; i++) {
			g.step(g.units.MAX_DT);
			if (i % 50 === 0) g.render(g.units.MAX_DT);
		}
		const [caller, missed, target] = free();
		const party = (id) => g.hailTarget(id).speaker.party;
		g.ringFrom(missed);
		g.comms.pickOnPage(party(missed).id, "ignore");
		g.ringFrom(caller);
		g.targetId = target;
		const labels = [];
		const fill = g.overlayCtx.fillText.bind(g.overlayCtx);
		g.overlayCtx.fillText = (text, ...rest) => {
			labels.push(String(text));
			return fill(text, ...rest);
		};
		g.setHeadLook("forward");
		window.__comms.beside(target, 6);
		g.drawMarkers(g.world.ship.pos);
		g.overlayCtx.fillText = fill;
		await window.__frames(6);
		g.mfd.last = 0;
		await window.__frames(3);
		const name = g.hailTarget(target).speaker.party.name;
		return {
			name,
			glass: labels.filter((l) => l.includes("  ")),
			console: g.targetBody().name,
			caller: party(caller),
			missed: party(missed),
			target: party(target),
			callsign: g.trafficActors.find((a) => a.key === target).callsign,
		};
	}, station.id);
	await page.evaluate(() => window.__seelite.mfd.openPage("right", "Comms"));
	await page.waitForTimeout(900);
	const people = await readPage();
	const rowsOf = (title) =>
		people.groups.find((g) => g.title === title)?.rows ?? [];
	check(
		"the Comms page lists the caller first and then who is in range, each once, and marks a missed call",
		people.view === "People" &&
			people.groups[0]?.title === "Calling you" &&
			people.groups[1]?.title === "In range" &&
			rowsOf("Calling you")[0]?.id === cast.caller.id &&
			rowsOf("In range")[0]?.name === station.name &&
			/missed/i.test(
				rowsOf("In range").find((r) => r.id === cast.missed.id)?.mark ?? "",
			) &&
			new Set(people.groups.flatMap((g) => g.rows.map((r) => r.id))).size ===
				people.groups.flatMap((g) => g.rows).length,
		JSON.stringify({ cast, groups: people.groups }),
	);
	const crews = await page.evaluate(
		(rows) => {
			const g = window.__seelite;
			const drawn = [];
			g.nearScene.traverse((o) => {
				if (o.name === "Station activity")
					drawn.push(...o.children.map((c) => c.name));
			});
			const known = new Set([
				...g.world.system.contents.stations.map((s) => s.id),
				...g.trafficActors.map((a) => a.key),
				g.raiderContact.id,
				g.tenderContact.id,
			]);
			return {
				drawn,
				strangers: rows.filter(({ id }) => !known.has(g.contactOfParty(id))),
			};
		},
		people.groups.flatMap((g) => g.rows),
	);
	check(
		"a station's shuttles and work crews fly nearby and are nobody to hail (#1651)",
		crews.drawn.length > 0 && crews.strangers.length === 0,
		JSON.stringify(crews),
	);
	const chosen = await pressOn("person", cast.target.id);
	check(
		"a selected ship has one name on the glass, the target line and the Comms page",
		cast.glass.some((l) => l.startsWith(`${cast.name}  `)) &&
			!cast.glass.some((l) => l.includes(cast.callsign)) &&
			cast.console === cast.name &&
			chosen.who === cast.name,
		JSON.stringify({ cast, who: chosen.who }),
	);
	check(
		"choosing somebody in range offers Hail, by mouse",
		chosen.replies.join() === "Hail",
		JSON.stringify(chosen.replies),
	);
	const onPage = await pressOn("reply", "hail");
	const called = await page.evaluate(
		() => window.__seelite.comms.radio.talk?.speaker.party.name ?? null,
	);
	check(
		"Hail opens the conversation on the page under the same name",
		called === cast.name && onPage.who === cast.name && onPage.said.length > 0,
		JSON.stringify({ called, onPage }),
	);
	await pressOn("reply", "next");
	await pressOn("reply", "end");
	const [{ id: rowId }, { id: otherId }] = rowsOf("In range");
	let long = await pressOn("person", rowId);
	for (let i = 0; i < 6 && !long.lines.long; i++) {
		await pressOn("reply", "hail");
		await pressOn("reply", "next");
		await pressOn("reply", "topic:request-docking");
		await pressOn("reply", "next");
		long = await pressOn("reply", "end");
	}
	check(
		"a long conversation overflows inside the console, shows its newest line and keeps the replies in view",
		long.lines.long && long.lines.top === 0 && long.repliesInside,
		JSON.stringify(long),
	);
	await shot("page-long-conversation");
	for (const [name, down, up, go] of [
		[
			"keyboard",
			() => page.keyboard.press("ArrowDown"),
			() => page.keyboard.press("ArrowUp"),
			() => page.keyboard.press("Enter"),
		],
		["gamepad", () => pad("down"), () => pad("up"), () => pad("a")],
	]) {
		await pressOn("view", "People");
		await pressOn("person", otherId);
		await pressOn("person", rowId);
		const reached = await walkTo(down, "hail");
		await up();
		const onLines = await readPage();
		await up();
		const back = await readPage();
		await shot(`page-scrolled-by-${name}`);
		check(
			`by ${name}, the replies come straight after the chosen person and the conversation scrolls back`,
			reached.trail.join() === `${rowId},lines,hail` &&
				onLines.ring === "lines" &&
				back.ring === "lines" &&
				back.lines.top < -10 &&
				back.repliesInside,
			JSON.stringify({ trail: reached.trail, onLines, back }),
		);
		await walkTo(down, "hail");
		await go();
		const opened = await readPage();
		check(
			`by ${name}, Hail is pressed and the ring stays on the replies`,
			opened.replies.length > 0 &&
				!opened.replies.includes("Hail") &&
				opened.ring === "next",
			JSON.stringify(opened),
		);
		await walkTo(down, "next");
		await go();
		await walkTo(down, "end");
		await go();
		await page.evaluate(() => {
			const g = window.__seelite;
			while (g.rungHintLog.length < 30)
				g.rungHintLog.push({ at: g.world.gameTime, text: "A probe's line" });
		});
		await walkTo(up, "Events");
		await go();
		const events = await readPage();
		await down();
		const onEvents = await readPage();
		await down();
		const scrolled = await readPage();
		check(
			`by ${name}, Events opens, lists the missed call, walks no hidden person and scrolls`,
			events.view === "Events" &&
				events.events.long &&
				onEvents.ring === "events" &&
				scrolled.ring === "events" &&
				scrolled.events.top > 10,
			JSON.stringify({ events: events.events, onEvents, scrolled }),
		);
	}
	const eventLines = await page
		.locator('[data-comms-part="events"]')
		.innerText();
	check(
		"a missed call is an event, with its time and the caller's name",
		new RegExp(`\\d\\d:\\d\\d\\s+Missed call from ${cast.missed.name}`).test(
			eventLines,
		),
		eventLines.slice(0, 300),
	);
	await pressOn("view", "People");

	await page.evaluate(async () => {
		const g = window.__seelite;
		g.comms.leaveFlight();
		window.__courier = g.flownHull;
		g.setFlownHull("patrol");
		await window.__frames(4);
		g.leftTab = "Communications";
		g.setHeadLook("left");
	});
	await page.waitForTimeout(700);
	const older = await readPage();
	const olderEvents = await pressOn("view", "Events");
	const olderWalk = await walkTo(
		() => page.keyboard.press("ArrowUp"),
		"People",
	);
	await page.keyboard.press("Enter");
	const olderPeople = await readPage();
	check(
		"an older cabin lists who is in range and its events, and says that it has no screen for calls",
		older.view === "People" &&
			older.groups[0]?.title === "In range" &&
			older.replies.length === 0 &&
			/no screen for calls/.test(older.note ?? "") &&
			olderEvents.events.rows > 0 &&
			olderWalk.ring === "People" &&
			olderPeople.view === "People",
		JSON.stringify({
			trail: olderWalk.trail,
			afterClick: olderEvents.ring,
			older,
			olderEvents: olderEvents.events,
			olderPeople,
		}),
	);
	await shot("page-older-cabin");

	await page.evaluate(async () => {
		const g = window.__seelite;
		g.setFlownHull(window.__courier);
		g.setHeadLook("forward");
		g.targetId = null;
		await window.__frames(4);
	});
	await courierDeckDrawn(page);
	await page.waitForTimeout(700);
	const voyager = (voice) =>
		page.evaluate(async (wanted) => {
			const g = window.__seelite;
			const { flownLeg } = await import("/src/pilot-voyage.ts");
			const { tradeOf } = await import("/src/pilot-lines.ts");
			const isWanted = (id) => {
				const ship = window.__comms.metShip(id);
				return (
					tradeOf(ship.actor.hullId).voice === wanted && flownLeg(ship) !== null
				);
			};
			const found = () =>
				window.__comms.ships().find((id) => {
					const at = g.hailTarget(id);
					return !at.attacked && !at.busy && isWanted(id);
				});
			const flownBy = () => g.trafficRoutes.find(({ key }) => isWanted(key));
			for (let i = 0; i < 6000 && !found(); i++) {
				const route = flownBy();
				if (route) {
					g.world.ship.pos = { ...route.pos, x: route.pos.x + 6 };
					g.targetId = null;
				}
				g.step(g.units.MAX_DT);
				if (i % 50 === 0) g.render(g.units.MAX_DT);
			}
			const id = found();
			if (!id) return null;
			window.__comms.beside(id, 6);
			const ship = window.__comms.metShip(id);
			const { to } = flownLeg(ship);
			const scanned = g.trafficManifest(
				ship.actor,
				g.carrierCondition(id).instanceOrdinal,
				g.trafficVoyage(ship.actor),
			);
			return {
				id,
				destination: ship
					.contentsFor(to.system)
					.stations.find((s) => s.id === to.stationId).name,
				goods: scanned.map((line) => line.good.toLowerCase()),
			};
		}, voice);

	for (const voice of ["freighter", "miner", "prospector", "patrol"]) {
		const met = await voyager(voice);
		if (!met) {
			if (voice === "freighter")
				check("a freighter under way was met", false, "none came by");
			else
				console.log(
					`  --   the ${voice} conversation was not run: no ${voice} came by`,
				);
			continue;
		}
		await frames();
		const talk = await talkTo();
		await shot(`${voice}-topics`);
		const route = await ask("Where are you headed?");
		await shot(`${voice}-route`);
		check(
			`the ${voice} answers about its own route`,
			talk.state === "talk" &&
				(voice === "patrol"
					? route.line === "I'm on patrol. I don't give out my route."
					: route.line?.startsWith(`${met.destination}. `)),
			JSON.stringify({ met, route }),
		);
		if (route.topics?.includes("What are you carrying?")) {
			const cargo = await ask("What are you carrying?");
			await shot(`${voice}-cargo`);
			const named = /^Mostly (.+?)\./.exec(cargo.line)?.[1];
			check(
				`the ${voice} names a good that a scan of it shows, or declines`,
				named ? met.goods.includes(named) : !cargo.line.startsWith("Mostly"),
				JSON.stringify({ goods: met.goods, line: cargo.line }),
			);
		}
		if (voice === "patrol") {
			const law = await ask("Is my record clean?");
			await shot("patrol-record");
			check(
				"the patrol tells a clean pilot so",
				law.line === "Your record is clean. Keep it that way.",
				JSON.stringify(law),
			);
		}
		if (voice === "prospector") {
			const rock = await ask("Know any good rock?");
			await shot("prospector-rock");
			if (rock.found)
				check(
					"the prospector names a charted field",
					rock.line.startsWith("There's a charted field near "),
					JSON.stringify(rock),
				);
			else
				console.log(
					"  --   the question about good rock was not run: no charted field here",
				);
		}
		await closeAll();
	}

	const carrying = await voyager("freighter");
	check(
		"a freighter to pass on a Mayday was met",
		carrying !== null,
		carrying?.id ?? "none came by",
	);
	if (carrying) {
		const mayday = await page.evaluate(async (id) => {
			const g = window.__seelite;
			const { flownLeg, voyageDocks } = await import("/src/pilot-voyage.ts");
			const ship = window.__comms.metShip(id);
			const [dock] = voyageDocks(ship, flownLeg(ship), g.world.gameTime);
			const { galaxy, index } = ship.record;
			const report = {
				incidentId: "staged",
				system: index,
				source: dock.station,
				holder: dock.station,
				kind: "mayday",
				atS: dock.untilS,
			};
			const world = g.commerceWorld;
			g.adoptWorld({
				...world,
				galaxies: world.galaxies.map((env) =>
					env.galaxyIndex === galaxy
						? { ...env, incidentReports: [report] }
						: env,
				),
			});
			return {
				system: ship.record.name,
				source: g.nameOfStation(
					ship
						.contentsFor(index)
						.stations.find((s) => g.stationKey(s) === dock.station)?.id ?? "",
				),
			};
		}, carrying.id);
		await frames();
		await talkTo();
		const passedOn = await ask("Any news?");
		await shot("freighter-mayday");
		check(
			"a freighter passes on the Mayday that its last dock heard",
			passedOn.line?.includes(
				` heard a freighter call for help near ${mayday.system}. That was `,
			) && passedOn.line.endsWith(" ago."),
			JSON.stringify({ mayday, passedOn }),
		);
		await closeAll();
	}
} finally {
	await browser.close();
}
exit();
