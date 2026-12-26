package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWindowsStore(t *testing.T) {
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	dir := t.TempDir()
	s, err := initStore(dir)
	must(err)
	call := func(q Request) any { t.Helper(); v, err := s.command(q); must(err); return v }
	load := call(Request{Command: "load"}).(map[string]any)
	if load["raw"] != blank || load["enabled"] != false {
		t.Fatal("nonempty first launch")
	}
	raw := `{"version":1,"entries":[[1410,480,"睡觉"],[1890,30,"玩手机"]]}`
	state := `{"format":"one-day-sync/1","devices":[["` + s.conf.Device + `",2]],"records":[[0,1,0,1,[1410,480,"睡觉"]],[0,2,0,2,[1890,30,"玩手机"]]]}`
	edit := Request{Command: "save", Raw: raw, State: state, Revision: load["revision"].(string)}
	rev := call(edit).(string)
	if _, err = s.command(edit); err == nil {
		t.Fatal("accepted stale write")
	}
	if got := call(Request{Command: "export"}); got != raw {
		t.Fatal("export")
	}
	again, err := initStore(dir)
	must(err)
	if again.conf.Device != s.conf.Device {
		t.Fatal("identity changed")
	}
	d, err := again.load()
	must(err)
	if d.(map[string]any)["state"] != state {
		t.Fatal("reload")
	}
	cloud := filepath.Join(t.TempDir(), "Scriptable")
	must(os.Mkdir(cloud, 0700))
	must(s.connect(cloud))
	must(s.connect(cloud))
	call(Request{Command: "push", State: state})
	dir2 := t.TempDir()
	peer, err := initStore(dir2)
	must(err)
	must(peer.connect(cloud))
	_, err = peer.load()
	must(err)
	polled, err := peer.pull()
	must(err)
	got := polled.(map[string]any)
	if got["own"] != false || got["peers"] != 1 || got["snapshots"].([]string)[0] != state {
		t.Fatal("second device failed to see first")
	}
	if _, err = peer.command(Request{Command: "push", State: state}); err == nil {
		t.Fatal("uncommitted push")
	}
	must(os.WriteFile(filepath.Join(cloud, "一日小记.js"), []byte("original"), 0600))
	if peer.connect(cloud) == nil {
		t.Fatal("unexpectedly replaced a custom script")
	}
	call(Request{Command: "disconnect"})
	if s.conf.Folder != "" {
		t.Fatal("disconnect")
	}
	if _, err = s.command(Request{Command: "prepare", Raw: "{}"}); err == nil {
		t.Fatal("invalid restore")
	}
	token := call(Request{Command: "prepare", Raw: raw}).(map[string]any)["restoreToken"].(string)
	call(Request{Command: "save", Raw: raw, State: state, RestoreToken: token})
	if _, err = s.command(Request{Command: "save", Raw: raw, State: state, Revision: rev, RestoreToken: token}); err == nil {
		t.Fatal("restore token reused")
	}
	backups, err := os.ReadDir(filepath.Join(dir, "Backups"))
	must(err)
	if len(backups) == 0 {
		t.Fatal("missing snapshot")
	}
	must(os.WriteFile(filepath.Join(dir, "journal.json"), []byte("{"), 0600))
	if _, err = s.load(); err == nil {
		t.Fatal("corruption not detected")
	}
	for _, entries := range []string{`[[5,20,"甲"],[12,15,"乙"]]`, `[[5,0,"甲"]]`, `[[1,2,""]]`, `[[null,2,"甲"]]`} {
		if validate(`{"version":1,"entries":`+entries+`}`) == nil {
			t.Fatal("invalid journal accepted")
		}
	}
}

func TestWindowsTransport(t *testing.T) {
	s, err := initStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	app := &appServer{host: "127.0.0.1:50001", key: unique(), store: s}
	get := func(path string) string {
		out := httptest.NewRecorder()
		app.ServeHTTP(out, httptest.NewRequest("GET", "http://"+app.host+path, nil))
		if out.Code != 200 {
			t.Fatalf("missing %s", path)
		}
		return out.Body.String()
	}
	index := get("/")
	if !strings.Contains(index, "connect-src 'self'") || !strings.Contains(index, `src="bridge.js"`) {
		t.Fatal("page doesn't load bridge")
	}
	for file := range files {
		get(file)
	}
	post := func(origin, key string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://"+app.host+"/api", bytes.NewBufferString(`{"command":"load"}`))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Journal", key)
		r.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		app.ServeHTTP(out, r)
		return out
	}
	if post("http://example.com", app.key).Code != http.StatusForbidden || post("http://"+app.host, "").Code != http.StatusForbidden {
		t.Fatal("unexpected session accepted")
	}
	reply := post("http://"+app.host, app.key)
	var body struct{ Result struct{ Raw string } }
	if reply.Code != 200 || json.Unmarshal(reply.Body.Bytes(), &body) != nil || body.Result.Raw != blank {
		t.Fatal(reply.Body.String())
	}
}
