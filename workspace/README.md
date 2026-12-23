# MyOrgWallet workspace on FaithNet

Wallet chat posts a question with the connected individual and any selected organization. The server checks the current Home session and selection and sends an A2A 1.0 `SendMessage` to the workspace. The endpoint verifies the Home token and organization relationship. Each ask verifies the workspace service delegation on FaithNet and reads `archetype.assignment` from the MyOrgWallet MCP vault through its private Worker binding. The Agentic Primitives harness re-hashes the assigned definition and checks the custodian-approved digest before supplying its instructions and tools to Workers AI.

When an answer requires the organization’s facts, the workspace sends the question to the organization’s typed FaithNet A2A route. The workspace verifies the organization name against its smart account and signs the request with its own AKCS delegate under a recipient-bound peer session. An organization reply is attributed in chat.

## Admin directory

Sign in with FaithNet and choose **Admin** under **Workspace setup** in the account menu, or open [the admin directory](https://myorgwallet.com/admin). **Directory** browses the registrations synced into SOS Lookup MCP. Filter by the start of a name, state, source, legal form, standing, tax exemption, cause, or whether a charity may ask for donations. The last five lists come from the MyOrgWallet ontology and show how many records each choice leaves. **State lookup** asks SOS for matches by name in one state and links to the official register for manual searches. **Website** puts organizations with that website first and leaves the rest below; with a Claude key set, Haiku also puts names that fit the address near the top. Select a result to see its available details and sources.

The first time anyone opens an organization's details, the agent reads its newest Form 990, the contact in its newest federal audit and its own website, and saves who leads it, how to reach it, its size and the source of each fact. With `ANTHROPIC_API_KEY` set, Haiku also reads the website for staff and searches the web for the leader's work profile. It follows each site's robots.txt, never guesses an address, and takes nothing from a website that does not name the organization. **Collect again** reads everything afresh.

When no register has the name, the directory looks worldwide (`src/find.ts`): it asks Wikidata and GLEIF, then Claude Haiku searches the web and says which results are the organization meant. A match needs a directory record or a page from the search behind it, and its sources are linked. The name typed is sent to those services. Haiku needs the worker secret `ANTHROPIC_API_KEY` (`npx wrangler secret put ANTHROPIC_API_KEY`). Without it, the Wikidata and GLEIF records are shown with a note that the web was not searched.

**Add** appears on a result only when the directory does not hold it yet, by registration number, charity number or EIN. It puts the organization in the directory, under a US state, another country, or no place at all. It does not create an agent or an account. **Remove** undoes it. The SOS Worker keeps these in `added_organizations`, with the account that added each one. Its public MCP does not serve them.

As in SaltExchange, a current stewardship delegation from the workspace (`myorgwallet-app.workspace`) or its governing organization (`myorgwallet-app.org`) grants admin access. The workspace checks with FaithNet Home on each request. A membership or a selected organization alone cannot grant access.

The workspace depends on Home's `/connect/related-orgs?view=myorgwallet-admin` check and the SOS Worker’s private `OrganizationDirectory` entry point. Deploy the SOS Worker before deploying the workspace with its `SOS_DIRECTORY` binding. If Home cannot confirm stewardship, the directory stays closed.

## Custodian setup

1. Open the MyOrgWallet domain overview in the Skills app using the domain owner’s normal account. Select **Publish MyOrgWallet kit**. This publishes the ontology, two archetypes and four skills, then puts the verified workspace playbook in the MCP vault. Success includes the stored digest. [MyOrgWallet in Skills](https://skills.faithnet.io/d/myorgwallet/overview/summary)
2. Open **Workspace setup** under the connected user in MyOrgWallet. Select **Review charter at FaithNet Home** with the domain owner’s FaithNet account. Review the proposed names `myorgwallet-app.org` and `myorgwallet-app.workspace` before signing. The Skills domain is `myorgwallet`. [Local workspace setup](http://localhost:4173/workspace)
3. Select **Review endpoint permission at Home**. Home presents the named workspace and its dedicated endpoint delegate for `workspace.serve`. The endpoint checks the contract signature, exact target, methods, timestamp and revocation before accepting the wire.
4. Select **Assign playbook to workspace**. The endpoint reads the reviewed release from the private MCP vault, validates its commitments and records a separate assignment for the chartered smart account. Each subsequent ask checks its digest. The release and its Skills source revision are in [domain.json](./domain.json).
5. In **Connected accounts**, choose an organization that should receive questions. Return to **Workspace setup** and select **Review organization permission at Home**. This authorizes `harness.ask` for that single organization. Repeat for each desired organization.

6. Select **Review issuer authorization at Home** as the custodian of `myorgwallet-app.org`. The ceremony binds the workspace ES256 public key to the organization for holder-provided MyOrgWallet statements for one year. Home and the workspace verify its signature, registry anchor, validity and revocation.

## Credentials and publication

The requester chooses the individual or a stewarded organization as the credential subject. That smart account approves the statement at Home. The workspace uses its authorized AKCS key to sign as `myorgwallet-app.org`. Home verifies the credential and saves it in the subject's private vault. **Publish public attestation** routes a separate intent through the workspace to the subject’s A2A agent. The holder approves with the selected smart account, and its agent submits the sponsored FaithNet transaction. The attestor and subject on the registry are both the holder. Chat and the wallet can retrieve the public record by account. The statement stays in the vault.

## Operation

Use `pnpm install`, `pnpm test` and `pnpm typecheck` in this directory. `pnpm run deploy` deploys the private MCP vault then the A2A Worker. The public Agent Card advertises the deployed interface. [Agent Card](https://myorgwallet-a2a-faithnet.richardpedersen3.workers.dev/.well-known/agent-card.json)

The workspace reads FaithNet through `CHAIN_RPC_TOKEN`. Its chat delegate uses `AKCS_SIGNER_KEY_ID`, `DELEGATE_ADDRESS` and `AKCS_TOKEN`. The separate ES256 credential signer uses `ISSUER_KEY_ID` and `ISSUER_AKCS_TOKEN`. Both dedicated keys live in the FaithNet AKCS tenant. Renew their scoped workload credentials by March 7, 2027. The `ISSUANCE` service binding connects to the FaithNet agent runtime’s `MyOrgWalletIssuance` entry point, which independently checks the request and authorization before releasing signing evidence.

The reviewed release is in [releases/myorgwallet-agent.json](./releases/myorgwallet-agent.json). Publishing the kit stages it automatically. For operator recovery after verifying the digest against domain.json, use the command below. The private MCP tool `vault.release` validates that digest when serving the release. The custodian approves its assignment in Workspace setup.

```sh
digest=$(node -p "require('./domain.json').releaseDigest")
wrangler kv key put "release/$digest" --binding RECORDS --config vault.wrangler.toml --remote --path releases/myorgwallet-agent.json
```

For unattended publication with an already authenticated domain owner, `pnpm run domain:publish` accepts `SKILLS_SESSION_FILE` containing the current Skills session. It reads the pinned Skills revision by default. `pnpm run domain:check` verifies the public registry compilations.
