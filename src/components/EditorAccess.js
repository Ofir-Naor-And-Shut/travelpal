import { createContext, useContext } from 'react';

// Only itinerary edits are locked. Navigation, document management and
// account actions share the same screen and stay interactive.
export const EditorReadOnly = createContext(false);
export const useEditorReadOnly = () => useContext(EditorReadOnly);
