import { createRoot } from 'react-dom/client';

import { App } from './App';
import './styles.css';

// No StrictMode: its double effects would start two authenticator set-ups at once
createRoot(document.getElementById('root')!).render(<App />);
