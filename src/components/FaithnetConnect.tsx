import { useEffect, useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { formatEther } from 'viem';
import { useFaithnetSession, type SmartAccount } from '../context/faithnetSession';
import { callSkill } from '../service/workspaceAgent';

function AccountDetails({ account, label }: { account: SmartAccount; label: string }) {
  const [balance, setBalance] = useState<string>();
  useEffect(() => {
    let active = true;
    callSkill<{ account: string; wei: string }>('myorgwallet.account.balance', { account: account.address })
      .then(({ wei }) => { if (active) setBalance(formatEther(BigInt(wei)) + ' ETH'); })
      .catch(() => { if (active) setBalance('Unavailable'); });
    return () => { active = false; };
  }, [account.address]);
  return <Box sx={{ textAlign: 'left', p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
    <Typography variant="subtitle2">{label}</Typography>
    {account.name && <Typography variant="h6">{account.name}</Typography>}
    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{account.address}</Typography>
    <Typography variant="body2">Balance · {balance ?? '…'}</Typography>
  </Box>;
}

export function FaithnetConnect({ onboarding = false }: { onboarding?: boolean }) {
  const { account, busy, error, start, refresh } = useFaithnetSession();

  return (
    <Stack spacing={2} alignItems="center">
      {account ? (
        <>
          <Box sx={{ display: 'grid', width: '100%', gap: 1.5 }}>
            <AccountDetails key={account.address} label="Personal smart account" account={account} />
            {account.organization && <AccountDetails key={account.organization.address} label="Organization smart account" account={account.organization} />}
          </Box>
          {account.organizationError ? (
            <Alert severity="warning" action={<Button disabled={busy} onClick={refresh}>Retry</Button>}>{account.organizationError}</Alert>
          ) : (
            <>
              {account.organizations.length === 0 && <Typography variant="body2">Your FaithNet Home has no linked organization yet.</Typography>}
              <Button onClick={() => start('org-create')} disabled={busy}>Connect an organization at Home</Button>
            </>
          )}
          <Button href={account.issuer} target="_blank" rel="noreferrer">Open FaithNet Home</Button>
        </>
      ) : (
        <>
          <Typography variant="body2">
            {onboarding ? 'Connect your FaithNet Home to use your personal and organization smart accounts.' :
              'Use your FaithNet Home identity to access MyOrgWallet.'}
          </Typography>
          <Button variant="contained" disabled={busy} onClick={() => start('site-login')}>
            {onboarding ? 'Onboard with FaithNet' : 'Connect with FaithNet'}
          </Button>
        </>
      )}
      {!account && error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
