package expo.modules.carevoice

import android.content.Context
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

private const val TIMEOUT_MS = 10_000L

/** What expo-speech and expo-audio cannot do: save speech as a file the alarm can ring with, and set the media volume. */
class CareVoiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val audio: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("CareVoice")

    // Resolves to false, never hangs: arming the alarms waits for this.
    AsyncFunction("speakToFile") { text: String, uri: String, promise: Promise ->
      val file = File(requireNotNull(Uri.parse(uri).path))
      val part = File("${file.path}.part") // a half-written file must never be taken for a finished one
      val main = Handler(Looper.getMainLooper())
      var tts: TextToSpeech? = null
      var finished = false

      // only ever runs on the main thread
      fun finish(ok: Boolean) {
        if (finished) return
        finished = true
        main.removeCallbacksAndMessages(null)
        tts?.shutdown()
        promise.resolve(ok && part.length() > 0 && part.renameTo(file))
      }

      main.post {
        main.postDelayed({ finish(false) }, TIMEOUT_MS)
        tts = TextToSpeech(context) { status ->
          main.post { // with no speech engine this is called before `tts` is set
            val engine = tts
            if (finished || engine == null || status != TextToSpeech.SUCCESS) return@post finish(false)
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
              override fun onStart(id: String) {}
              override fun onDone(id: String) { main.post { finish(true) } }
              @Deprecated("Deprecated in Java")
              override fun onError(id: String) { main.post { finish(false) } }
            })
            engine.setSpeechRate(0.85f) // same as on the answer screen (src/app/call.tsx)
            if (engine.synthesizeToFile(text, null, part, "ring") != TextToSpeech.SUCCESS) finish(false)
          }
        }
      }
    }

    /** Turns the media volume all the way up; returns what it was. */
    Function("raiseMediaVolume") {
      val before = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
      audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
      before
    }

    Function("setMediaVolume") { volume: Int ->
      audio.setStreamVolume(AudioManager.STREAM_MUSIC, volume, 0)
    }
  }
}
