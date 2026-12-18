import * as React from 'react';
import {useEffect, useState} from 'react';


import { Typography, Button, Box } from "@mui/material";
import { useWallectConnectContext } from "../context/walletConnectContext";

import { Navigate, useNavigate } from "react-router-dom";
import { BuildingOfficeIcon, WalletIcon, ArrowRightCircleIcon, UserGroupIcon } from "@heroicons/react/24/outline";

import {RPC_URL} from "../config";
import { FaithnetConnect } from "./FaithnetConnect";
import { useFaithnetSession } from "../context/faithnetSession";
import { hasWalletDeployment } from "../config/faithnet";
import { createInjectedProviderSignatoryFactory } from "../signers/injectedProviderSignatoryFactory";
import { NotificationService } from "../service/NotificationService";

interface HomePageProps {
  className: string;
}

const HomePage: React.FC<HomePageProps> = ({className}) => {

  const navigate = useNavigate();
  const {account, error} = useFaithnetSession();
  const [isLoading, setIsLoading] = useState(false);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [hasAttemptedConnection, setHasAttemptedConnection] = useState(false);

  const { chain, connect, signatory, isIndividualConnected, orgDid, indivDid, isConnectionComplete, setSelectedSignatoryFactoryName } = useWallectConnectContext();

  useEffect(() => {


    // if wallet is defined and we have not defined smart wallet
    //if (isConnected && isIndividualConnected && orgDid && indivDid && !location.pathname.startsWith('/readme')) {
    if (isIndividualConnected && orgDid && indivDid && signatory) {
      setIsLoading(false); // Clear loading state when navigation happens
      setConnectionFailed(false); // Reset connection failed state
      setHasAttemptedConnection(false); // Reset connection attempt state

      // Show success message when user successfully reconnects
      NotificationService.handleSuccess("Wallet reconnected successfully! Welcome back.");

      navigate('/chat/')
    } else if (isConnectionComplete && !isIndividualConnected && hasAttemptedConnection) {
      // Connection process is complete but no accounts found, and user attempted connection
      setIsLoading(false);
      setConnectionFailed(true); // Set connection failed state
    }
  }, [isConnectionComplete, isIndividualConnected, orgDid, indivDid,  hasAttemptedConnection, signatory]);

  const handleConnect = async () => {
    setIsLoading(true);
    setHasAttemptedConnection(true); // Mark that user has attempted connection
    setConnectionFailed(false); // Reset connection failed state

    try {
      if (!chain) {
        throw new Error('Chain not available');
      }

      const factory = createInjectedProviderSignatoryFactory({chain, rpcUrl: RPC_URL});
      const credentials = await factory.login();
      setSelectedSignatoryFactoryName('injectedProviderSignatoryFactory');
      await connect(credentials.owner, credentials.signatory, '', '', '');
    } catch (error) {
      NotificationService.handleError(error instanceof Error ? error.message : 'Wallet connection failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleWelcome = async () => {
    try {
      navigate("/welcome")
    } catch (error) {
      console.error("Welcome Page Connection Failed: ", error)
    }
  };

  const handleLearnMore = async () => {
    try {
      navigate("/aboutus")
    } catch (error) {
      console.error("About Us Page Connection Failed: ", error)
    }
  };

  const handleOrg = async () => {
    try {
      navigate("/organizations")
    } catch (error) {
      console.error("Wallet connection failed:", error);
    }
  };

  if (account?.organization && !error) return <Navigate to="/chat/" replace />;
  if (account) {
    return <Box sx={{maxWidth:640, margin:'3rem auto', padding:3}}>
      <Typography variant="h4" align="center" gutterBottom>My wallet</Typography>
      <FaithnetConnect />
    </Box>;
  }

  return (
    <Box
      sx={{
        position: 'relative',
        minHeight: '100%',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'white',
        flexDirection: 'column',
        p: 2,
        gap: 4
      }}
    >

      {/* Wallet & About Us Container */}

      {/* <Box
        sx={{
          bgcolor: 'background.default',
          height: '250px',
          width: '100%',
          maxWidth: 800,
          padding: '20px',
          boxShadow: 3,
          borderRadius: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          justifyContent: 'center',
          alignItems: 'center',
          p: 3
        }}
      >

        <WalletIcon className="organization-icon" stroke="#2563EB" />

        <Typography variant="h6" color="text.primary" sx={{ fontWeight: 'bold' }}>
          Wallet
        </Typography>

        <Typography variant="subtitle2" color="var(--dark-gray-7)">
          Connect your personal and organization smart accounts from FaithNet Home.
        </Typography>

        <Box
          sx={{
            display: 'flex',
            flexDirection: 'row',
            gap: 2,
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <Button className="solid" variant="contained" size="large" onClick={handleWelcome}>
            Get Started
          </Button>

          <Button className="outlined" variant="outlined" size="large" onClick={handleLearnMore}>
            About Us
          </Button>
        </Box>
      </Box> */}

      {/* Currently Being Edited */}

      <Box
        sx={{
          maxWidth: 800,
          width: '100%',
          height: '250px',
          p: 3,
          boxShadow: 3,
          borderRadius: 2,
          display: 'flex',
          gap: 3,
          justifyContent: 'center',
        }}
      >

        {/* Wallet */}

        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >

          <WalletIcon className="organization-icon" stroke="#2563EB" />

          <Typography variant="h6" color="text.primary" sx={{ fontWeight: 'bold' }}>
            Wallet
          </Typography>

          <Typography variant="subtitle2" color="var(--dark-gray-7)">
            Connect your personal and organization smart accounts from FaithNet Home.
          </Typography>

          <Button className="solid" variant="contained" size="large" onClick={handleWelcome}>
            Get Started
          </Button>
        </Box>

        {/* About Us */}

        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >

          <UserGroupIcon className="organization-icon" stroke="#2563EB" />

          <Typography variant="h6" color="text.primary" sx={{ fontWeight: 'bold' }}>
            About Us
          </Typography>

          <Typography variant="subtitle2" color="var(--dark-gray-7)">
            Learn more about who we are and what we do.
          </Typography>

          <Button className="outlined" variant="outlined" size="large" onClick={handleLearnMore}>
             About Us
          </Button>
        </Box>
      </Box>

      {/* Log In & Organizations/Leaders Container */}

      <Box
        sx={{
          maxWidth: 800,
          width: '100%',
          minHeight: '250px',
          p: 3,
          boxShadow: 3,
          borderRadius: 2,
          display: 'flex',
          gap: 3,
          justifyContent: 'center',
        }}
      >

        {/* Log In */}

        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >

          <ArrowRightCircleIcon className="organization-icon" stroke="#2563EB" />

          <Typography variant="h6" color="text.primary" sx={{ fontWeight: 'bold' }}>
            Log In
          </Typography>

          <FaithnetConnect />
          {hasWalletDeployment && <Button onClick={handleConnect} disabled={isLoading}>Connect signing wallet</Button>}

          {connectionFailed && (
            <Box sx={{ mt: 2, p: 2, bgcolor: '#fff3cd', border: '1px solid #ffeaa7', borderRadius: 1 }}>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                Connection failed. No existing organization found for this wallet.
              </Typography>
              <Button
                variant="outlined"
                size="small"
                onClick={() => navigate('/welcome/')}
                sx={{ borderColor: '#48ba2f', color: '#48ba2f', '&:hover': { borderColor: '#3a9a25', color: '#3a9a25' } }}
              >
                Get Started
              </Button>
            </Box>
          )}
        </Box>

        {/* Organizations and Leaders */}

        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >

          <BuildingOfficeIcon className="organization-icon" stroke="#2563EB" />

          <Typography variant="h6" color="text.primary" sx={{ fontWeight: 'bold' }}>
            Organizations
          </Typography>

          <Typography variant="subtitle2" color="var(--dark-gray-7)">
            View all organizational and individual smart wallets.
          </Typography>

          <Button className="outlined" variant="outlined" size="large" onClick={handleOrg}>
             View All
          </Button>
        </Box>
      </Box>

    </Box>

  );
};

export default HomePage;