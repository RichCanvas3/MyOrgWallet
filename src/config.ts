import { faithnet, faithnetRpcUrl } from "./config/faithnet";



export const OPENAI_API_KEY: string = import.meta.env.VITE_OPENAI_API_KEY;
export const OPENAI_DEFAULT_MODEL: string = import.meta.env.VITE_DEFAULT_MODEL;
export const OPENAI_DEFAULT_SYSTEM_PROMPT: string = import.meta.env.VITE_DEFAULT_SYSTEM_PROMPT;
export const OPENAI_DEFAULT_ASSISTANT_PROMPT: string = import.meta.env.VITE_DEFAULT_ASSISTANT_PROMPT;
export const ISSUER_PRIVATE_KEY: string = import.meta.env.VITE_ISSUER_EOA_PRIVATE_KEY;

export const BUNDLER_URL: string = import.meta.env.VITE_FAITHNET_BUNDLER_URL;
export const PAYMASTER_URL: string = import.meta.env.VITE_FAITHNET_PAYMASTER_URL;
export const X_CLIENT_ID: string = import.meta.env.VITE_X_CLIENT_ID;
export const LINKEDIN_CLIENT_ID: string = import.meta.env.VITE_LINKEDIN_CLIENT_ID;
export const SHOPIFY_CLIENT_ID: string = import.meta.env.VITE_SHOPIFY_CLIENT_ID;

export const ETHERSCAN_API_KEY: string = import.meta.env.VITE_ETHERSCAN_API_KEY;
export const ETHERSCAN_URL: string = import.meta.env.VITE_FAITHNET_EXPLORER_URL;
export const EAS_URL: string = import.meta.env.VITE_FAITHNET_EAS_URL;
export const EAS_AUTH_TOKEN: string = import.meta.env.VITE_EAS_AUTH_TOKEN;
export const EAS_CONTRACT_ADDRESS: string = import.meta.env.VITE_FAITHNET_EAS_CONTRACT_ADDRESS;

export const CHAIN_NAME: string = faithnet.name;
export const CHAIN_ID: number = faithnet.id;

export const RPC_URL: string = faithnetRpcUrl;
export const ETHERUM_RPC_URL: string = import.meta.env.VITE_ETHEREUM_RPC_URL;
export const OPTIMISM_RPC_URL: string = import.meta.env.VITE_OPTIMISM_RPC_URL;
export const SEPOLIA_RPC_URL: string = import.meta.env.VITE_SEPOLIA_RPC_URL;
export const LINEA_RPC_URL: string = import.meta.env.VITE_LINEA_RPC_URL;
export const OPTIMISM_SEPOLIA_RPC_URL: string = import.meta.env.VITE_OPTIMISM_SEPOLIA_RPC_URL;
export const LINEA_SEPOLIA_RPC_URL: string = import.meta.env.VITE_LINEA_SEPOLIA_RPC_URL;
export const BASE_SEPOLIA_RPC_URL: string = import.meta.env.VITE_BASE_SEPOLIA_RPC_URL;

export const ETHERUM_BUNDLER_URL: string = import.meta.env.VITE_ETHERUM_BUNDLER_URL;
export const OPTIMISM_BUNDLER_URL: string = import.meta.env.VITE_OPTIMISM_BUNDLER_URL;
export const LINEA_BUNDLER_URL: string = import.meta.env.VITE_LINEA_BUNDLER_URL;
export const SEPOLIA_BUNDLER_URL: string = import.meta.env.VITE_SEPOLIA_BUNDLER_URL;
export const OPTIMISM_SEPOLIA_BUNDLER_URL: string = import.meta.env.VITE_OPTIMISM_SEPOLIA_BUNDLER_URL;
export const LINEA_SEPOLIA_BUNDLER_URL: string = import.meta.env.VITE_LINEA_SEPOLIA_BUNDLER_URL;
export const BASE_SEPOLIA_BUNDLER_URL: string = import.meta.env.VITE_BASE_SEPOLIA_BUNDLER_URL;


export const CIRCLE_API_KEY: string = import.meta.env.VITE_CIRCLE_API_KEY;
export const CIRCLE_WALLET_API_KEY: string = import.meta.env.VITE_CIRCLE_WALLET_API_KEY;
export const CIRCLE_WALLET_ENTITY_SECRET: string = import.meta.env.VITE_CIRCLE_WALLET_ENTITY_SECRET;

export const LANGCHAIN_API_KEY: string = import.meta.env.VITE_LANGCHAIN_API_KEY;

// ENS Configuration
export const ENS_PRIVATE_KEY: string = import.meta.env.VITE_ENS_PRIVATE_KEY;
export const ENS_NAME: string = import.meta.env.VITE_ENS_NAME;
