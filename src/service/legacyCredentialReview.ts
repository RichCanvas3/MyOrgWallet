import { walletRequest } from "../context/faithnetSession";
import {
  credentialFields,
  openRecordAtHome,
  prepareRecord,
} from "./faithnetRecords";

const aliases: Record<string, string[]> = {
  accountName: ["name", "socialId"],
  profileUrl: ["url", "socialUrl"],
  domain: ["domainName"],
  agentDomain: ["domainName"],
  name: ["indivName"],
  platform: ["entityId"],
  creationDate: ["domaincreationdate", "enscreationdate", "createdOn"],
  formationDate: ["formationdate"],
  registrationNumber: ["idnumber", "idNumber"],
  address: ["locationaddress", "locationAddress"],
  policyNumber: ["policy", "insuranceId"],
  policyType: ["type"],
  purpose: ["type"],
  websiteType: ["type"],
};

/** Old form callers expect a UID. Only Home can obtain one after a separate publication approval. */
export async function reviewCredential(
  type: string,
  source: object,
): Promise<never> {
  const { account } = await walletRequest("session");
  if (!account) throw Error("Connect your personal FaithNet Home account.");
  const values = source as Record<string, unknown>;
  const claims: Record<string, string> = {};
  const recordType = Object.prototype.hasOwnProperty.call(
    credentialFields,
    type,
  )
    ? type
    : "Evidence";
  for (const field of credentialFields[recordType]) {
    for (const key of [field, ...(aliases[field] || [])]) {
      const value = values[key];
      if (
        typeof value === "number" ||
        (typeof value === "string" && value.trim())
      ) {
        claims[field] = String(value).slice(0, 300);
        break;
      }
    }
  }
  const label = [values.statement, values.displayName].find(
    (v): v is string => typeof v === "string" && !!v.trim(),
  );
  const statement =
    label?.trim().slice(0, 2000) ||
    recordType.replace(/([a-z])([A-Z])/g, "$1 $2");
  const document = prepareRecord(
    statement,
    account.address,
    recordType,
    claims,
  );
  openRecordAtHome(account.issuer, account.address, {
    action: "issue",
    document,
  });
  throw Error("Continue the credential review in FaithNet Home.");
}
