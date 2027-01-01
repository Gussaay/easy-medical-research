// Firebase web config for project easy-medical-research.
// The apiKey here is a public project identifier, not a secret;
// access control comes from Firebase rules + App Check.
import { initializeApp } from 'firebase/app';

export const firebaseConfig = {
  apiKey: 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU',
  authDomain: 'easy-medical-research.firebaseapp.com',
  projectId: 'easy-medical-research',
  storageBucket: 'easy-medical-research.firebasestorage.app',
  messagingSenderId: '897655893337',
  appId: '1:897655893337:web:be07fc465ad00268e47048',
  measurementId: 'G-YW921JCEWB',
};

let app = null;
export function firebaseApp() {
  if (!app) app = initializeApp(import.meta.env?.VITE_FIREBASE_EMULATOR
    ? { apiKey: 'demo-local-key', authDomain: 'localhost', projectId: 'demo-era', appId: 'demo-era' }
    : firebaseConfig);
  return app;
}
