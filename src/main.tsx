import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerServiceWorker } from './lib/pwa';
import './index.css';
import './games/games.css';
import './casino/casino.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');

registerServiceWorker();

createRoot(container).render(<App />);
