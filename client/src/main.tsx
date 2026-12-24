import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initConnection } from './connection';
import './style.css';

initConnection();
createRoot(document.getElementById('root')!).render(<App />);
