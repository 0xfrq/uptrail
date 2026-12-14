package main

import (
	"fmt"
	"net/http"
	"os"
	"time"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "check" {
		return
	}
	host, _ := os.Hostname()
	http.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		if os.Getenv("TEST_UNHEALTHY") == "1" {
			http.Error(w, "unhealthy", 503)
			return
		}
		fmt.Fprint(w, "ok")
	})
	switch os.Getenv("SITE_TEMPLATE") {
	case "palette":
		http.HandleFunc("GET /{$}", palette)
		http.HandleFunc("GET /api/palette", palette)
	case "clock":
		http.HandleFunc("GET /{$}", clock)
		http.HandleFunc("GET /api/time", clock)
	default:
		http.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
			lang := language(r)
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprintf(w, `<!doctype html><html lang="%s"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>%s</title><style>body{background:radial-gradient(ellipse at bottom,#1d615b,#102526 70%%);color:white;display:grid;place-content:center;min-height:100dvh;margin:0;font:17px system-ui;text-align:center}h1{font-size:clamp(32px,6vw,76px);letter-spacing:-.06em;margin:22px}a,b{color:#b9fc88}a{display:inline-block;padding:12px;cursor:pointer}code{color:#c3d9d5}</style>
 <main><b>△ &nbsp; UPTRAIL</b><h1>%s</h1><p>%s</p><code>Host &nbsp; %s</code><p><a href="./health">%s /health ↗</a></p></main></html>`,
				lang, lang.text("Halo dari Uptrail", "Hello from Uptrail"), lang.text("Container kamu aktif.", "Your container is running."),
				lang.text("Halo dari web mini Go yang berjalan di Docker.", "Hello from a small Go web app running in Docker."), host, lang.text("Periksa", "Check"))
		})
	}
	s := http.Server{Addr: ":8080", ReadHeaderTimeout: 3 * time.Second}
	if s.ListenAndServe() != nil {
		os.Exit(1)
	}
}
