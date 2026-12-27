/** Find the planet's first supported visible pixel in a background-subtracted row.
 * @param {readonly number[]} contrast
 */
export function planetLimbEdge(contrast) {
	for (let x = contrast.length - 1; x >= 3; x--) {
		if (contrast[x] < 10 && contrast[x - 1] < 10 && contrast[x - 2] < 10)
			return x + 1;
	}
	return -1;
}
