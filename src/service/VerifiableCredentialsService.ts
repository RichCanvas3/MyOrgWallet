import type { VerifiableCredential } from "../models/VerifiableCredential";
import type { PrivateKeyAccount } from "viem/accounts";
import { walletIssuer } from "./faithnetRecords";
import { reviewCredential } from "./legacyCredentialReview";

class VerifiableCredentialsService {

    static credentials : VerifiableCredential[] | undefined
    //static snapId : string = "local:http://localhost:8080"

    static async createWebsiteOwnershipVC(
      entityId: string,
      orgDid: string,
      issuerDid: string,
      websiteType: string,
      websiteUrl: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "WebsiteCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: orgDid,
          type: websiteType,
          url: websiteUrl,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createInsuranceVC(
      entityId: string,
      orgDid: string,
      issuerDid: string,
      insuranceId: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "InsuranceCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: orgDid,
          insuranceId: insuranceId,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createSocialVC(
      entityId: string,
      did: string,
      issuerDid: string,
      socialId: string,
      socialUrl: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "SocialAccountCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: did,
          socialId: socialId,
          socialUrl: socialUrl,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }


    static async createAIAgentVC(
      entityId: string,
      did: string,
      issuerDid: string,
      orgDid: string,
      domainName: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "AgentCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: did,
          orgDid: orgDid,
          domainName: domainName,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createRegisteredDomainVC(
      entityId: string,
      orgDid: string,
      issuerDid: string,
      domainname: string,
      domaincreationdate: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "DomainRegistrationCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: orgDid,
          domainName: domainname,
          createdOn: domaincreationdate,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createIndivVC(
      entityId: string,
      indivDid: string,
      issuerDid: string,
      orgDid: string,
      indivName: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "IndividualIdentityCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: indivDid,
          org: orgDid,
          name: indivName,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createOrgVC(
      entityId: string,
      orgDid: string,
      issuerDid: string,
      orgName: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "OrganizationIdentityCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: orgDid,
          name: orgName,
          verifiedMethod: "OAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createAccountVC(
      entityId: string,
      issuerDid: string,
      accountDid: string,
      indivDid: string,
      accountName: string,
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "IndividualAccountCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: accountDid,
          indivDid: indivDid,
          accountName: accountName,
          accountDid: accountDid,
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createAccountOrgDelVC(
      entityId: string,
      issuerDid: string,
      accountDid: string,
      orgDid: string,
      accountName: string,
      coaCode: string,
      coaCategory: string,
      delegation: string,
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "AccountDelegationCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          accountDid: accountDid,
          orgDid: orgDid,
          accountName: accountName,
          coaCode: coaCode,
          coaCategory: coaCategory,
          delegation: delegation,
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }


    static async createAccountIndivDelVC(
      entityId: string,
      issuerDid: string,
      accountDid: string,
      indivDid: string,
      accountName: string,
      coaCode: string,
      coaCategory: string,
      orgDelegation: string,
      indivDelegation: string,
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "AccountDelegationCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          accountDid: accountDid,
          indivDid: indivDid,
          accountName: accountName,
          coaCode: coaCode,
          coaCategory: coaCategory,
          orgDelegation: orgDelegation,
          indivDelegation: indivDelegation,
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }



    static async createOrgAccountVC(
      entityId: string,
      issuerDid: string,
      accountDid: string,
      orgDid: string,
      accountName: string,
      coaCode: string,
      coaCategory: string,
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "OrganizationAccountCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          accountDid: accountDid,
          orgDid: orgDid,
          accountName: accountName,
          coaCode: coaCode,
          coaCategory: coaCategory,
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createStateRegistrationVC(
      entityId: string,
      orgDid: string,
      issuerDid: string,
      idNumber: string,
      orgName: string,
      status: string,
      formationDate: string,
      state: string,
      locationAddress: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "StateRegistrationCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: orgDid,
          name: orgName,
          status: status,
          formationDate: formationDate,
          state: state,
          locationAddress: locationAddress,
          verifiedMethod: "State",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async createEmailVC(
      entityId: string,
      orgDid: string,
      issuerDid: string,
      emailType: string,
      email: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "EmailCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: orgDid,
          type: emailType,
          email: email,
          verifiedMethod: "oAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }


    static async createIndivEmailVC(
      entityId: string,
      indivDid: string,
      issuerDid: string,
      emailType: string,
      email: string
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "EmailCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          id: indivDid,
          type: emailType,
          email: email,
          verifiedMethod: "oAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }



    static async createOrgIndivVC(
      entityId: string,
      orgDid: string,
      indivDid: string,
      indName: string,
      delegation: string,
      issuerDid: string,
    ): Promise<VerifiableCredential> {
      let vc : VerifiableCredential = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", "OrganizationMembershipCredential"],
        issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          orgId: orgDid,
          indivId: indivDid,
          indivName: indName,
          delegation: delegation,

          verifiedMethod: "oAuth",
          platform: "richcanvas",
          provider: entityId
        }
      }

      return vc;
    }

    static async saveCredential(_manager: unknown, vc: VerifiableCredential, entityId: string, displayName: string): Promise<never> {
      // A signed historical credential keeps its original proof. Reissuance is an explicit Home review.
      return reviewCredential(vc.type.at(-1)?.replace(/Credential$/, "") || "Evidence", {
        ...vc.credentialSubject, entityId, displayName,
      });
    }

    static async getCredentialByVcid(credentialManager: any, vcId: string): Promise<VerifiableCredential | undefined> {


      const did = await credentialManager.getDID()

      console.log("******************** getCredential from localStorage cache using vcid", vcId)
      const existingCredentialJSON = localStorage.getItem(vcId)
      if (existingCredentialJSON) {
        const existingCredential = JSON.parse(existingCredentialJSON)
        console.info("found existing credential: ", existingCredential)
        return existingCredential
      }


      console.log("getCredential from credentialManager")
      const vc = await credentialManager.getCredentialWithVcid(vcId);
      if (vc) {
        console.info("vc 10: ", vc)
        const credentialJSON = JSON.stringify(vc);
        localStorage.setItem(vcId, credentialJSON)
        return vc
      }


      console.info("************** no credential found")
      return undefined

    }



    static async getCredential(credentialManager: any, entityId: string, displayName: string): Promise<VerifiableCredential | undefined> {


      const did = await credentialManager.getDID()
      const key = entityId + "-" + displayName + "-" + did.data

      console.log("******************** getCredential from localStorage cache using key", key)
      /*
      const existingCredentialJSON = localStorage.getItem(key)
      if (existingCredentialJSON) {
        const existingCredential = JSON.parse(existingCredentialJSON)
        console.info("found existing credential: ", existingCredential)
        return existingCredential
      }
      */


      console.log("getCredential from credentialManager")
      const vcs = await credentialManager.queryCredentials();

      console.info("entityId 1: ", entityId)
      console.info("vcs.data 1: ", vcs.data)
      for (const vc of vcs.data) {

        // adjust to account for differences in data being received
        let data
        if (vc.data) {
          data = vc.data
        }
        else {
          data = vc
        }

        console.info("vc 3: ", data)
        console.info("vc.data.credentialSubject?.provider: ", data.credentialSubject?.provider, data.credentialSubject)
        if (data.credentialSubject?.provider?.toLowerCase() == entityId.toLowerCase()) {
          console.info("found vc: ", data.credentialSubject, displayName)
          if (data.credentialSubject?.displayName?.toLowerCase() == displayName.toLowerCase()) {
            const credentialJSON = JSON.stringify(data);
            localStorage.setItem(key, credentialJSON)
            return data
          }
          else if (data.credentialSubject?.displayName === undefined) {
            const credentialJSON = JSON.stringify(data);
            localStorage.setItem(key, credentialJSON)
            return data
          }
        }
      }

      console.info("************** no credential found")
      return undefined

    }

    static async createCredential(
      vc: VerifiableCredential,
      entityId: string,
      displayName: string,
      _did: string,
      credentialManager: any,
      _privateIssuerAccount: PrivateKeyAccount,
      _burnerAccountClient: any,
      _veramoAgent: any): Promise<any | undefined> {

      return this.saveCredential(credentialManager, vc, entityId, displayName);
    }

}
export default VerifiableCredentialsService;