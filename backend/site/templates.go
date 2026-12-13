package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

const layout = `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Uptrail Labs</title>
<style>*{box-sizing:border-box}body{margin:0;background:#0a2226;color:#ecfffa;display:grid;place-items:center;min-height:100dvh;font:16px system-ui}main{width:min(920px,90vw)}header,footer,form{display:flex;justify-content:space-between;gap:18px;align-items:center;flex-wrap:wrap}header{color:#acf2c5;letter-spacing:.12em;font:600 15px monospace}h1{margin:.4em 0;font-size:clamp(36px,6vw,74px);letter-spacing:-.06em}section{display:flex;gap:6px;margin:32px 0}article{flex:1;min-width:0}i{display:block;border-radius:15px;height:clamp(110px,25vh,220px);margin-bottom:14px}b{font:600 clamp(10px,1.5vw,18px) monospace}form{justify-content:start}input,button,a{border-radius:9px;border:0;background:#244348;color:white;padding:12px 16px;font-size:15px;text-decoration:none}button{background:#adf7c5;color:#0c343a;font-weight:650;cursor:pointer}footer{color:#acc5c3;margin-top:30px}time{display:block;font-size:clamp(18px,4vw,46px);font-weight:700}hr{border:.5px solid #315155;margin:25px 0}</style>
<main><header><span>△ UPTRAIL &nbsp; / &nbsp; LABS</span><span>GO &nbsp; · &nbsp; HTTP</span></header>`

func end(w http.ResponseWriter, path string) {
	host, _ := os.Hostname()
	fmt.Fprintf(w, `<footer><code>Host · %s</code><a href="./%s">Lihat JSON ↗</a><a href="./health">/health ↗</a></footer></main></html>`, host, path)
}
func palette(w http.ResponseWriter, r *http.Request) {
	hex := strings.TrimPrefix(r.URL.Query().Get("color"), "#")
	if hex == "" {
		hex = "4670D9"
	}
	n, e := strconv.ParseUint(hex, 16, 24)
	if e != nil || len(hex) != 6 {
		http.Error(w, "Masukkan enam digit HEX.", 400)
		return
	}
	colors := make([]string, 5)
	for i, k := range []float64{.78, .44, 0, -.28, -.56} {
		var c uint64
		for _, shift := range []int{16, 8, 0} {
			v := float64((n >> shift) & 255)
			if k > 0 {
				v += (255 - v) * k
			} else {
				v *= 1 + k
			}
			c |= uint64(v+.5) << shift
		}
		colors[i] = fmt.Sprintf("#%06X", c)
	}
	if r.URL.Path == "/api/palette" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(colors)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	fmt.Fprint(w, layout)
	fmt.Fprintf(w, `<h1>Studio palet</h1><form><label>Warna dasar &nbsp; <input name="color" pattern="[0-9a-fA-F]{6}" maxlength="6" value="%06X"></label><button>Buat palet →</button></form><section>`, n)
	for _, c := range colors {
		fmt.Fprintf(w, `<article><i style="background:%s"></i><b>%s</b></article>`, c, c)
	}
	fmt.Fprint(w, "</section>")
	end(w, fmt.Sprintf("api/palette?color=%06X", n))
}
func clock(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	zones := []string{"WIB", "WITA", "WIT"}
	values := map[string]string{"UTC": now.Format(time.RFC3339)}
	for i, z := range zones {
		values[z] = now.In(time.FixedZone(z, (7+i)*3600)).Format(time.RFC3339)
	}
	if r.URL.Path == "/api/time" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(values)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	fmt.Fprint(w, layout, "<h1>Waktu Indonesia</h1><p>Waktu server saat dimuat · ", now.Format("2006-01-02 15:04:05"), " UTC</p><hr><section>")
	for _, z := range zones {
		fmt.Fprintf(w, `<article>%s<time>%s</time></article>`, z, values[z][11:19])
	}
	fmt.Fprint(w, `</section><a href="./">Muat ulang ↻</a>`)
	end(w, "api/time")
}
