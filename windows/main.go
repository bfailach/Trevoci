// Trevoci for Windows. One small program that serves the interface to a browser
// window on this PC, keeps the learning data in a file, passes requests to the
// language model in Ollama, and speaks for the tutors. Nothing here listens
// beyond this PC.
package main

import (
	"embed"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	address    = "127.0.0.1:47813"
	page       = "http://localhost:47813"
	ollamaHost = "127.0.0.1:11434"
	maxData    = 20 << 20
	// How long the program outlives its last open window.
	lingering = 30 * time.Second
	// How long it waits for the first window to open.
	opening = 2 * time.Minute
)

//go:embed web
var webFiles embed.FS

var ollamaURL = url.URL{Scheme: "http", Host: ollamaHost}

type app struct {
	dataFile string
	saving   sync.Mutex

	mu      sync.Mutex
	windows int
	closed  *time.Timer
	quit    chan struct{}

	starting sync.Mutex
	ollama   *exec.Cmd // set when this program started Ollama itself

	downloads downloads
	speaker   speaker
}

func main() {
	dir, err := dataDir()
	if err != nil {
		fail("Trevoci could not create its data folder.", err)
	}
	if file, err := os.Create(filepath.Join(dir, "trevoci.log")); err == nil {
		log.SetOutput(file)
	}

	if err := setVoicesDir(); err != nil {
		fail("Trevoci could not create its voices folder.", err)
	}

	listener, err := net.Listen("tcp", address)
	if err != nil {
		if alreadyRunning() {
			openWindow(page)
			return
		}
		fail("Trevoci could not start, because another program is using port 47813.", err)
	}

	a := &app{dataFile: filepath.Join(dir, "data.json"), quit: make(chan struct{})}
	a.closed = time.AfterFunc(opening, func() { close(a.quit) })
	go func() {
		if err := http.Serve(listener, a.handler()); err != nil {
			log.Print(err)
		}
	}()
	go a.startOllama()
	if os.Getenv("TREVOCI_NO_WINDOW") == "" {
		openWindow(page)
	}
	<-a.quit
	a.stopOllama()
}

func dataDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(base, "Trevoci")
	return dir, os.MkdirAll(dir, 0o700)
}

func fail(message string, err error) {
	log.Print(message, " ", err)
	showError(message)
	os.Exit(1)
}

func alreadyRunning() bool {
	client := http.Client{Timeout: 2 * time.Second}
	response, err := client.Get(page + "/status")
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.Header.Get("X-Trevoci") != ""
}

// ---- Web server --------------------------------------------------------------

func (a *app) handler() http.Handler {
	web, err := fs.Sub(webFiles, "web")
	if err != nil {
		panic(err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(web))
	mux.HandleFunc("GET /data", a.readData)
	mux.HandleFunc("PUT /data", a.writeData)
	mux.HandleFunc("GET /status", a.status)
	mux.HandleFunc("GET /window", a.window)
	mux.HandleFunc("POST /voices", a.downloads.serve)
	mux.HandleFunc("POST /speak", a.speaker.serve)

	proxy := &httputil.ReverseProxy{
		FlushInterval: -1,
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(&ollamaURL)
			r.Out.Header.Del("Origin")
			r.Out.Header.Del("Referer")
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			log.Print("Ollama: ", err)
			w.WriteHeader(http.StatusBadGateway)
		},
	}
	mux.Handle("GET /api/tags", proxy)
	mux.Handle("POST /api/chat", proxy)
	mux.Handle("POST /api/pull", proxy)
	return guard(mux)
}

// guard keeps other websites open in the browser away from the learning data
// and the model. A page elsewhere can neither use this host name nor add the
// custom header without permission, which is never given.
func guard(next http.Handler) http.Handler {
	port := address[strings.LastIndex(address, ":"):]
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "localhost"+port && r.Host != "127.0.0.1"+port {
			http.Error(w, "unknown host", http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Header.Get("X-Trevoci") == "" {
			http.Error(w, "missing header", http.StatusForbidden)
			return
		}
		h := w.Header()
		h.Set("X-Trevoci", "1")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'self'; media-src blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

func (a *app) readData(w http.ResponseWriter, _ *http.Request) {
	data, err := os.ReadFile(a.dataFile)
	if errors.Is(err, fs.ErrNotExist) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		log.Print(err)
		http.Error(w, "could not read the data file", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(data)
}

func (a *app) writeData(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxData))
	if err != nil || !json.Valid(data) {
		http.Error(w, "not valid data", http.StatusBadRequest)
		return
	}
	a.saving.Lock()
	defer a.saving.Unlock()
	// Write beside the old file, then swap, so a crash never leaves half a file.
	temporary := a.dataFile + ".new"
	err = os.WriteFile(temporary, data, 0o600)
	if err == nil {
		err = os.Rename(temporary, a.dataFile)
	}
	if err != nil {
		log.Print(err)
		http.Error(w, "could not save", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// window stays open for as long as a Trevoci window does. When the last one has
// been gone for a while, the program ends.
func (a *app) window(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.WriteHeader(http.StatusOK)
	if err := http.NewResponseController(w).Flush(); err != nil {
		return
	}
	a.mu.Lock()
	a.windows++
	a.closed.Stop()
	a.mu.Unlock()

	<-r.Context().Done()

	a.mu.Lock()
	defer a.mu.Unlock()
	a.windows--
	if a.windows == 0 {
		a.closed.Reset(lingering)
	}
}

// ---- Ollama --------------------------------------------------------------------

func (a *app) status(w http.ResponseWriter, _ *http.Request) {
	state := "running"
	if !ollamaAnswers() {
		state = "missing"
		if findOllama() != "" {
			state = "stopped"
			go a.startOllama()
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"ollama": state, "voices": voicesState()})
}

func ollamaAnswers() bool {
	client := http.Client{Timeout: time.Second}
	response, err := client.Get(ollamaURL.String() + "/api/version")
	if err != nil {
		return false
	}
	response.Body.Close()
	return response.StatusCode == http.StatusOK
}

func findOllama() string {
	if path, err := exec.LookPath("ollama"); err == nil {
		return path
	}
	path := filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Ollama", "ollama.exe")
	if _, err := os.Stat(path); err == nil {
		return path
	}
	return ""
}

func (a *app) startOllama() {
	if !a.starting.TryLock() {
		return
	}
	defer a.starting.Unlock()
	path := findOllama()
	if path == "" || ollamaAnswers() {
		return
	}
	command := exec.Command(path, "serve")
	hideConsole(command)
	if err := command.Start(); err != nil {
		log.Print("Could not start Ollama: ", err)
		return
	}
	a.ollama = command
	for range 20 {
		time.Sleep(500 * time.Millisecond)
		if ollamaAnswers() {
			return
		}
	}
}

// stopOllama frees the graphics card. Ollama itself is only closed if this
// program was the one that opened it.
func (a *app) stopOllama() {
	client := http.Client{Timeout: 5 * time.Second}
	if response, err := client.Get(ollamaURL.String() + "/api/ps"); err == nil {
		var loaded struct{ Models []struct{ Name string } }
		if err := json.NewDecoder(response.Body).Decode(&loaded); err != nil {
			log.Print(err)
		}
		response.Body.Close()
		for _, model := range loaded.Models {
			if !strings.HasPrefix(model.Name, "gemma4:") {
				continue
			}
			body, _ := json.Marshal(map[string]any{"model": model.Name, "keep_alive": 0})
			if response, err := client.Post(ollamaURL.String()+"/api/generate", "application/json", strings.NewReader(string(body))); err == nil {
				response.Body.Close()
			}
		}
	}
	a.starting.Lock()
	defer a.starting.Unlock()
	if a.ollama != nil {
		if err := a.ollama.Process.Kill(); err != nil {
			log.Print(err)
		}
	}
}
