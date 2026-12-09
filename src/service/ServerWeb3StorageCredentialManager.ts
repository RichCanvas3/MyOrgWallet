import type { VerifiableCredential } from "@agenticprimitives/verifiable-credentials";
import { OrganizationVault } from "./organizationVault";
export interface DIDInfo {
  data: string;
  did: string;
}

export interface CredentialInfo {
  data: VerifiableCredential;
  id: string;
  meta: {
    id: string;
    store: string[];
  };
}

export interface ServerWeb3StorageConfig {
  serverUrl?: string;
}

/** Compatibility for callers that saved this storage preference. */
export class ServerWeb3StorageCredentialManager extends OrganizationVault {}
export function createServerWeb3StorageCredentialManager(
  did?: string,
  config?: ServerWeb3StorageConfig,
) {
  return new ServerWeb3StorageCredentialManager(did, config);
}
