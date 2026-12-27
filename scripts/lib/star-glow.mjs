export const STAR_GLOW = Object.freeze({
	x: 557,
	y: 170,
	halfWidth: 30,
	searchRadius: 12,
	innerRadius: 6,
	outerRadius: 12,
	maxOuterSpread: 6,
	minInnerMean: 8,
	minFalloff: 8,
	minCoreBlue: 200,
});

/** Blue light added by the star at equal distances from its core. */
export function measureStarGlow(star, background) {
	if (
		star.width !== background.width ||
		star.height !== background.height ||
		star.data.length !== star.width * star.height * 4 ||
		background.data.length !== star.data.length
	)
		throw new Error("star glow needs matching RGBA frames");
	const x = (star.width - 1) / 2;
	const y = (star.height - 1) / 2;
	const sample = (dx, dy) => {
		const i = ((y + dy) * star.width + x + dx) * 4 + 2;
		return star.data[i] - background.data[i];
	};
	const ring = (radius) =>
		Array.from({ length: 32 }, (_, i) => {
			const angle = (i * Math.PI) / 16;
			return sample(
				Math.round(radius * Math.cos(angle)),
				Math.round(radius * Math.sin(angle)),
			);
		});
	const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
	const inner = ring(STAR_GLOW.innerRadius);
	const outer = ring(STAR_GLOW.outerRadius);
	return {
		coreBlue: star.data[(y * star.width + x) * 4 + 2],
		innerMean: mean(inner),
		outerMean: mean(outer),
		outerSpread: Math.max(...outer) - Math.min(...outer),
	};
}

/** A missing halo cannot pass the roundness check by being uniformly dark. */
export function hasRoundStarGlow(reading) {
	return (
		reading.coreBlue >= STAR_GLOW.minCoreBlue &&
		reading.innerMean >= STAR_GLOW.minInnerMean &&
		reading.innerMean - reading.outerMean >= STAR_GLOW.minFalloff &&
		reading.outerSpread <= STAR_GLOW.maxOuterSpread
	);
}
