# Orbish for Windows

A personal spoken tutor for Italian, French and Mandarin. The language model
runs on this PC, so there is no account, key or fee. One glass orb with a pixel face
speaks for the three tutors: Nerina, Bastien and Lin Yue. The tutors, artwork, scenes and
prompts are original.

It was called Trevoci up to version 0.13. The first start of Orbish copies the learning data and
moves the downloaded voices from there, so nothing is lost or downloaded again. Close Trevoci
first. Its folder can be deleted afterwards.

## Set up

1. Update the graphics driver with AMD Software: Adrenalin Edition.
2. Install Ollama from <https://ollama.com/download/windows>. No account is needed.
3. Nothing else is needed. Orbish opens in Microsoft Edge, which has the most natural
   voices for the three languages, free and without a key. Settings can switch it to
   Google Chrome.
4. Extract the whole zip into a folder, then open `Orbish.cmd` there. Windows may ask you
   to confirm, because the file came from the internet. A small text window stays open
   behind Orbish while it runs.
5. Press Download when Orbish offers the language model (about 8 GB, once).
   The tutors also have voices that run on this PC (about 0.5 GB, once). They sound less
   natural and are only needed in Chrome or without the internet. Settings downloads them.
6. Press Download listening for this PC, once for Chinese (about 160 MB) and once for Italian
   and French together (about 490 MB). Speech is then recognized without the browser's online
   service.
7. Allow the microphone when the browser asks.

Press the space bar or the microphone button to speak. Close the window to finish: the
program ends half a minute later and frees the graphics card.

The first screen shows one situation at a time. The arrows on the screen or the keyboard, or the
names along the bottom, choose another. Start begins it.

In a conversation the screen holds the tutor's latest sentence. If yours had a mistake, it stands
above, with the wrong words struck out and the right ones beside them. Earlier lines brings back
the rest, and Type instead opens a box for writing.

Random encounter, among the situations, makes up an everyday one to act out: who you
meet, what has happened and what to achieve. Another one makes up the next.

Halfway through an encounter something goes wrong, and the aim changes. The people you meet
remember you: they may turn up again, and Progress lists them, with Meet again and Forget.

Mistakes to practise, on the first screen and in Progress, takes one mistake that keeps coming
back. You put your own sentence right, then say four new ones that need the same point. Only the
first try counts, and four of five is a pass. After three passes on different days the mistake
leaves the list.

Listening practice, among the situations too, keeps the tutor's words hidden until you answer. You can also write down
what you heard and see what you missed; for Chinese, pinyin without tones will do. Hide text
does the same in any conversation.

After you say a Chinese sentence, Compare my tones draws the pitch of each syllable beside Lin
Yue's. Say it, under a correction, does so as well. This needs listening for this PC. Lin
Yue's line comes from the voice that runs on this PC, so it needs the tutors' own voices too,
even if you hear another one.

The orb shows how the tutor takes what you say: happy, amused, surprised, curious, sad,
worried, annoyed, confused, proud or touched. Its light and outline move with the mood.

A short sound tells whether your sentence was right, once the tutor has finished speaking.
Settings switches the sounds and the movement off.

## If something is wrong

- **Answers are slow.** Settings, Performance says how many of the model's layers run on
  the graphics card and how long the last reply took. If some layers run on the processor,
  close games and other programs that use the card, update the AMD driver and Ollama, and
  restart the PC, or choose the smaller model. Do not rely on `ollama ps`: with a model that
  has a helper model, it can say 100% GPU when that is not so.
- **A voice sounds artificial.** In Settings, choose one whose name contains Natural. Only
  Edge offers them, and they need the internet.
- **Orbish does not understand you.** Download listening for this PC, offered on the first
  screen and in Settings for the language chosen there.
- **It still does not understand you.** In Settings, Copy a performance report says how the last
  attempt to listen ended.
- **A language stays silent.** In Settings, download the tutors' own voices. No Windows
  voice is needed.
- **Orbish does not open.** The text window says why.

## What leaves this PC

The conversation with the language model does not, nor does your speech once listening for this
PC is downloaded. Until then, Edge sends the microphone audio to Microsoft to recognize it.
Edge also sends the tutor's sentences to Microsoft to speak them. In Chrome, Google takes that
place. For privacy, download listening and choose the tutor's voice "on this PC" in Settings.
Those send nothing.

Learning data is in `%APPDATA%\Orbish\data.json`. Orbish accepts connections only from
this PC.

## Limits

- A model of this size misses some mistakes and sometimes explains one badly. Treat a
  correction as good advice, not as a rule book.
- Say it again shows which words were recognized. It is not a pronunciation score, and a
  Mandarin tone error can go unnoticed when context gives the word away.
- Orbish draws your tones but does not say whether they are right. A judge was tried: a small
  network that hears only the pitch, loudness and timing. On 945 recordings of native speakers
  reading sentences ([FLEURS](https://huggingface.co/datasets/google/fleurs), kept out of its
  training) it named 61% of the tones correctly. Set to call 5% of right tones wrong, which is
  about one false alarm in every three sentences of seven syllables, it noticed 42% of wrong
  ones. That is not good enough to correct anybody. It was not measured on learners.

## How it is put together

There is no Orbish program file. `Orbish.cmd` starts the official, signed Node.js program
in `node/`, which runs the readable code in `app/`:

- `main.mjs` is the server that only this PC can reach.
- `voices.mjs` and `unpack.mjs` download the tutors' voices and speak with them.
- `hearing.mjs` recognizes speech, and `silero_vad.onnx` tells it where speech begins and ends.
- `tones.mjs` follows the pitch of a Chinese sentence, syllable by syllable. The pinyin comes
  from [pinyin-pro](https://github.com/zh-lx/pinyin-pro) (MIT). `web/tones.js` draws the curves.
- `placement.mjs` reads from Ollama's log how much of the model is on the graphics card.
- `web/` is the interface: `tutor.js` (prompts and model calls), `voice.js` (speech),
  `microphone.js` and `recorder.js` (recording for the recognition on this PC),
  `store.js` (learning data), `compare.js` (say it again, and what a correction changed),
  `poster.js` (the large titles), `icons.js` (the icons and flags),
  `stage.js` (the orb and its faces), `encounters.js` (what random encounters are made of and
  who returns), `drill.js` (the
  practice of a mistake).
  `orb-dawn.webp` was rendered beforehand, so that the orb takes almost nothing from the
  graphics card, which the language model needs.
  `glass.js` moves its light and outline with a small shader, and `sounds.js` makes the
  sounds.

To work on it, with Node.js 22 or later:

    npm ci
    npm start
    npm test
    PLAYWRIGHT=/path/to/playwright node test/screens.mjs <output folder>
    ./package.sh <output folder>

The screen test needs port 11434, so stop Ollama first.

## Voices and licenses

The voices are downloaded from the releases of
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0) and are not part of this
repository. The library itself comes from npm, at the version and checksum in
`package-lock.json`. Italian and Mandarin use [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M)
(Apache 2.0). French uses a Piper voice made from the
[UPMC Pierre](https://github.com/marytts/upmc-pierre-data) recordings (CC BY-SA 4.0). Mandarin is
recognized by [SenseVoice Small](https://github.com/FunAudioLLM/SenseVoice) (FunASR model
license), and Italian and French by
[Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) (CC BY 4.0), made by Moondream from
NVIDIA's Parakeet. Both are downloaded in the same way. Speech is found by
[Silero VAD](https://github.com/snakers4/silero-vad) (MIT), which is included. They
include data from [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL 3). The fonts are
under the Open Font License, beside them in `web/fonts/`.
