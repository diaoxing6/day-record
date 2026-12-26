package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"
)

const maxFile = 32 << 20
const blank = `{"version":1,"entries":[]}`

var snapshotName = regexp.MustCompile(`^device-[a-zA-Z0-9-]{1,128}\.json$`)
var badRecord = errors.New("记录格式无效。原文件已保留，请检查备份。")

type Request struct{ Command, Revision, Raw, State, RestoreToken string }
type Config struct{ Device, Folder string }
type Diary struct{ Raw, State string }
type Store struct {
	dir                    string
	conf                   Config
	last                   []byte
	local                  Diary
	revision, restoreToken string
	loaded                 bool
}

func unique() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}

func read(path string, limit int64) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("文件类型或大小异常。")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > limit {
		return nil, errors.New("文件过大。")
	}
	return b, nil
}
func write(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".oneday-*.tmp")
	if err != nil {
		return err
	}
	name := f.Name()
	defer os.Remove(name)
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	cerr := f.Close()
	if err != nil {
		return err
	}
	if cerr != nil {
		return cerr
	}
	return replaceFile(name, path)
}
func (s *Store) configure(c Config) error {
	b, err := json.Marshal(c)
	if err != nil {
		return err
	}
	if err = write(filepath.Join(s.dir, "settings.json"), b); err != nil {
		return err
	}
	s.conf = c
	return nil
}
func initStore(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	s := &Store{dir: dir}
	b, err := read(filepath.Join(dir, "settings.json"), 1<<20)
	if os.IsNotExist(err) {
		return s, s.configure(Config{Device: unique()})
	}
	if err != nil {
		return nil, err
	}
	if json.Unmarshal(b, &s.conf) != nil || !regexp.MustCompile("^[0-9a-f]{32}$").MatchString(s.conf.Device) {
		return nil, errors.New("设备信息异常，已保留原文件。")
	}
	return s, nil
}
func validate(raw string) error {
	var data struct {
		Version int
		Entries [][]json.RawMessage
	}
	if len(raw) > maxFile || !utf8.ValidString(raw) || json.Unmarshal([]byte(raw), &data) != nil || data.Version != 1 || data.Entries == nil {
		return badRecord
	}
	last := -36816480
	for _, row := range data.Entries {
		var start, length int
		var name string
		if len(row) != 3 || string(row[0]) == "null" || json.Unmarshal(row[0], &start) != nil || json.Unmarshal(row[1], &length) != nil || json.Unmarshal(row[2], &name) != nil {
			return badRecord
		}
		if start < last || start >= 68374080 || length <= 0 || length >= 1440 || start+length > 68374080 || strings.TrimSpace(strings.ReplaceAll(name, "\u200b", "")) == "" || len(utf16.Encode([]rune(name))) > 24 {
			return badRecord
		}
		for _, c := range name {
			if c < 32 || c == 0x85 || c == 0x2028 || c == 0x2029 {
				return badRecord
			}
		}
		last = start + length
	}
	return nil
}
func validState(state string) bool {
	var doc struct {
		Format           string
		Devices, Records []json.RawMessage
	}
	return len(state) <= maxFile && json.Unmarshal([]byte(state), &doc) == nil && doc.Format == "one-day-sync/1" && doc.Devices != nil && doc.Records != nil
}
func (s *Store) disk() ([]byte, error) {
	b, err := read(filepath.Join(s.dir, "journal.json"), 128<<20)
	if os.IsNotExist(err) {
		return nil, nil
	}
	return b, err
}
func (s *Store) load() (any, error) {
	s.loaded = false
	b, err := s.disk()
	if err != nil {
		return nil, err
	}
	d := Diary{Raw: blank}
	if b != nil {
		if json.Unmarshal(b, &d) != nil || validate(d.Raw) != nil || !validState(d.State) {
			return nil, badRecord
		}
	}
	s.last = b
	s.local = d
	s.revision = unique()
	s.loaded = true
	s.restoreToken = ""
	return map[string]any{"raw": d.Raw, "state": d.State, "revision": s.revision, "device": s.conf.Device, "enabled": s.conf.Folder != ""}, nil
}
func (s *Store) save(q Request) (any, error) {
	restoring := s.restoreToken != "" && q.RestoreToken == s.restoreToken
	if !restoring && (!s.loaded || q.Revision != s.revision) {
		return nil, errors.New("记录已在另一窗口更新。请重新打开一日小记。")
	}
	if validate(q.Raw) != nil || !validState(q.State) {
		return nil, badRecord
	}
	current, err := s.disk()
	if err != nil {
		return nil, err
	}
	if !bytes.Equal(s.last, current) {
		return nil, errors.New("本机文件发生变动，原文件已保留，请重新打开一日小记。")
	}
	d := Diary{Raw: q.Raw, State: q.State}
	b, err := json.Marshal(d)
	if err != nil {
		return nil, err
	}
	if len(b) > 128<<20 {
		return nil, errors.New("记录文件过大，请先导出备份。")
	}
	if len(current) > 0 {
		dir := filepath.Join(s.dir, "Backups")
		if err = os.MkdirAll(dir, 0700); err != nil {
			return nil, err
		}
		file := time.Now().Format("20060102") + ".json"
		if restoring {
			file = "before-restore-" + unique() + ".json"
		}
		path := filepath.Join(dir, file)
		if _, e := os.Stat(path); os.IsNotExist(e) {
			if err = write(path, current); err != nil {
				return nil, err
			}
		} else if e != nil {
			return nil, e
		}
	}
	if err = write(filepath.Join(s.dir, "journal.json"), b); err != nil {
		return nil, err
	}
	s.last = b
	s.local = d
	s.revision = unique()
	s.loaded = true
	s.restoreToken = ""
	return s.revision, nil
}

func cloudDir(folder string, create bool) (string, error) {
	if !filepath.IsAbs(folder) || !strings.EqualFold(filepath.Base(folder), "Scriptable") {
		return "", errors.New("请选择自己 iCloud 云盘里的 Scriptable 文件夹。")
	}
	dir := filepath.Join(folder, "OneDaySync")
	if create {
		if err := os.Mkdir(dir, 0700); err != nil && !os.IsExist(err) {
			return "", err
		}
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return "", errors.New("云盘文件夹暂时无法使用。请检查 iCloud 和 OneDaySync 文件夹。")
	}
	return dir, nil
}
func (s *Store) connect(folder string) error {
	folder = filepath.Clean(folder)
	if _, err := cloudDir(folder, true); err != nil {
		return err
	}
	script := filepath.Join(folder, "一日小记.js")
	contents, err := assets.ReadFile("web/iPhone.js")
	if err != nil {
		return err
	}
	old, err := read(script, maxFile)
	if os.IsNotExist(err) {
		f, e := os.OpenFile(script, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if e != nil {
			return e
		}
		_, err = f.Write(contents)
		closeErr := f.Close()
		if err == nil {
			err = closeErr
		}
	} else if err == nil && !bytes.Equal(contents, old) {
		return errors.New("已有不同的「一日小记.js」。请先给旧脚本改名备份，再重新连接。")
	}
	if err != nil {
		return err
	}
	return s.configure(Config{s.conf.Device, folder})
}
func (s *Store) mine() string { return "device-" + s.conf.Device + ".json" }
func (s *Store) pull() (any, error) {
	dir, err := cloudDir(s.conf.Folder, false)
	if err != nil {
		return nil, err
	}
	list, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	snaps := []string{}
	peers := 0
	own := false
	total := 0
	for _, f := range list {
		if !snapshotName.MatchString(f.Name()) {
			continue
		}
		data, err := read(filepath.Join(dir, f.Name()), maxFile)
		if err != nil {
			return nil, fmt.Errorf("正在等待云盘文件，请确认 iCloud 已完成下载。%w", err)
		}
		total += len(data)
		if total > 2*maxFile || len(snaps) >= 128 {
			return nil, errors.New("云盘文件过多或过大，已暂停本轮合并。")
		}
		if f.Name() == s.mine() {
			own = true
		} else {
			peers++
		}
		snaps = append(snaps, string(data))
	}
	return map[string]any{"enabled": true, "snapshots": snaps, "peers": peers, "own": own, "waiting": false}, nil
}
func (s *Store) push(state string) error {
	if state == "" || state != s.local.State {
		return errors.New("请先保存本机记录。")
	}
	dir, err := cloudDir(s.conf.Folder, false)
	if err != nil {
		return err
	}
	path := filepath.Join(dir, s.mine())
	old, err := read(path, maxFile)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if err == nil && string(old) == state {
		return nil
	}
	if err == nil && !validState(string(old)) {
		return badRecord
	}
	return write(path, []byte(state))
}
func (s *Store) command(q Request) (any, error) {
	switch q.Command {
	case "load":
		return s.load()
	case "save":
		return s.save(q)
	case "prepare":
		if validate(q.Raw) != nil {
			return nil, badRecord
		}
		current, err := s.disk()
		if err != nil {
			return nil, err
		}
		if !s.loaded {
			s.last = current
		}
		s.restoreToken = unique()
		return map[string]any{"raw": q.Raw, "restoreToken": s.restoreToken, "device": s.conf.Device, "enabled": s.conf.Folder != ""}, nil
	case "folder":
		return true, openFolder(s.dir)
	}
	if !s.loaded {
		return nil, errors.New("请先打开本机记录。")
	}
	switch q.Command {
	case "export":
		return s.local.Raw, nil
	case "connect":
		folder, err := chooseCloud()
		if err != nil || folder == "" {
			return false, err
		}
		return true, s.connect(folder)
	case "disconnect":
		return true, s.configure(Config{Device: s.conf.Device})
	case "pull":
		return s.pull()
	case "push":
		return true, s.push(q.State)
	}
	return nil, errors.New("无法识别该操作。")
}
