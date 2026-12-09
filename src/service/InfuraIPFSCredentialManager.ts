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

export interface InfuraIPFSConfig {
  projectId: string;
  projectSecret: string;
  endpoint?: string;
}

/** Compatibility for callers that saved this storage preference. */
export class InfuraIPFSCredentialManager extends OrganizationVault {}
export function createInfuraIPFSCredentialManager(
  did?: string,
  config?: InfuraIPFSConfig,
) {
  return new InfuraIPFSCredentialManager(did, config);
}
