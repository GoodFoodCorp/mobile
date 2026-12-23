const store = new Map<string, string>();

const AsyncStorage = {
  async getItem(key: string) {
    return store.has(key) ? (store.get(key) as string) : null;
  },
  async setItem(key: string, value: string) {
    store.set(key, value);
  },
  async removeItem(key: string) {
    store.delete(key);
  },
  async multiGet(keys: string[]) {
    return keys.map((k) => [k, store.has(k) ? (store.get(k) as string) : null]);
  },
  async multiSet(pairs: [string, string][]) {
    for (const [k, v] of pairs) store.set(k, v);
  },
  async multiRemove(keys: string[]) {
    for (const k of keys) store.delete(k);
  },
  async clear() {
    store.clear();
  },
};

export default AsyncStorage;
