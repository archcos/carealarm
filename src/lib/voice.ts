// The medicine, said out loud: as the sound of the ring, and on the answer screen.
import * as Crypto from 'expo-crypto';
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';

import type { LocalMed } from './store';

// shortcut: Android only (modules/care-voice); without it iPhones ring with the normal tone unless there is a recording
const CareVoice = requireOptionalNativeModule<{
  speakToFile(text: string, uri: string): Promise<boolean>;
  raiseMediaVolume(): number;
  setMediaVolume(volume: number): void;
}>('CareVoice');

export function spokenText(med: LocalMed) {
  const medicine = [med.name, med.dose].filter(Boolean).join(', ');
  return med.patientName ? `It's time for ${med.patientName} to take ${medicine}.` : `It's time to take your ${medicine}.`;
}

/** The sentence as a sound file, made once. Undefined = this phone cannot speak. */
export async function speechFile(text: string): Promise<string | undefined> {
  if (!CareVoice) return undefined;
  try {
    const dir = new Directory(Paths.cache, 'spoken'); // the alarm keeps its own copy
    dir.create({ idempotent: true, intermediates: true });
    const file = new File(dir, `${await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text)}.wav`);
    return file.exists || await CareVoice.speakToFile(text, file.uri) ? file.uri : undefined;
  } catch (e) {
    console.warn('speechFile', e);
    return undefined;
  }
}

/** Media volume is often low or off on a phone that only rings. Returns a function that puts it back. */
export function raiseVolume(): () => void {
  try {
    const before = CareVoice?.raiseMediaVolume();
    return () => { if (before !== undefined) CareVoice?.setMediaVolume(before); };
  } catch (e) {
    console.warn('raiseVolume', e);
    return () => {};
  }
}
