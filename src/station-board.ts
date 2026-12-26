import {
	type ArcPlay,
	type ArcStepOffer,
	arcsOnDock,
	leadsAt,
} from "./arc-play";
import { type CarrierKey, carrierKey } from "./carrier-key";
import type { SystemRecord } from "./galaxy";
import {
	bindJobs,
	deliveryCandidates,
	type JobDestination,
	type JobOffer,
	NO_EXCLUDED_STATION,
} from "./jobs";
import { bountyTargetOf } from "./pirate-relay";
import { type RequestsState, settledAt } from "./requests";
import { salvageBoardKey, salvageTargetsOf } from "./salvage-jobs";
import type { System } from "./sim";
import { generateContents, type Station, type SystemContents } from "./system";
import type { GalaxyEnvelope, WorldState } from "./world-state";

/** What the Board's offers depend on at a dock, read fresh on every call. */
export interface BoardFacts {
	systems: readonly SystemRecord[];
	system: System;
	station: Station;
	commerceWorld: WorldState;
	requests: RequestsState;
	gameTimeS: number;
	jumpRangeLy: number;
	holdT: number;
	relayLive: boolean;
	consoleRevision: number;
}

export interface BoardOffers {
	offers: JobOffer[];
	questionByOfferId: Record<string, string>;
	steps: readonly ArcStepOffer[];
}

/** The offer a press acts on, and the pursuit it is a step of. */
export interface PressedOffer {
	offer: JobOffer | null;
	arcId: string | undefined;
}

const stationKeyOf = ({ system, station }: BoardFacts): CarrierKey =>
	carrierKey(system.record.index, station.localCarrierId);

const envelopeOf = ({ commerceWorld, system }: BoardFacts): GalaxyEnvelope =>
	commerceWorld.galaxies[system.record.galaxy];

const settledHere = (facts: BoardFacts) =>
	settledAt(facts.requests, {
		galaxyIndex: facts.system.record.galaxy,
		carrierKey: stationKeyOf(facts),
	});

const jobsKey = (facts: BoardFacts): string =>
	JSON.stringify([
		facts.system.record.galaxy,
		stationKeyOf(facts),
		settledHere(facts),
		facts.relayLive,
		facts.consoleRevision,
		envelopeOf(facts).deficits[stationKeyOf(facts)],
		salvageBoardKey(facts.commerceWorld, facts.system, facts.gameTimeS),
	]);

const neighbourhoodKey = ({ system, jumpRangeLy }: BoardFacts): string =>
	`${system.record.galaxy}:${system.record.index}:${jumpRangeLy}`;

const pursuitLeads = (facts: BoardFacts) =>
	leadsAt(facts.requests, facts.system.record.galaxy, stationKeyOf(facts));

const settledAnywhere = ({ requests }: BoardFacts): number =>
	Object.values(requests.byId).filter((r) => r.status === "completed").length;

const pursuitInputs = (
	facts: BoardFacts,
	leads: ReturnType<typeof leadsAt>,
): readonly unknown[] => [
	stationKeyOf(facts),
	envelopeOf(facts).deficits,
	facts.holdT,
	facts.jumpRangeLy,
	facts.relayLive,
	settledAnywhere(facts),
	...leads.flatMap(([id, arc]) => [id, arc.current.observedAt]),
];

const sameInputs = (a: readonly unknown[], b: readonly unknown[]): boolean =>
	a.length === b.length && a.every((value, i) => value === b[i]);

const NO_STEPS: ArcStepOffer[] = [];

/** What the docked station's Board offers, bound once and kept until it moves. */
export class StationBoard {
	private jobs: { key: string; offers: JobOffer[] } | null = null;
	private neighbourhood: { key: string; found: JobDestination[] } | null = null;
	private steps: {
		inputs: readonly unknown[];
		offers: ArcStepOffer[];
	} | null = null;
	private merged: {
		jobs: JobOffer[];
		steps: ArcStepOffer[];
		offers: JobOffer[];
	} | null = null;
	private readonly contents = new Map<number, SystemContents>();

	read(facts: BoardFacts): BoardOffers {
		const steps = this.stepsAt(facts);
		const questionByOfferId: Record<string, string> = {};
		for (const { arcId, offer } of steps)
			questionByOfferId[offer.id] = facts.requests.arcsById[arcId].question;
		return {
			offers: this.merge(this.jobsAt(facts), steps),
			questionByOfferId,
			steps,
		};
	}

	docked(): void {
		this.steps = null;
	}

	pressed(facts: BoardFacts, id: string): PressedOffer {
		return {
			offer: this.read(facts).offers.find((o) => o.id === id) ?? null,
			arcId: this.stepsAt(facts).find((s) => s.offer.id === id)?.arcId,
		};
	}

	play(facts: BoardFacts): ArcPlay {
		const { system, station, requests, gameTimeS } = facts;
		const { record } = system;
		const envelope = envelopeOf(facts);
		const contentsOf = (r: SystemRecord) => this.contentsOf(r);
		return {
			world: {
				galaxyIndex: record.galaxy,
				systems: facts.systems,
				contentsOf,
				deficits: envelope.deficits,
				gameTimeMin: gameTimeS / 60,
				maxJump: facts.jumpRangeLy,
				holdT: facts.holdT,
				bountyTargetOf: (r) =>
					bountyTargetOf(r, contentsOf(r), envelope, gameTimeS),
				settledAt: (key) =>
					settledAt(requests, { galaxyIndex: record.galaxy, carrierKey: key }),
			},
			site: { record, station },
		};
	}

	private contentsOf(record: SystemRecord): SystemContents {
		const known = this.contents.get(record.seed);
		if (known) return known;
		const contents = generateContents(record);
		this.contents.set(record.seed, contents);
		return contents;
	}

	private jobsAt(facts: BoardFacts): JobOffer[] {
		const key = jobsKey(facts);
		if (this.jobs?.key !== key) this.jobs = { key, offers: this.bind(facts) };
		return this.jobs.offers;
	}

	private bind(facts: BoardFacts): JobOffer[] {
		const { system, station, commerceWorld, gameTimeS } = facts;
		const { record, contents } = system;
		const here = stationKeyOf(facts);
		const envelope = envelopeOf(facts);
		return bindJobs({
			galaxyIndex: record.galaxy,
			system: record,
			station,
			destinations: this.neighbourhoodOf(facts).filter(
				(d) => carrierKey(d.system.index, d.station.localCarrierId) !== here,
			),
			deficits: envelope.deficits,
			gameTimeMin: gameTimeS / 60,
			settled: settledHere(facts),
			bountyTarget: bountyTargetOf(record, contents, envelope, gameTimeS),
			salvageTargets: salvageTargetsOf(commerceWorld, system, gameTimeS),
			holdT: facts.holdT,
		});
	}

	private neighbourhoodOf(facts: BoardFacts): JobDestination[] {
		const key = neighbourhoodKey(facts);
		if (this.neighbourhood?.key !== key)
			this.neighbourhood = {
				key,
				found: deliveryCandidates(
					facts.systems,
					facts.system.record,
					generateContents,
					NO_EXCLUDED_STATION,
					facts.jumpRangeLy,
				),
			};
		return this.neighbourhood.found;
	}

	private stepsAt(facts: BoardFacts): ArcStepOffer[] {
		const leads = pursuitLeads(facts);
		if (leads.length === 0) return NO_STEPS;
		const inputs = pursuitInputs(facts, leads);
		if (!this.steps || !sameInputs(this.steps.inputs, inputs)) {
			const { world, site } = this.play(facts);
			const { offers } = arcsOnDock(
				facts.requests,
				world,
				site,
				facts.gameTimeS,
			);
			this.steps = { inputs, offers };
		}
		return this.steps.offers;
	}

	private merge(jobs: JobOffer[], steps: ArcStepOffer[]): JobOffer[] {
		if (steps.length === 0) return jobs;
		if (this.merged?.jobs !== jobs || this.merged.steps !== steps) {
			const stepIds = new Set(steps.map(({ offer }) => offer.id));
			this.merged = {
				jobs,
				steps,
				offers: [
					...jobs.filter(({ id }) => !stepIds.has(id)),
					...steps.map(({ offer }) => offer),
				],
			};
		}
		return this.merged.offers;
	}
}
