import { REMARKS_KEPT } from "./conversation";
import { COMMODITIES } from "./market";

/** What a remark can be about, and what kind of remark it is. */
export const REMARK_KINDS = {
	"cargo-returned": "kindness",
	"report-carried": "kindness",
	"tip-declined": "refusal",
} as const;
export type RemarkTopic = keyof typeof REMARK_KINDS;

/** One thing a person remembers. It names its topic and never holds a line. */
export interface Remark {
	topic: RemarkTopic;
	kind: "kindness" | "refusal" | "told";
	atS: number;
	good?: string;
}

/** What is kept of the conversations with one person. */
export interface Meeting {
	lastAtS: number;
	remarks: Remark[];
}

export const remarkOf = (
	topic: RemarkTopic,
	atS: number,
	good?: string,
): Remark => ({
	topic,
	kind: REMARK_KINDS[topic],
	atS,
	...(good === undefined ? {} : { good }),
});

const FORGOTTEN_FIRST = ["told", "refusal", "kindness"] as const;

/** `remarks` with `added`. At the limit it replaces the oldest thing told, then
 *  the oldest refusal, then the oldest kindness. */
export function withRemark(
	remarks: readonly Remark[],
	added: Remark,
): Remark[] {
	if (remarks.length < REMARKS_KEPT) return [...remarks, added];
	const [oldest] = FORGOTTEN_FIRST.flatMap((kind) =>
		remarks
			.filter((remark) => remark.kind === kind)
			.sort((a, b) => a.atS - b.atS),
	);
	return [...remarks.filter((remark) => remark !== oldest), added];
}

/** Whether something happened that the two have not spoken about since. */
export const unspoken = (atS: number, lastAtS: number | undefined): boolean =>
	lastAtS === undefined || atS >= lastAtS;

const FIELDS = ["topic", "kind", "atS", "good"];

/** Saved remarks, checked. `fail` names the record they belong to. */
export function parseRemarks(
	raw: unknown,
	[from, to]: readonly [number, number],
	fail: (fault: string) => never,
): Remark[] {
	if (!Array.isArray(raw)) return fail("the remarks are not a list");
	if (raw.length > REMARKS_KEPT)
		return fail(`more than ${REMARKS_KEPT} remarks`);
	return raw.map((each) => {
		if (!each || typeof each !== "object" || Array.isArray(each))
			return fail("a remark is not a record");
		const extra = Object.keys(each).find((key) => !FIELDS.includes(key));
		if (extra !== undefined) return fail(`a remark has an unknown ${extra}`);
		const { topic, kind, atS, good } = each as Record<string, unknown>;
		if (typeof topic !== "string" || !Object.hasOwn(REMARK_KINDS, topic))
			return fail(`unknown remark ${String(topic)}`);
		const known = topic as RemarkTopic;
		if (kind !== REMARK_KINDS[known])
			return fail(`${known} is not a ${String(kind)}`);
		if (typeof atS !== "number" || !(atS >= from && atS <= to))
			return fail(`${known} is out of its time`);
		const named = COMMODITIES.some(({ name }) => name === good);
		if (known === "cargo-returned" ? !named : good !== undefined)
			return fail(`${known} names a wrong good`);
		return remarkOf(known, atS, good as string | undefined);
	});
}
