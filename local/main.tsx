import { createRoot } from 'react-dom/client';
import Page from '../app/page';
import '../app/globals.css';

// mount the same scan page for the local windows release
const root = document.getElementById('root');
if (!root) throw new Error('The app container is missing.');
createRoot(root).render(<Page />);


