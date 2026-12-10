// Pure: several accounts share one phone, but only the active one owns the plain keys ("meds", "log", …).

/** Parks the active account's data under its id, then brings back the data of the account being opened. */
export function park(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, keys: string[], from: string | null, to: string) {
  if (from === to) return;
  const move = (a: string, b: string) => {
    const v = storage.getItem(a);
    if (v === null) storage.removeItem(b);
    else storage.setItem(b, v);
    storage.removeItem(a);
  };
  for (const k of keys) {
    if (from) move(k, `${from}:${k}`);
    move(`${to}:${k}`, k);
  }
}
