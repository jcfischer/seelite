import {
	carrierKey,
	type CarrierKey,
	isCarrierKey,
	systemIndexOfKey,
} from "./carrier-key";
import {
	accountOf,
	consumeCustody,
	removeMass,
	minimumAmount,
	displayAmount,
	encodeShare,
	nativeGrams,
	parseShare,
	receiveCustody,
	type RemovedShare,
	sendToCustody,
	withAccount,
} from "./commodity-pools";
import { mass, massFromNative, money, transferCost } from "./exact-amount";
import { GALAXY_COUNT, generateGalaxy, SYSTEMS_PER_GALAXY } from "./galaxy";
import type { HullId } from "./hull";
import { NATIVE_GRAMS } from "./market";
import { oreGood } from "./ore-goods";
import type { CommanderState } from "./station-commerce";
import { generateContents } from "./system";
import { yardBill, type YardMaterial, type YardQuote } from "./yard-terms";

export interface YardLocation {
	seed: number;
	galaxyIndex: number;
}
export interface YardProject {
	readonly galaxyIndex: number;
	readonly station: CarrierKey;
	readonly hull: HullId;
	readonly returnFrom?: HullId;
	readonly wholeTonnes?: true;
	readonly status: "open" | "returns";
	readonly deposited: Readonly<Partial<Record<YardMaterial, RemovedShare>>>;
	readonly reclaimable: Readonly<Partial<Record<YardMaterial, RemovedShare>>>;
}
const GOODS: readonly YardMaterial[] = ["Alloys", "Machinery", "Computers"];
const fail = (): never => {
	throw Error("yard custody: invalid project or custody sums");
};
const empty = (): RemovedShare => ({
	totalMass: mass.fromTicks(0n),
	unknownMass: mass.fromTicks(0n),
	knownMass: mass.fromTicks(0n),
	cost: money.fromTicks(0n),
});
const add = (a: RemovedShare, b: RemovedShare): RemovedShare => ({
	totalMass: mass.add(a.totalMass, b.totalMass),
	unknownMass: mass.add(a.unknownMass, b.unknownMass),
	knownMass: mass.add(a.knownMass, b.knownMass),
	cost: money.add(a.cost, b.cost),
});
const split = (
	share: RemovedShare,
	amount: ReturnType<typeof mass.fromTicks>,
) => {
	const physicalUnknown = mass.subtract(share.totalMass, share.knownMass);
	const known = mass.subtract(amount, minimumAmount(amount, physicalUnknown));
	const unknown = minimumAmount(amount, share.unknownMass);
	const cost = share.knownMass
		? transferCost(share.cost, known, share.knownMass).moved
		: money.fromTicks(0n);
	const taken = {
		totalMass: amount,
		knownMass: known,
		unknownMass: unknown,
		cost,
	};
	const left = {
		totalMass: mass.subtract(share.totalMass, amount),
		knownMass: mass.subtract(share.knownMass, known),
		unknownMass: mass.subtract(share.unknownMass, unknown),
		cost: money.subtract(share.cost, cost),
	};
	return { taken, left };
};
export function realYard(location: YardLocation, station: CarrierKey) {
	if (
		!Number.isInteger(location.galaxyIndex) ||
		location.galaxyIndex < 0 ||
		location.galaxyIndex >= GALAXY_COUNT ||
		!isCarrierKey(station)
	)
		return null;
	const index = systemIndexOfKey(station);
	if (index >= SYSTEMS_PER_GALAXY) return null;
	const record = generateGalaxy(location.seed, location.galaxyIndex).systems[
		index
	];
	return (
		generateContents(record).stations.find(
			(s) =>
				s.type === "shipyard" &&
				carrierKey(index, s.localCarrierId) === station,
		) ?? null
	);
}
export const yardProjectAt = (
	commander: Pick<CommanderState, "yardProjects">,
	galaxyIndex: number,
	station: CarrierKey,
) =>
	commander.yardProjects?.find(
		(p) => p.galaxyIndex === galaxyIndex && p.station === station,
	);
const massUnits = (amount: ReturnType<typeof mass.fromTicks>) =>
	// Stryker disable next-line StringLiteral: displayAmount uses the mass scale for every non-money selector; the selector is typed.
	displayAmount(amount, "mass", NATIVE_GRAMS.t);
export const yardUnits = (share?: RemovedShare) =>
	share ? massUnits(share.totalMass) : 0;
function depositLimit(
	commander: CommanderState,
	project: Pick<YardProject, "deposited" | "reclaimable"> | undefined,
	good: YardMaterial,
	tonnes: number,
) {
	const cap = massFromNative(tonnes, nativeGrams(good));
	const used = mass.add(
		project?.deposited[good]?.totalMass ?? mass.fromTicks(0n),
		project?.reclaimable[good]?.totalMass ?? mass.fromTicks(0n),
	);
	return minimumAmount(
		accountOf(commander).basis[good]?.heldMass ?? mass.fromTicks(0n),
		mass.subtract(cap, minimumAmount(cap, used)),
	);
}
export const yardDepositUnits = (
	commander: CommanderState,
	project: Pick<YardProject, "deposited" | "reclaimable"> | undefined,
	good: YardMaterial,
	tonnes: number,
) => Math.min(1, massUnits(depositLimit(commander, project, good, tonnes)));
export const yardProjectText = (p: YardProject): string =>
	`${p.hull.toUpperCase()} · ${p.status === "open" ? "Project" : "Returns"} · ${GOODS.flatMap(
		(g) => [
			...(p.deposited[g]
				? [`${g}: ${yardUnits(p.deposited[g])} t deposited`]
				: []),
			...(p.reclaimable[g]
				? [`${g}: ${yardUnits(p.reclaimable[g])} t reclaimable`]
				: []),
		],
	).join(" · ")}`;
function keepsProject(p: YardProject) {
	return Boolean(
		(p.wholeTonnes && p.status === "open") ||
			Object.keys(p.deposited).length ||
			Object.keys(p.reclaimable).length,
	);
}
function replace(commander: CommanderState, p: YardProject): CommanderState {
	const others = (commander.yardProjects ?? []).filter(
		(r) => r.galaxyIndex !== p.galaxyIndex || r.station !== p.station,
	);
	if (keepsProject(p)) others.push(p);
	const { yardProjects: _, ...rest } = commander;
	return others.length
		? {
				...rest,
				yardProjects: others.sort(
					(a, b) =>
						a.galaxyIndex - b.galaxyIndex || a.station.localeCompare(b.station),
				),
			}
		: rest;
}
export function startYard(
	commander: CommanderState,
	galaxyIndex: number,
	station: CarrierKey,
	hull: HullId,
) {
	return replace(commander, {
		galaxyIndex,
		station,
		hull,
		status: "open",
		wholeTonnes: true,
		deposited: {},
		reclaimable: {},
	});
}
export const yardAddress = (galaxyIndex: number, station: CarrierKey) =>
	`${galaxyIndex}/${station}`;
export function depositTicket(p: YardProject, good: YardMaterial) {
	return [
		yardAddress(p.galaxyIndex, p.station),
		p.hull,
		good,
		yardUnits(p.deposited[good]),
	].join("/");
}
function setShare(
	shares: YardProject["deposited"],
	good: YardMaterial,
	share: RemovedShare,
) {
	const next = { ...shares };
	if (share.totalMass) next[good] = share;
	else delete next[good];
	return next;
}
export const awaitingCollection = (project: YardProject) =>
	Object.keys(project.reclaimable).length > 0;
export function yardDecision(p: YardProject, decision: string) {
	return [
		yardAddress(p.galaxyIndex, p.station),
		p.hull,
		decision,
		...GOODS.flatMap((g) => [
			p.deposited[g]?.totalMass,
			p.reclaimable[g]?.totalMass,
		]),
	].join("/");
}

export function planYardChange(p: YardProject, hull: HullId, space: number) {
	let deposited = p.deposited;
	let reclaimable = p.reclaimable;
	let room = massFromNative(space, NATIVE_GRAMS.t);
	let immediately: YardProject["deposited"] = {};
	const rows: {
		good: YardMaterial;
		keep: number;
		now: number;
		waiting: number;
	}[] = [];
	for (const { good, tonnes } of yardBill({ hull })!) {
		const share = deposited[good];
		if (!share) continue;
		const { taken, left } = split(
			share,
			minimumAmount(share.totalMass, massFromNative(tonnes, nativeGrams(good))),
		);
		deposited = setShare(deposited, good, taken);
		const now = minimumAmount(left.totalMass, room);
		const { taken: aboard, left: waiting } = split(left, now);
		immediately = setShare(immediately, good, aboard);
		reclaimable = setShare(reclaimable, good, waiting);
		room = mass.subtract(room, now);
		rows.push({
			good,
			keep: yardUnits(taken),
			now: massUnits(now),
			waiting: yardUnits(waiting),
		});
	}
	return { deposited, reclaimable, immediately, rows };
}
export function switchYard(
	commander: CommanderState,
	p: YardProject,
	hull: HullId,
	space: number,
) {
	const plan = planYardChange(p, hull, space);
	const { reclaimable } = plan;
	let account = accountOf(commander);
	for (const [good, share] of Object.entries(plan.immediately))
		account = returnShare(account, good as YardMaterial, share);
	return replace(withAccount(commander, account), {
		...p,
		hull,
		deposited: plan.deposited,
		reclaimable,
		...(Object.keys(reclaimable).length ? { returnFrom: p.hull } : {}),
	});
}
export function depositYard(
	commander: CommanderState,
	target: {
		galaxyIndex: number;
		station: CarrierKey;
		hull: HullId;
		ticket?: string;
		good: string;
		quantity: number;
	},
): CommanderState | null {
	const { galaxyIndex, station, hull, quantity } = target;
	if (
		!GOODS.includes(target.good as YardMaterial) ||
		!Number.isFinite(quantity) ||
		quantity <= 0
	)
		return null;
	const good = target.good as YardMaterial;
	const bill = yardBill({ hull });
	if (!bill) return null;
	const existing = yardProjectAt(commander, galaxyIndex, station);
	if (existing && (existing.hull !== hull || awaitingCollection(existing)))
		return null;
	if (existing?.wholeTonnes) {
		if (
			!Number.isSafeInteger(quantity) ||
			target.ticket !== depositTicket(existing, good)
		)
			return null;
	} else if (target.ticket !== undefined) return null;
	const project: YardProject = existing ?? {
		galaxyIndex,
		station,
		hull,
		status: "open",
		deposited: {},
		reclaimable: {},
	};
	const share = project.deposited[good] ?? empty();
	const limit = depositLimit(
		commander,
		project,
		good,
		bill.find((r) => r.good === good)!.tonnes,
	);
	const amount =
		!project.wholeTonnes && quantity === massUnits(limit)
			? limit
			: massFromNative(quantity, nativeGrams(good));
	if (amount > limit) return null;
	const sent = sendToCustody(accountOf(commander), good, amount);
	return replace(withAccount(commander, sent.account), {
		...project,
		deposited: setShare(project.deposited, good, add(share, sent.share)),
	});
}
export function cancelYard(
	commander: CommanderState,
	p: YardProject,
): CommanderState {
	const reclaimable = { ...p.reclaimable };
	for (const g of GOODS)
		if (p.deposited[g])
			reclaimable[g] = add(reclaimable[g] ?? empty(), p.deposited[g]);
	return replace(commander, {
		...p,
		status: "returns",
		deposited: {},
		reclaimable,
	});
}
function returnShare(
	account: ReturnType<typeof accountOf>,
	good: YardMaterial,
	taken: RemovedShare,
) {
	return receiveCustody(
		account,
		good,
		taken.totalMass,
		mass.subtract(taken.totalMass, taken.knownMass),
		taken.cost,
	);
}
function releaseShare(
	account: ReturnType<typeof accountOf>,
	shares: YardProject["deposited"],
	good: YardMaterial,
	amount: ReturnType<typeof mass.fromTicks>,
) {
	const { taken, left } = split(shares[good]!, amount);
	return {
		account: returnShare(account, good, taken),
		shares: setShare(shares, good, left),
	};
}
export function reclaimYard(
	commander: CommanderState,
	p: YardProject,
	goodName: string,
	quantity: number,
): CommanderState | null {
	if (
		!GOODS.includes(goodName as YardMaterial) ||
		!Number.isFinite(quantity) ||
		quantity <= 0
	)
		return null;
	const good = goodName as YardMaterial;
	const share = p.reclaimable[good];
	if (p.wholeTonnes && quantity !== Math.min(1, yardUnits(share))) return null;
	if (!share) return null;
	const amount =
		quantity === yardUnits(share)
			? share.totalMass
			: massFromNative(quantity, nativeGrams(good));
	if (amount > share.totalMass) return null;
	const released = releaseShare(
		accountOf(commander),
		p.reclaimable,
		good,
		amount,
	);
	const { returnFrom, ...rest } = p;
	return replace(withAccount(commander, released.account), {
		...(Object.keys(released.shares).length ? p : rest),
		reclaimable: released.shares,
	});
}
export function supplyYard(
	commander: CommanderState,
	p: YardProject,
	terms: YardQuote,
): CommanderState {
	let account = accountOf(commander);
	let deposited = { ...p.deposited };
	for (const c of terms.components) {
		const share = deposited[c.good];
		let asked = massFromNative(c.suppliedT, nativeGrams(c.good));
		if (share) {
			const { taken, left } = split(
				share,
				minimumAmount(share.totalMass, asked),
			);
			account = consumeCustody(account, c.good, taken.totalMass);
			deposited = setShare(deposited, c.good, left);
			asked = mass.subtract(asked, taken.totalMass);
		}
		if (asked) account = removeMass(account, c.good, asked).account;
	}
	return cancelYard(withAccount(commander, account), { ...p, deposited });
}
export const encodeYardProjects = (projects: readonly YardProject[]) =>
	projects.map((p) => ({
		...p,
		deposited: Object.fromEntries(
			GOODS.filter((g) => p.deposited[g]).map((g) => [
				g,
				encodeShare(p.deposited[g]!),
			]),
		),
		reclaimable: Object.fromEntries(
			GOODS.filter((g) => p.reclaimable[g]).map((g) => [
				g,
				encodeShare(p.reclaimable[g]!),
			]),
		),
	}));
const object = (v: unknown): Record<string, unknown> =>
	v && typeof v === "object" && !Array.isArray(v)
		? (v as Record<string, unknown>)
		: fail();
function parseShares(rawShares: unknown): YardProject["deposited"] {
	return Object.fromEntries(
		Object.entries(object(rawShares)).map(([g, value]) => {
			if (!GOODS.includes(g as YardMaterial)) fail();
			const share = parseShare(value, g);
			if (!share.totalMass || (!share.knownMass && share.cost)) fail();
			return [g, share];
		}),
	);
}
function parseYardProject(value: unknown, seed: number): YardProject {
	const p = object(value);
	if (
		Object.keys(p).some(
			(k) =>
				![
					"galaxyIndex",
					"station",
					"hull",
					"status",
					"deposited",
					"reclaimable",
					"wholeTonnes",
					"returnFrom",
				].includes(k),
		)
	)
		fail();
	const galaxyIndex = p.galaxyIndex as number,
		station = p.station as CarrierKey,
		hull = p.hull as HullId;
	if (
		typeof station !== "string" ||
		!realYard({ seed, galaxyIndex }, station) ||
		!yardBill({ hull }) ||
		!["open", "returns"].includes(p.status as string)
	)
		fail();
	const deposited = parseShares(p.deposited),
		reclaimable = parseShares(p.reclaimable);
	if (p.wholeTonnes !== undefined && p.wholeTonnes !== true) fail();
	if (p.status === "returns" && Object.keys(deposited).length) fail();
	const returnFrom = p.returnFrom as HullId | undefined;
	const original =
		yardBill({ hull: returnFrom === undefined ? hull : returnFrom }) ?? fail();
	if (returnFrom !== undefined && !Object.keys(reclaimable).length) fail();
	for (const row of yardBill({ hull })!) {
		const good = row.good;
		const held = deposited[good]?.totalMass ?? 0n;
		const owed = reclaimable[good]?.totalMass ?? 0n;
		const unit = massFromNative(1, nativeGrams(good));
		if (p.wholeTonnes && (held % unit || (returnFrom && owed % unit))) fail();
		const cap = massFromNative(row.tonnes, nativeGrams(good));
		const max = original.find((r) => r.good === good)!.tonnes;
		if (held + owed > massFromNative(max, nativeGrams(good))) fail();
		if (held > cap) fail();
		if (returnFrom && owed && held !== cap) fail();
	}
	const project: YardProject = {
		galaxyIndex,
		station,
		hull,
		status: p.status as YardProject["status"],
		...(p.wholeTonnes ? { wholeTonnes: true as const } : {}),
		...(returnFrom ? { returnFrom } : {}),
		deposited,
		reclaimable,
	};
	if (!keepsProject(project)) fail();
	return project;
}
function assertCustodySums(
	projects: readonly YardProject[],
	account: ReturnType<typeof accountOf>,
	otherCustody: Readonly<Record<string, bigint>>,
) {
	const totals: Record<string, bigint> = {};
	for (const p of projects)
		for (const shares of [p.deposited, p.reclaimable])
			for (const [g, share] of Object.entries(shares))
				totals[g] = (totals[g] ?? 0n) + share.totalMass;
	for (const [g, total] of Object.entries(totals)) {
		let held: bigint = account.basis[g]?.heldMass ?? 0n;
		for (const [name, b] of Object.entries(account.basis)) {
			const ore = oreGood(name);
			if (ore?.product === g)
				held +=
					(b.heldMass / massFromNative(1, 1000000)) *
					massFromNative(ore.yieldGPerT, 1);
		}
		if (held + total + (otherCustody[g] ?? 0n) > account.pools[g].totalMass)
			fail();
	}
}
export function parseYardProjects(
	raw: unknown,
	seed: number,
	account: ReturnType<typeof accountOf>,
	otherCustody: Readonly<Record<string, bigint>> = {},
): readonly YardProject[] | undefined {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw) || raw.length === 0) fail();
	const seen = new Set<string>();
	const projects = (raw as unknown[]).map((value) => {
		const project = parseYardProject(value, seed);
		const key = `${project.galaxyIndex}/${project.station}`;
		if (seen.has(key)) fail();
		seen.add(key);
		return project;
	});
	assertCustodySums(projects, account, otherCustody);
	return projects;
}
