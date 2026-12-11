// Live video call, both sides. Built for weak data: on a poor link it drops to voice, and if the call
// can't connect at all the patient still gets the medicine's recorded video from the phone.
import { AudioSession, isTrackReference, LiveKitRoom, useLocalParticipant, useRemoteParticipants, useRoomContext, useTracks, VideoTrack } from '@livekit/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ConnectionQuality, RoomEvent, Track, type Participant } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import RNCallKeep from 'react-native-callkeep';

import { useTheme } from '@/components/theme';
import { Backdrop, Button, RoundButton, Txt } from '@/components/ui';
import { callToken, logCall, RING_MS, updateCall } from '@/lib/calls';
import { fallbackMed } from '@/lib/schedule';
import { load } from '@/lib/store';

const CONNECT_MS = 15_000;
const POOR_MS = 5_000;

type Ended = 'failed' | 'no-answer' | 'not-reachable';

export default function Video() {
  const { peerId, ring, callId, name } = useLocalSearchParams<{ peerId: string; ring?: string; callId?: string; name?: string }>();
  const [conn, setConn] = useState<{ token: string; url: string }>();
  const [ended, setEnded] = useState<Ended>();
  const [attempt, setAttempt] = useState(0);
  const connected = useRef(false);
  const logged = useRef<Promise<string | undefined>>(undefined); // call history; only the caregiver's phone writes it
  const answered = useRef(false);
  const stopped = useRef(false); // hung up or ended: later disconnect/end events must not navigate again

  useEffect(() => {
    connected.current = stopped.current = answered.current = false;
    const entry = logged.current = ring === '1' ? logCall(peerId) : undefined;
    AudioSession.startAudioSession();
    callToken(peerId, ring === '1')
      .then((c) => (ring === '1' && !c.rang ? stop('not-reachable') : setConn(c)))
      .catch(() => stop('failed'));
    // weak data: if the room isn't up in 15 s, stop waiting
    const t = setTimeout(() => !connected.current && stop('failed'), CONNECT_MS);
    return () => {
      clearTimeout(t);
      AudioSession.stopAudioSession();
      if (entry && answered.current) updateCall(entry, { ended_at: new Date().toISOString() });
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

  return (
    <Backdrop>
      {conn ? (
        <LiveKitRoom
          serverUrl={conn.url}
          token={conn.token}
          connect
          audio
          video
          options={{ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true }}
          onConnected={() => { connected.current = true; }}
          onError={() => !connected.current && stop('failed')}
          onDisconnected={() => !stopped.current && hangUp()}>
          <InCall name={name} ringing={ring === '1'} onNoAnswer={() => stop('no-answer')} onPeerJoined={peerJoined} onPeerLeft={hangUp} onHangUp={hangUp} />
        </LiveKitRoom>
      ) : (
        <View style={styles.center}><Txt kind="title" color="#FFFFFF">Connecting…</Txt></View>
      )}
    </Backdrop>
  );
}

function InCall({ name, ringing, onNoAnswer, onPeerJoined, onPeerLeft, onHangUp }: {
  name?: string; ringing: boolean; onNoAnswer: () => void; onPeerJoined: () => void; onPeerLeft: () => void; onHangUp: () => void;
}) {
  const { c } = useTheme();
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const remotes = useRemoteParticipants();
  const cams = useTracks([Track.Source.Camera]).filter(isTrackReference);
  const remoteCam = cams.find((t) => !t.participant.isLocal);
  const localCam = cams.find((t) => t.participant.isLocal);
  const [poor, setPoor] = useState(false);
  const [voiceOnly, setVoiceOnly] = useState(false);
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

  const peer = remotes[0]?.name || name || '';
  return (
    <View style={{ flex: 1, gap: 16 }}>
      <View style={styles.top}>
        <Txt kind="title" color={c.onHero}>{peer}</Txt>
        <Txt color={c.onHeroMuted}>
          {!remotes.length ? (ringing ? 'Calling…' : 'Connecting…') : voiceOnly ? 'Weak signal: voice only' : 'Video call'}
        </Txt>
      </View>
      <View style={styles.stage}>
        {remoteCam && !voiceOnly ? (
          <VideoTrack trackRef={remoteCam} style={StyleSheet.absoluteFill} objectFit="cover" />
        ) : (
          <Txt kind="display" color={c.accent}>{peer.slice(0, 1).toUpperCase() || '?'}</Txt>
        )}
        {localCam && !voiceOnly && <VideoTrack trackRef={localCam} style={styles.self} objectFit="cover" mirror zOrder={1} />}
      </View>
      {voiceOnly && <Button label="Turn video back on" icon="video" kind="glass" onPress={() => setVoiceOnly(false)} />}
      <View style={{ alignItems: 'center' }}><RoundButton label="End call" icon="hangUp" color={c.decline} onPress={onHangUp} /></View>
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
  }[reason];

  return (
    <Backdrop>
      <View style={styles.top}>
        <Txt kind="title" color={c.onHero} center>{text}</Txt>
        {med && <Txt color={c.onHeroMuted} center>Here is your message about {med.name}.</Txt>}
      </View>
      {med ? <VideoView player={player} style={styles.video} contentFit="contain" nativeControls /> : <View style={{ flex: 1 }} />}
      <View style={{ gap: 16 }}>
        {!isPatient && <Button size="lg" label="Try again" icon="answer" kind="accent" onPress={onRetry} />}
        <Button size="lg" label="Close" kind="glass" onPress={onClose} />
      </View>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  top: { alignItems: 'center', gap: 8, paddingTop: 24 },
  stage: { flex: 1, borderRadius: 16, backgroundColor: '#000', overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  self: { position: 'absolute', top: 12, right: 12, width: 110, height: 150, borderRadius: 12, overflow: 'hidden' },
  video: { flex: 1, borderRadius: 16, backgroundColor: '#000' },
});
