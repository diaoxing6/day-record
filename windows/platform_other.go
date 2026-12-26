//go:build !windows

// Test-only substitutes. The production binary uses native Windows dialogs.
package main

import (
	"errors"
	"os"
)

func acquireInstance() (func(), error)  { return func() {}, nil }
func showError(msg string)              { panic(msg) }
func openUI(url string) error           { return errors.New("仅支持在 Windows 打开") }
func openFolder(path string) error      { return nil }
func chooseCloud() (string, error)      { return "", nil }
func replaceFile(from, to string) error { return os.Rename(from, to) }
