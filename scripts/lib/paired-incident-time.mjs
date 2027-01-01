export const pairedIncidentTime = (now, periodS) =>
	(Math.ceil(now / periodS) + 1) * periodS;
