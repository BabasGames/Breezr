/**
 * Answers for the next track, fetched before it starts so that nothing is waited for at the change. `load` answers
 * null on a failure: the question is then asked again when the track really starts.
 */
export function createAhead<V>(load: (trackId: string) => Promise<V | null>) {
  let held: { id: string; answer: Promise<V | null> } | null = null;
  return {
    prepare(id: string) {
      if (held?.id !== id) held = { id, answer: load(id) };
    },
    async take(id: string): Promise<V | null> {
      return (held?.id === id ? await held.answer : null) ?? load(id);
    },
  };
}
