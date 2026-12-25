package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// A tar.bz2 with pack/a.txt and pack/lib/b.txt, holding "a" and "b".
const packed = "QlpoOTFBWSZTWeapx08AAJF7gMmAAAJAAf2AEQB4LF5ACAggAHISpGmhiANNA9TagkiU/VBtTTNTTyjJg41LgdAFavCSEYYfyhcFC8mdw8MJA4DKc83bEgFAwItaQjzOKDGNYJOW7EmDj6hMa33YRCzx7igopQUxLhjA/F3JFOFCQ5qnHTw="

func TestInstall(t *testing.T) {
	voicesDir = t.TempDir()
	data, err := base64.StdEncoding.DecodeString(packed)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.Write(data) }))
	defer server.Close()
	sum := sha256.Sum256(data)
	a := archive{name: "test", sum: "wrong", keep: func(file string) bool { return file == "lib/b.txt" }}

	if err := a.install(context.Background(), server.URL, func(int64) {}); err == nil || a.installed() {
		t.Fatal("an archive with the wrong checksum was installed")
	}
	a.sum = hex.EncodeToString(sum[:])
	if err := a.install(context.Background(), server.URL, func(int64) {}); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(voicesDir, "test", "lib", "b.txt")); err != nil || string(got) != "b" {
		t.Fatalf("got %q, %v", got, err)
	}
	if _, err := os.Stat(filepath.Join(voicesDir, "test", "a.txt")); err == nil {
		t.Fatal("an unwanted file was kept")
	}
}

func TestWAV(t *testing.T) {
	file := wav([]float32{0, 1, -2}, 24000)
	if len(file) != 50 || string(file[:4]) != "RIFF" || file[40] != 6 {
		t.Fatalf("unexpected header % x", file[:44])
	}
	if file[46] != 0xff || file[47] != 0x7f || file[48] != 0x01 || file[49] != 0x80 {
		t.Fatalf("unexpected samples % x", file[44:])
	}
}
