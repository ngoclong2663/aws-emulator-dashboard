import "server-only";

/** The query string as a plain object, ready for a Zod schema. */
export const queryOf = (request: Request) => Object.fromEntries(new URL(request.url).searchParams);

/** For responses that carry secret values: never stored by the browser or a proxy. */
export const NO_STORE = { headers: { "Cache-Control": "no-store" } } as const;
