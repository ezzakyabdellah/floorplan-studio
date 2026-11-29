/** Id generation is injected so domain code stays deterministic. */
export type IdGenerator = () => string;

export const createId: IdGenerator = () => crypto.randomUUID();
