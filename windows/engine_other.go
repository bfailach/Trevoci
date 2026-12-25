//go:build !windows

package main

import "errors"

// The speech library is only used on Windows. Elsewhere the browser speaks.
const canSpeak = false

type engine struct{}

func newEngine(voice) (*engine, error)                           { return nil, errors.New("no voices on this system") }
func (*engine) say(string, int, float32) ([]float32, int, error) { return nil, 0, nil }
func (*engine) close()                                           {}
