# Trevoci for Windows

A personal spoken tutor for Italian, French and Mandarin. The language model runs on this
PC, so there is no account, key or fee. The tutors, artwork, scenes and prompts are original.

## Set up

1. Update the graphics driver with AMD Software: Adrenalin Edition.
2. Install Ollama from <https://ollama.com/download/windows>. No account is needed.
3. Install Google Chrome if it is missing. Trevoci opens in Chrome because its speech
   recognition is the most dependable, and falls back to Edge.
4. Put `Trevoci.exe` in any folder and open it. Windows may warn that the publisher is
   unknown, because the program is not signed: choose More info, then Run anyway.
5. Press Download when Trevoci offers the language model (about 8 GB, once).
6. Allow the microphone when the browser asks.

Press the space bar or the microphone button to speak. Close the window to finish: the
program ends half a minute later and frees the graphics card.

## If something is wrong

- **Answers take more than about ten seconds.** During a conversation, run `ollama ps` in
  a terminal. The PROCESSOR column should say 100% GPU. If it says CPU, update the AMD
  driver and restart Ollama. Otherwise close games and other programs that use the
  graphics card, or choose the faster model in Settings.
- **A language stays silent.** Chrome's own voices need the internet. For an offline voice,
  add the language in Windows Settings, Time & language, Speech.
- **Trevoci does not open.** See `%APPDATA%\Trevoci\trevoci.log`.

## What leaves this PC

The conversation with the language model does not. Speech does: Chrome sends the microphone
audio to Google to recognize it, and may send the tutor's sentences there to be spoken. In
Edge, Microsoft takes that place. Typing instead of speaking keeps your side on the PC.

Learning data is in `%APPDATA%\Trevoci\data.json`. Trevoci accepts connections only from
this PC.

## Limits

- A model of this size misses some mistakes and sometimes explains one badly. Treat a
  correction as good advice, not as a rule book.
- Say it again shows which words were recognized. It is not a pronunciation score, and a
  Mandarin tone error can go unnoticed when context gives the word away.

## Build and test

`main.go` is the program, and `web/` the interface it contains: `tutor.js` (prompts and
model calls), `voice.js` (speech), `store.js` (learning data), `compare.js` (say it again),
`stage.js` (drawings).

    go build -trimpath -ldflags "-s -w -H windowsgui" -o Trevoci.exe .
    npm test
    PLAYWRIGHT=/path/to/playwright node test/screens.mjs <program> <output folder>

The screen test needs port 11434, so stop Ollama first. After changing `winres/`, run
`go run github.com/tc-hib/go-winres@v0.3.3 make --arch amd64`.
