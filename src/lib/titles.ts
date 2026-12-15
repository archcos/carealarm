/** "Juan (Son)": a person's name with what the user calls them, or whichever of the two exists. */
export const called = (name: string | null | undefined, title: string | null | undefined, fallback: string) =>
  name && title ? `${name} (${title})` : title || name || fallback;
