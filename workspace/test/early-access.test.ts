import assert from "node:assert/strict";
import test from "node:test";
import { earlyAccess } from "../src/index";

test("while the site is coming soon, only the Home accounts named in EARLY_ACCESS come in", () => {
  const env = { EARLY_ACCESS: " Ann-Lee.me , bo.me" };
  assert.deepEqual([earlyAccess(env, ["ann-lee.me"]), earlyAccess(env, ["x.me", "bo.me"]), earlyAccess(env, ["someone.me"]), earlyAccess(env, []), earlyAccess({}, ["ann-lee.me"])], [true, true, false, false, false]);
});
