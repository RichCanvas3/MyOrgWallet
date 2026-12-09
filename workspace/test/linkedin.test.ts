import assert from "node:assert/strict";
import test from "node:test";
import {
  CompactSign,
  generateKeyPair,
  createLocalJWKSet,
  exportJWK,
} from "jose";
import { canonicalize } from "@agenticprimitives/privacy-credentials";
import { keccak256, toBytes } from "viem";
import { verifySocialAccount } from "../src/linkedin";

test("LinkedIn Social Account issuance requires Home evidence for the exact subject and draft", async () => {
  const key = await generateKeyPair("ES256");
  const keys = createLocalJWKSet({
    keys: [
      { ...(await exportJWK(key.publicKey)), kid: "test-home", alg: "ES256" },
    ],
  });
  const holder = "0x" + "1".repeat(40);
  const draft = {
    type: "SocialAccountCredential",
    statement: "I connected my LinkedIn member account.",
    validFrom: new Date().toISOString(),
    claims: {
      platform: "LinkedIn",
      providerSubject: "pairwise-subject",
      accountName: "A Member",
      requestId: crypto.randomUUID(),
      verificationMethod: "OpenIDConnect",
      connectedBy: holder,
    },
  };
  async function evidence(typ: string, subject = holder) {
    const digest = keccak256(toBytes(canonicalize({
      audience: "myorgwallet-app.workspace", holder: subject, draft,
    })));
    const homeProof = await new CompactSign(toBytes(digest))
      .setProtectedHeader({ kid: "test-home", alg: "ES256", typ })
      .sign(key.privateKey);
    return { ...draft, claims: { ...draft.claims, homeProof } };
  }
  const verified = await evidence("linkedin-account+jws");
  await verifySocialAccount(holder, verified, keys);
  for (const changed of [
    draft,
    {
      ...verified,
      claims: { ...verified.claims, providerSubject: "someone-else" },
    },
    await evidence("JWT"),
    { ...verified, validFrom: new Date(0).toISOString() },
  ])
    await assert.rejects(verifySocialAccount(holder, changed, keys));
  await assert.rejects(
    verifySocialAccount("0x" + "2".repeat(40), verified, keys)
  );
  const org = "0x" + "2".repeat(40);
  const stewardEvidence = await evidence("linkedin-account+jws", org);
  await assert.rejects(verifySocialAccount(org, stewardEvidence, keys));
  await verifySocialAccount(
    holder,
    { ...draft, claims: { platform: "Other" } },
    keys
  );
});

async function homeKey() {
  const key = await generateKeyPair("ES256");
  const keys = createLocalJWKSet({
    keys: [
      { ...(await exportJWK(key.publicKey)), kid: "test-home", alg: "ES256" },
    ],
  });
  return { key, keys };
}
async function signed(
  key: CryptoKey,
  draft: { type: string; statement: string; validFrom: string; claims: Record<string, string> },
  typ: string,
  holder: string
) {
  const digest = keccak256(toBytes(canonicalize({
    audience: "myorgwallet-app.workspace", holder, draft,
  })));
  const homeProof = await new CompactSign(toBytes(digest))
    .setProtectedHeader({ kid: "test-home", alg: "ES256", typ })
    .sign(key);
  return { ...draft, claims: { ...draft.claims, homeProof } };
}

test("Google Social Account issuance requires Google evidence from Home", async () => {
  const { key, keys } = await homeKey();
  const holder = "0x" + "1".repeat(40);
  const draft = {
    type: "SocialAccountCredential",
    statement: "I connected my Google account.",
    validFrom: new Date().toISOString(),
    claims: {
      platform: "Google",
      providerSubject: "google-subject",
      requestId: "badge-" + crypto.randomUUID(),
      verificationMethod: "OpenIDConnect",
      connectedBy: holder,
    },
  };
  await verifySocialAccount(holder, await signed(key.privateKey, draft, "google-account+jws", holder), keys);
  // Unsigned, LinkedIn-typed or self-asserted Google claims are refused.
  await assert.rejects(verifySocialAccount(holder, draft, keys));
  await assert.rejects(
    verifySocialAccount(holder, await signed(key.privateKey, draft, "linkedin-account+jws", holder), keys)
  );
  await assert.rejects(
    verifySocialAccount(holder, { ...draft, claims: { platform: "google", accountName: "me" } }, keys)
  );
  // Another platform without verification remains a holder statement.
  await verifySocialAccount(holder, { ...draft, claims: { platform: "Mastodon", accountName: "me" } }, keys);
});

test("verified Email credentials require Home's email evidence; unverified statements stay allowed", async () => {
  const { key, keys } = await homeKey();
  const holder = "0x" + "1".repeat(40);
  const draft = {
    type: "EmailCredential",
    statement: "I verified my email address.",
    validFrom: new Date().toISOString(),
    claims: {
      email: "member@example.test",
      requestId: "badge-" + crypto.randomUUID(),
      verificationMethod: "EmailOneTimeCode",
      connectedBy: holder,
    },
  };
  const verified = await signed(key.privateKey, draft, "email-address+jws", holder);
  await verifySocialAccount(holder, verified, keys);
  for (const changed of [
    draft,
    { ...verified, claims: { ...verified.claims, email: "someone@example.test" } },
    await signed(key.privateKey, draft, "google-account+jws", holder),
    { ...verified, validFrom: new Date(0).toISOString() },
  ])
    await assert.rejects(verifySocialAccount(holder, changed, keys));
  await assert.rejects(verifySocialAccount("0x" + "2".repeat(40), verified, keys));
  await verifySocialAccount(
    holder,
    { ...draft, claims: { email: "member@example.test", purpose: "contact" } },
    keys
  );
});
