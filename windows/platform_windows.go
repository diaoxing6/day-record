package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

var (
	winSystem = filepath.Join(os.Getenv("SystemRoot"), "System32")
	winKernel = syscall.NewLazyDLL(filepath.Join(winSystem, "kernel32.dll"))
	winShell  = syscall.NewLazyDLL(filepath.Join(winSystem, "shell32.dll"))
	winOLE    = syscall.NewLazyDLL(filepath.Join(winSystem, "ole32.dll"))
	winUser   = syscall.NewLazyDLL(filepath.Join(winSystem, "user32.dll"))
)

func openUI(url string) error {
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		dir := os.Getenv(env)
		if !filepath.IsAbs(dir) {
			continue
		}
		edge := filepath.Join(dir, "Microsoft", "Edge", "Application", "msedge.exe")
		cmd := exec.Command(edge, "--app="+url, "--new-window")
		if cmd.Start() == nil {
			_ = cmd.Process.Release()
			return nil
		}
	}
	return openFolder(url) // ShellExecute also opens the system's default browser.
}

func openFolder(path string) error {
	target, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	verb, _ := syscall.UTF16PtrFromString("open")
	code, _, _ := winShell.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(target)), 0, 0, 1)
	if code <= 32 {
		return fmt.Errorf("Windows 无法打开窗口（错误 %d）", code)
	}
	return nil
}

func chooseCloud() (string, error) {
	// The modern tree view requires a single-threaded COM apartment.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hr, _, _ := winOLE.NewProc("OleInitialize").Call(0)
	if int32(hr) < 0 {
		return "", errors.New("无法启动 Windows 文件夹选择器。")
	}
	defer winOLE.NewProc("OleUninitialize").Call()
	title, _ := syscall.UTF16PtrFromString("请选择 iCloud 云盘里的 Scriptable 文件夹")
	var display [260]uint16
	info := struct {
		owner, root   uintptr
		display, text *uint16
		flags         uint32
		callback, arg uintptr
		icon          int32
	}{display: &display[0], text: title, flags: 0x01 | 0x50 | 0x200}
	pidl, _, _ := winShell.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&info)))
	if pidl == 0 {
		return "", nil
	}
	defer winOLE.NewProc("CoTaskMemFree").Call(pidl)
	path := make([]uint16, 32768)
	ok, _, _ := winShell.NewProc("SHGetPathFromIDListEx").Call(pidl, uintptr(unsafe.Pointer(&path[0])), uintptr(len(path)), 0)
	if ok == 0 {
		return "", errors.New("请选择本机可访问的 iCloud 云盘文件夹。")
	}
	return syscall.UTF16ToString(path), nil
}

func showError(message string) {
	title, _ := syscall.UTF16PtrFromString("一日小记同步版")
	body, _ := syscall.UTF16PtrFromString(strings.ReplaceAll(message, "\x00", ""))
	winUser.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(body)), uintptr(unsafe.Pointer(title)), 0x10010)
}

func acquireInstance() (func(), error) {
	token, err := syscall.OpenCurrentProcessToken()
	if err != nil {
		return nil, err
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return nil, err
	}
	sid, err := user.User.Sid.String()
	if err != nil {
		return nil, err
	}
	name, _ := syscall.UTF16PtrFromString("Local\\OneDayJournalSync-" + sid)
	handle, _, err := winKernel.NewProc("CreateMutexW").Call(0, 0, uintptr(unsafe.Pointer(name)))
	if handle == 0 {
		return nil, err
	}
	release := func() { _ = syscall.CloseHandle(syscall.Handle(handle)) }
	if err == syscall.ERROR_ALREADY_EXISTS {
		release()
		return nil, errors.New("一日小记已在运行，请切回已打开的窗口。如刚关闭，请稍后重试。")
	}
	return release, nil
}

func replaceFile(from, to string) error {
	src, err := syscall.UTF16PtrFromString(from)
	if err != nil {
		return err
	}
	dst, err := syscall.UTF16PtrFromString(to)
	if err != nil {
		return err
	}
	// MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH
	ok, _, err := winKernel.NewProc("MoveFileExW").Call(uintptr(unsafe.Pointer(src)), uintptr(unsafe.Pointer(dst)), 0x09)
	if ok == 0 {
		return err
	}
	return nil
}
