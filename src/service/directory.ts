import { callSkill } from "./workspaceAgent";

/** One request to the directory assistant: a page of profiles or people, one profile, or one step of the assistant. Stewards only. */
export async function askDirectory<T>(input: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return (await callSkill<{ answer: T }>("myorgwallet.admin.directory", input, undefined, signal)).answer;
}
