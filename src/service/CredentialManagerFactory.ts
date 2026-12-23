import { OrganizationVault } from "./organizationVault";

export type CredentialManagerType =
  | "orgVault"
  | "masca"
  | "localStorage"
  | "infuraIPFS"
  | "serverWeb3Storage";

export interface CredentialManagerConfig {
  type: CredentialManagerType;
  did?: string;
  ownerAddress?: string;
}

export interface CredentialManager {
  getDID(): Promise<{ data: string; did: string }>;
  setDID(did: string): void;
  saveCredential(credential: any): Promise<string>;
  queryCredentials(): Promise<{ data: any[] }>;
  getCredential(
    entityId: string,
    displayName: string,
  ): Promise<any | undefined>;
  getCredentialWithVcid(vcId: string): Promise<any | undefined>;
  deleteCredential(credentialId: string): Promise<{ success: boolean }>;
  clearAllCredentials(): Promise<{ success: boolean }>;
  getStorageStats(): { totalCredentials: number; storageSize: number };
  getCurrentHash(): Promise<string | null>;
  clearCache(): void;
}

export class CredentialManagerFactory {
  static async createCredentialManager(
    config: CredentialManagerConfig,
    _previousProvider?: unknown,
  ): Promise<CredentialManager> {
    return new OrganizationVault(config.did);
  }
  static async createDefaultCredentialManager(
    type: CredentialManagerType = "orgVault",
    did?: string,
    previousProvider?: unknown,
  ) {
    return this.createCredentialManager({ type, did }, previousProvider);
  }
  static getDefaultCredentialManagerType(): CredentialManagerType {
    return "orgVault";
  }
}
