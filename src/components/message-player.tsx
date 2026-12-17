import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Button, IconTile, Row } from '@/components/ui';

/** `uri`: undefined = still loading, null = could not be loaded. `path`: where it is stored; none = recorded just now. */
export type Message = { kind: 'voice' | 'video'; uri?: string | null; path?: string };

/** Caregiver: the voice or video message of a medicine, to play or delete. */
export function MessagePlayer({ message: { kind, uri, path }, onDelete }: { message: Message; onDelete: () => void }) {
  const { r } = useTheme();
  const isVideo = kind === 'video';
  const voice = useAudioPlayer(isVideo ? null : uri ?? null);
  const video = useVideoPlayer(isVideo ? uri ?? null : null);
  const voicePlaying = useAudioPlayerStatus(voice).playing;
  const videoPlaying = useEvent(video, 'playingChange', { isPlaying: video.playing }).isPlaying;
  const playing = isVideo ? videoPlaying : voicePlaying;

  async function toggle() {
    if (playing) return (isVideo ? video : voice).pause();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (isVideo) return video.replay(); // always from the start
    await voice.seekTo(0);
    voice.play();
  }

  return (
    <>
      <Row left={<IconTile name={isVideo ? 'video' : 'mic'} />} title={isVideo ? 'Video message' : 'Voice message'}
        subtitle={uri === null ? 'Could not load it. Check your internet, then open this medicine again.'
          : !path ? 'New. Tap Save to keep it.'
          : isVideo ? 'Plays when the patient answers.' : 'The patient hears this at medicine time.'} />
      {isVideo && uri && <VideoView player={video} nativeControls={false} contentFit="contain" style={{ height: 240, borderRadius: r.tile, backgroundColor: '#000' }} />}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={playing ? 'Stop' : uri === undefined ? 'Loading…' : 'Play'} icon={playing ? 'stop' : 'play'} disabled={!uri} style={{ flex: 1 }} onPress={toggle} />
        <Button label="Delete" icon="trash" kind="soft" style={{ flex: 1 }} onPress={onDelete} />
      </View>
    </>
  );
}
