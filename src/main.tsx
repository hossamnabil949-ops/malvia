import { createRoot } from 'react-dom/client';
import SupermarketApp from './SupermarketApp';
import './index.css';

// This branch intentionally boots only the isolated Supermarket shell.
// Do not import the Auto Parts App, its tenant/license/session services,
// or its service worker from this product entry point.
createRoot(document.getElementById('root')!).render(<SupermarketApp />);
