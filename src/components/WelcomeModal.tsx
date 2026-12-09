import * as React from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  Card,
  CardContent,
  Button,
  TextField,
  Typography,
  Divider,
  Box,
  Fade,
  Snackbar,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from '@mui/material';
import { Check, ArrowForward, ArrowBack } from '@mui/icons-material';
import { useWallectConnectContext } from "../context/walletConnectContext";

import { FaithnetConnect } from "./FaithnetConnect";
import { hasWalletDeployment } from "../config/faithnet";
import { createInjectedProviderSignatoryFactory } from "../signers/injectedProviderSignatoryFactory";


import '../custom_styles.css'
import { RPC_URL } from '../config';


interface Step {
  id: number;
  title: string;
  isCompleted: boolean;
  isActive: boolean;
}

const WelcomeModal: React.FC = () => {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(1);
  const [organizationName, setOrganizationName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [showEmailVerification, setShowEmailVerification] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMetaMaskConnecting, setIsMetaMaskConnecting] = useState(false);
  const [toast, setToast] = useState({ open: false, message: '', severity: 'info' as 'info' | 'success' | 'error' });
  const [connectedSignatory, setConnectedSignatory] = useState<any>(null);
  const [connectedOwner, setConnectedOwner] = useState<string>('');

  const { chain, connect, setIndivAndOrgInfo, setOrgNameValue, setOrgDidValue, checkIfDIDBlacklisted, setSelectedSignatoryFactoryName } = useWallectConnectContext();

  const steps: Step[] = [
    { id: 1, title: 'Connect', isActive: currentStep === 1, isCompleted: currentStep > 1 },
    { id: 2, title: 'Your Name', isActive: currentStep === 2, isCompleted: currentStep > 2 },
    { id: 3, title: 'Your Email', isActive: currentStep === 3, isCompleted: currentStep > 3 },
    { id: 4, title: 'Your Org Name', isActive: currentStep === 4, isCompleted: currentStep > 4 },
  ];

  const handleToast = (message: string, severity: 'info' | 'success' | 'error' = 'info') => {
    setToast({ open: true, message, severity });
  };
  const handleCloseToast = () => setToast(t => ({ ...t, open: false }));

  const sendVerificationEmail = async () => {
    if (!email.trim() || !email.includes('@')) {
      handleToast('Please enter a valid email address.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await axios.post(`${import.meta.env.VITE_API_URL}/send-verification-email`, { email });
      setShowEmailVerification(true);
      handleToast('Verification code sent to your email.', 'success');
    } catch (err: any) {
      handleToast(err.response?.data?.error || 'Failed to send verification code.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const verifyCode = async () => {
    if (!verificationCode.trim()) {
      handleToast('Please enter the verification code.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await axios.post(`${import.meta.env.VITE_API_URL}/verify-code`, { email, code: verificationCode });
      handleToast('Email verified successfully!', 'success');
      setShowEmailVerification(false);
      setVerificationCode('');
      setCurrentStep(4);
    } catch (err: any) {
      handleToast(err.response?.data?.error || 'Invalid verification code.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConnectWallet = async () => {
    setIsMetaMaskConnecting(true);
    try {
      const factory = createInjectedProviderSignatoryFactory({chain, rpcUrl: RPC_URL});
      const credentials = await factory.login();
      setSelectedSignatoryFactoryName('injectedProviderSignatoryFactory');
      setConnectedSignatory(credentials.signatory);
      setConnectedOwner(credentials.owner);
      setCurrentStep(2);
    } catch (err) {
      handleToast(err instanceof Error ? err.message : 'Could not connect the signing wallet.', 'error');
    } finally {
      setIsMetaMaskConnecting(false);
    }
  };

  const handleNextStep = async () => {


    // Step 1: Connect wallet (handled by handleConnectWallet)
    if (currentStep === 1) {
      await handleConnectWallet();
      return;
    }

    // Step 2: full name
    if (currentStep === 2) {
      if (!fullName.trim()) {
        handleToast('Please enter your name.', 'error');
        return;
      }
      setCurrentStep(3);
      return;
    }

    // Step 3: Email verification (only for MetaMask)
    if (currentStep === 3) {
      await sendVerificationEmail();
      return;
    }

    // Step 4: organization name
    if (currentStep === 4) {
      if (!organizationName.trim()) {
        handleToast('Please enter your organization name.', 'error');
        return;
      }

      try {
        // Set organization name
        setOrgNameValue(organizationName);
        
        // Call connect function with the collected information
        if (connectedSignatory && connectedOwner) {
          await connect(connectedOwner, connectedSignatory, organizationName, fullName, email);
        } else if (connectedOwner) {
          // For MetaMask, we need to create a signatory object
          // This will be handled by the injected provider signatory factory
          await connect(connectedOwner, null, organizationName, fullName, email);
        }
        
        // Set the individual and org info
        await setIndivAndOrgInfo(fullName, organizationName, email);

        // Navigate to setup page
        navigate('/setup');
      } catch (error) {
        console.error('Error completing setup:', error);
        handleToast('Failed to complete setup. Please try again.', 'error');
      }
    }
  };

  const handlePreviousStep = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  return (
    <Box className="custom" sx={{ 
      minHeight: '100vh', 
      width: '100%', 
      display: 'flex', 
      alignItems: 'center', 
      justifyContent: 'center', 
      p: 2, 
      bgcolor: 'background.default' 
    }}>
      <Card sx={{ 
        maxWidth: 600, 
        width: '100%', 
        p: 3, 
        boxShadow: 3, 
        borderRadius: 2 
      }}>
        <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Typography variant="h4" align="center">Welcome to MyOrgWallet</Typography>
          <FaithnetConnect onboarding />
          {hasWalletDeployment && <>
              {/* Step Indicator */}
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {steps.map((step, idx) => (
                  <React.Fragment key={step.id}>
                    <Box
                      sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        width: 80,
                      }}
                    >
                      {/* circle */}
                      <Box
                        sx={{
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          border: '2px solid',
                          borderColor: step.isCompleted || step.isActive ? 'primary.main' : 'grey.300',
                          bgcolor: step.isCompleted ? 'primary.main' : 'transparent',
                          color: step.isCompleted ? 'white' : step.isActive ? 'primary.main' : 'grey.500',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {step.isCompleted ? <Check fontSize="small" /> : step.id}
                      </Box>
                      {/* label */}
                      <Typography
                        variant="caption"
                        sx={{
                          mt: 1,
                          textAlign: 'center',
                          color: step.isActive || step.isCompleted ? 'primary.main' : 'grey.500',
                        }}
                      >
                        {step.title}
                      </Typography>
                    </Box>
                    {/* connector */}
                    {idx < steps.length - 1 && (
                      <Box
                        sx={{
                          flex: 1,
                          height: 2,
                          mx: 1,
                          bgcolor:
                            steps[idx + 1].isActive || steps[idx + 1].isCompleted
                              ? 'primary.main'
                              : 'grey.300',
                        }}
                      />
                    )}
                  </React.Fragment>
                ))}
              </Box>

              <Divider />

              {/* Step content */}
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {currentStep === 1 && (
                  <Fade in>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <Typography variant="h6">Set up with a FaithNet signing wallet</Typography>
                    </Box>
                  </Fade>
                )}

                {currentStep === 2 && (
                  <Fade in>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <Typography>Your full name</Typography>
                      <TextField 
                        fullWidth 
                        placeholder="Jane Doe" 
                        value={fullName} 
                        onChange={e => setFullName(e.target.value)}


                      />
                    </Box>
                  </Fade>
                )}

                {currentStep === 3 && (
                  <Fade in>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <Typography>Your email at organization</Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        We'll send a verification code to this email address.
                      </Typography>
                      <TextField
                        fullWidth
                        type="email"
                        placeholder="you@organization.com"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        disabled={isSubmitting}

                      />
                      {isSubmitting && (
                        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
                          <Typography variant="body2" color="text.secondary">
                            Sending verification code...
                          </Typography>
                        </Box>
                      )}
                    </Box>
                  </Fade>
                )}

                {currentStep === 4 && (
                  <Fade in>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <Typography>Your organization name</Typography>
                      <TextField 
                        fullWidth 
                        placeholder="Acme Corp" 
                        value={organizationName} 
                        onChange={e => setOrganizationName(e.target.value)} 
                      />
                    </Box>
                  </Fade>
                )}


              </Box>

          {/* Action Area */}
          <Box sx={{ textAlign: 'center', mt: 2 }}>
            <Typography variant="body1">{`Step ${currentStep}: ${steps[currentStep - 1]?.title}`}</Typography>
            <Button
              className="solid"
              variant="contained"
              onClick={handleNextStep}
              disabled={
                (currentStep === 2 && !fullName.trim()) ||
                (currentStep === 3 && !email.trim()) ||
                (currentStep === 4 && !organizationName.trim()) ||
                isSubmitting ||
                isMetaMaskConnecting
              }
              sx={{ mt: 2 }}
            >
              {isSubmitting || isMetaMaskConnecting ? 'Processing...' : (currentStep === 4 ? 'Complete Setup' : 'Next')}
            </Button>
          </Box>

              {/* Back & (implicit) Next */}
              <Box sx={{ display: 'flex', justifyContent: 'flex-start', pt: 2 }}>
                {currentStep > 1 && (
                  <Button
                    className="outlined"
                    variant="outlined"
                    startIcon={<ArrowBack />}
                    onClick={handlePreviousStep}
                  >
                    Back
                  </Button>
                )}
              </Box>
          </>}

          {/* Email verification dialog */}
          <Dialog open={showEmailVerification} onClose={() => setShowEmailVerification(false)}>
            <DialogTitle>Verify Your Email</DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ mb: 2 }}>
                We've sent a verification code to {email}. Please enter it below.
              </Typography>
              <TextField
                fullWidth
                label="Verification Code"
                value={verificationCode}
                onChange={e => setVerificationCode(e.target.value)}
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setShowEmailVerification(false)}>Cancel</Button>
              <Button onClick={verifyCode} disabled={isSubmitting || !verificationCode.trim()}>
                Verify
              </Button>
            </DialogActions>
          </Dialog>
        </CardContent>
      </Card>

      {/* Toast */}
      <Snackbar
        open={toast.open}
        autoHideDuration={6000}
        onClose={handleCloseToast}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert onClose={handleCloseToast} severity={toast.severity} sx={{ width: '100%' }}>
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default WelcomeModal;
