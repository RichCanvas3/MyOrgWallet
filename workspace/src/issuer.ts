import { createClassifiedHashVerifier } from "@agenticprimitives/chain-state-viem";
import { computeAttestationUid } from "@agenticprimitives/attestations";
import { createAkcsEs256Signer } from "@agenticprimitives/key-custody";
import {
  b64u,
  canonicalize,
  computeFacetHash,
  createIssuerKeyResolver,
  type SignedIssuerKeyFacetV1,
} from "@agenticprimitives/privacy-credentials";
import {
  createPublicClient,
  http,
  isAddress,
  keccak256,
  parseAbi,
  toBytes,
  zeroAddress,
  zeroHash,
  type Hex,
} from "viem";
import { Failure, type Kv } from "./authority";

import { verifySocialAccount } from "./linkedin";
import { validatedType, verifyStateRegistration, verifyValidatedRegistration } from "./registration";
import { verifyDomainRegistration } from "./domain";
import type { Fetcher } from "./sos-lookup";

export const issuer = "0xdb2f1e360f7cd39eaf8031c9f7bd18a517d07fdb";
export const workspaceAgent = "0xe2113f74181583c6bf13379c2dc201ecb9770c84";
export const credentialType = "MyOrgWalletStatement";
export const registry = "0xE135d506b9A9B62e0B5D4F682212c7224aa6566F";
const keyType = keccak256(toBytes("issuer-key-facet")),
  keySchema = keccak256(toBytes("ap.issuer-key-facet.v1"));
const keyRecord = "issuer/facet-v1";
const abi = parseAbi([
  "function isValid(bytes32 uid) view returns(bool)",
  "function getAttestation(bytes32 uid) view returns((bytes32 uid,bytes32 schemaId,bytes32 credentialType,bytes32 credentialHash,bytes32 refUID,bytes32 bilateralConsentRef,bytes32 offchainCredentialStatusList,uint64 epochBucket,uint64 revocationEpochBucket,address subject,address party2,address issuer))",
]);
export interface IssuerEnv {
  GRANTS: Kv;
  CHAIN_RPC_TOKEN: string;
  ISSUER_KEY_ID?: string;
  ISSUER_AKCS_TOKEN?: string;
  /** The organization identity MCP: State registration badges are re-checked against it before signing. */
  SOS_LOOKUP?: Fetcher;
  ISSUANCE: {
    prepare(
      approval: unknown,
      signature: Hex,
      binding: SignedIssuerKeyFacetV1,
    ): Promise<{ input: string; evidenceToken: string; suffix: string }>;
    prepareValidation(
      approval: unknown,
      signature: Hex,
      binding: SignedIssuerKeyFacetV1,
    ): Promise<{ input: string; evidenceToken: string; suffix: string }>;
  };
}
function client(env: IssuerEnv) {
  if (!env.CHAIN_RPC_TOKEN)
    throw new Failure(503, "FaithNet registry access is unavailable.");
  return createPublicClient({
    transport: http("https://rpc.faithnet.io", {
      fetchOptions: {
        headers: { authorization: "Bearer " + env.CHAIN_RPC_TOKEN },
      },
    }),
  });
}
async function signer(env: IssuerEnv) {
  if (!env.ISSUER_KEY_ID || !env.ISSUER_AKCS_TOKEN)
    throw new Failure(
      409,
      "FaithNet has not provisioned the workspace credential-issuing key.",
    );
  return createAkcsEs256Signer(
    {
      baseUrl: "https://akcs-pilot.faithnet.io",
      tenantId: "faithnet",
      tokenProvider: async () => env.ISSUER_AKCS_TOKEN!,
      acceptedProtectionLevels: ["CVM_WRAPPED", "CVM_DERIVED"],
    },
    { keyId: env.ISSUER_KEY_ID, signingPurpose: "ES256_ISSUE_SHA256" },
  );
}
export async function issuerConfiguration(env: IssuerEnv) {
  const key = await signer(env),
    { kty, crv, x, y } = key.publicJwk();
  return {
    type: "IssuerKeyFacetV1" as const,
    subjectAgent: issuer as Hex,
    workspaceAgent,
    keyId: "issuer-key:myorgwallet-app.workspace:" + key.kid,
    suite: "es256-sd-jwt" as const,
    publicKeyJwk: { kty, crv, x, y },
    credentialTypes: [credentialType],
  };
}
async function verifyBinding(env: IssuerEnv, doc: SignedIssuerKeyFacetV1) {
  const chain = client(env),
    config = await issuerConfiguration(env);
  const { validFrom, validUntil, ...scope } = doc.facet;
  if (
    canonicalize(scope) !== canonicalize(config) ||
    !validUntil ||
    Date.parse(validUntil) - Date.parse(validFrom) > 366 * 86400000
  )
    throw new Failure(
      403,
      "The issuer authorization differs from the workspace key or scope.",
    );
  const resolved = await createIssuerKeyResolver(async () => doc, {
    verifySaSignature: ({ signer, facetHash, signature }) =>
      createClassifiedHashVerifier(chain).verifyHash({
        address: signer,
        hash: ("0x" + facetHash.slice(7)) as Hex,
        signature,
      }),
    checkAttestation: async ({ facetHash }) => {
      const hash = ("0x" + facetHash.slice(7)) as Hex;
      const uid = computeAttestationUid({
        subject: issuer,
        issuer,
        party2: zeroAddress,
        credentialType: keyType,
        credentialHash: hash,
        refUID: zeroHash,
        salt: BigInt(hash),
      });
      const read = {
        address: registry as Hex,
        abi,
        args: [uid] as const,
        blockNumber: await chain.getBlockNumber(),
      };
      if (!(await chain.readContract({ ...read, functionName: "isValid" })))
        return false;
      const row = await chain.readContract({
        ...read,
        functionName: "getAttestation",
      });
      return (
        row.uid === uid &&
        row.issuer.toLowerCase() === issuer &&
        row.subject.toLowerCase() === issuer &&
        row.credentialType === keyType &&
        row.schemaId === keySchema &&
        row.credentialHash === hash &&
        row.offchainCredentialStatusList === zeroHash
      );
    },
  })(config.keyId);
  if (!resolved.ok)
    throw new Failure(
      403,
      "The workspace issuer authorization is missing, expired or revoked.",
    );
  return resolved.facet;
}
export async function issuerStatus(env: IssuerEnv) {
  const provisioned = !!(env.ISSUER_KEY_ID && env.ISSUER_AKCS_TOKEN && env.ISSUANCE);
  if (!provisioned) return { provisioned, ready: false, message: "FaithNet must provision the workspace credential-issuing key before the organization can authorize it." };
  const raw = await env.GRANTS.get(keyRecord);
  if (!raw) return { provisioned, ready: false, message: "The myorgwallet-app.org custodian must authorize workspace signing in Workspace setup." };
  try {
    const facet = await verifyBinding(env, JSON.parse(raw));
    return { provisioned, ready: true, validUntil: facet.validUntil, message: "" };
  } catch (error) {
    const message = error instanceof Failure && error.status === 403
      ? "The signing authorization is no longer valid. The myorgwallet-app.org custodian can renew it in Workspace setup."
      : "FaithNet could not verify the workspace signing authorization. Refresh to try again.";
    return { provisioned, ready: false, message };
  }
}
export async function registerIssuer(
  env: IssuerEnv,
  doc: SignedIssuerKeyFacetV1,
) {
  if (!doc?.facet || !/^0x(?:[0-9a-f]{2})+$/i.test(doc.signature))
    throw new Failure(400, "Invalid issuer ceremony.");
  await verifyBinding(env, doc);
  await env.GRANTS.put(keyRecord, JSON.stringify(doc));
  return { facetHash: await computeFacetHash(doc.facet) };
}
export const issueStatement = (env: IssuerEnv, request: any) => issue(env, request, false);
/** A validated registration: the VALIDATOR approves and is named in the claims; the organization is the subject and
 *  signs nothing. The estate's issuance service checks that Salt Exchange records the validator as a vetter. */
export const issueValidation = (env: IssuerEnv, request: any) => issue(env, request, true);
async function issue(env: IssuerEnv, request: any, validation: boolean) {
  const { approval, signature } = request ?? {};
  if (
    !approval ||
    approval.purpose !== (validation ? "myorgwallet.validation.issue" : "myorgwallet.credential.issue") ||
    (validation &&
      (typeof approval.validator !== "string" ||
        !/^0x[0-9a-f]{40}$/.test(approval.validator) ||
        !isAddress(approval.person) ||
        approval.validator === approval.person.toLowerCase())) ||
    approval.chainId !== 34348 ||
    approval.workspace !== workspaceAgent ||
    approval.issuer !== issuer ||
    !isAddress(approval.person) ||
    !Number.isSafeInteger(approval.expires) ||
    approval.expires <= Date.now() / 1000 ||
    approval.expires > Date.now() / 1000 + 650 ||
    !/^0x[a-f0-9]{64}$/.test(approval.salt) ||
    !/^0x(?:[a-f0-9]{2}){1,2048}$/i.test(signature)
  )
    throw new Failure(400, "Invalid or expired credential approval.");
  const { type, statement, claims, validFrom } = approval.draft ?? {};
  if (
    typeof statement !== "string" ||
    !statement.trim() ||
    statement.length > 2000 ||
    typeof type !== "string" ||
    !/^[A-Z][A-Za-z0-9]{0,48}Credential$/.test(type) ||
    !Number.isFinite(Date.parse(validFrom)) ||
    !claims ||
    typeof claims !== "object" ||
    Array.isArray(claims) ||
    Object.keys(claims).length > 12 ||
    Object.entries(claims).some(
      ([k, v]) =>
        !/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(k) ||
        typeof v !== "string" ||
        v.length > 300,
    )
  )
    throw new Failure(400, "Invalid statement fields.");
  if (validation) {
    if (claims.validator !== approval.validator)
      throw new Failure(400, "The validator named in the claims is not the one who approved.");
    await verifyValidatedRegistration(env.SOS_LOOKUP, approval.draft);
  } else {
    // Only a validator's approval makes a validated registration: a holder cannot issue one about itself.
    if (type === validatedType)
      throw new Failure(400, "A validated registration is issued on its validator's approval.");
    await verifySocialAccount(approval.person, approval.draft);
    await verifyStateRegistration(env.SOS_LOOKUP, approval.draft);
    await verifyDomainRegistration(approval.person, approval.draft);
  }
  const { kty, crv, x, y } = approval.holderKey ?? {};
  if (
    kty !== "EC" ||
    crv !== "P-256" ||
    ![x, y].every((v) => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v))
  )
    throw new Failure(400, "Invalid holder key.");
  const holderPublicKeyJwk = { kty, crv, x, y };
  await crypto.subtle.importKey(
    "jwk",
    holderPublicKeyJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const digest = keccak256(toBytes(canonicalize(approval)));
  if (
    !(await createClassifiedHashVerifier(client(env)).verifyHash({
      address: validation ? approval.validator : approval.person,
      hash: digest,
      signature,
    }))
  )
    throw new Failure(
      403,
      validation
        ? "The validator did not authorize this statement."
        : "The credential subject did not authorize this statement.",
    );
  const raw = await env.GRANTS.get(keyRecord);
  if (!raw)
    throw new Failure(
      409,
      "The myorgwallet-app.org custodian must authorize the workspace issuing key in Workspace setup.",
    );
  const binding = JSON.parse(raw) as SignedIssuerKeyFacetV1;
  const facet = await verifyBinding(env, binding),
    key = await signer(env);
  const { input, evidenceToken, suffix } = await (validation
    ? env.ISSUANCE.prepareValidation(approval, signature, binding).catch((e: unknown) => {
        // The estate's refusal is the answer: most often that Salt Exchange does not record the validator as a vetter.
        throw new Failure(403, e instanceof Error && e.message.length < 200 ? e.message : "The validation was refused.");
      })
    : env.ISSUANCE.prepare(approval, signature, binding));
  const signed = await key.sign(toBytes(input), {
    evidenceToken,
    audience: facet.keyId,
  });
  const sdJwt = input + "." + b64u(signed) + suffix;
  return { binding, sdJwt, salt: approval.salt };
}
