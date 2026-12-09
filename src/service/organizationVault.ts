import { walletRequest } from "../context/faithnetSession";
import { openRecordAtHome, walletIssuer } from "./faithnetRecords";
import type { VerifiableCredential } from "@agenticprimitives/verifiable-credentials";

function privateVaultReview(): never {
  throw Error(
    "Open Credentials and attestations and choose Sync my personal vault.",
  );
}

/** Adapter for previously persisted provider preferences. The individual reads signed records in their Home vault. */
export class OrganizationVault {
  constructor(
    private did?: string,
    _previousConfig?: unknown,
  ) {}
  setDID(did: string) {
    this.did = did;
  }
  private async selection() {
    const { account } = await walletRequest("session");
    if (!account) throw Error("Connect your personal FaithNet Home account.");
    const selected = [account.address, account.organization?.address]
      .filter(Boolean)
      .map((address: string) => address.toLowerCase());
    if (
      this.did &&
      !selected.includes(this.did.split(":").at(-1)!.toLowerCase())
    ) {
      throw Error(
        "This credential manager belongs to a different smart account.",
      );
    }
    return { account };
  }
  async getDID() {
    const { account } = await this.selection();
    const did = "did:pkh:eip155:34348:" + account.address;
    return { data: did, did };
  }
  async saveCredential(input: unknown): Promise<string> {
    const { account } = await this.selection();
    const bundle = input as {
      document?: VerifiableCredential;
      issuerSignature?: string;
    } | null;
    if (
      !bundle?.document?.proof ||
      !bundle.issuerSignature ||
      bundle.document.issuer?.toLowerCase() !==
        "eip155:34348:" + walletIssuer.address.toLowerCase() ||
      String(bundle.document.credentialSubject?.id).toLowerCase() !==
        "did:pkh:eip155:34348:" + account.address.toLowerCase()
    )
      throw Error(
        "Import the issuer-signed MyOrgWallet credential file for your personal account.",
      );
    openRecordAtHome(account.issuer, account.address, {
      action: "import",
      document: bundle.document,
      issuerSignature: bundle.issuerSignature,
    });
    throw Error("Finish the signed credential import at FaithNet Home.");
  }
  async queryCredentials(): Promise<{ data: VerifiableCredential[] }> {
    return privateVaultReview();
  }
  async getCredential(
    _entityId: string,
    _displayName: string,
  ): Promise<VerifiableCredential | undefined> {
    return privateVaultReview();
  }
  async getCredentialWithVcid(
    _id: string,
  ): Promise<VerifiableCredential | undefined> {
    return privateVaultReview();
  }
  async deleteCredential(_id: string) {
    return { success: false };
  }
  async clearAllCredentials() {
    return { success: false };
  }
  getStorageStats(): { totalCredentials: number; storageSize: number } {
    return privateVaultReview();
  }
  async getCurrentHash(): Promise<string | null> {
    return null;
  }
  clearCache() {}
}
