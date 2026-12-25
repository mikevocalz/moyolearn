import type { Plugin } from 'vite';

/** Resolve `react-native` to the Tron web host for files inside node_modules/@nyc-tron/**. */
export declare function tronHost(): Plugin;
export default tronHost;
