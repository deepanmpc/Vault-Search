// Session hook. A missing provider is a setup bug, not a normal page state.
import { useContext } from 'react';
import { AuthContext } from '../context/authContext.js';

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
