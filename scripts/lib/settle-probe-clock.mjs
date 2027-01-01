export function settleProbeClock(game) {
	for (let i = 0; i < 10000; i++)
		if (game.updateTrafficAuthority() !== false && !game.freightPending())
			return;
	throw new Error("probe clock freight did not settle");
}
