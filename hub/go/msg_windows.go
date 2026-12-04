//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

// 起動できなかったときに、小さな知らせの窓を出す（コンソールが無いので、だまって消えないように）
func showError(msg string) {
	t, _ := syscall.UTF16PtrFromString("yein Hub")
	m, _ := syscall.UTF16PtrFromString(msg)
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x10)
}
