/**
 * Typed client barrel for Video Studio Desktop Workspace Daemon (`workspace_server.py`)
 * and Electron macOS native preload bridge (`window.vstudioDesktop`).
 * Split into `api/{workspaceTypes,editorAndMediaTypes,client}.ts` for targeted reads.
 */
export * from './api/workspaceTypes';
export * from './api/editorAndMediaTypes';
export * from './api/client';
