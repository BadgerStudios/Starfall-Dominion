export * from './types';
export * from './hulls';
export * from './modules';
export * from './world';
export * from './missions';
export * from './story';
export * from './activities';
export * from './wrecks';
export * from './reclamation';
export * from './profiles';
export * from './store';

/**
 * Content version. Bumped whenever definitions change in a way that could
 * invalidate a save. Saves record this and refuse to load across a mismatch
 * rather than silently misreading old data.
 */
export const CONTENT_VERSION = '0.14.0-store';
