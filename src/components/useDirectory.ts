import { useEffect, useState } from "react";
import { askDirectory } from "../service/directory";

/** Reads one page of the directory's profiles or people. The last answer stays up while the next one loads. */
export function useDirectory<T extends Record<string, unknown>>(input: Record<string, unknown>) {
  const key = JSON.stringify(input), [state, setState] = useState<{ key?: string; data?: T; error?: string }>({}), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    askDirectory<T>(JSON.parse(key), stop.signal).then(
      (data) => { if (!stop.signal.aborted) setState({ key, data }); },
      (e) => { if (!stop.signal.aborted) setState((was) => ({ key, data: was.data, error: e instanceof Error ? e.message : "The directory is unavailable." })); });
    return () => stop.abort();
  }, [key, attempt]);
  return { data: state.data, error: state.key === key ? state.error : undefined, loading: state.key !== key, retry: () => { setState((was) => ({ data: was.data })); setAttempt((n) => n + 1); } };
}
