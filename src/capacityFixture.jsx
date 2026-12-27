import { createRoot } from 'react-dom/client';
import ShareModal from './components/ShareModal.jsx';
createRoot(document.body.appendChild(document.createElement('div'))).render(<ShareModal trip={{id:'test'}} />);
