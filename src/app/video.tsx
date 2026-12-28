// Live video call, both sides. Built for weak data: on a poor link it drops to voice, and if the call
// can't connect at all the patient still gets the medicine's recorded video from the phone.
import { AudioSession, isTrackReference, LiveKitRoom, useLocalParticipant, useRemoteParticipants, useRoomContext, useTracks, VideoTrack } from '@livekit/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ConnectionQuality, RoomEvent, Track, VideoPresets, type Participant } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import RNCallKeep from 'react-native-callkeep';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/components/theme';
import { Avatar, Backdrop, Button, RoundButton, Txt } from '@/components/ui';
import { callToken, RING_MS, updateCall } from '@/lib/calls';
import { plan } from '@/lib/plan';
import { fallbackMed } from '@/lib/schedule';
import { load } from '@/lib/store';

const CONNECT_MS = 15_000;
const POOR_MS = 5_000;
const WARN_MS = 60_000;
const RESOLUTION = VideoPresets.h540.resolution;
const GLASS = ['#FFFFFF33', '#FFFFFF'];

type Ended = 'failed' | 'no-answer' | 'not-reachable' | 'limit';

export default function Video() {
  const { peerId, ring, callId, name } = useLocalSearchParams<{ peerId: string; ring?: string; callId?: string; name?: string }>();
  const [conn, setConn] = useState<{ token: string; url: string; minutes: number }>();
  const [ended, setEnded] = useState<Ended>();
  const [attempt, setAttempt] = useState(0);
  const connected = useRef(false);
  const logged = useRef<string>(undefined); // this call's row in the history; only the caregiver's phone writes it
  const answered = useRef(false);
  const stopped = useRef(false); // hung up or ended: later disconnect/end events must not navigate again

  useEffect(() => {
    connected.current = stopped.current = answered.current = false;
    logged.current = undefined;
    let current = true; // a slow answer to an earlier try must not end this one
    AudioSession.startAudioSession();
    callToken(peerId, ring === '1')
      .then((c) => {
        if (!current) return;
        logged.current = c.logId;
        if (c.limited) stop('limit');
        else if (ring === '1' && !c.rang) stop('not-reachable');
        else setConn(c);
      })
      .catch(() => current && stop('failed'));
    // weak data: if the room isn't up in 15 s, stop waiting
    const t = setTimeout(() => !connected.current && stop('failed'), CONNECT_MS);
    return () => {
      current = false;
      clearTimeout(t);
      AudioSession.stopAudioSession();
      if (logged.current && answered.current) updateCall(logged.current, { ended_at: new Date().toISOString() });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerId, ring, attempt]);

  function peerJoined() {
    if (answered.current) return;
    answered.current = true;
    if (logged.current) updateCall(logged.current, { answered_at: new Date().toISOString() });
  }

  function stop(reason: Ended) {
    if (stopped.current) return;
    stopped.current = true;
    if (callId) RNCallKeep.endCall(callId);
    setEnded(reason);
  }

  function hangUp() {
    if (!stopped.current && callId) RNCallKeep.endCall(callId);
    stopped.current = true;
    if (router.canGoBack()) router.back();
    else router.replace(load('role') === 'patient' ? '/patient' : '/caregiver');
  }

  // "End" on the CallKit screen or the Android call notification while this screen is open
  useEffect(() => {
    if (!callId) return;
    const sub = RNCallKeep.addEventListener('endCall', ({ callUUID }) => callUUID.toLowerCase() === callId && !stopped.current && hangUp());
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callId]);

  if (ended) return <Ended reason={ended} name={name} onRetry={() => { setEnded(undefined); setConn(undefined); setAttempt((a) => a + 1); }} onClose={hangUp} />;

  if (!conn) return <Backdrop><View style={styles.center}><Txt kind="title" color="#FFFFFF">Connecting…</Txt></View></Backdrop>;
  return (
    <View style={styles.full}>
      <StatusBar style="light" />
      <LiveKitRoom
          serverUrl={conn.url}
          token={conn.token}
          connect
          audio
          video
          options={{ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true, videoCaptureDefaults: { resolution: RESOLUTION } }}
          onConnected={() => { connected.current = true; }}
          onError={() => !connected.current && stop('failed')}
          onDisconnected={() => !stopped.current && hangUp()}>
          <InCall name={name} minutes={conn.minutes} ringing={ring === '1'} onNoAnswer={() => stop('no-answer')} onPeerJoined={peerJoined} onPeerLeft={hangUp} onHangUp={hangUp} />
      </LiveKitRoom>
    </View>
  );
}

function InCall({ name, minutes, ringing, onNoAnswer, onPeerJoined, onPeerLeft, onHangUp }: {
  name?: string; minutes: number /* the call may last, from when the other person joins */; ringing: boolean; onNoAnswer: () => void; onPeerJoined: () => void; onPeerLeft: () => void; onHangUp: () => void;
}) {
  const { c } = useTheme();
  const room = useRoomContext();
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const [front, setFront] = useState(true);
  const remotes = useRemoteParticipants();
  const cams = useTracks([Track.Source.Camera]).filter(isTrackReference);
  const remoteCam = cams.find((t) => !t.participant.isLocal);
  const localCam = cams.find((t) => t.participant.isLocal);
  const [poor, setPoor] = useState(false);
  const [voiceOnly, setVoiceOnly] = useState(false);
  const [lastMinute, setLastMinute] = useState(false);
  const hadPeer = useRef(false);
  const cut = useRef(false); // we unpublished the camera ourselves

  useEffect(() => {
    const onQuality = (q: ConnectionQuality, p: Participant) =>
      p.isLocal && setPoor(q === ConnectionQuality.Poor || q === ConnectionQuality.Lost);
    room.on(RoomEvent.ConnectionQualityChanged, onQuality);
    return () => { room.off(RoomEvent.ConnectionQualityChanged, onQuality); };
  }, [room]);

  // Poor for more than 5 s: voice only. Any better reading in between restarts the clock.
  useEffect(() => {
    if (!poor || voiceOnly) return;
    const t = setTimeout(() => setVoiceOnly(true), POOR_MS);
    return () => clearTimeout(t);
  }, [poor, voiceOnly]);

  // Voice only = stop sending my camera and stop receiving theirs; audio keeps flowing.
  const camPub = localCam?.publication; // re-run once the camera actually publishes
  useEffect(() => {
    const myCam = localParticipant.getTrackPublication(Track.Source.Camera);
    if (voiceOnly && myCam?.track) {
      cut.current = true;
      localParticipant.unpublishTrack(myCam.track).catch(console.warn);
    } else if (!voiceOnly && cut.current) {
      cut.current = false;
      setFront(true); // a re-enabled camera starts on the front one
      localParticipant.setCameraEnabled(true).catch(console.warn);
    }
    for (const p of remotes) p.getTrackPublication(Track.Source.Camera)?.setSubscribed(!voiceOnly);
  }, [voiceOnly, remotes, localParticipant, camPub]);

  useEffect(() => {
    if (remotes.length) {
      hadPeer.current = true;
      onPeerJoined();
    } else if (hadPeer.current) onPeerLeft();
    if (remotes.length) return;
    const t = setTimeout(onNoAnswer, RING_MS); // the patient's phone stops ringing at the same time
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remotes.length]);

  // Both phones count for themselves; the first to finish hangs up, which ends the call for the other too.
  // shortcut: Android pauses JS timers in the background, so with both apps in the background the call ends only
  // when one is reopened; end the room from the server if calls must never run over
  const inCall = remotes.length > 0;
  useEffect(() => {
    if (!inCall) return;
    const warn = setTimeout(() => setLastMinute(true), minutes * 60_000 - WARN_MS);
    const end = setTimeout(onHangUp, minutes * 60_000);
    return () => { clearTimeout(warn); clearTimeout(end); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCall]);

  async function flip() {
    const cam = localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
    if (!cam) return;
    await cam.restartTrack({ facingMode: front ? 'environment' : 'user', resolution: RESOLUTION }).then(() => setFront(!front), console.warn);
  }

  const peer = remotes[0]?.name || name || '';
  const showVideo = remoteCam && !voiceOnly;
  return (
    <View style={styles.full}>
      {showVideo ? (
        <VideoTrack trackRef={remoteCam} style={StyleSheet.absoluteFill} objectFit="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: c.hero[0] }]}>
          <Avatar name={peer} size={140} />
        </View>
      )}
      {/* dark fades keep the name and buttons readable over a bright video */}
      <View pointerEvents="none" style={[styles.scrim, { top: 0, backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0.6), transparent)' }]} />
      <View pointerEvents="none" style={[styles.scrim, { bottom: 0, backgroundImage: 'linear-gradient(0deg, rgba(0,0,0,0.7), transparent)' }]} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.head}>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt kind="title" color="#FFFFFF" numberOfLines={1}>{peer}</Txt>
            <Txt color="#FFFFFFD9">
              {!remotes.length ? (ringing ? 'Calling…' : 'Connecting…') : voiceOnly ? 'Weak signal: voice only' : isMicrophoneEnabled ? 'Video call' : 'You are muted'}
            </Txt>
            {lastMinute && (
              <View style={[styles.warning, { backgroundColor: c.accent }]}>
                <Txt kind="heading" color={c.onAccent} accessibilityLiveRegion="polite" accessibilityRole="alert">Less than 1 minute left</Txt>
              </View>
            )}
          </View>
          {localCam && !voiceOnly && <VideoTrack trackRef={localCam} style={styles.self} objectFit="cover" mirror={front} zOrder={1} />}
        </View>
        <View style={{ flex: 1 }} />
        {voiceOnly && <Button label="Turn video back on" icon="video" kind="glass" style={{ marginHorizontal: 20 }} onPress={() => setVoiceOnly(false)} />}
        <View style={styles.controls}>
          <RoundButton label={isMicrophoneEnabled ? 'Mute' : 'Unmute'} icon={isMicrophoneEnabled ? 'mic' : 'micOff'}
            color={isMicrophoneEnabled ? GLASS : ['#FFFFFF', '#101010']} onPress={() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(console.warn)} />
          <RoundButton label="End" icon="hangUp" color={c.decline} onPress={onHangUp} />
          {localCam && !voiceOnly && <RoundButton label="Flip" icon="flip" color={GLASS} onPress={flip} />}
        </View>
      </SafeAreaView>
    </View>
  );
}

function Ended({ reason, name, onRetry, onClose }: { reason: Ended; name?: string; onRetry: () => void; onClose: () => void }) {
  const { c } = useTheme();
  const isPatient = load('role') === 'patient';
  // Patient on a dead connection: play the medicine's recorded video from the phone instead.
  const med = isPatient && reason === 'failed' ? fallbackMed(load('meds'), load('log'), Date.now()) : undefined;
  const player = useVideoPlayer(med?.videoUri ?? null, (p) => { p.loop = false; p.play(); });
  const text = {
    failed: isPatient ? 'Weak signal. The call could not connect.' : 'Weak signal. The call could not connect. Try again in a moment.',
    'no-answer': isPatient ? 'Nobody is on the call any more.' : `${name || 'They'} did not answer.`,
    'not-reachable': "Their phone can't get calls yet. Ask them to open CareAlarm once with internet.",
    limit: `You reached the limit of ${plan().callsPerDay} video calls in 24 hours. If it is urgent, phone them directly.`,
  }[reason];

  return (
    <Backdrop>
      <View style={styles.top}>
        <Txt kind="title" color={c.onHero} center>{text}</Txt>
        {med && <Txt color={c.onHeroMuted} center>Here is your message about {med.name}.</Txt>}
      </View>
      {med ? <VideoView player={player} style={styles.video} contentFit="contain" nativeControls /> : <View style={{ flex: 1 }} />}
      <View style={{ gap: 16 }}>
        {!isPatient && reason !== 'limit' && <Button size="lg" label="Try again" icon="answer" kind="accent" onPress={onRetry} />}
        <Button size="lg" label="Close" kind="glass" onPress={onClose} />
      </View>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  top: { alignItems: 'center', gap: 8, paddingTop: 24 },
  full: { flex: 1, backgroundColor: '#000' },
  scrim: { position: 'absolute', left: 0, right: 0, height: 200 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16 },
  self: { width: 104, height: 148, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: '#FFFFFF66' },
  warning: { alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  controls: { flexDirection: 'row', justifyContent: 'space-evenly', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 20 },
  video: { flex: 1, borderRadius: 16, backgroundColor: '#000' },
});
