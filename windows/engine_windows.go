package main

import (
	"errors"
	"math"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

const canSpeak = true

// The structs below mirror sherpa-onnx/c-api/c-api.h of the pinned release.
// Settings left at zero take the library's defaults.

type (
	cString = *byte

	vitsConfig struct {
		model, lexicon, tokens, dataDir      cString
		noiseScale, noiseScaleW, lengthScale float32
		dictDir                              cString
	}
	matchaConfig struct {
		acousticModel, vocoder, lexicon, tokens, dataDir cString
		noiseScale, lengthScale                          float32
		dictDir                                          cString
	}
	kokoroConfig struct {
		model, voices, tokens, dataDir cString
		lengthScale                    float32
		dictDir, lexicon, lang         cString
	}
	kittenConfig struct {
		model, voices, tokens, dataDir cString
		lengthScale                    float32
	}
	zipvoiceConfig struct {
		tokens, encoder, decoder, vocoder, dataDir, lexicon cString
		featScale, tShift, targetRMS, guidanceScale         float32
	}
	pocketConfig struct {
		lmFlow, lmMain, encoder, decoder, textConditioner, vocab, tokenScores cString
		cacheCapacity                                                         int32
	}
	supertonicConfig struct {
		durationPredictor, textEncoder, vectorEstimator, vocoder, ttsJSON, unicodeIndexer, voiceStyle cString
	}
	speechConfig struct {
		vits           vitsConfig
		threads, debug int32
		provider       cString
		matcha         matchaConfig
		kokoro         kokoroConfig
		kitten         kittenConfig
		zipvoice       zipvoiceConfig
		pocket         pocketConfig
		supertonic     supertonicConfig
		ruleFSTs       cString
		maxSentences   int32
		ruleFARs       cString
		silenceScale   float32
	}
	generatedAudio struct {
		samples    *float32
		n          int32
		sampleRate int32
	}
)

var speechLibrary struct {
	create, destroy, generate, free *syscall.Proc
}

func loadSpeechLibrary() error {
	if speechLibrary.create != nil {
		return nil
	}
	dir := filepath.Join(voicesDir, "library", "lib")
	// Windows has an older onnxruntime.dll of its own. Loading ours first by its
	// full path makes the speech library use it.
	if _, err := syscall.LoadDLL(filepath.Join(dir, "onnxruntime.dll")); err != nil {
		return err
	}
	dll, err := syscall.LoadDLL(filepath.Join(dir, "sherpa-onnx-c-api.dll"))
	if err != nil {
		return err
	}
	find := func(name string) (proc *syscall.Proc) {
		if err == nil {
			proc, err = dll.FindProc("SherpaOnnx" + name)
		}
		return proc
	}
	destroy, generate, free := find("DestroyOfflineTts"), find("OfflineTtsGenerate"), find("DestroyOfflineTtsGeneratedAudio")
	create := find("CreateOfflineTts")
	if err != nil {
		return err
	}
	speechLibrary.create, speechLibrary.destroy = create, destroy
	speechLibrary.generate, speechLibrary.free = generate, free
	return nil
}

type engine struct{ handle uintptr }

func newEngine(v voice) (*engine, error) {
	if err := loadSpeechLibrary(); err != nil {
		return nil, err
	}
	text := func(s string) cString {
		if s == "" {
			return nil
		}
		p, _ := syscall.BytePtrFromString(s)
		return p
	}
	// Leave half of the processor for the browser and the language model.
	config := &speechConfig{threads: int32(min(max(runtime.NumCPU()/2, 1), 8)), provider: text("cpu"), maxSentences: 1, ruleFSTs: text(v.rules)}
	if v.styles == "" {
		config.vits = vitsConfig{model: text(v.model), tokens: text(v.tokens), dataDir: text(v.phonemes)}
	} else {
		config.kokoro = kokoroConfig{model: text(v.model), voices: text(v.styles), tokens: text(v.tokens), dataDir: text(v.phonemes), lexicon: text(v.lexicon), lang: text(v.language)}
	}
	handle, _, _ := speechLibrary.create.Call(uintptr(unsafe.Pointer(config)))
	runtime.KeepAlive(config)
	if handle == 0 {
		return nil, errors.New("the voice could not be loaded")
	}
	return &engine{handle}, nil
}

// say returns mono samples between -1 and 1, and how many there are per second.
func (e *engine) say(text string, speaker int, speed float32) ([]float32, int, error) {
	words, err := syscall.BytePtrFromString(text)
	if err != nil {
		return nil, 0, err
	}
	result, _, _ := speechLibrary.generate.Call(e.handle, uintptr(unsafe.Pointer(words)), uintptr(speaker), uintptr(math.Float32bits(speed)))
	if result == 0 {
		return nil, 0, errors.New("the voice produced nothing")
	}
	defer speechLibrary.free.Call(result)
	audio := *(**generatedAudio)(unsafe.Pointer(&result))
	if audio.n <= 0 {
		return nil, 0, errors.New("the voice produced nothing")
	}
	return append([]float32(nil), unsafe.Slice(audio.samples, audio.n)...), int(audio.sampleRate), nil
}

func (e *engine) close() { speechLibrary.destroy.Call(e.handle) }
