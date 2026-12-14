import { createRoot } from 'react-dom/client';
import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/600.css';
import '@fontsource/fraunces/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './ui/theme.css';
import './ui/table.css';
import './ui/lobby.css';
import './ui/ledger.css';
import './ui/workshop.css';
import './ui/day.css';
import './ui/admin.css';
import { App } from './App';
import { useStore } from './store';

// Handy for debugging and the end-to-end tests. The server is authoritative, so this grants nothing.
(window as unknown as { toomanytabs: unknown }).toomanytabs = { store: useStore };

createRoot(document.getElementById('root')!).render(<App />);
