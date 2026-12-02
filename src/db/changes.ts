/** Tiny pub/sub so the sync engine hears about local writes without the data layer depending on it. */
type Listener = () => void;

const listeners = new Set<Listener>();

export function onLocalChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitLocalChange(): void {
  listeners.forEach((listener) => listener());
}
