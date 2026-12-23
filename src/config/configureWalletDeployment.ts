import {
  overrideDeployedEnvironment,
  PREFERRED_VERSION,
  type DeleGatorEnvironment,
} from '@metamask/delegation-toolkit';
import { faithnet } from './faithnet';

const deployment = import.meta.env.VITE_FAITHNET_DELEGATOR_ENVIRONMENT;
if (deployment) {
  const environment: DeleGatorEnvironment = JSON.parse(deployment);
  overrideDeployedEnvironment(faithnet.id, PREFERRED_VERSION, environment);
}
