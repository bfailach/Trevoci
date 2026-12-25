//go:build !windows

package main

import (
	"log"
	"os/exec"
)

// Only used to run and test the program on a development machine.

func showError(string) {}

func hideConsole(*exec.Cmd) {}

func openWindow(address string) { log.Print("Open ", address) }
