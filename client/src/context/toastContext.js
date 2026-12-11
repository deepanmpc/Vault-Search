// Small context for transient messages; kept separate so hooks stay JSX-free.
import { createContext } from 'react';

export const ToastContext = createContext(null);
