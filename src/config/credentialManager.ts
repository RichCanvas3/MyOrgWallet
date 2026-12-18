import { CredentialManagerType } from "../service/CredentialManagerFactory";

export const CREDENTIAL_MANAGER_CONFIG = {
  DEFAULT_TYPE: "orgVault" as CredentialManagerType,
  getCurrentType(): CredentialManagerType {
    return "orgVault";
  },

  // Check if using localStorage
  isLocalStorage(): boolean {
    return this.getCurrentType() === "localStorage";
  },

  // Check if using masca
  isMasca(): boolean {
    return this.getCurrentType() === "masca";
  },
};

/**
 * Helper function to get credential manager type
 */
export function getCredentialManagerType(): CredentialManagerType {
  return CREDENTIAL_MANAGER_CONFIG.getCurrentType();
}
