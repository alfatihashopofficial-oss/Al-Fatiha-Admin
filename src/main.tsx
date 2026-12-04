import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installApiBaseFetchRouter} from './utils/apiBase';

installApiBaseFetchRouter();

createRoot(document.getElementById('root')!).render(<App />);
