import type { SaveEnvelope } from "./save-envelope";
import type { SaveCommitOp, SaveCommitOutcome, SaveStore } from "./save-store";

/** Who can hold a station commit open. Each opens one at a time. */
export type StationCommitter = "refinery" | "handover" | "yard";

/** What the station commits ask of the game they save. A commit made `docked` is also the checkpoint a death restores. */
export interface StationCommitHost {
	saveStore(): Pick<SaveStore, "commit" | "commitUnsettled"> | null;
	docked(): boolean;
}

/**
 * One station transaction. `opened` runs once the commit counts as saving and
 * before anything is written; `adopt` runs after `txSeq` has moved to the
 * committed number.
 */
export interface StationCommitOp {
	readonly apply: SaveCommitOp["apply"];
	readonly adopt: (committed: SaveEnvelope) => void;
	readonly opened?: () => void;
}

/**
 * The durable commits made at a station, and the one answer to whether one is
 * still pending. A commit's adoption can replace the commander it was taken
 * from, so nothing docked may change the commander while `pending` is true: a
 * commit is open, or an answered one's write can still land. `run` answers
 * null when this game cannot save.
 * https://github.com/jcfischer/seelite/issues/1597
 */
export class StationCommits {
	txSeq = 0;
	private readonly open = new Set<StationCommitter>();

	constructor(private readonly host: StationCommitHost) {}

	get pending(): boolean {
		return (
			this.open.size > 0 || this.host.saveStore()?.commitUnsettled === true
		);
	}

	isSaving(committer: StationCommitter): boolean {
		return this.open.has(committer);
	}

	run(
		committer: StationCommitter,
		op: StationCommitOp,
	): Promise<SaveCommitOutcome> | null {
		const store = this.host.saveStore();
		return store && this.write(store, committer, op);
	}

	private async write(
		store: Pick<SaveStore, "commit">,
		committer: StationCommitter,
		{ apply, adopt, opened }: StationCommitOp,
	): Promise<SaveCommitOutcome> {
		const txSeq = this.txSeq;
		const checkpoint = this.host.docked();
		this.open.add(committer);
		try {
			opened?.();
			return await store.commit({
				txSeq,
				checkpoint,
				apply,
				adopt: (committed) => {
					this.txSeq = committed.commander.txSeq;
					adopt(committed);
				},
			});
		} finally {
			this.open.delete(committer);
		}
	}
}
