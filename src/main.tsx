import { createRoot } from 'react-dom/client';
import SettlementApp from './SettlementApp';
import CloudEntry from './CloudEntry';
import { ErrorBoundary } from './components/settlement/ErrorBoundary';
import './index.css';
import './settlement.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {__BAZE_CLOUD__ ? <CloudEntry /> : <SettlementApp />}
  </ErrorBoundary>
);
