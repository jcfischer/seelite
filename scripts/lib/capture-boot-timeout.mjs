export function parseBootTimeout(raw) {
	if (raw === undefined) return undefined;
	const timeout = Number(raw);
	if (!Number.isSafeInteger(timeout) || timeout <= 0)
		throw new Error("--boot-timeout-ms must be a positive integer");
	return timeout;
}
