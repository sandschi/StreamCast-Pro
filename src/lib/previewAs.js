'use client';

import { useSyncExternalStore } from 'react';

// "Preview as" lets the master admin look at the dashboard the way a viewer, a guest mod or a singer sees it, and at
// the Delete-account dialog with sample data. It only switches what is drawn; no role, permission or row changes.
//
// It exists for testing the Beta, so it is limited to the Beta host (and localhost for development). Production
// (overlay.sandschi.xyz) never matches. NEXT_PUBLIC_ENABLE_PREVIEW_AS=1 turns it on for another test deployment.
const PREVIEW_HOSTS = new Set(['betaoverlay.sandschi.xyz', 'localhost', '127.0.0.1']);

export function isPreviewHost(hostname) {
    return PREVIEW_HOSTS.has(hostname);
}

const subscribe = () => () => { };
const clientSnapshot = () => process.env.NEXT_PUBLIC_ENABLE_PREVIEW_AS === '1' || isPreviewHost(window.location.hostname);

// The server render is always false, so nothing is rendered (or flashes) in production before hydration.
export function usePreviewAllowed() {
    return useSyncExternalStore(subscribe, clientSnapshot, () => false);
}

export const PREVIEW_ROLES = {
    viewer: { role: 'viewer', label: 'Viewer' },
    mod: { role: 'mod', label: 'Guest mod' },
    singer: { role: 'singer', label: 'Singer' },
};

// Example rows for the singer view, so Requests For You and the duet panels have something to show.
export function previewKaraokeRequests(uid) {
    return [
        { id: 'preview-req', kind: 'song', status: 'pending', title: 'Don\'t Stop Me Now · Queen', requestedByName: 'chatfriend42', requestedBy: 'preview-a', targetSingerUid: uid },
        { id: 'preview-public', kind: 'song', status: 'public', title: 'Mr. Brightside · The Killers', requestedByName: 'viewer_anna', requestedBy: 'preview-b', targetSingerUid: null },
        { id: 'preview-duet-in', kind: 'duet', status: 'pending', title: 'Shallow · Lady Gaga & Bradley Cooper', requestedByName: 'duetbuddy', requestedBy: 'preview-c', targetSingerUid: uid },
        { id: 'preview-duet-out', kind: 'duet', status: 'pending', title: 'Islands in the Stream · Dolly & Kenny', requestedByName: 'sandschi', requestedBy: uid, targetSingerUid: 'preview-d' },
        { id: 'preview-duet-no', kind: 'duet', status: 'declined', title: 'Under Pressure · Queen & Bowie', requestedByName: 'sandschi', requestedBy: uid, targetSingerUid: 'preview-e' },
    ];
}
