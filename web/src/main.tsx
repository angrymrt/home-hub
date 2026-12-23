import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

// A long press on a touchscreen would otherwise open the browser's context menu.
window.addEventListener('contextmenu', (event) => event.preventDefault());

createRoot(document.getElementById('root')!).render(<App />);
