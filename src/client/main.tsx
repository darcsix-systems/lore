import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import 'katex/dist/katex.min.css';      // font-face rules must live in the main document, not a shadow root
import './app.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { FollowView } from './FollowView.tsx';

// `/follow` is the page `lore lsp` opens for an editor; everything else is the app.
createRoot(document.getElementById('root')!).render(location.pathname === '/follow' ? <FollowView /> : <App />);
