package main

import (
	"archive/tar"
	"bytes"
	"compress/bzip2"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// The tutors' voices run on this PC. The speech library and the voice models
// are downloaded once, from the library's own releases, and checked against
// the checksums below.

const releases = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"

type archive struct {
	name, path, sum string
	size            int64
	keep            func(string) bool // which files to keep, or nil for all
}

var archives = []archive{
	{name: "library", path: "v1.13.8/sherpa-onnx-v1.13.8-win-x64-shared-MT-Release.tar.bz2", size: 24805859,
		sum:  "6dffdc715a4465b989446a6105265d2cb345e7101591a17d35534b6758f6e8df",
		keep: func(file string) bool { return file == "lib/onnxruntime.dll" || file == "lib/sherpa-onnx-c-api.dll" }},
	{name: "french", path: "tts-models/vits-piper-fr_FR-upmc-medium.tar.bz2", size: 80422639,
		sum: "e9830a331a16f6cc5ef3116a287065e015d3495c3f56b974889a266da7f89a7f"},
	{name: "kokoro", path: "tts-models/kokoro-multi-lang-v1_0.tar.bz2", size: 349886476,
		sum: "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4"},
}

// Paths are relative to the voices folder, which becomes the working folder,
// because the library cannot open paths with accents in them.
type voice struct {
	model, tokens, phonemes   string
	styles, lexicon, language string // Kokoro only
	rules                     string
	speaker                   int
}

var tutorVoices = map[string]voice{
	"it": {model: "kokoro/model.onnx", tokens: "kokoro/tokens.txt", phonemes: "kokoro/espeak-ng-data", styles: "kokoro/voices.bin", language: "it", speaker: 35},
	"fr": {model: "french/fr_FR-upmc-medium.onnx", tokens: "french/tokens.txt", phonemes: "french/espeak-ng-data", speaker: 1},
	"zh": {model: "kokoro/model.onnx", tokens: "kokoro/tokens.txt", phonemes: "kokoro/espeak-ng-data", styles: "kokoro/voices.bin",
		lexicon: "kokoro/lexicon-us-en.txt,kokoro/lexicon-zh.txt", rules: "kokoro/date-zh.fst,kokoro/number-zh.fst,kokoro/phone-zh.fst", speaker: 47},
}

var voicesDir string

func setVoicesDir() error {
	base, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	voicesDir = filepath.Join(base, "Trevoci", "voices")
	if err := os.MkdirAll(voicesDir, 0o700); err != nil {
		return err
	}
	return os.Chdir(voicesDir)
}

func (a archive) installed() bool {
	_, err := os.Stat(filepath.Join(voicesDir, a.name))
	return err == nil
}

// voicesState is "ready", "missing" or "unavailable".
func voicesState() string {
	if !canSpeak {
		return "unavailable"
	}
	for _, a := range archives {
		if !a.installed() {
			return "missing"
		}
	}
	return "ready"
}

// ---- Download ------------------------------------------------------------------

type downloads struct{ busy sync.Mutex }

// serve reports progress in the same form as Ollama does for its models.
func (d *downloads) serve(w http.ResponseWriter, r *http.Request) {
	report := func(line map[string]any) {
		json.NewEncoder(w).Encode(line)
		http.NewResponseController(w).Flush()
	}
	if !d.busy.TryLock() {
		report(map[string]any{"error": "another window is already downloading the voices"})
		return
	}
	defer d.busy.Unlock()
	progress := func(a archive, done int64) {
		report(map[string]any{"digest": a.name, "total": a.size, "completed": done})
	}
	for _, a := range archives {
		progress(a, 0)
	}
	for _, a := range archives {
		if !a.installed() {
			if err := a.install(r.Context(), releases+a.path, func(done int64) { progress(a, done) }); err != nil {
				log.Print("Voices: ", err)
				report(map[string]any{"error": "the voices could not be downloaded. Check the internet connection and the free disk space"})
				return
			}
		}
		progress(a, a.size)
	}
}

type meter struct {
	io.Reader
	done   int64
	last   time.Time
	report func(int64)
}

func (m *meter) Read(p []byte) (int, error) {
	n, err := m.Reader.Read(p)
	m.done += int64(n)
	if time.Since(m.last) > 300*time.Millisecond {
		m.last = time.Now()
		m.report(m.done)
	}
	return n, err
}

// install unpacks beside the final place and only moves there once complete.
func (a archive) install(ctx context.Context, url string, report func(int64)) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", url, response.Status)
	}
	partial := filepath.Join(voicesDir, a.name+".part")
	if err := os.RemoveAll(partial); err != nil {
		return err
	}
	sum := sha256.New()
	stream := io.TeeReader(&meter{Reader: response.Body, report: report}, sum)
	if err := a.unpack(stream, partial); err != nil {
		return err
	}
	if _, err := io.Copy(io.Discard, stream); err != nil {
		return err
	}
	if got := hex.EncodeToString(sum.Sum(nil)); got != a.sum {
		os.RemoveAll(partial)
		return fmt.Errorf("%s: unexpected contents, checksum %s", url, got)
	}
	return os.Rename(partial, filepath.Join(voicesDir, a.name))
}

func (a archive) unpack(compressed io.Reader, dir string) error {
	files := tar.NewReader(bzip2.NewReader(compressed))
	for {
		header, err := files.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		_, name, _ := strings.Cut(strings.TrimPrefix(header.Name, "./"), "/")
		if header.Typeflag != tar.TypeReg || a.keep != nil && !a.keep(name) {
			continue
		}
		if !filepath.IsLocal(name) {
			return fmt.Errorf("unsafe path %q", header.Name)
		}
		path := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return err
		}
		file, err := os.Create(path)
		if err != nil {
			return err
		}
		_, err = io.Copy(file, files)
		if err := errors.Join(err, file.Close()); err != nil {
			return err
		}
	}
}

// ---- Speaking --------------------------------------------------------------------

// speaker keeps one voice loaded, for the language in use.
type speaker struct {
	mu       sync.Mutex
	language string
	engine   *engine
}

// serve answers with a WAV file. With no text it only loads the voice.
func (s *speaker) serve(w http.ResponseWriter, r *http.Request) {
	var ask struct {
		Language, Text string
		Speed          float32
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&ask); err != nil {
		http.Error(w, "not a valid request", http.StatusBadRequest)
		return
	}
	v, known := tutorVoices[ask.Language]
	if !known || voicesState() != "ready" {
		http.Error(w, "no such voice", http.StatusNotFound)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Context().Err() != nil {
		return // the learner has moved on
	}
	if s.language != ask.Language {
		if s.engine != nil {
			s.engine.close()
			s.engine, s.language = nil, ""
		}
		loaded, err := newEngine(v)
		if err != nil {
			log.Print("Voice ", ask.Language, ": ", err)
			http.Error(w, "the voice could not be loaded", http.StatusInternalServerError)
			return
		}
		s.engine, s.language = loaded, ask.Language
	}
	if strings.TrimSpace(ask.Text) == "" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	samples, rate, err := s.engine.say(ask.Text, v.speaker, min(max(ask.Speed, 0.5), 1.5))
	if err != nil {
		log.Print("Voice ", ask.Language, ": ", err)
		http.Error(w, "the voice failed", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "audio/wav")
	w.Write(wav(samples, rate))
}

func wav(samples []float32, rate int) []byte {
	const header, width = 44, 2
	size := len(samples) * width
	out := bytes.NewBuffer(make([]byte, 0, header+size))
	put := func(values ...any) {
		for _, v := range values {
			binary.Write(out, binary.LittleEndian, v)
		}
	}
	put([]byte("RIFF"), uint32(header-8+size), []byte("WAVEfmt "), uint32(16), uint16(1), uint16(1),
		uint32(rate), uint32(rate*width), uint16(width), uint16(8*width), []byte("data"), uint32(size))
	pcm := make([]int16, len(samples))
	for i, s := range samples {
		pcm[i] = int16(min(max(s, -1), 1) * 32767)
	}
	put(pcm)
	return out.Bytes()
}
