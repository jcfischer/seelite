import { yardSaveProbe } from "./lib/yard-save-probe.mjs";
import { gameUrl, workbenchUrl } from "./lib/game-url.mjs";
import { bootedGame, tally } from "./probe-guard.mjs";
import { SEED, openSaveProbe } from "./lib/save-probe.mjs";

const { ORIGIN, browser, section } = await openSaveProbe("save metadata");
const { check, watch, exit } = tally();
const extraContexts = [];
try {
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	extraContexts.push(context);
	const page = await context.newPage();
	watch(page, "save metadata");
	await page.goto(gameUrl(ORIGIN, { seed: SEED }), { waitUntil: "load" });
	await bootedGame(page);
	await page.evaluate(async () => {
		const g = window.__seelite;
		await g.save.backend.write(
			"probe-small",
			"live",
			g.save.serialize(g.saveEnvelope()),
		);
	});
	const saveMeta = await page.evaluate(async () => {
		const g = window.__seelite;
		const s = g.save;
		const keys = await new Promise((resolve, reject) => {
			const open = indexedDB.open(s.dbName);
			open.onerror = () => reject(new Error("keys: open failed"));
			open.onsuccess = () => {
				const db = open.result;
				const request = db
					.transaction(s.storeName, "readonly")
					.objectStore(s.storeName)
					.getAllKeys();
				request.onsuccess = () => {
					db.close();
					resolve(request.result.map(String));
				};
				request.onerror = () => reject(new Error("keys: read failed"));
			};
		});
		const written = keys.find(
			(key) => key.startsWith("probe-small") && key.endsWith("live"),
		);

		const separator = written
			? written.slice("probe-small".length, -"live".length)
			: null;
		const key = (slot, kind) =>
			separator === null ? null : `${slot}${separator}${kind}`;
		return {
			dbName: s.dbName,
			dbVersion: s.dbVersion,
			storeName: s.storeName,
			pointerStoreName: s.pointerStoreName,
			blockedMessage: s.blockedMessage,
			closedMessage: s.closedMessage,
			defaultSlot: s.defaultSlot,
			liveKey: key(s.defaultSlot, "live"),
			lastDockedKey: key(s.defaultSlot, "lastDocked"),
			otherKey: key("probe-v1-other", "live"),
			blob: s.serialize(g.saveEnvelope()),
		};
	});
	check(
		"the page names every §11.4 constant and a record key can be read back",
		typeof saveMeta.dbVersion === "number" &&
			typeof saveMeta.pointerStoreName === "string" &&
			typeof saveMeta.blockedMessage === "string" &&
			typeof saveMeta.closedMessage === "string" &&
			saveMeta.liveKey !== null,
		JSON.stringify({ ...saveMeta, blob: undefined }),
	);

	await page.close();
	await context.close();

	section("pointer upgrade");

	const seedV1 = async (bench, keepOpen) =>
		bench.evaluate(
			([meta, hold]) =>
				new Promise((resolve, reject) => {
					const open = indexedDB.open(meta.dbName, 1);
					open.onupgradeneeded = () =>
						open.result.createObjectStore(meta.storeName);
					open.onerror = () => reject(new Error("seed: open failed"));
					open.onsuccess = () => {
						const db = open.result;
						const tx = db.transaction(meta.storeName, "readwrite");

						const store = tx.objectStore(meta.storeName);
						store.put(meta.blob, meta.liveKey);
						store.put(
							{ ...meta.blob, probe: "lastDocked" },
							meta.lastDockedKey,
						);
						store.put({ ...meta.blob, probe: "other" }, meta.otherKey);
						tx.oncomplete = () => {
							if (hold) window.__heldV1 = db;
							else db.close();
							resolve(db.version);
						};
					};
				}),
			[saveMeta, keepOpen],
		);

	const upgradeContext = await browser.newContext({
		viewport: { width: 1280, height: 800 },
	});
	extraContexts.push(upgradeContext);
	const bench = await upgradeContext.newPage();
	watch(bench, "upgrade bench");
	await bench.goto(workbenchUrl(ORIGIN, { "model-viewer": "ship" }), {
		waitUntil: "load",
	});
	const seededVersion = await seedV1(bench, false);
	await bench.close();
	const upgraded = await upgradeContext.newPage();
	watch(upgraded, "upgraded game");
	await upgraded.addInitScript((meta) => {
		const open = IDBFactory.prototype.open;
		window.__recordsAtUpgrade = new Promise((resolve, reject) => {
			IDBFactory.prototype.open = function (...args) {
				const request = open.apply(this, args);
				if (args[0] !== meta.dbName) return request;
				IDBFactory.prototype.open = open;
				request.addEventListener("success", () => {
					const tx = request.result.transaction(meta.storeName, "readonly");
					const store = tx.objectStore(meta.storeName);
					const reads = [meta.liveKey, meta.lastDockedKey, meta.otherKey].map(
						(key) => store.get(key),
					);
					tx.oncomplete = () => resolve(reads.map((read) => read.result));
					tx.onerror = () => reject(tx.error);
				});
				return request;
			};
		});
	}, saveMeta);
	await upgraded.goto(gameUrl(ORIGIN, { seed: SEED }), { waitUntil: "load" });
	await bootedGame(upgraded);
	const afterUpgrade = await upgraded.evaluate(async (meta) => {
		const g = window.__seelite;
		const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
		const b = g.save.backend;
		const live = await b.read(meta.defaultSlot, "live");
		const lastDocked = await b.read(meta.defaultSlot, "lastDocked");
		const other = await b.read("probe-v1-other", "live");
		const [liveFirst, lastDockedFirst, otherFirst] =
			await window.__recordsAtUpgrade;

		await b.writeMeta({ active: meta.defaultSlot });
		const slots = await b.slots();
		const shape = await new Promise((resolve) => {
			const open = indexedDB.open(meta.dbName);
			open.onsuccess = () => {
				const db = open.result;
				const out = {
					version: db.version,
					stores: [...db.objectStoreNames].sort(),
				};
				db.close();
				resolve(out);
			};
		});
		return {
			fault: g.saveFault,
			intactAtUpgrade:
				same(liveFirst, meta.blob) &&
				same(lastDockedFirst, { ...meta.blob, probe: "lastDocked" }) &&
				same(otherFirst, { ...meta.blob, probe: "other" }),
			intactAfterBoot:
				(same(live, meta.blob) ||
					live?.world.gameTime > meta.blob.world.gameTime) &&
				same(lastDocked, { ...meta.blob, probe: "lastDocked" }) &&
				same(other, { ...meta.blob, probe: "other" }),
			pointer: await g.save.backend.readMeta("active"),
			slots,
			...shape,
		};
	}, saveMeta);
	console.log(`\nversion-1 upgrade: ${JSON.stringify(afterUpgrade)}`);
	check(
		"a version-1 database already holding saves opens under version 2 with every record intact",
		seededVersion === 1 &&
			afterUpgrade.fault === null &&
			afterUpgrade.version === saveMeta.dbVersion &&
			afterUpgrade.intactAtUpgrade &&
			afterUpgrade.intactAfterBoot &&
			afterUpgrade.stores.includes(saveMeta.storeName) &&
			afterUpgrade.stores.includes(saveMeta.pointerStoreName),
		JSON.stringify({ seededVersion, ...afterUpgrade }),
	);
	check(
		"slots() lists the Commanders and not the pointer store",
		afterUpgrade.pointer === saveMeta.defaultSlot &&
			JSON.stringify([...afterUpgrade.slots].sort()) ===
				JSON.stringify([saveMeta.defaultSlot, "probe-v1-other"].sort()),
		JSON.stringify({
			slots: afterUpgrade.slots,
			pointer: afterUpgrade.pointer,
		}),
	);
	await upgraded.close();

	section("blocked upgrade");

	const blockedContext = await browser.newContext({
		viewport: { width: 1280, height: 800 },
	});
	extraContexts.push(blockedContext);
	const holder = await blockedContext.newPage();
	watch(holder, "version-1 holder");
	await holder.goto(workbenchUrl(ORIGIN, { "model-viewer": "ship" }), {
		waitUntil: "load",
	});
	await seedV1(holder, true);
	const blocked = await blockedContext.newPage();
	watch(blocked, "blocked game");
	await blocked.goto(gameUrl(ORIGIN, { seed: SEED }), { waitUntil: "load" });

	const bootedDespiteBlock = await bootedGame(blocked)
		.then(() => true)
		.catch(() => false);
	const blockedState = bootedDespiteBlock
		? await blocked.evaluate(
				async (meta) => ({
					fault: window.__seelite.saveFault,
					store: window.__seelite.saveStore !== null,

					retry: await Promise.race([
						window.__seelite.save.backend.read(meta.defaultSlot, "live").then(
							() => "resolved",
							(error) =>
								error instanceof Error ? error.message : String(error),
						),
						new Promise((resolve) => setTimeout(() => resolve("hung"), 3000)),
					]),
				}),
				saveMeta,
			)
		: null;
	check(
		"a version-1 connection left open produces the named blocked fault, a boot, and the same fault on a later call, not a hang",
		bootedDespiteBlock &&
			blockedState.fault === saveMeta.blockedMessage.replace(/^save: /, "") &&
			blockedState.store === false &&
			blockedState.retry === saveMeta.blockedMessage,
		JSON.stringify({ bootedDespiteBlock, ...blockedState }),
	);
	await blocked.close();
	await holder.close();

	section("version change");

	const newerContext = await browser.newContext({
		viewport: { width: 1280, height: 800 },
	});
	extraContexts.push(newerContext);
	const running = await newerContext.newPage();
	watch(running, "running game");
	await running.goto(gameUrl(ORIGIN, { seed: SEED }), { waitUntil: "load" });
	await bootedGame(running);
	const newer = await newerContext.newPage();
	watch(newer, "newer build");
	await newer.goto(workbenchUrl(ORIGIN, { "model-viewer": "ship" }), {
		waitUntil: "load",
	});

	const newerOpened = await newer.evaluate(
		(meta) =>
			new Promise((resolve) => {
				const open = indexedDB.open(meta.dbName, meta.dbVersion + 1);
				const timer = setTimeout(() => resolve("still blocked"), 5000);
				open.onsuccess = () => {
					clearTimeout(timer);
					open.result.close();
					resolve("opened");
				};
			}),
		saveMeta,
	);
	const afterVersionChange = await running.evaluate(async (meta) => {
		const g = window.__seelite;
		try {
			await g.save.backend.write(
				meta.defaultSlot,
				"live",
				g.save.serialize(g.saveEnvelope()),
			);
			return "wrote";
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
	}, saveMeta);
	check(
		"a connection the game holds steps aside for a newer version, and its next write fails by name",
		newerOpened === "opened" && afterVersionChange === saveMeta.closedMessage,
		JSON.stringify({ newerOpened, afterVersionChange }),
	);
	await newer.close();
	await running.close();

	section("pointer transactions");

	const metaContext = await browser.newContext({
		viewport: { width: 1280, height: 800 },
	});
	extraContexts.push(metaContext);
	const metaPage = await metaContext.newPage();
	watch(metaPage, "meta game");
	await metaPage.goto(gameUrl(ORIGIN, { seed: SEED }), { waitUntil: "load" });
	await bootedGame(metaPage);
	const metaOps = await metaPage.evaluate(async () => {
		const b = window.__seelite.save.backend;
		await b.write("probe-copy-a", "live", { mark: "live" });
		await b.write("probe-copy-a", "lastDocked", { mark: "lastDocked" });
		await b.copySlot("probe-copy-a", "probe-copy-b");
		const copied = [
			(await b.read("probe-copy-b", "live"))?.mark ?? null,
			(await b.read("probe-copy-b", "lastDocked"))?.mark ?? null,
		];
		const refusal = await b
			.copySlot("probe-copy-none", "probe-copy-c")
			.then(() => "copied nothing")
			.catch((error) =>
				error instanceof Error ? error.message : String(error),
			);
		await b.deleteSlot("probe-copy-a");
		const slots = await b.slots();
		await b.writeMeta({ oneShot: "probe-copy-b" });

		const taken = [await b.takeMeta("oneShot"), await b.takeMeta("oneShot")];
		return { copied, refusal, slots, taken };
	});
	console.log(`\npointer-store transactions: ${JSON.stringify(metaOps)}`);
	check(
		"copySlot carries both records in IndexedDB, and refuses a Commander with none",
		JSON.stringify(metaOps.copied) === JSON.stringify(["live", "lastDocked"]) &&
			/holds no record to copy/.test(metaOps.refusal) &&
			metaOps.slots.includes("probe-copy-b") &&
			!metaOps.slots.includes("probe-copy-a") &&
			!metaOps.slots.includes("probe-copy-c"),
		JSON.stringify(metaOps),
	);
	check(
		"takeMeta in IndexedDB returns the one-shot once, then nothing",
		metaOps.taken[0] === "probe-copy-b" && metaOps.taken[1] === null,
		JSON.stringify(metaOps.taken),
	);
	section("shipment and witness reload");
	const shipment = await metaPage.evaluate(async () => {
		const g = window.__seelite;
		const { generateGalaxy } = await import("/src/galaxy.ts");
		const { generateContents } = await import("/src/system.ts");
		const { buildHaulerPlans } = await import("/src/inter-system-traffic.ts");
		const { selectMissingShipment } = await import("/src/missing-shipment.ts");
		const { lossRecord } = await import("/src/missing-shipment-state.ts");
		const { parseSave } = await import("/src/save-envelope.ts");
		const save = g.saveEnvelope();
		const galaxy = generateGalaxy(save.world.seed, 0);
		const candidates = [];
		for (const record of galaxy.systems) {
			if (!generateContents(record).stations.some((s) => s.type === "refinery"))
				continue;
			const roster = buildHaulerPlans(galaxy, record.index, (i) =>
				generateContents(galaxy.systems[i]),
			)
				.filter((p) => p.vocation === "local")
				.map((p) => ({ actor: p.actor, instance: 0 }));
			const found = selectMissingShipment({
				galaxy: 0,
				record,
				roster,
				searchStartAtS: save.world.gameTime,
			});
			if (found) candidates.push(found);
			if (candidates.length === 3) break;
		}
		if (candidates.length < 3)
			throw new Error("save probe: not three real missing-shipment voyages");
		const oldPlayable =
			parseSave(g.save.serialize(save)).world.galaxies.every(
				(e) => e.missingShipments.length === 0,
			) && g.saveFault === null;
		save.world.gameTime =
			Math.max(...candidates.map((c) => c.completedAtS)) + 1;
		const items = [
			["handed-over", "held", "wreck"],
			["held", "wreck", "held"],
			["wreck", "wreck", "wreck"],
		];
		save.world.galaxies[0].missingShipments = candidates.map(
			({ lossPos, ...binding }, i) => ({
				binding,
				boundAtS: 0,
				phase: "lost",
				loss: { pos: lossPos, ...lossRecord(undefined) },
				marketAppliedAtS: binding.lossAtS,
				observations: [{ source: "scan", atS: binding.lossAtS }],
				identifiedAtS: binding.lossAtS,
				items: {
					pod: { name: "Mara", sealed: true, state: items[i][0] },
					cargo: { tonnes: 1, state: items[i][1] },
					recorder: { partial: true, state: items[i][2] },
				},
			}),
		);
		const candidate = candidates[0];
		const { rememberIncident } = await import("/src/incident-memory.ts");
		const { memoryIncidentId } = await import("/src/missing-shipment-rows.ts");
		const id = memoryIncidentId(save.world.galaxies[0].missingShipments[0]);
		save.world = rememberIncident(save.world, 0, id, {
			facts: [
				{
					id: "fire",
					source: "Mara",
					knower: "Mara",
					subject: "incoming fire; attacker unidentified",
					atS: candidate.lossAtS,
				},
			],
			copies: ["fire"],
			contacts: [{ name: "Mara", fact: "fire", atS: save.world.gameTime }],
			promises: [
				{
					id: "home",
					kind: "passage",
					subject: "Mara",
					beneficiary: "Mara",
					destination: "home station",
					atS: save.world.gameTime,
					status: "pending",
				},
			],
			receipts: [],
		});
		const { rememberContact } = await import("/src/incident-memory.ts");
		const { stationRemembers } = await import("/src/known-people.ts");
		const { remarkOf } = await import("/src/meeting.ts");
		const { carrierKey } = await import("/src/carrier-key.ts");
		const [remembered] = save.world.galaxies[0].missingShipments;
		save.world = rememberContact(save.world, 0, remembered, {
			lastAtS: save.world.gameTime,
			remarks: [remarkOf("tip-declined", save.world.gameTime)],
		});
		const { system, to } = candidate;
		const { localCarrierId } = generateContents(
			galaxy.systems[system],
		).stations.find((s) => s.id === to);
		save.world = stationRemembers(
			save.world,
			0,
			carrierKey(system, localCarrierId),
			remarkOf("cargo-returned", save.world.gameTime, candidate.good),
		);
		const { shipmentHandoffs } = await import(
			"/src/missing-shipment-handoff.ts"
		);
		const reports = shipmentHandoffs(
			save.world,
			null,
			save.world.gameTime,
		).flatMap((r) => r.lines);
		const blob = g.save.serialize(save);
		await g.save.backend.write(g.save.defaultSlot, "live", blob);
		await g.save.backend.writeMeta({ active: g.save.defaultSlot });
		return {
			oldPlayable,
			reports,
			expected: parseSave(blob).world.galaxies[0].missingShipments,
			people: parseSave(blob).world.galaxies[0].knownPeople,
		};
	});
	await metaPage.reload({ waitUntil: "load" });
	await bootedGame(metaPage);
	const shipmentReload = await metaPage.evaluate(() => ({
		fault: window.__seelite.saveFault,
		incidents:
			window.__seelite.saveEnvelope().world.galaxies[0].missingShipments,
		people: window.__seelite.saveEnvelope().world.galaxies[0].knownPeople,
		met: window.__seelite.commsPage
			.read()
			.groups.flatMap(({ rows }) => rows.map(({ party }) => party.name)),
		reports: window.__seelite.requestsView().handoffs.flatMap((r) => r.lines),
	}));
	check(
		"an old commander without an incident remains playable",
		shipment.oldPlayable,
	);
	check(
		"the real save envelope reloads three incidents from IndexedDB",
		shipmentReload.fault === null &&
			shipmentReload.incidents.length === 3 &&
			JSON.stringify(shipmentReload.incidents) ===
				JSON.stringify(shipment.expected) &&
			JSON.stringify(shipmentReload.reports) ===
				JSON.stringify(shipment.reports),
		JSON.stringify(shipmentReload),
	);
	check(
		"a survivor's last conversation and refusal, and a station that got its cargo back, reload from IndexedDB",
		shipmentReload.people?.length === 1 &&
			JSON.stringify(shipmentReload.people) ===
				JSON.stringify(shipment.people) &&
			shipmentReload.incidents[0].memory.contacts[0].remarks[0].topic ===
				"tip-declined" &&
			shipmentReload.met.some((name) => name.startsWith("Survivor of the ")),
		JSON.stringify({ people: shipmentReload.people, met: shipmentReload.met }),
	);
	await metaPage.evaluate(() => {
		window.__seelite.setHeadLook("left");
		window.__seelite.updateCockpit();
	});
	await metaPage.locator('[data-live-left-tab="Journal"]').click();
	const visibleReports = await metaPage
		.locator('[data-live-panel="left"] [data-live-shipment-outcome]')
		.allTextContents();
	check(
		"reloaded witness knowledge, pending passage and held items appear in the Journal",
		JSON.stringify(visibleReports) === JSON.stringify(shipment.reports) &&
			(await metaPage
				.locator('[data-live-panel="left"] [data-live-shipment-handoff]')
				.count()) === 2,
		JSON.stringify(visibleReports),
	);
	section("freight reload");
	const freight = await metaPage.evaluate(async () => {
		const g = window.__seelite;
		const { commitFreight, freightStock, serializeWorld } = await import(
			"/src/world-state.ts"
		);
		const { freightLoadId } = await import("/src/freight-state.ts");
		const { carrierKey } = await import("/src/carrier-key.ts");
		const save = g.saveEnvelope();
		const on = { freight: true, manufacture: false };
		const from = carrierKey(3, "station-trade");
		const to = carrierKey(7, "station-refinery");
		const leg = {
			carrier: carrierKey(3, "probe-hauler"),
			instance: 0,
			voyage: 1,
			direction: "outbound",
		};
		const apply = (world, event, policy = on) => {
			const out = commitFreight(world, 0, policy, event);
			if (out.refused !== undefined)
				throw new Error(`freight ${event.kind} refused: ${out.refused}`);
			return out.world;
		};
		const load = (world, voyage) =>
			apply(world, {
				kind: "load",
				load: {
					...leg,
					voyage,
					from,
					to,
					owner: from,
					departedAtS: world.gameTime,
					arrivalAtS: world.gameTime + 600,
					lines: [{ good: "Food", units: 12, unit: "t" }],
				},
				available: { Food: 20 },
			});
		const off = commitFreight(save.world, 0, undefined, {
			kind: "load",
			load: {},
			available: {},
		});
		const committed = load(save.world, leg.voyage);
		const produce = (world, station, units) =>
			apply(
				world,
				{
					kind: "produce",
					station,
					goods: { Food: units },
					available: { Food: 12 },
				},
				{ freight: true, manufacture: true },
			);
		const receive = (world, voyage) =>
			apply(
				{ ...world, gameTime: world.gameTime + 600 },
				{ kind: "receive", id: freightLoadId({ ...leg, voyage }) },
			);
		let repeated = committed;
		const sizes = [];
		for (let voyage = 1; voyage <= 38; voyage++) {
			if (voyage > 1) repeated = load(repeated, voyage);
			repeated = produce(produce(receive(repeated, voyage), from, 12), to, -12);
			sizes.push(JSON.stringify(serializeWorld(repeated)).length);
		}
		const settledFreight = repeated.galaxies[0].freight;
		const blob = g.save.serialize({ ...save, world: committed });
		await g.save.backend.write(g.save.defaultSlot, "live", blob);
		return {
			disabled: off.refused,
			id: freightLoadId(leg),
			from,
			source: freightStock(committed, 0, from, "Food", 20),
			expected: committed.galaxies[0].freight,
			sizes: [Math.min(...sizes), Math.max(...sizes)],
			settled: {
				count: sizes.length,
				voyage: settledFreight.cursors[leg.carrier].voyage,
				rows:
					settledFreight.loads.length +
					Object.keys(settledFreight.stations).length,
			},
		};
	});
	const reloadFreight = async () => {
		await metaPage.reload({ waitUntil: "load" });
		await bootedGame(metaPage);
		return metaPage.evaluate(() => ({
			fault: window.__seelite.saveFault,
			freight: window.__seelite.saveEnvelope().world.galaxies[0].freight,
		}));
	};
	const enRoute = await reloadFreight();
	check(
		"with no industry policy a load is refused",
		freight.disabled === "disabled",
		String(freight.disabled),
	);
	check(
		"a load saved before arrival boots from IndexedDB as it was committed",
		enRoute.fault === null &&
			freight.source === 8 &&
			JSON.stringify(enRoute.freight) === JSON.stringify(freight.expected),
		JSON.stringify(enRoute),
	);
	const lost = await metaPage.evaluate(async (id) => {
		const g = window.__seelite;
		const { commitFreight } = await import("/src/world-state.ts");
		const save = g.saveEnvelope();
		const out = commitFreight(save.world, 0, undefined, {
			kind: "lose",
			id,
			cause: { causeKind: "probe", actorId: "probe", playerRole: "none" },
		});
		if (out.refused !== undefined)
			throw new Error(`freight lose refused: ${out.refused}`);
		const blob = g.save.serialize({ ...save, world: out.world });
		await g.save.backend.write(g.save.defaultSlot, "live", blob);
		return out.world.galaxies[0].freight;
	}, freight.id);
	const afterLoss = await reloadFreight();
	check(
		"the same load boots after its loss with its provenance and obligation",
		afterLoss.fault === null &&
			afterLoss.freight?.loads[0]?.loss?.cause.causeKind === "probe" &&
			JSON.stringify(afterLoss.freight) === JSON.stringify(lost),
		JSON.stringify(afterLoss),
	);
	console.log(
		`  save size over 38 settled transfers: ${freight.sizes[0]}–${freight.sizes[1]} characters`,
	);
	check(
		"repeated settled transfers do not grow the save",
		freight.settled.count === 38 &&
			freight.settled.voyage === 38 &&
			freight.settled.rows === 0 &&
			freight.sizes[1] - freight.sizes[0] < 20,
		JSON.stringify([freight.sizes, freight.settled]),
	);
	section("yard reload");
	await yardSaveProbe(metaPage, ORIGIN, check);
	await metaPage.close();
} finally {
	section("cleanup");
	for (const extra of extraContexts) await extra.close().catch(() => {});
	await browser.close();
}
exit();
