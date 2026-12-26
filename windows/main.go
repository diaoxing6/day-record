package main

import (
	"embed"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed web/*
var assets embed.FS

type appServer struct {
	host, key string
	store     *Store
	mu        sync.Mutex
	expires   time.Time
}

var files = map[string]string{
	"/": "text/html; charset=utf-8", "/index.html": "text/html; charset=utf-8",
	"/journal.css": "text/css", "/sync.css": "text/css",
	"/sync.js": "text/javascript", "/bridge.js": "text/javascript", "/journal.js": "text/javascript", "/link.js": "text/javascript",
	"/icon.png": "image/png",
}

func (app *appServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "same-origin")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("X-Content-Type-Options", "nosniff")
	if r.Host != app.host {
		http.Error(w, "无效的地址。", 403)
		return
	}
	if r.URL.Path != "/api" {
		kind, ok := files[r.URL.Path]
		if !ok || r.Method != "GET" {
			http.NotFound(w, r)
			return
		}
		name := r.URL.Path
		if name == "/" {
			name = "/index.html"
		}
		data, err := assets.ReadFile("web" + name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		h.Set("Content-Type", kind)
		w.Write(data)
		return
	}
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+app.host || r.Header.Get("X-Journal") != app.key || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		http.Error(w, "请重新打开一日小记。", 403)
		return
	}
	var req Request
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<20))
	if decoder.Decode(&req) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		http.Error(w, "请求格式不正确。", 400)
		return
	}
	result, err := app.handle(req)
	h.Set("Content-Type", "application/json; charset=utf-8")
	if err != nil {
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
	} else {
		json.NewEncoder(w).Encode(map[string]any{"result": result})
	}
}
func (app *appServer) handle(req Request) (any, error) {
	app.mu.Lock()
	defer app.mu.Unlock()
	app.expires = time.Now().Add(30 * time.Minute)
	switch req.Command {
	case "ping":
		return true, nil
	case "bye":
		app.expires = time.Now().Add(4 * time.Second)
		return true, nil
	}
	return app.store.command(req)
}
func (app *appServer) expired() bool {
	app.mu.Lock()
	defer app.mu.Unlock()
	return time.Now().After(app.expires)
}
func run() error {
	release, err := acquireInstance()
	if err != nil {
		return err
	}
	defer release()
	dir := os.Getenv("LOCALAPPDATA")
	if !filepath.IsAbs(dir) {
		return errors.New("找不到当前用户的数据目录。")
	}
	store, err := initStore(filepath.Join(dir, "OneDayJournal"))
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	app := &appServer{host: listener.Addr().String(), key: unique() + unique(), store: store, expires: time.Now().Add(2 * time.Minute)}
	srv := &http.Server{Handler: app, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 60 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(listener) }()
	defer srv.Close()
	if err = openUI("http://" + app.host + "/#" + app.key); err != nil {
		return err
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case err := <-done:
			return err
		case <-ticker.C:
			if app.expired() {
				return nil
			}
		}
	}
}
func main() {
	if err := run(); err != nil {
		showError(err.Error())
	}
}
