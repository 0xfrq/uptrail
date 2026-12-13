package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSnapshot(t *testing.T) {
	payload := bytes.Repeat([]byte("1234"), 1024)
	for _, tc := range []struct {
		accept  string
		size    int
		encoded bool
	}{
		{"gzip", 64, false}, {"br,gzip;q=0", 4096, false}, {"gzip, deflate, br", 4096, true},
	} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "/api/state", nil)
		r.Header.Set("Accept-Encoding", tc.accept)
		if err := sendSnapshot(w, r, payload[:tc.size]); err != nil {
			t.Fatal(err)
		}
		var reader io.Reader = w.Body
		if (w.Header().Get("Content-Encoding") == "gzip") != tc.encoded {
			t.Fatal(tc)
		}
		if tc.encoded {
			gz, err := gzip.NewReader(reader)
			if err != nil {
				t.Fatal(err)
			}
			defer gz.Close()
			reader = gz
		}
		got, err := io.ReadAll(reader)
		if err != nil || !bytes.Equal(got, payload[:tc.size]) {
			t.Fatal(tc)
		}
	}
}

func TestStaticCaching(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{"assets/app-F5.js", "assets/app-F5.js.br", "index.html", "demo.mp4"} {
		if err := os.WriteFile(filepath.Join(dir, file), []byte("01234567"), 0644); err != nil {
			t.Fatal(err)
		}
	}
	h := staticFiles(dir)
	for _, tc := range []struct{ name, accept, encoding string }{
		{"/", "br", ""}, {"/assets/app-F5.js", "gzip, br", "br"}, {"/assets/app-F5.js", "gzip, br;q=0", ""}, {"/demo.mp4", "br", ""},
	} {
		r := httptest.NewRequest("GET", tc.name, nil)
		r.Header.Set("Accept-Encoding", tc.accept)
		if tc.name == "/demo.mp4" {
			r.Header.Set("Range", "bytes=1-2")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Header().Get("Content-Encoding") != tc.encoding {
			t.Fatal(tc)
		}
		if tc.name == "/demo.mp4" && (w.Code != 206 || w.Body.String() != "12") {
			t.Fatal("seek failed")
		}
		if tc.name == "/" && w.Header().Get("Cache-Control") != "no-cache" {
			t.Fatal("stale index")
		}
	}
}
