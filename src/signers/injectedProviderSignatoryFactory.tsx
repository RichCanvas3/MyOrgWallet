import { createWalletClient, custom, toHex, type Address } from "viem";
import { ethers } from "ethers";

import {
  UnconfiguredSignatory,
  type SignatoryFactoryConfig,
  type SignatoryFactoryConfigurator,
} from "./SignatoryTypes";

export const createInjectedProviderSignatoryFactory: SignatoryFactoryConfigurator =
  (config: SignatoryFactoryConfig) => {

    const { chain } = config;
    const provider = (window as any).ethereum;

    if (!provider) {
      return UnconfiguredSignatory;
    }

    const login = async () => {
      const selectedNetwork = await provider.request({ method: "eth_chainId" });
      if (chain && parseInt(selectedNetwork) !== chain.id) {
        console.info("wrong chain selected, switching to: ", chain.id);
        try {
          await provider.request({
            method: "wallet_switchEthereumChain",
            params: [
              {
                chainId: toHex(chain.id),
              },
            ],
          });
        } catch (switchError: any) {
          // If the network doesn't exist (error code 4902), add it
          if (switchError.code === 4902) {
            console.info("Chain not found, adding to MetaMask");
            
            await provider.request({
              method: "wallet_addEthereumChain",
              params: [{
                chainId: toHex(chain.id),
                chainName: chain.name,
                nativeCurrency: chain.nativeCurrency,
                rpcUrls: [...chain.rpcUrls.default.http],
                ...(chain.blockExplorers && { blockExplorerUrls: [chain.blockExplorers.default.url] }),
              }],
            });
            await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(chain.id) }] });
          } else {
            throw switchError;
          }
        }
      }

      const [owner] = (await provider.request({
        method: "eth_requestAccounts",
      })) as Address[];

      const walletClient = createWalletClient({
        chain,
        transport: custom(provider),
        account: owner,
      });

      // Create ethers signer from MetaMask provider
      const ethersProvider = new ethers.BrowserProvider(provider);
      const signer = await ethersProvider.getSigner();

      return {
        owner,
        signatory: { 
          walletClient,
          signer
        },
      };
    };

    const logout = async () => {
      // For MetaMask, the actual disconnect is handled by wagmi's useDisconnect in the wallet context
      console.info("MetaMask logout - handled by wagmi disconnect in wallet context");
    };

    return { 
      login, 
      logout,
      canLogout: () => true 
    };
  };
