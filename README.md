# 🏢 MyOrgWallet (OrgTrust.eth) Web Application

## Current FaithNet wallet

Connect at [MyOrgWallet](http://localhost:4173/). In chat or **Credentials and attestations**, choose the individual or a stewarded organization under **Credential subject and vault**. Enter a statement and select **Create credential**. A FaithNet Home window asks for one approval to create the credential and save it in the selected vault. If that organization needs a delivery grant, the approval describes the access it will authorize. The workspace signs the credential as `myorgwallet-app.org` with its authorized issuing key, and Home verifies the saved credential in the chosen vault.

Choose **Connect LinkedIn and create my personal badge** in chat or under **Social Account** in Credentials and attestations. Sign in with LinkedIn. FaithNet Home verifies the account, requests a Social Account credential from the MyOrgWallet workspace, and saves it in your personal vault. MyOrgWallet shows the saved badge when you return.

After saving, select **Publish public attestation**. The workspace forwards the intent to the holder’s A2A agent. Approval at Home lets the holder’s smart account publish the credential hash and type to the Agentic Primitives attestation registry on FaithNet (chain 34348). The holder is the public attestor and subject. The statement stays in its vault. Use **Sync my personal vault** or **Sync organization vault** to load existing credential references. [Wallet records](http://localhost:4173/records)

The project history below describes the earlier IPFS and EAS implementation. Existing historical records require their original readers.



<div align="center">

![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![Web3](https://img.shields.io/badge/Web3-F16822?style=for-the-badge&logo=web3.js&logoColor=white)
![Ethereum](https://img.shields.io/badge/Ethereum-3C3C3D?style=for-the-badge&logo=Ethereum&logoColor=white)
![MetaMask](https://img.shields.io/badge/MetaMask-FF6B35?style=for-the-badge&logo=MetaMask&logoColor=white)
![LangChain](https://img.shields.io/badge/LangChain-007ACC?style=for-the-badge&logo=LangChain&logoColor=white)


**🚀 The Future of Organizational Digital Wallets and building Trust**  
*Empowering seamless and secure Web3 interactions for organizations*

[![Demo Video](https://img.shields.io/badge/Watch-Demo%20Video-red?style=for-the-badge&logo=youtube)](https://youtu.be/2WAkvM0JogA)

</div>

---

<div align="center" style="display: flex; justify-content: center; gap: 20px; align-items: flex-start;">
  <div style="text-align: center;">
    <img src="./public/TrustPillars.png" height="200px" alt="Trust Pillars">
    <br><br>
    You know what makes your organization valuable.
    <br><br>
  </div>
  <div>
    <img src="./public/OrgTrustScore.png" height="200px" alt="Trust Score">
    <br>
    MyOrgWallet helps organizations build their reputation.
    <br><br>
  </div>
</div>

---

## 📋 Overview

MyOrgWallet (OrgTrust.eth) is an organizational identity and trust management platform for decentralized and agentic AI ecosystems. Rather than a traditional wallet, it is an application that enables organizations to prove who they are, manage their credentials, link their assets, and publish attestations that build verifiable trust.

MyOrgWallet empowers organizations to establish OrgTrust as a first-class identity layer for Web3 commerce, compliance, and AI-driven agentic marketplaces.

✨ Key Features

🏢 Organization Identity – Seamless Web3 onboarding and on-chain digital identity (ENS, DIDs, Verifiable Credentials, Attestations, and ZKPs) for organizations.

🤖 Agentic AI Management – OpenAI + LangChain powered assistant to manage onboarding, attestations, and financial flows.

🏦 Organization Chart-of-Accounts (CoA) – Map traditional finance (assets, liabilities, cards) to on-chain smart accounts.

🔐 Delegated Security – Account Abstraction (ERC-4337) with MetaMask Delegation Toolkit for granular access control.

📜 Verifiable Credentials – W3C-compliant, fraud-proof credentials issued directly to smart accounts and managed via Snap integrations.

🌐 Cross-Chain Operations – Seamless multi-chain USDC flows (CCTP v2, LiFi bridging).

🎯 KYB Compliance – Organizational verification via MetaMask Card checks, DNS/ENS proofs, and public attestations.

🤖 Agent Identity Framework (ERC-8004) – Comprehensive agent identity system supporting AI Agents, Organization Agents, and Individual Agents with unique addresses and Account Abstraction integration.

---

## 🎯 Core Capabilities

### Organization Identity

The heart of MyOrgWallet is the ability to create and prove an Organization Identity that is both user-friendly and cryptographically secure:

FaithNet onboarding connects the personal Smart Agent and a linked organization Smart Agent through Agentic Primitives Connect.

Smart Account Identity – Every organization has an Account Abstraction (AA) smart wallet as its root identity.

Decentralized Identifiers (DIDs) – Each AA is assigned a DID (did:aa, did:ethr, did:key, did:web), verifiable on-chain and across registries.

ENS Integration – Register ENS names for organizations (including wrapped NFTs and subdomains). Preparing for ENS v2 multi-chain naming.

DNS / Web Proofs – Link corporate domains to on-chain identity using .well-known/did-configuration.

Verifiable Credentials – Issue and store org credentials (formation docs, leadership roles, licenses) in MetaMask Snap.

Attestations & ZKPs – Publish attestations on Optimism / Linea (EAS, Verax) with optional ZKP proofs for compliance and reputation.

DIDComm Messaging – Secure peer-to-peer agent communication leveraging org DIDs for A2A trust exchange.

### Agent Identity Framework (ERC-8004)

MyOrgWallet implements a comprehensive Agent Identity system based on ERC-8004 principles, enabling seamless interaction between different agent types:

**AI Agents** – Autonomous AI entities with Account Abstraction as smart contracts, capable of executing complex workflows, managing attestations, and participating in agentic flows with built-in reputation tracking.

**Organization Agents** – Corporate entities represented as smart contract with delegated authority, managing organizational attestations, financial flows, and compliance requirements.

**Individual Agents** – Human users with Account Abstraction as smart contract, participating in organizational governance, delegation chains, and cross-agent interactions.

**Agentic Flows** – Human, Organizational, and AI Agents collaborate in dynamic workflows where reputation, trust, and verifiable credentials are exchanged and validated according to ERC-8004 standards.

**Reputation Management** – All agent types maintain reputation information tracked through attestations, verifiable credentials, and interaction history, enabling trust-based decision making in agentic marketplaces.

| Feature | Description | Networks |
|---------|-------------|----------|
| [Social Web3 Onboarding](https://odysee.com/MyOrgWallet-Web3Auth-Onboarding:4) | Simple EOA and Org Account Abstraction (AA) | Ethereum Sepolia |
| [ENS Domain registration (no user eth required)](https://odysee.com/OrgTrustENS2:5) | Simple ENS registration hooked to AA, Wrapped NFT | Ethereum Sepolia |
| [Decentralized Identifier](https://github.com/RichCanvas3/mcp-aa-did) | veramo foundation sdk leveraging did:key, did:aa  | Veramo |

### Organization Trust Score

| Feature | Description | Networks |
|---------|-------------|----------|
| [Public Organization Explorer](https://odysee.com/OrganizationsView:2) | Organization Trust Score | Optimism Mainnet |

### 🏦 Organization Chart-of-Accounts (CoA)

All accounts managed with CoA have associated Account Abstraction (AA), VC's, Attestations and zkp's
All access control of accounts is managed via MetaMask Delegations between individuals AA and CoA Account AA

| Feature | Description | Networks |
|---------|-------------|----------|
| [Verify MetaMask Card EOA](https://odysee.com/MetaMaskCardVerifier2) | Verification and analysis of Card withdrawals via contract 0xA90b...dD2 | Linea Mainnet |
| [Fund MetaMask Card with USDC (LiFi)](https://odysee.com/fundtransferusingLiFiMainnetv2:2) | USDC transfer from Savings Account -- LiFi | Optimism & Linea Mainnet
| [Fund MetaMask Card with USDC (CCTP v2)](https://odysee.com/FundCardUsingCCTP:c) | USDC transfer from Savings Account - CCTP v2 | Sepolia & Linea Testnet |
| [Fund MetaMask Card with ERC-20 transfer](https://odysee.com/FundCardIntraChain:5) | USDC transfer from Savings Account - ERC-20 transfer | Optimism Mainnet |
| [Add Savings Account](https://odysee.com/AddSavingsAccountMainnet2:0) | Add a new USDC Savings Account to org wallet  | Mainnet & Testnet |
| [Manage Account Access Control](https://odysee.com/AddAccessControlMainnet:0) | Add user permission to manage USDC Savings Account | Mainnet & Testnet |
| [Add MetaMask Card to CoA](https://odysee.com/addMetaMaskCardMainnet:f) | Add user MetaMask Card to the org Wallet. Verify Card and add it to org wallet CoA | Mainnet & Testnet |


### 🤝 MCP Client Agent Integration (external agent post USDC to myOrgWallet Operating Accounts)

| Feature | Description | Networks |
|---------|-------------|----------|
| [MCP Agent-to-Agent (Intra-chain, Eth)](https://odysee.com/MCPAgentTransferEth:0) | Identity/Trust exchange, Agreement and Payment via ETH native coin | Mainnet & Testnet |
| [MCP Agent-to-Agent (Cross-chain, USDC CCTP v2)](https://odysee.com/MCPAgentTransfer:6) | Cross-Chain Identity/Trust exechange, Agreement and Payment via USDC CCTP v2 | Sepolia & Base Testnet |
| [ERC-7715 Permission Delegation Transfer](https://odysee.com/DelegatedPermissions:0) | Inner-chain transfer | Sepolia Testnet |


### MetaMask Snap Verifiable Credential Management (view your myOrgWallet VC's using masca.io)

| Feature | Description | Networks |
|---------|-------------|----------|
| [myOrgWallet VC's viewable via masca.io](https://odysee.com/MascaVC:6) | All myOrgWallet VC's are stored in MetaMask wallet snap using veramo | Optimism Mainnet |


### Attestatation Management (view your myOrgWallet Attestations using https://optimism.easscan.org/)
Once linea mainnet support DKT myOrgWallet will run under linea mainnet and Verax will be used for attestation management.  myOrgWallet uses Ethereum Attestations services to store all wallet stateful "structure" information except for Verifiable Credentials.   

| Feature | Description | Networks |
|---------|-------------|----------|
| [myOrgWallet attestation schemas](https://odysee.com/EASSchema:e) | Each category of attestation has its own schema defintion within AES | Optimism Mainnet |


---

## 🏛️ Pillars of Organizational Trust (Know-Your-Business, KYB)

### 👑 Verified Leadership
- **Individual Leader KYC** - MetaMask Card USDC transfer verification
- **Proof of Authority** - Public attestations with delegation credentials

### 🏢 Verified Organization Identity
- **Legal Registration** - Secretary-of-State records with attestations
- **Web Presence** - Verified DNS + ENS (did:web, did:ens)
- **Social Proofs** - LinkedIn, X, Shopify OAuth verification

### 💰 Verified Finance
- **CoA Organization Finances** - Proof of funds with attestations
- **Delegated Spending** - Smart accounts with delegation controls

### 📋 Verified Compliance
- **Certificate of Insurance** - Insurer-issued verifiable attestations
- **Regulatory Licenses** - On-chain compliance verification

### 🌟 Reputation & Ecosystem Trust
- **Third-party Endorsements** - Community-driven trust signals
- **Customer Reviews** - Outcome-based reputation system

---

## Technical Capabilities

### Account Abstraction (AA):

Utilize ERC-4337 to enable smart contract wallets, supporting gasless transactions and flexible user experiences without traditional private key management. Simplify onboarding with paymasters and bundled transactions.

### Agent Identity System (ERC-8004):

Implement a comprehensive agent identity framework where AI Agents, Organization Agents, and Individual Agents each possess unique Account Abstraction addresses and participate in agentic flows with reputation tracking:

**Agent Types & Addresses:**
- **AI Agents** – Autonomous entities with smart contract wallets, executing workflows and managing attestations
- **Organization Agents** – Corporate entities with delegated authority and financial management capabilities  
- **Individual Agents** – Human users with Account Abstraction wallets participating in governance and delegation

**Agentic Flows & Reputation:**
- Enable seamless interaction between Human, Organizational, and AI Agents
- Track reputation through on-chain attestations, verifiable credentials, and interaction history
- Implement ERC-8004 compliant reputation scoring for trust-based decision making
- Support cross-agent communication and collaboration in decentralized marketplaces

### Delegation:

Implement delegated authority, allowing myOrgWallet users to define and publish verifiable credentials, attestations, zero-knowledge proof on the blockchain under a single delegated metamask signed delegation.

### Verifiable Credentials (VCs):

Issue and verify fraud-proof digital credentials (e.g., certifications, memberships) using W3C standards, stored securely in user MetaMask wallets. Enable selective disclosure for privacy-preserving identity verification.

### Published Attestations:

MyOrgWallet empowers business to publish business attestations, associated with their verifiable credentials. Attestations are discoverable on-chain and linked to verifiable zero-knowledge-proofs.

### Zero-Knowledge Proofs (ZKPs):

Integrate ZKPs to prove attributes (e.g., website ownership, compliance) without revealing sensitive data, enhancing privacy in eCommerce and trust frameworks.

### AI Chatbot:

Develop an AI-powered chatbot within MyOrgWallet to assist users, answer queries, and guide credential management, leveraging natural language processing for intuitive interactions.

### Agentic AI Web Scraping:

Build autonomous AI agents that traverse the web data (e.g., verify state registration or domain ownership) to inform decision-making, integrating with MyOrgWallet for secure data handling and credential issuance.

### Credential Issuer:

Create tools for organizations to issue VCs (e.g., employee badges, supplier certifications) via MyOrgWallet, using blockchain for immutability and cryptographic signatures for trust.

### Challenge:

Design a solution showcasing these features, such as a decentralized eCommerce platform where MyOrgWallet verifies supplier credentials, delegates transaction authority to AI agents, and uses ZKPs for privacy. Compete for prizes by demonstrating scalability, user experience, and Web3 innovation!

## Explanation, Functions, and Features

### Organization Smart Wallet (AA) and Individuals Smart Wallet (AA) linked to EOA account (no funds required)

- Connect to an individual'ss EOA that has no funds (newly create MetaMask account within MetaMask wallet).
- Generate and deploy individual smart wallet (AA) that is driven from (owned by) an individuals EOA.
- Generate and deploy organization smart wallet (AA) that is associated with the first individual's smart wallet (AA).

### Organization (AA) to Individual (AA) Delegation -  give Individuals (AA) rights to create attestations for Organization

- Create a delegation "from" the organization smart wallet (AA) "to" the individual's smart wallet (AA).
- Save that this indiv-to-org delegation for future use. Stored in indiv-to-org on-chain attestation.
- Create chained delegation from indiv-to-org delegation to burner Account. Store delegation in browser local storage for subsequent onchain smart wallet user operations.

### Org-to-Indiv Delegation chained to Burner Delegation - support multiple user-operations to creating Organization and Individual Attestations

- Create a burner Account.
- Create a stored chained delegation from Ind-Org delegation to burner account in support of organization level smart wallet user operations.
- Create a stored delegation from individual smart wallet (AA) to support individual level smart wallet user operations.

### Issue Verifiable Credentials (VC) associated with Individuals (AA) and Organization (AA), DID references

- Create a set of verifiable credentials for the individual smart wallet (AA). Similar to humanity protocol use-case.
- Create a set of verifiable credentials for the organization smart wallet (AA). Unique to org wallet company goals.
- Credential sets created with the use of an agentic AI model (OpenAI) which scraped publically available company information through the web.
- Company information includes name, id number, form, status, formation date, state, and address.
- Agentic AI model is given direction through the use of an app-embedded chatbot.

### Publish VC related Attestations (on-chain Organization and Individual) and associated Zero Knowledge Proofs

- Generate a ZKP for each verifiable credential (associated with smart wallets) and attach to attestation.
- Create attestations using entry point user op to EAS contract. Using Paymaster, Bundler and delegationChain RedeemDelegation.

### Link second Individuals (AA) to Organization (AA)

- Second individual domain name link to published organization (AA) attestation domain name.
- Second individual creates individual (AA) only with domain name attestation.
- First individual is prompted with new associated individual (AA) accounts and they create a delegation from org AA to second individual AA.
- Second individual now has rights to add attestations to organization AA. This is done via burner chained delegation when they connect in.

### All published Individual and Organization attestations and zero-knowledge proofs are on-chain

- 3rd party can search and explore an organizations attestations and leadership information.

### Multi-User Operations via Bundler and Paymaster

- Bundle/batch multiple EAS contract users operations in single bundled request.

### Individuals fully control their account and attestations. Individuals jointly manage Organizations Attestations

<img src="./public/delegation.jpeg" width="600px">

## Agent Structure

<img src="./docs/images/AgentStructure.png" width="750px">

## Goals

* Provide an organization a digital wallet (Account Abstraction) to manage their organizational and individual attestations.
* Use a modern web3 stack and leverage latest MetaMask capabilities.
* Intuitive AI chat driven UI. No MetaMask permission popups within main application (one time permission popups during initial onboarding).
* Role based (via delegation) security. On-chain based on domain and leveraged by all dApps.

## Architecture

<img src="./public/architecture.jpeg" width='750px'>

## Technology

* React
* Wagmi
* Viem
* Ethers
* Metamask/Delegation-Toolkit
* Hyrbid Signatory/Factory
* Pimlico (bundler, paymaster)
* Apollo
* EAS
* Openai
* Python
* Django
* Selenium
* Lavague
* Veramo (future)
* Masca Snap (future)

## Prompts

* approve leader (first person creating organization is automatically given this capability)
    - delegation from org to individual (provide individuals with rights to post attestations on org)
    - create org leader verifiable credential which represents individuals role
    - post org leadership attestation which represents individuals role




* add account (category: 1110 - Savings)
    - create smart account and set CoA category
    - delegation from savings account to org (org has permission to move money)
    - create VC and attestation for savings account
    - create VC and attestation for from savings account to org delegation 

* approve account access
    - chain delegation from org to individual for access to savings account (extend access to savings account)
    - create VC and attestation for individual access to savings account

* add debit card (debit card on any chain)
    - capture debit card chain id and wallet address
    - create individual debit card VC, attestation and associated with CoA

* fund card
    - send USDC from selected Savings account to selected debit Card EOA



if (lastUserResponse.toLowerCase().includes("add account")) {
        console.info("add account ...")
        setAddSavingsModalVisible(true)
      }
      if (lastUserResponse.toLowerCase().includes("approve account access")) {
        console.info("approve account access ...")
        setApproveAccountAccessModalVisible(true)
      }
      if (lastUserResponse.toLowerCase().includes("add debit card")) {
        console.info("add debit card ...")
        setAddAccountModalVisible(true)
      }
      if (lastUserResponse.toLowerCase().includes("fund card")) {
        console.info("fund card ...")
        setFundCreditCardModalVisible(true)
      }



## Requirements

* [NodeJS](https://nodejs.dev/en/)
* [npm](https://www.npmjs.com/)
* [OpenAI API Account](https://openai.com/blog/openai-api)
* [metamask delegation toolkit]


## Setup

### Run MyOrgWallet with FaithNet

MyOrgWallet is a relying app on FaithNet (EVM chain 34348). **Connect with FaithNet** and **Get Started → Onboard with FaithNet** sign you in with your personal smart account at FaithNet Home. MyOrgWallet reads your linked organization identities from Home and initially selects the first organization you steward in Home’s order. If you belong to a single organization, it selects that one. If you have multiple memberships and steward none, choose which to use. You can switch organizations in the wallet or connect one at Home. Your personal smart account stays connected throughout.

Use Node 20 or newer and run `npm ci`. Configure the local origins and RPC gateway in the ignored `.env` file.

```dotenv
HOST=127.0.0.1
PORT=4001
VITE_APP_URL=http://localhost:4173
VITE_API_URL=http://localhost:4001
FAITHNET_RPC_URL=https://rpc.faithnet.io/
# Set FAITHNET_RPC_TOKEN or FAITHNET_RPC_TOKEN_FILE for the server-side RPC relay.
```

In one terminal run `npm start`. In another run `npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`. Open [MyOrgWallet](http://localhost:4173/). For hot reload on the registered origin, use `npm run dev -- --host 127.0.0.1 --port 4173 --strictPort`.

The FaithNet Home client ID is `myorgwallet`. Its exact local callback is `http://localhost:4173/`. The API discovers the registered delegate, uses PKCE, checks the signed identity and creates an HTTP-only session. The session lasts until token expiry or an API restart. A deployment using multiple API instances needs a shared session and pending-request store. Register the deployed callback at Home before running on a new origin. Serve the API on the same site as the frontend for session cookies.

The browser reads account balances through the API's FaithNet RPC relay. `VITE_FAITHNET_RPC_URL` can select a browser-approved RPC instead. Legacy MetaMask smart-wallet features require FaithNet deployments of the compatible DeleGator environment, bundler, and EAS contracts. Their settings are `VITE_FAITHNET_DELEGATOR_ENVIRONMENT` (toolkit environment JSON), `VITE_FAITHNET_BUNDLER_URL`, `VITE_FAITHNET_PAYMASTER_URL`, `VITE_FAITHNET_EAS_CONTRACT_ADDRESS`, and `VITE_FAITHNET_EAS_URL` (full GraphQL endpoint). The Home account flow uses the estate's own contracts.

## DID's used by application

```
RichCanvas Organization
RichCanvas EAO Owner DID:
    did:pkh:eip155:10:0x9cfc7e44757529769a28747f86425c682fe64653
RichCanvas Org (Abstract Account, Smart Wallet) DID:
    did:pkh:eip155:10:...
```

## Contributions

This project is based on elebitzero, openai-react-chat, licensed under the MIT License. Substantial changes have been made. See elebitzero openai-react-chat MIT License.txt for the original license.

