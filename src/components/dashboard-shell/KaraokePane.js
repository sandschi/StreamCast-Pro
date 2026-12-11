'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Mic, Search, UserPlus, Check, X, Play, Pause, SkipForward, Users, Music, Trash2, ArrowRight, ArrowUp, ArrowDown } from 'lucide-react';
import { searchKaraFunSongs } from '@/hooks/useKaraFunData';
import { useKaraokeData } from '@/hooks/useKaraokeData';
import { useAuth } from '@/context/AuthContext';
import Pane from './Pane';
import Field from './Field';
import ToolBtn from './ToolBtn';
import SingerPicker from './SingerPicker';
import { tiny } from './treatments';
import EmptyState from '@/components/ui/EmptyState';
import TextInput from '@/components/ui/TextInput';
import ToggleSwitch from '@/components/ui/ToggleSwitch';
import RangeSlider from '@/components/ui/RangeSlider';
import Avatar from '@/components/ui/Avatar';

const row = () => ({ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, padding: '6px 16px', borderBottom: '1px solid #232323' });
const btnRow = { display: 'flex', gap: 6, flex: 'none' };

function SongRow({ t, song, canSelfAdd, canRequest, isMod, onlineSingers, rotationMembers, onSelfAdd, onRequest, onAddForOther }) {
    const [picker, setPicker] = useState(null); // 'request' | 'duet' | 'attribute' | null

    return (
        <div style={{ ...row(t), position: 'relative' }}>
            {song.img && <Image src={song.img} alt="" width={32} height={32} style={{ flex: 'none', objectFit: 'cover' }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, fontWeight: 600, color: t.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{song.title}</div>
                <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11, color: t.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{song.artist}</div>
            </div>
            <div style={btnRow}>
                {canSelfAdd && (
                    <>
                        <ToolBtn t={t} icon={<Mic size={11} />} onClick={() => onSelfAdd(song, null)}>Add for myself</ToolBtn>
                        <ToolBtn t={t} icon={<UserPlus size={11} />} onClick={() => setPicker(picker === 'duet' ? null : 'duet')}>Duet</ToolBtn>
                    </>
                )}
                {canRequest && <ToolBtn t={t} onClick={() => setPicker(picker === 'request' ? null : 'request')}>Request…</ToolBtn>}
                {/* Mod-only - lets a mod queue a song attributed to someone who
                    can't run their own dashboard, for someone already in the
                    rotation (not the broader chat/freeform pool the rotation
                    Add button draws from - see RotationOrderPane). No
                    server-side change needed: route.js's singer-name binding
                    check only applies to role 'singer', mod/broadcaster
                    already pass params.singer through unchecked. */}
                {isMod && <ToolBtn t={t} icon={<UserPlus size={11} />} onClick={() => setPicker(picker === 'attribute' ? null : 'attribute')}>Add for…</ToolBtn>}
            </div>
            {picker === 'duet' && (
                <SingerPicker t={t} singers={onlineSingers} allowPublic={false}
                    onPick={(uid) => { onSelfAdd(song, uid); setPicker(null); }}
                    onCancel={() => setPicker(null)} />
            )}
            {picker === 'request' && (
                <SingerPicker t={t} singers={onlineSingers} allowPublic
                    onPick={(uid) => { onRequest(song, uid); setPicker(null); }}
                    onCancel={() => setPicker(null)} />
            )}
            {picker === 'attribute' && (
                <SingerPicker t={t} singers={rotationMembers}
                    onPick={(id) => { onAddForOther(song, id); setPicker(null); }}
                    onCancel={() => setPicker(null)} />
            )}
        </div>
    );
}

// Search/self-add/request/duet - shared by every logged-in role. Mod
// oversight (request management, staging queue, rotation order, playback
// controls for mods) lives entirely in KaraokeModPane instead, kept off this
// tab rather than mixed into the same sidebar - see #27.
export default function KaraokePane({ t, d, targetUid, userRole, user, userSettings, karaFun }) {
    const {
        queueData, partyId, addToQueue, removeFromQueue, moveInQueue,
        adjustPitch, adjustTempo, setVolume, setBackingVocalsVolume, setLeadVocalVolume, playSong, skipSong,
    } = karaFun;

    const {
        requests, onlineSingers, rotationOrder, rotationMembers, permissions, nameFor,
        submitRequest, acceptRequest, declineAsTarget,
        selfAdd, inviteDuet, respondToDuetInvite, singSoloAfterDecline, dropDeclinedDuet,
        toggleParticipating, toggleSittingOut,
    } = useKaraokeData({ targetUid, user, userRole });

    const isMod = userRole === 'broadcaster' || userRole === 'mod';
    const isSinger = userRole === 'singer';
    const myPerm = permissions[user?.id];
    const iAmParticipating = !!myPerm?.participating;
    // Twitch OIDC never populates a top-level displayName on the auth user
    // (see AuthContext.js) - the real handle lives on the public.users row.
    const { userData } = useAuth();
    const singerName = userData?.twitch_username || user?.user_metadata?.name || 'Singer';
    // Broadcaster/mod can always add for themselves - the participating gate
    // only exists for the singer role (opting in/out of being pickable).
    const canSelfAdd = isMod || (isSinger && iAmParticipating);
    // Separate from karaokeEnabled (the whole-tab switch) - this only pauses
    // NEW request submissions, so the broadcaster/mod/a singer can keep using
    // this tab to self-add or run a private party without opening it to
    // viewer requests. Missing (pre-existing accounts) defaults to open, so
    // shipping this doesn't silently close requests for anyone already live.
    const requestsOpen = userSettings?.karaokeRequestsOpen !== false;

    const [searchTerm, setSearchTerm] = useState('');
    const [results, setResults] = useState([]);
    const [searching, setSearching] = useState(false);

    useEffect(() => {
        if (!searchTerm || !partyId) return;
        let cancelled = false;
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const r = await searchKaraFunSongs(partyId, searchTerm);
                if (!cancelled) setResults(r);
            } catch { if (!cancelled) setResults([]); }
            if (!cancelled) setSearching(false);
        }, 350);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [searchTerm, partyId]);
    // Derived rather than reset via effect: clears the moment the box is
    // emptied instead of lagging a render behind.
    const visibleResults = searchTerm ? results : [];

    const myRequests = requests.filter(r => r.kind !== 'duet' && r.targetSingerUid === user?.id && r.status === 'pending');
    const publicRequests = requests.filter(r => r.kind !== 'duet' && r.status === 'public');
    const myDuetInvites = requests.filter(r => r.kind === 'duet' && r.targetSingerUid === user?.id && r.status === 'pending');
    // Duets I asked for that came back declined - my move now: solo, drop, or ask someone else.
    const myDeclinedDuets = requests.filter(r => r.kind === 'duet' && r.requestedBy === user?.id && r.status === 'declined');
    // A duet invite I sent that's still waiting on the other singer - shown so
    // it can be cancelled directly instead of only ever timing out on its own
    // (5 min to the expiry cron, invisible to the invitee's UI as a duet the
    // whole time either way).
    const myPendingDuetInvites = requests.filter(r => r.kind === 'duet' && r.requestedBy === user?.id && r.status === 'pending');

    // Best-effort correlation: KaraFun's own queue has no id we get back from
    // queueAdd, so "am I on air" is inferred from the display name we sent
    // as `singer` - "Alice & Bob" for a duet, per our own convention. Mods
    // get playback controls unconditionally in the KaraFun Mod tab instead.
    const onAirNames = (queueData?.currentSong?.singer || '').split(/\s*&\s*/).map(s => s.trim()).filter(Boolean);
    const isDuetOnAir = onAirNames.length > 1;

    // Who's actually singing right now, via the relay's own resolved and
    // mirrored karafun_state/live.activeSingerUid (relay/src/autoSort.js's
    // resolveActiveUid) - not derived here from currentSong.singer directly.
    // That used to default to rotationOrder[0] whenever nothing was actively
    // playing (the gap between a skip and the next Play), forgetting whose
    // turn it was and handing "next up" back to whoever's first in rotation
    // on every gap. This and KaraFun Mod both just read the relay's answer
    // now, so they can't disagree the way they used to when each derived it
    // independently client-side (see #27). "Next up" is one slot after them.
    const activeSingerUid = queueData?.activeSingerUid || null;
    // Mirrors src/lib/karafunCommands.js's isMyTurn skip-walk (a sitting-out
    // singer is never "next") - this copy is display-only (gates which
    // panel shows here), the server-side one is the actual authorization
    // boundary, but leaving this one naive would show the Play/Skip panel
    // to someone the server would then reject with "not your turn".
    const nextSingerUid = rotationOrder.length === 0 ? null : (() => {
        const activeIdx = activeSingerUid ? rotationOrder.indexOf(activeSingerUid) : -1;
        const n = rotationOrder.length;
        const startIdx = activeIdx === -1 ? 0 : (activeIdx + 1) % n;
        for (let step = 0; step < n; step++) {
            const idx = (startIdx + step) % n;
            const candidate = rotationOrder[idx];
            if (permissions[candidate]?.sittingOut !== true) return candidate;
        }
        return null;
    })();

    // Access opens up to whoever's turn is next per rotation, not only once
    // KaraFun's own status event confirms something is already playing -
    // otherwise the one person who'd actually need Play (to start their own
    // turn) is exactly the one person who never sees it.
    const isMyTurn = onAirNames.includes(singerName) || nextSingerUid === user?.id;

    const [pitch, setPitch] = useState(0);
    const [tempo, setTempo] = useState(0);
    const [genVol, setGenVol] = useState(100);
    const [bvVol, setBvVol] = useState(60);
    const [leadVol1, setLeadVol1] = useState(0);
    const [leadVol2, setLeadVol2] = useState(0);
    // Adjusting state during render (React's documented pattern for "reset
    // when a prop changes") rather than an effect - avoids an extra render
    // where the old song's pitch/tempo readout would flash for the new song.
    const [trackedSongKey, setTrackedSongKey] = useState(queueData?.currentSong?.title);
    if (trackedSongKey !== queueData?.currentSong?.title) {
        setTrackedSongKey(queueData?.currentSong?.title);
        setPitch(0);
        setTempo(0);
    }

    const handleSelfAdd = (song, duetUid) => duetUid ? inviteDuet(song, singerName, duetUid) : selfAdd(song, singerName, addToQueue);
    const handleRequest = (song, targetUid_) => submitRequest(song, targetUid_, singerName);
    // id may be a real uid or a guest:{name} pseudo-id (see
    // useKaraokeData.js) - nameFor(id) resolves either correctly, at
    // click-time rather than from the picker's own snapshot data, matching
    // every other name-resolution path in the app.
    const handleAddForOther = (song, id) => addToQueue(song.songId, nameFor(id));

    if (!userSettings?.karaokeEnabled) {
        return (
            <Pane t={t} d={d} icon={<Mic size={13} />} title="Karaoke">
                <EmptyState icon={<Mic size={32} />} title="Karaoke requests are disabled." hint="Enable it from Settings → Sound & Media to open this up to your channel." />
            </Pane>
        );
    }
    if (!partyId) {
        return (
            <Pane t={t} d={d} icon={<Mic size={13} />} title="Karaoke">
                <EmptyState icon={<Mic size={32} />} title="No KaraFun Party ID set." hint="Set your Party ID on the KaraFun tab first." />
            </Pane>
        );
    }

    return (
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: d.gutter }}>
            <Pane t={t} d={d} icon={<Search size={13} />} title="Search Songs" flush>
                <div style={{ padding: d.pad, borderBottom: `1px solid ${t.hair}` }}>
                    <TextInput t={t} value={searchTerm} onChange={setSearchTerm} placeholder="Search a song, artist…" />
                </div>
                {!requestsOpen && (
                    <div style={{ padding: d.pad, borderBottom: `1px solid ${t.hair}`, background: t.inset, ...tiny(t), color: t.faint }}>
                        Public requests are paused{canSelfAdd ? ' — add songs for yourself below.' : '.'}
                    </div>
                )}
                {searching && <div style={{ padding: d.pad, ...tiny(t), color: t.faint }}>Searching…</div>}
                {!searching && searchTerm && visibleResults.length === 0 && <EmptyState icon={<Search size={28} />} title="No matches." />}
                {visibleResults.map(song => (
                    <SongRow key={song.songId} t={t} song={song} canSelfAdd={canSelfAdd} canRequest={requestsOpen} isMod={isMod}
                        onlineSingers={onlineSingers} rotationMembers={rotationMembers}
                        onSelfAdd={handleSelfAdd} onRequest={handleRequest} onAddForOther={handleAddForOther} />
                ))}
            </Pane>

            {/* A grid, not a narrow single-column sidebar - up to seven panels can
                stack here (queue, rotation, participation, controls, duet
                invites, requests, public requests), and forcing them all one-
                wide wasted the dashboard's actual width. */}
            <div style={{ flex: 1.2, minWidth: 0, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gridAutoRows: 'min-content', alignContent: 'start', gap: d.gutter, overflowY: 'auto' }}>
                <Pane t={t} d={d} icon={<Music size={13} />} title="Queue" flush>
                    <div style={{ padding: d.pad, borderBottom: `1px solid ${t.hair}`, background: t.inset }}>
                        <div style={{ ...tiny(t), color: t.faint }}>Now playing</div>
                        {queueData?.currentSong ? (
                            <div style={{ marginTop: 4, display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                                <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 700, color: t.text }}>{queueData.currentSong.title}</span>
                                <span style={{ fontFamily: 'var(--font-sans)', fontSize: 11.5, color: t.dim }}>{queueData.currentSong.singer}</span>
                            </div>
                        ) : (
                            <div style={{ marginTop: 4, fontFamily: 'var(--font-sans)', fontSize: 12, color: t.faint }}>Nothing playing.</div>
                        )}
                    </div>
                    {(queueData?.upcoming || []).length === 0 ? (
                        <EmptyState icon={<Music size={24} />} title="Queue is empty." />
                    ) : queueData.upcoming.map((song, i) => {
                        const names = (song.singer || '').split(/\s*&\s*/).map(s => s.trim());
                        const isMine = names.includes(singerName);
                        return (
                            <div key={song.queueId || i} style={row(t)}>
                                <span style={{ width: 16, flex: 'none', ...tiny(t), color: t.faint }}>{i + 1}</span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{song.title}</div>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11, color: t.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{song.singer}</div>
                                </div>
                                {isMine && (
                                    <>
                                        <button type="button" disabled={!song.queueId || i === 0} title="Move up" onClick={() => moveInQueue(song.queueId, i, i - 1)} style={{ flex: 'none', display: 'grid', placeItems: 'center', width: 22, height: 22, appearance: 'none', border: 'none', background: 'transparent', color: t.faint, cursor: (song.queueId && i !== 0) ? 'pointer' : 'default', opacity: (song.queueId && i !== 0) ? 1 : 0.4 }}>
                                            <ArrowUp size={13} />
                                        </button>
                                        <button type="button" disabled={!song.queueId || i === queueData.upcoming.length - 1} title="Move down" onClick={() => moveInQueue(song.queueId, i, i + 1)} style={{ flex: 'none', display: 'grid', placeItems: 'center', width: 22, height: 22, appearance: 'none', border: 'none', background: 'transparent', color: t.faint, cursor: (song.queueId && i !== queueData.upcoming.length - 1) ? 'pointer' : 'default', opacity: (song.queueId && i !== queueData.upcoming.length - 1) ? 1 : 0.4 }}>
                                            <ArrowDown size={13} />
                                        </button>
                                    </>
                                )}
                                {(isMod || isMine) && (
                                    <button type="button" disabled={!song.queueId} title={song.queueId ? 'Remove from queue' : 'Not removable yet'} onClick={() => removeFromQueue(song.queueId)} style={{ flex: 'none', display: 'grid', placeItems: 'center', width: 22, height: 22, appearance: 'none', border: 'none', background: 'transparent', color: t.faint, cursor: song.queueId ? 'pointer' : 'default', opacity: song.queueId ? 1 : 0.4 }}>
                                        <Trash2 size={13} />
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </Pane>

                <Pane t={t} d={d} icon={<Users size={13} />} title="Rotation Order">
                    {/* Read-only here (management lives on the KaraFun Mod tab's
                        Rotation Order panel) - sourced from the shared
                        rotationMembers so offline singers and guest entries
                        (no account, added straight from chat) show up
                        correctly, not just currently-online people. */}
                    {rotationMembers.length === 0 ? (
                        <EmptyState icon={<Users size={28} />} title="Nobody in the rotation yet." />
                    ) : rotationMembers.map((s, i) => (
                        <div key={s.id} style={{ ...row(t), opacity: s.sittingOut ? 0.55 : 1 }}>
                            <span style={{ width: 14, flex: 'none', display: 'grid', placeItems: 'center' }}>
                                {s.id === (queueData?.currentSong ? activeSingerUid : nextSingerUid) && <ArrowRight size={13} color="var(--primary-500)" />}
                            </span>
                            <Avatar photoURL={s.photoURL} username={s.twitchUsername} size={20} />
                            <span style={{ flex: 1, fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text }}>{s.twitchUsername || s.displayName}{s.sittingOut ? ' (sitting out)' : ''}</span>
                        </div>
                    ))}
                </Pane>

                {(isSinger || isMod) && (
                    <Pane t={t} d={d} icon={<Mic size={13} />} title="My Participation">
                        <ToggleSwitch t={t} checked={iAmParticipating} onChange={toggleParticipating} label="Participating tonight" description={isMod ? "On = you're in Rotation Order and pickable for requests/duets." : "Off = you can still request songs, but won't be pickable."} />
                        {iAmParticipating && (
                            <div style={{ marginTop: 8 }}>
                                <ToggleSwitch t={t} checked={!!myPerm?.sittingOut} onChange={toggleSittingOut} label="Sitting out" description="Skip me for turns until I turn this back off. Keeps my place and queued songs." />
                            </div>
                        )}
                    </Pane>
                )}

                {isMyTurn && (
                    <Pane t={t} d={d} icon={<Play size={13} />} title={queueData?.currentSong ? `Now: ${queueData.currentSong.title}` : 'Your turn is next'}>
                        {/* Play/Skip stay visible with nothing playing yet - Play is
                            exactly how you start your own turn, so hiding it until
                            something's already playing removed the one control the
                            person whose turn it is actually needs. */}
                        <div style={{ display: 'flex', gap: 8 }}>
                            <ToolBtn t={t} icon={queueData?.playState === 'playing' ? <Pause size={12} /> : <Play size={12} />} onClick={playSong}>{queueData?.playState === 'playing' ? 'Pause' : 'Play'}</ToolBtn>
                            <ToolBtn t={t} icon={<SkipForward size={12} />} onClick={skipSong}>Skip</ToolBtn>
                        </div>
                        {!queueData?.currentSong ? (
                            <EmptyState icon={<Play size={28} />} title="Nothing playing yet." hint="Play starts your song once it's up." />
                        ) : (
                            <>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: d.gap }}>
                                    <Field t={t} label="Key">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <ToolBtn t={t} disabled={pitch <= -6} onClick={() => { adjustPitch(-1); setPitch(p => p - 1); }}>-</ToolBtn>
                                            <span style={{ ...tiny(t), color: t.text, minWidth: 24, textAlign: 'center' }}>{pitch > 0 ? `+${pitch}` : pitch}</span>
                                            <ToolBtn t={t} disabled={pitch >= 6} onClick={() => { adjustPitch(1); setPitch(p => p + 1); }}>+</ToolBtn>
                                        </div>
                                    </Field>
                                    <Field t={t} label="Tempo">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <ToolBtn t={t} disabled={tempo <= -50} onClick={() => { adjustTempo(-5); setTempo(v => v - 5); }}>-</ToolBtn>
                                            <span style={{ ...tiny(t), color: t.text, minWidth: 32, textAlign: 'center' }}>{tempo > 0 ? `+${tempo}%` : `${tempo}%`}</span>
                                            <ToolBtn t={t} disabled={tempo >= 50} onClick={() => { adjustTempo(5); setTempo(v => v + 5); }}>+</ToolBtn>
                                        </div>
                                    </Field>
                                </div>
                                <RangeSlider t={t} label="General Volume" value={genVol} onChange={v => { setGenVol(v); setVolume(v); }} />
                                {isDuetOnAir ? (
                                    <>
                                        <RangeSlider t={t} label="Lead Vocal 1" value={leadVol1} onChange={v => { setLeadVol1(v); setLeadVocalVolume('1', v); }} />
                                        <RangeSlider t={t} label="Lead Vocal 2" value={leadVol2} onChange={v => { setLeadVol2(v); setLeadVocalVolume('2', v); }} />
                                    </>
                                ) : (
                                    <>
                                        <RangeSlider t={t} label="Backing Vocals" value={bvVol} onChange={v => { setBvVol(v); setBackingVocalsVolume(v); }} />
                                        <RangeSlider t={t} label="Lead Vocal" value={leadVol1} onChange={v => { setLeadVol1(v); setLeadVocalVolume('1', v); }} />
                                    </>
                                )}
                            </>
                        )}
                    </Pane>
                )}

                {myDuetInvites.length > 0 && (
                    <Pane t={t} d={d} icon={<UserPlus size={13} />} title="Duet Invites For You">
                        {myDuetInvites.map(entry => (
                            <div key={entry.id} style={row(t)}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text }}>{entry.title}</div>
                                    <div style={{ ...tiny(t), color: t.faint }}>with {entry.requestedByName}</div>
                                </div>
                                <div style={btnRow}>
                                    <ToolBtn t={t} icon={<Check size={11} />} onClick={() => respondToDuetInvite(entry, true, singerName, addToQueue)}>Accept</ToolBtn>
                                    <ToolBtn t={t} icon={<X size={11} />} onClick={() => respondToDuetInvite(entry, false, singerName, addToQueue)}>Decline</ToolBtn>
                                </div>
                            </div>
                        ))}
                    </Pane>
                )}

                {myPendingDuetInvites.length > 0 && (
                    <Pane t={t} d={d} icon={<UserPlus size={13} />} title="Duet Invite Sent">
                        {myPendingDuetInvites.map(entry => (
                            <div key={entry.id} style={row(t)}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text }}>{entry.title}</div>
                                    <div style={{ ...tiny(t), color: t.faint }}>waiting on {nameFor(entry.targetSingerUid)}</div>
                                </div>
                                <ToolBtn t={t} icon={<X size={11} />} onClick={() => dropDeclinedDuet(entry.id)}>Cancel</ToolBtn>
                            </div>
                        ))}
                    </Pane>
                )}

                {myDeclinedDuets.length > 0 && (
                    <Pane t={t} d={d} icon={<UserPlus size={13} />} title="Duet Declined">
                        {myDeclinedDuets.map(entry => (
                            <div key={entry.id} style={row(t)}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text }}>{entry.title}</div>
                                    <div style={{ ...tiny(t), color: t.faint }}>they said no</div>
                                </div>
                                <div style={btnRow}>
                                    <ToolBtn t={t} onClick={() => singSoloAfterDecline(entry, singerName, addToQueue)}>Sing Solo</ToolBtn>
                                    <ToolBtn t={t} icon={<X size={11} />} onClick={() => dropDeclinedDuet(entry.id)}>Drop</ToolBtn>
                                </div>
                            </div>
                        ))}
                    </Pane>
                )}

                {(isSinger && iAmParticipating) && myRequests.length > 0 && (
                    <Pane t={t} d={d} icon={<Mic size={13} />} title="Requests For You">
                        {myRequests.map(reqst => (
                            <div key={reqst.id} style={row(t)}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text }}>{reqst.title}</div>
                                    <div style={{ ...tiny(t), color: t.faint }}>requested by {reqst.requestedByName}</div>
                                </div>
                                <div style={btnRow}>
                                    <ToolBtn t={t} icon={<Check size={11} />} onClick={() => acceptRequest(reqst, singerName, addToQueue)}>Accept</ToolBtn>
                                    <ToolBtn t={t} icon={<X size={11} />} onClick={() => declineAsTarget(reqst.id)}>Decline</ToolBtn>
                                </div>
                            </div>
                        ))}
                    </Pane>
                )}

                {(isSinger && iAmParticipating) && publicRequests.length > 0 && (
                    <Pane t={t} d={d} icon={<Users size={13} />} title="Public Requests">
                        {publicRequests.map(reqst => (
                            <div key={reqst.id} style={row(t)}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: t.text }}>{reqst.title}</div>
                                    <div style={{ ...tiny(t), color: t.faint }}>requested by {reqst.requestedByName}</div>
                                </div>
                                <ToolBtn t={t} icon={<Check size={11} />} onClick={() => acceptRequest(reqst, singerName, addToQueue)}>Claim</ToolBtn>
                            </div>
                        ))}
                    </Pane>
                )}
            </div>
        </div>
    );
}
