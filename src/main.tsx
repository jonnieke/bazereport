import {createRoot} from 'react-dom/client';
import App from './SettlementApp.tsx';
import CloudEntry from './CloudEntry';
import './index.css';
import './settlement.css';

createRoot(document.getElementById('root')!).render(__BAZE_CLOUD__ ? <CloudEntry/> : <App />);
