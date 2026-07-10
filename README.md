# Stream Mix Spectrogram

Static GitHub Pages app with two full-screen spectrograms:

- top: audible mix of `https://libretime.bauhaus.fm/_a` plus a hardcoded WAV, shown from 0-15000 Hz
- bottom: hardcoded WAV only, shown from 6000-8500 Hz with 300% horizontal zoom

There is one visible **Start** button. After playback starts, the button disappears and only the two spectrograms remain.

If audio is playing but the analyzers receive silence or there is no energy in the selected bands, the page shows `No analyser signal in the selected bands.`

During startup, the button area shows which step is running: loading, reading, decoding the WAV, or starting the stream.

The spectrogram uses float FFT magnitudes, one vertical pixel per FFT bin for each selected range, no frequency-bin averaging, disabled canvas smoothing, and pixelated CSS scaling.

## WAV file

The WAV URL is set near the top of `app.js`:

```js
const WAV_URL = "audio-file.wav";
```

Most reliable option: upload the WAV into the same GitHub repository next to `index.html` and name it `audio-file.wav`.

Google Drive can work only if the URL is a direct downloadable file URL and Google sends CORS headers that allow browser audio decoding. If it fails, use the same-repository WAV file approach or host the WAV on a static file host with CORS enabled.
