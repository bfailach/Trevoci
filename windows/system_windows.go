package main

import (
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func showError(message string) {
	text, _ := syscall.UTF16PtrFromString(message)
	title, _ := syscall.UTF16PtrFromString("Trevoci")
	const iconError = 0x10
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(
		0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), iconError)
}

func hideConsole(command *exec.Cmd) {
	const createNoWindow = 0x08000000
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}

// openWindow prefers Chrome, then Edge, because both offer speech recognition.
func openWindow(address string) {
	for _, relative := range []string{`Google\Chrome\Application\chrome.exe`, `Microsoft\Edge\Application\msedge.exe`} {
		for _, root := range []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"} {
			path := filepath.Join(os.Getenv(root), relative)
			if _, err := os.Stat(path); err != nil {
				continue
			}
			if err := exec.Command(path, "--app="+address, "--window-size=1120,780").Start(); err == nil {
				return
			}
		}
	}
	if err := exec.Command("rundll32", "url.dll,FileProtocolHandler", address).Start(); err != nil {
		log.Print("Could not open a browser: ", err)
	}
}
