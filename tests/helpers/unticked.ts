/** The markup with each ticking age reduced to the words the pilot reads. */
export const unticked = (html: string): string =>
	html.replace(/<span data-live-request-age="[^"]*">([^<]*)<\/span>/g, "$1");
