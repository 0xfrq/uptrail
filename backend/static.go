package main

import (
	"compress/gzip"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

func acceptsEncoding(line, encoding string) bool {
	for _, item := range strings.Split(line, ",") {
		coding, weight, _ := strings.Cut(strings.TrimSpace(item), ";")
		if !strings.EqualFold(strings.TrimSpace(coding), encoding) {
			continue
		}
		if weight == "" {
			return true
		}
		key, value, _ := strings.Cut(strings.TrimSpace(weight), "=")
		q, err := strconv.ParseFloat(value, 64)
		return strings.EqualFold(key, "q") && err == nil && q > 0 && q <= 1
	}
	return false
}

var compressors = sync.Pool{New: func() any {
	z, _ := gzip.NewWriterLevel(io.Discard, gzip.BestSpeed)
	return z
}}

func sendSnapshot(w http.ResponseWriter, r *http.Request, raw []byte) error {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Vary", "Accept-Encoding")
	if len(raw) < 1536 || !acceptsEncoding(r.Header.Get("Accept-Encoding"), "gzip") {
		_, err := w.Write(raw)
		return err
	}
	w.Header().Set("Content-Encoding", "gzip")
	z := compressors.Get().(*gzip.Writer)
	z.Reset(w)
	_, err := z.Write(raw)
	closeErr := z.Close()
	z.Reset(io.Discard)
	compressors.Put(z)
	if err != nil {
		return err
	}
	return closeErr
}
func staticFiles(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := r.URL.Path
		if strings.HasPrefix(name, "/assets/") && path.Clean(name) == name {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			ext := path.Ext(name)
			if ext == ".js" || ext == ".css" {
				w.Header().Set("Vary", "Accept-Encoding")
				if acceptsEncoding(r.Header.Get("Accept-Encoding"), "br") {
					f, e := os.Open(filepath.Join(dir, name+".br"))
					if e == nil {
						defer f.Close()
						info, err := f.Stat()
						if err == nil && info.Mode().IsRegular() {
							contentType := "text/javascript"
							if ext == ".css" {
								contentType = "text/css"
							}
							w.Header().Set("Content-Type", contentType+"; charset=utf-8")
							w.Header().Set("Content-Encoding", "br")
							http.ServeContent(w, r, name, info.ModTime(), f)
							return
						}
					}
				}
			}
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}
