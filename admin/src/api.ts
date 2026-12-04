import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut as fbSignOut } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { usernameToEmail } from './accounts';

export interface Row {
  uid: string;
  name: string;
  role: 'admin' | 'member';
  files: number;
  folders: number;
  bytes: number;
}

// What the screens need from the backend. The screens take this as a prop, so their tests can
// hand in a stand-in, and the real one below is exercised against the emulators.
export interface Api {
  signIn(username: string, password: string): Promise<{ uid: string; admin: boolean }>;
  signOut(): Promise<void>;
  claimFirstAdmin(): Promise<void>;
  summary(): Promise<Row[]>;
  setRole(uid: string, role: 'admin' | 'member'): Promise<void>;
}

const env = import.meta.env;

export function createApi(): Api {
  const useEmulators = !!env.VITE_USE_EMULATORS;
  const app = initializeApp({
    apiKey: useEmulators ? 'demo-api-key' : env.VITE_FIREBASE_API_KEY,
    appId: env.VITE_FIREBASE_APP_ID,
    projectId: useEmulators ? 'demo-honeyos' : env.VITE_FIREBASE_PROJECT_ID,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  });
  const auth = getAuth(app);
  const functions = getFunctions(app);
  if (useEmulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  const call = <T, R>(name: string, data?: T) => httpsCallable<T, R>(functions, name)(data as T).then((r) => r.data);

  return {
    async signIn(username, password) {
      const cred = await signInWithEmailAndPassword(auth, usernameToEmail(username), password);
      // A role set a moment ago is in the token only after a refresh, so force one.
      const token = await cred.user.getIdTokenResult(true);
      return { uid: cred.user.uid, admin: token.claims.role === 'admin' };
    },
    signOut: () => fbSignOut(auth),
    async claimFirstAdmin() {
      await call('claimFirstAdmin');
      await auth.currentUser?.getIdToken(true);
    },
    async summary() {
      const out = await call<void, { rows: Row[] }>('adminSummary');
      return out.rows;
    },
    async setRole(uid, role) {
      await call('setUserRole', { uid, role });
    },
  };
}
