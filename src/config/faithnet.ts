import { defineChain } from 'viem';

// FaithNet reads go through the MyOrgWallet workspace agent. Legacy wallet screens still name an RPC URL.
export const faithnetRpcUrl: string = import.meta.env.VITE_FAITHNET_RPC_URL || 'https://rpc.faithnet.io/';
const explorer: string | undefined = import.meta.env.VITE_FAITHNET_EXPLORER_URL;

export const faithnet = defineChain({
  id: 34348,
  name: 'FaithNet',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [faithnetRpcUrl] } },
  ...(explorer && { blockExplorers: { default: { name: 'FaithNet Explorer', url: explorer } } }),
});

// Legacy ERC-4337 operations need MyOrgWallet-compatible contracts deployed on FaithNet.
export const hasWalletDeployment = Boolean(
  import.meta.env.VITE_FAITHNET_DELEGATOR_ENVIRONMENT &&
  import.meta.env.VITE_FAITHNET_BUNDLER_URL &&
  import.meta.env.VITE_FAITHNET_EAS_CONTRACT_ADDRESS,
);
