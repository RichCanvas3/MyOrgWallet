import * as React from 'react';
import WelcomeModal from './WelcomeModal';
import type { Command } from "../models/Command";
import '../custom_styles.css';

interface WelcomePageProps {
  className: string;
  appCommand: (cmd: Command) => void;
}


const WelcomePage: React.FC<WelcomePageProps> = () => (
  <div className="custom welcome-page flex">
    <WelcomeModal />
  </div>
);

export default WelcomePage;
