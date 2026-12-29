import {
	carrierKey,
	type CarrierKey,
	isCarrierKey,
	systemIndexOfKey,
} from "./carrier-key";
import {
	accountOf,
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
	if (amount > share.totalMass) fail();
	const physicalUnknown = mass.subtract(share.totalMass, share.knownMass);
	const known = mass.subtract(
		amount,
		amount < physicalUnknown ? amount : physicalUnknown,
	);
	const unknown = amount < share.unknownMass ? amount : share.unknownMass;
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
	if (!Number.isInteger(index) || index < 0 || index >= SYSTEMS_PER_GALAXY)
		return null;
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
export const yardUnits = (share?: RemovedShare) =>
	share ? displayAmount(share.totalMass, "mass", nativeGrams("Alloys")) : 0;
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
function replace(commander: CommanderState, p: YardProject): CommanderState {
	const others = (commander.yardProjects ?? []).filter(
		(r) => r.galaxyIndex !== p.galaxyIndex || r.station !== p.station,
	);
	if (Object.keys(p.deposited).length || Object.keys(p.reclaimable).length)
		others.push(p);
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
export function depositYard(
	commander: CommanderState,
	target: {
		galaxyIndex: number;
		station: CarrierKey;
		hull: HullId;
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
	if (existing && (existing.hull !== hull || existing.status !== "open"))
		return null;
	const project: YardProject = existing ?? {
		galaxyIndex,
		station,
		hull,
		status: "open",
		deposited: {},
		reclaimable: {},
	};
	const amount = massFromNative(quantity, nativeGrams(good));
	const share = project.deposited[good] ?? empty();
	const cap = massFromNative(
		bill.find((r) => r.good === good)!.tonnes,
		nativeGrams(good),
	);
	const account = accountOf(commander);
	if (
		amount > (account.basis[good]?.heldMass ?? 0n) ||
		share.totalMass + amount > cap
	)
		return null;
	const sent = sendToCustody(account, good, amount);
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
	if (!share) return null;
	const amount =
		quantity === yardUnits(share)
			? share.totalMass
			: massFromNative(quantity, nativeGrams(good));
	if (amount > share.totalMass) return null;
	const { taken, left } = split(share, amount);
	const account = receiveCustody(
		accountOf(commander),
		good,
		taken.totalMass,
		mass.subtract(taken.totalMass, taken.knownMass),
		taken.cost,
	);
	return replace(withAccount(commander, account), {
		...p,
		reclaimable: setShare(p.reclaimable, good, left),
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
		if (!share) continue;
		const asked = massFromNative(c.suppliedT, nativeGrams(c.good));
		const amount = share.totalMass < asked ? share.totalMass : asked;
		const { taken, left } = split(share, amount);
		account = receiveCustody(
			account,
			c.good,
			taken.totalMass,
			mass.subtract(taken.totalMass, taken.knownMass),
			taken.cost,
		);
		deposited = setShare(deposited, c.good, left);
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
export function parseYardProjects(
	raw: unknown,
	seed: number,
	account: ReturnType<typeof accountOf>,
	otherCustody: Readonly<Record<string, bigint>> = {},
): readonly YardProject[] | undefined {
	if (raw === undefined) return undefined;
	if (
		!Array.isArray(raw) ||
		raw.length === 0 ||
		raw.length > GALAXY_COUNT * SYSTEMS_PER_GALAXY
	)
		fail();
	const seen = new Set<string>();
	const totals: Record<string, bigint> = {};
	const projects = (raw as unknown[]).map((value): YardProject => {
		const p = object(value);
		if (
			Object.keys(p).length !== 6 ||
			Object.keys(p).some(
				(k) =>
					![
						"galaxyIndex",
						"station",
						"hull",
						"status",
						"deposited",
						"reclaimable",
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
		const key = `${galaxyIndex}/${station}`;
		if (seen.has(key)) fail();
		seen.add(key);
		const read = (rawShares: unknown): YardProject["deposited"] =>
			Object.fromEntries(
				Object.entries(object(rawShares)).map(([g, value]) => {
					if (!GOODS.includes(g as YardMaterial)) fail();
					const share = parseShare(value, g);
					if (!share.totalMass || (!share.knownMass && share.cost)) fail();
					totals[g] = (totals[g] ?? 0n) + share.totalMass;
					return [g, share];
				}),
			);
		const deposited = read(p.deposited),
			reclaimable = read(p.reclaimable);
		if (!Object.keys(deposited).length && !Object.keys(reclaimable).length)
			fail();
		if (p.status === "returns" && Object.keys(deposited).length) fail();
		for (const row of yardBill({ hull })!) {
			const total =
				(deposited[row.good]?.totalMass ?? 0n) +
				(reclaimable[row.good]?.totalMass ?? 0n);
			if (total > massFromNative(row.tonnes, nativeGrams(row.good))) fail();
		}
		return {
			galaxyIndex,
			station,
			hull,
			status: p.status as YardProject["status"],
			deposited,
			reclaimable,
		};
	});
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
	return projects;
}
