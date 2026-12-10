import {
  compactVerify,
  createRemoteJWKSet,
  type CompactVerifyGetKey,
} from "jose";
import { canonicalize } from "@agenticprimitives/privacy-credentials";
import { keccak256, toHex, toBytes } from "viem";
import { Failure, home } from "./authority";

const homeKeys = createRemoteJWKSet(new URL("/jwks", home));
type SocialDraft = {
  type: string;
  statement: string;
  validFrom: string;
  claims: Record<string, string>;
};

/** Accounts that only Home can verify. Each has its own proof type so evidence for one cannot stand in for another. */
const verifiedAccounts = {
  LinkedIn: { typ: "linkedin-account+jws", method: "OpenIDConnect" },
  Google: { typ: "google-account+jws", method: "OpenIDConnect" },
} as const;
const emailProof = { typ: "email-address+jws", method: "EmailOneTimeCode" };
const phoneProof = { typ: "phone-number+jws", method: "SmsOneTimeCode" };
/** An organization's contact address: Home signs it for the organization, naming the steward who verified it. */
const orgEmailProof = { typ: "org-email-address+jws", method: "EmailOneTimeCode" };
const orgContact = "organization contact";

/** The provider verification is issued by Home. Its signed digest covers the entire draft and the vault holder. */
export async function verifySocialAccount(
  holder: string,
  draft: SocialDraft,
  keys: CompactVerifyGetKey = homeKeys
) {
  const { homeProof, ...claims } = draft.claims;
  let expected: { typ: string; method: string; name: string };
  if (draft.type === "SocialAccountCredential") {
    const named = claims.platform?.trim().toLowerCase();
    // A holder statement about another platform stays a statement. LinkedIn and Google need Home's verification.
    if (
      named !== "linkedin" &&
      named !== "google" &&
      !homeProof &&
      !claims.verificationMethod
    )
      return;
    const account =
      verifiedAccounts[claims.platform as keyof typeof verifiedAccounts];
    const name = named === "google" ? "Google" : "LinkedIn";
    if (!account || !claims.providerSubject)
      throw new Failure(
        403,
        `Connect ${name} through FaithNet Home to issue this Social Account credential.`
      );
    expected = { ...account, name: claims.platform };
  } else if (draft.type === "EmailCredential") {
    // An unverified email statement stays a statement. A verified address needs Home's code verification.
    if (!homeProof && !claims.verificationMethod) return;
    if (!claims.email)
      throw new Failure(
        403,
        "Verify the address through FaithNet Home to issue this Email credential."
      );
    expected =
      claims.purpose === orgContact
        ? { ...orgEmailProof, name: "organization email address" }
        : { ...emailProof, name: "email address" };
  } else if (draft.type === "PhoneCredential") {
    // A phone number is a badge only on Home's word: Home verified it by a texted code when the person signed in.
    if (!claims.phone)
      throw new Failure(403, "Verify the number through FaithNet Home to issue this Phone credential.");
    expected = { ...phoneProof, name: "phone number" };
  } else return;
  const age = Date.now() - Date.parse(draft.validFrom);
  if (
    !homeProof ||
    claims.verificationMethod !== expected.method ||
    // A personal badge is connected by its holder; an organization's address by a person acting for it.
    (expected.typ === orgEmailProof.typ
      ? !/^0x[0-9a-f]{40}$/.test(claims.connectedBy ?? "") || claims.connectedBy === holder.toLowerCase()
      : claims.connectedBy?.toLowerCase() !== holder.toLowerCase()) ||
    !Number.isFinite(age) ||
    age < -30000 ||
    age > 600000
  )
    throw new Failure(
      403,
      draft.type === "PhoneCredential"
        ? "Verify the number through FaithNet Home to issue this Phone credential."
        : draft.type === "EmailCredential"
        ? "Verify the address through FaithNet Home to issue this Email credential."
        : `Connect ${expected.name} through FaithNet Home to issue this Social Account credential.`
    );
  try {
    const { payload, protectedHeader } = await compactVerify(homeProof, keys, {
      algorithms: ["ES256"],
    });
    if (protectedHeader.typ !== expected.typ) throw Error();
    const digest = keccak256(
      toBytes(
        canonicalize({
          audience: "myorgwallet-app.workspace",
          holder: holder.toLowerCase(),
          draft: { ...draft, claims },
        })
      )
    );
    if (toHex(payload) !== digest) throw Error();
  } catch {
    throw new Failure(
      403,
      `Home could not verify the ${expected.name} for this credential.`
    );
  }
}
