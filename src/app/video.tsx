// Live video call, both sides. Built for weak data: on a poor link it drops to voice, and if the call
// can't connect at all the patient still gets the medicine's recorded video from the phone.
import { AudioSession, isTrackReference, LiveKitRoom, useLocalParticipant, useRemoteParticipants, useRoomContext, useTracks, VideoTrack } from '@livekit/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ConnectionQuality, RoomEvent, Track, type Participant } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import RNCallKeep from 'react-native-callkeep';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, colors } from '@/components/ui';
import { callToken, RING_MS } from '@/lib/calls';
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
  const stopped = useRef(false); // hung up or ended: later disconnect/end events must not navigate again

  useEffect(() => {
    connected.current = stopped.current = false;
    AudioSession.startAudioSession();
    callToken(peerId, ring === '1')
      .then((c) => (ring === '1' && !c.rang ? stop('not-reachable') : setConn(c)))
      .catch(() => stop('failed'));
    // weak data: if the room isn't up in 15 s, stop waiting
    const t = setTimeout(() => !connected.current && stop('failed'), CONNECT_MS);
    return () => { clearTimeout(t); AudioSession.stopAudioSession(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerId, ring, attempt]);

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
    <SafeAreaView style={styles.screen}>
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
          <InCall name={name} ringing={ring === '1'} onNoAnswer={() => stop('no-answer')} onPeerLeft={hangUp} onHangUp={hangUp} />
        </LiveKitRoom>
      ) : (
        <View style={styles.center}><Text style={styles.big}>Connecting…</Text></View>
      )}
    </SafeAreaView>
  );
}

function InCall({ name, ringing, onNoAnswer, onPeerLeft, onHangUp }: {
  name?: string; ringing: boolean; onNoAnswer: () => void; onPeerLeft: () => void; onHangUp: () => void;
}) {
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
    if (remotes.length) hadPeer.current = true;
    else if (hadPeer.current) onPeerLeft();
    if (remotes.length) return;
    const t = setTimeout(onNoAnswer, RING_MS); // the patient's phone stops ringing at the same time
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remotes.length]);

  const peer = remotes[0]?.name || name || '';
  return (
    <View style={{ flex: 1, gap: 16 }}>
      <View style={styles.top}>
        <Text style={styles.name} accessibilityRole="header">{peer}</Text>
        <Text style={styles.small}>
          {!remotes.length ? (ringing ? 'Calling…' : 'Connecting…') : voiceOnly ? '🔈 Weak signal: voice only' : 'Video call'}
        </Text>
      </View>
      <View style={styles.stage}>
        {remoteCam && !voiceOnly ? (
          <VideoTrack trackRef={remoteCam} style={StyleSheet.absoluteFill} objectFit="cover" />
        ) : (
          <Text style={styles.avatar}>{peer.slice(0, 1).toUpperCase() || '📞'}</Text>
        )}
        {localCam && !voiceOnly && <VideoTrack trackRef={localCam} style={styles.self} objectFit="cover" mirror zOrder={1} />}
      </View>
      {voiceOnly && <Button label="📹  Turn video back on" onPress={() => setVoiceOnly(false)} />}
      <Button big label="End call" color={colors.red} onPress={onHangUp} />
    </View>
  );
}

function Ended({ reason, name, onRetry, onClose }: { reason: Ended; name?: string; onRetry: () => void; onClose: () => void }) {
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
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.big}>{text}</Text>
        {med && <Text style={styles.small}>Here is your message about {med.name}.</Text>}
      </View>
      {med ? <VideoView player={player} style={styles.video} contentFit="contain" nativeControls /> : <View style={{ flex: 1 }} />}
      <View style={{ gap: 16 }}>
        {!isPatient && <Button big label="📞  Try again" color={colors.green} onPress={onRetry} />}
        <Button label="Close" color={colors.muted} onPress={onClose} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B1F3A', padding: 20, gap: 16 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  top: { alignItems: 'center', gap: 8, paddingTop: 24 },
  small: { color: '#C9D6EA', fontSize: 22, textAlign: 'center' },
  name: { color: '#fff', fontSize: 40, fontWeight: '800', textAlign: 'center' },
  big: { color: '#fff', fontSize: 30, fontWeight: '700', textAlign: 'center' },
  stage: { flex: 1, borderRadius: 16, backgroundColor: '#000', overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  avatar: { color: '#fff', fontSize: 96, fontWeight: '800' },
  self: { position: 'absolute', top: 12, right: 12, width: 110, height: 150, borderRadius: 12, overflow: 'hidden' },
  video: { flex: 1, borderRadius: 16, backgroundColor: '#000' },
});
