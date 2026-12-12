'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import posthog from 'posthog-js';

const AuthContext = createContext();

// How long the initial "loading" state may last before the UI is told the connection is slow (see `slow` below).
const SLOW_AFTER_MS = 6000;

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [userData, setUserData] = useState(null);
    const [twitchToken, setTwitchToken] = useState(null);
    const [isMasterAdmin, setIsMasterAdmin] = useState(false);
    const [loading, setLoading] = useState(true);
    const [slowTimerFired, setSlowTimerFired] = useState(false);
    // The profile sync below (users row, admin claim, Twitch token) runs once per signed-in user per page load. Later
    // onAuthStateChange events for the same user (TOKEN_REFRESHED every hour, SIGNED_IN again when a tab regains focus,
    // the event refreshSession() itself fires) only carry a newer token, so they take a cheap path instead of
    // re-running every request - during a server stall those repeated runs were what piled up. `syncedUid` is the
    // user whose sync has started, `syncing` says it is still running.
    const syncedUid = useRef(null);
    const syncing = useRef(false);

    // While the first session check is still pending after a few seconds, the UI can say so instead of showing a bare
    // spinner. Nothing here ever signs anybody out: a slow or failing request never clears the stored session.
    useEffect(() => {
        if (!loading) return;
        const id = setTimeout(() => setSlowTimerFired(true), SLOW_AFTER_MS);
        return () => clearTimeout(id);
    }, [loading]);

    useEffect(() => {
        if (!supabase) {
            setTimeout(() => setLoading(false), 0);
            return;
        }

        // Fire-and-forget part of the sync: nothing on screen waits for these, so they must not hold the loading
        // state while the server is slow.
        const resolveTwitchToken = async (session) => {
            // Resolve the Twitch token (private, encrypted at rest - see /api/twitch-token). RLS denies the client any
            // access to private_twitch_tokens at all, so this route (service-role backed) is the only way back.
            try {
                const tokenRes = await fetch('/api/twitch-token', {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                });
                const tokenJson = await tokenRes.json();
                if (tokenJson.accessToken) setTwitchToken(tokenJson.accessToken);
            } catch (e) {
                console.error('Error resolving Twitch token:', e);
            }
        };

        const storeProviderToken = async (session) => {
            // The Twitch OAuth provider token is only present on the SIGNED_IN event right after a fresh redirect back
            // from Twitch, not on later session restores/refreshes.
            setTwitchToken(session.provider_token);
            try {
                await fetch('/api/twitch-token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                    body: JSON.stringify({ accessToken: session.provider_token }),
                });
            } catch (e) {
                console.error('Error storing Twitch token:', e);
            }
        };

        const notifySignup = async (currentUser, upsertData, twitchUsername, status) => {
            try {
                await fetch('/api/notify-signup', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        userId: currentUser.id,
                        userData: {
                            twitchUsername,
                            displayName: upsertData.display_name,
                            photoURL: upsertData.photo_url,
                            lastLogin: upsertData.last_login,
                            status,
                        },
                    }),
                });
            } catch (notifyError) {
                // Don't block login if notification fails
                console.error('Failed to send Discord notification:', notifyError);
            }
        };

        const syncProfile = async (event, session, currentUser) => {
            console.log('Auth State: Active', currentUser.id);

            // Master-admin claim resolution comes first, so the status written below already knows about it. Same
            // "safe every login, no-op for everyone else" shape as before - see /api/set-admin-claim. The token only
            // needs a forced refresh when the claim was granted just now and the current token does not carry it yet;
            // for everyone else the refresh used to run on every page load and was a needless extra auth request.
            let hasAdminClaim = currentUser.app_metadata?.is_master_admin === true;
            if (!hasAdminClaim) {
                try {
                    const claimRes = await fetch('/api/set-admin-claim', {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${session.access_token}` },
                    });
                    const claimJson = await claimRes.json().catch(() => ({}));
                    if (claimJson.granted) {
                        // Force-refresh to pick up the just-set app_metadata claim.
                        const { data: refreshed } = await supabase.auth.refreshSession();
                        hasAdminClaim = refreshed?.session?.user?.app_metadata?.is_master_admin === true;
                    }
                } catch (e) {
                    console.error('Error resolving master-admin claim:', e);
                }
            }
            setIsMasterAdmin(hasAdminClaim);

            // Resolve whether this is a brand-new signup: the redirect flow has no "additional user info", so it is
            // re-derived from whether a users row already exists.
            // A failed read must not be mistaken for "no row yet" (that would treat a returning user as a new signup),
            // so it throws and the catch in the event handler lets a later event retry the whole sync.
            const { data: existingRow, error: existingError } = await supabase
                .from('users')
                .select('status, twitch_username')
                .eq('id', currentUser.id)
                .maybeSingle();
            if (existingError) throw existingError;
            const isNewUser = !existingRow;

            // Supabase's built-in Twitch provider maps the Twitch identity to name/slug/nickname.
            const twitchUsername = (currentUser.user_metadata?.name
                || currentUser.user_metadata?.slug
                || currentUser.user_metadata?.nickname
                || '').toLowerCase();
            // Only ever set status for a brand-new user - a returning broadcaster's status is left alone. The one
            // exception is the master admin, but only once their JWT actually carries the is_master_admin claim: RLS
            // only lets a non-'waiting' status through for that claim, never for a client-side username match.
            let status = existingRow?.status || 'waiting';
            if (hasAdminClaim) status = 'approved';

            // Upsert the profile. The UNIQUE constraint on twitch_username replaces Firestore's separate lookup
            // collection; twitch_username is only ever included for a brand new row, and RLS's enforce_users_update
            // trigger locks it (and status) from a non-admin's later updates.
            const upsertData = {
                id: currentUser.id,
                twitch_id: currentUser.user_metadata?.provider_id || currentUser.user_metadata?.sub,
                display_name: currentUser.user_metadata?.full_name || currentUser.user_metadata?.name,
                last_login: new Date().toISOString(),
                status,
            };
            const photoURL = currentUser.user_metadata?.avatar_url || currentUser.user_metadata?.picture;
            if (photoURL) upsertData.photo_url = photoURL;
            if (isNewUser) upsertData.twitch_username = twitchUsername;

            // supabase-js resolves with { error } on a PostgREST/RLS rejection instead of throwing. A failed upsert
            // aborts the sync (the row may not exist yet) so the next auth event retries it.
            const { error: upsertError } = await supabase.from('users').upsert(upsertData);
            if (upsertError) throw upsertError;

            resolveTwitchToken(session);
            if (event === 'SIGNED_IN' && session?.provider_token) storeProviderToken(session);
            // The username match only suppresses a notification here - it grants nothing.
            if (isNewUser && twitchUsername !== 'sandschi') notifySignup(currentUser, upsertData, twitchUsername, status);

            const { data: freshRow, error: freshError } = await supabase.from('users').select('*').eq('id', currentUser.id).single();
            if (freshError) throw freshError;
            console.log('User Profile:', freshRow?.twitch_username || 'NO_USERNAME');
            setUserData(freshRow);
            setUser(currentUser);
            // Ties every event this session sends to a real person instead of an anonymous browser distinct_id - runs
            // on every session restore, not just an interactive login, since onAuthStateChange fires for both.
            posthog.identify(currentUser.id);
        };

        // Supabase-js deadlocks if any supabase.auth.* method (getSession, refreshSession, etc.) is awaited
        // synchronously inside this callback - it internally serializes auth state-change processing, and a nested
        // call blocks on a lock the SDK itself is still holding. Deferring the whole body with setTimeout(0) is the
        // documented workaround (the sync below may call refreshSession()).
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
          setTimeout(async () => {
            const currentUser = session?.user ?? null;
            if (!currentUser) {
                syncedUid.current = null;
                syncing.current = false;
                setIsMasterAdmin(false);
                setUser(null);
                setUserData(null);
                setTwitchToken(null);
                setLoading(false);
                return;
            }

            // Same user again (token refresh, tab focus): just adopt the newer session, unless the first sync is
            // still running and will set these itself.
            if (syncedUid.current === currentUser.id) {
                // A redirect sign-in can deliver its INITIAL_SESSION before the SIGNED_IN that carries the Twitch
                // provider token, so the token must still be stored from here.
                if (event === 'SIGNED_IN' && session?.provider_token) storeProviderToken(session);
                if (!syncing.current) {
                    setIsMasterAdmin(currentUser.app_metadata?.is_master_admin === true);
                    setUser(currentUser);
                }
                return;
            }

            syncedUid.current = currentUser.id;
            syncing.current = true;
            try {
                await syncProfile(event, session, currentUser);
            } catch (e) {
                // A failed sync (server stall, network) must neither sign anybody out nor leave the spinner up for
                // good: keep the session, let the next auth event retry the sync.
                console.error('Error syncing signed-in user:', e);
                syncedUid.current = null;
                setUser(currentUser);
            } finally {
                syncing.current = false;
                setLoading(false);
            }
          }, 0);
        });

        return () => subscription.unsubscribe();
    }, []);

    const loginWithTwitch = async () => {
        // Redirect flow (confirmed plan decision, not a popup like Firebase's
        // signInWithPopup) - this navigates away immediately. All post-login
        // logic lives in onAuthStateChange above, which fires once the user
        // is redirected back with a session.
        try {
            // GoTrue's built-in Twitch provider has no server-side scope
            // config at all (checked its actual Go source - no Scopes field
            // exists on the provider config struct), unlike Firebase's
            // OAuthProvider.addScope() which configured this per-call. The
            // true equivalent here is signInWithOAuth's own per-call
            // `scopes` option, which Supabase does support and forwards
            // straight through to the provider's OAuth request.
            await supabase.auth.signInWithOAuth({
                provider: 'twitch',
                options: {
                    redirectTo: window.location.origin,
                    scopes: 'chat:read chat:edit channel:read:redemptions moderator:read:chatters',
                },
            });
        } catch (error) {
            console.error('Login error:', error);
        }
    };

    const logout = async () => {
        // Otherwise the next person to sign in on this device/browser would
        // keep getting merged into the previous user's PostHog identity.
        posthog.reset();
        // Drop this user's presence rows (the heartbeat only stops, it never
        // deletes) so the KaraFun relay doesn't see a signed-out user as
        // present until the row goes stale. Must run before signOut - the
        // delete needs the session. Best effort and time-boxed: a slow or
        // failing delete must never block signing out.
        const uid = user?.id;
        if (uid) {
            try {
                await Promise.race([
                    supabase.from('online').delete().eq('viewer_id', uid),
                    new Promise((resolve) => setTimeout(resolve, 2000)),
                ]);
            } catch (err) {
                console.error('Failed to clear presence on logout:', err);
            }
        }
        return supabase.auth.signOut();
    };

    // True only while the first session check is still running after SLOW_AFTER_MS.
    const slow = loading && slowTimerFired;

    return (
        <AuthContext.Provider value={{ user, userData, twitchToken, isMasterAdmin, loading, slow, loginWithTwitch, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
