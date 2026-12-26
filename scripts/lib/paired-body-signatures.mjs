/**
 * Compare two body captures on one grid using shared pixels; report each arm’s excluded fraction.
 * @returns {{ pixels: number, supportLoss: number, patches: (number[] | null)[] }[]}
 */
export function pairedBodySignatures(first, second, grid) {
	const empty = () => ({ pixels: 0, supportLoss: 1, patches: [] });
	if (!first.changed || !second.changed) return [empty(), empty()];
	const x0 = Math.min(first.x0, second.x0);
	const y0 = Math.min(first.y0, second.y0);
	const cw = (Math.max(first.x1, second.x1) - x0 + 1) / grid;
	const ch = (Math.max(first.y1, second.y1) - y0 + 1) / grid;
	const signatures = [empty(), empty()];
	for (let gy = 0; gy < grid; gy++) {
		for (let gx = 0; gx < grid; gx++) {
			const sums = [new Array(3).fill(0), new Array(3).fill(0)];
			let n = 0;
			for (
				let y = Math.floor(y0 + gy * ch);
				y < Math.floor(y0 + (gy + 1) * ch);
				y++
			) {
				for (
					let x = Math.floor(x0 + gx * cw);
					x < Math.floor(x0 + (gx + 1) * cw);
					x++
				) {
					const i = (y * first.W + x) * 4;
					if (!first.moved(i) || !second.moved(i)) continue;
					n++;
					for (let channel = 0; channel < 3; channel++) {
						sums[0][channel] += first.shown[i + channel];
						sums[1][channel] += second.shown[i + channel];
					}
				}
			}
			for (let arm = 0; arm < signatures.length; arm++) {
				signatures[arm].pixels += n;
				signatures[arm].patches.push(
					n < 8 ? null : sums[arm].map((sum) => sum / n),
				);
			}
		}
	}
	for (const [arm, capture] of [first, second].entries()) {
		signatures[arm].supportLoss =
			(capture.changed - signatures[arm].pixels) / capture.changed;
	}
	return signatures;
}
