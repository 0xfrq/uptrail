package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var validName = regexp.MustCompile("^[a-z][a-z0-9-]{1,30}$")

func validTemplate(s string) bool { return s == "web" || s == "clock" || s == "palette" }

func deploy(w http.ResponseWriter, r *http.Request, uid string) error {
	id := r.PathValue("id")
	if id == "" {
		var in struct {
			Name     string
			Template string
			Fail     bool
		}
		if read(r, &in) != nil || !validName.MatchString(in.Name) || (in.Fail && payMode != "demo") {
			return problem{400, "invalid_input", "Pakai 2–31 huruf kecil, angka, atau tanda hubung. Awali dengan huruf."}
		}
		if in.Template == "" {
			in.Template = "web"
		}
		if !validTemplate(in.Template) {
			return invalid
		}
		id = token(12)
		_, err := db.Exec("INSERT INTO deployments(id,owner,name,fixture,template) VALUES($1,$2,$3,$4,$5)", id, uid, in.Name, in.Fail, in.Template)
		if err != nil {
			return err
		}
	} else {
		action := r.PathValue("action")
		if action != "restart" && action != "stop" {
			return invalid
		}
		err := db.QueryRow(`UPDATE deployments SET status='queued',action=$3,reason='',health='Belum diperiksa',fixture=false,updated_at=now()
 WHERE owner=$1 AND id=$2 AND status IN ('failed','stopped','running') RETURNING id`, uid, id, action).Scan(&id)
		if err != nil {
			return err
		}
	}
	return send(w, 202, M{"id": id})
}

var webClient = &http.Client{Timeout: 2 * time.Second, CheckRedirect: noRedirect, Transport: &http.Transport{DisableKeepAlives: true}}

func address(id string) string { return "http://ut-site-" + id + ":8080" }

func siteLanguage(r *http.Request) string {
	var values []string
	for _, key := range []string{"uptrail_lang", "lang", "language", "locale", "NEXT_LOCALE", "i18next"} {
		if c, err := r.Cookie(key); err == nil {
			values = append(values, c.Value)
		}
	}
	for _, tag := range strings.Split(r.Header.Get("Accept-Language"), ",") {
		value, _, _ := strings.Cut(tag, ";")
		values = append(values, strings.TrimSpace(value))
	}
	for _, value := range values {
		code, _, _ := strings.Cut(strings.ToLower(value), "-")
		code, _, _ = strings.Cut(code, "_")
		if code == "en" || code == "id" {
			return code
		}
	}
	return "id"
}

// The site is public, like a deployed landing page. Never forward credentials.
func site(w http.ResponseWriter, r *http.Request, _ string) error {
	id := r.PathValue("id")
	suffix := r.URL.Path[len("/sites/"+id):]
	var kind string
	if e := db.QueryRow("SELECT template FROM deployments WHERE id=$1 AND status='running'", id).Scan(&kind); e != nil {
		return e
	}
	if suffix != "/" && suffix != "/health" && !(kind == "clock" && suffix == "/api/time") && !(kind == "palette" && suffix == "/api/palette") {
		return missing
	}
	if kind == "palette" && suffix != "/health" {
		if color := r.URL.Query().Get("color"); color != "" {
			if len(color) > 7 {
				return invalid
			}
			suffix += "?color=" + url.QueryEscape(color)
		}
	}
	request, e := http.NewRequestWithContext(r.Context(), http.MethodGet, address(id)+suffix, nil)
	if e != nil {
		return e
	}
	request.Header.Set("Accept-Language", siteLanguage(r))
	res, e := webClient.Do(request)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; sandbox allow-forms allow-top-navigation-by-user-activation")
	w.Header().Set("Content-Type", res.Header.Get("Content-Type"))
	w.WriteHeader(res.StatusCode)
	_, e = io.Copy(w, io.LimitReader(res.Body, 65536))
	return e
}

var docker = &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{
	DialContext: func(c context.Context, _, _ string) (net.Conn, error) {
		return new(net.Dialer).DialContext(c, "unix", "/var/run/docker.sock")
	},
}}

func engine(method, path string, body M) error {
	var b bytes.Buffer
	if body != nil {
		if e := json.NewEncoder(&b).Encode(body); e != nil {
			return e
		}
	}
	req, e := http.NewRequest(method, "http://docker/v1.45/containers/"+path, &b)
	if e != nil {
		return e
	}
	req.Header.Set("Content-Type", "application/json")
	res, e := docker.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	io.Copy(io.Discard, res.Body)
	if res.StatusCode/100 != 2 && !(method == "DELETE" && res.StatusCode == 404) {
		return fmt.Errorf("docker %s: %d", method, res.StatusCode)
	}
	return nil
}
func health(id string) string {
	res, e := webClient.Get(address(id) + "/health")
	if e != nil {
		return "Tidak terhubung"
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 64))
	if res.StatusCode == 200 && string(data) == "ok" {
		return "HTTP 200 · sehat"
	}
	return fmt.Sprintf("HTTP %d · gagal", res.StatusCode)
}
func removeSite(id string) error { return engine("DELETE", "ut-site-"+id+"?force=1", nil) }
func provision(c *sql.Conn, id, action, kind string, fixture bool) (string, string, string) {
	failure := func(err error) (string, string, string) {
		log.Printf("executor %s: %v", id, err)
		return "failed", "Belum terverifikasi", "Periksa Docker dan image template bersama operator, lalu mulai ulang."
	}
	if e := removeSite(id); e != nil {
		return failure(e)
	}
	if action == "stop" {
		return "stopped", "Dihentikan", ""
	}
	var count int
	if e := c.QueryRowContext(ctx, "SELECT count(*) FROM deployments WHERE status='running'").Scan(&count); e != nil {
		return failure(e)
	}
	if count >= 4 {
		return "failed", "Batas demo", "Empat container aktif. Hentikan salah satu lalu mulai ulang."
	}
	name := "ut-site-" + id
	spec := M{"Image": "uptrail-site:1", "User": "65532:65532", "Labels": M{"uptrail.site": id},
		"HostConfig": M{"NetworkMode": env("SITE_NETWORK", "uptrail-sites"), "ReadonlyRootfs": true, "Privileged": false,
			"Memory": 32 << 20, "NanoCpus": 200000000, "PidsLimit": 32, "CapDrop": []string{"ALL"},
			"SecurityOpt": []string{"no-new-privileges:true"}, "LogConfig": M{"Type": "none"}}}
	if !validTemplate(kind) {
		return failure(invalid)
	}
	vars := []string{"SITE_TEMPLATE=" + kind}
	if fixture {
		vars = append(vars, "TEST_UNHEALTHY=1")
	}
	spec["Env"] = vars
	if e := engine("POST", "create?name="+name, spec); e != nil {
		return failure(e)
	}
	if e := engine("POST", name+"/start", nil); e != nil {
		removeSite(id)
		return failure(e)
	}
	var h string
	for i := 0; i < 8; i++ {
		time.Sleep(350 * time.Millisecond)
		h = health(id)
		if h == "HTTP 200 · sehat" {
			return "running", h, ""
		}
	}
	if e := removeSite(id); e != nil {
		return failure(e)
	}
	return "failed", h, "Pemeriksaan /health gagal. Mulai ulang untuk membuat container baru."
}
func executor() {
	c := singleton(91719)
	defer c.Close()
	wake := listen("ut_deployments")
	defer wake.Close()
	if _, e := c.ExecContext(ctx, "UPDATE deployments SET status='queued',updated_at=now() WHERE status='deploying'"); e != nil {
		log.Fatal(e)
	}
	for {
		var id, action, kind string
		var fixture bool
		e := c.QueryRowContext(ctx, `UPDATE deployments SET status='deploying',updated_at=now()
 WHERE id=(SELECT id FROM deployments WHERE status='queued' ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING id,action,fixture,template`).Scan(&id, &action, &fixture, &kind)
		var status, h, reason string
		if errors.Is(e, sql.ErrNoRows) {
			e = c.QueryRowContext(ctx, `SELECT id FROM deployments WHERE status='running' AND updated_at<now()-interval '20 seconds' LIMIT 1`).Scan(&id)
			if errors.Is(e, sql.ErrNoRows) {
				waitForWork(wake)
				continue
			}
			if e != nil {
				log.Fatal(e)
			}
			status = "running"
			h = health(id)
			if h != "HTTP 200 · sehat" {
				status = "failed"
				reason = "Container tidak sehat. Periksa Docker lalu mulai ulang."
				if err := removeSite(id); err != nil {
					log.Print(err)
				}
			}
		} else if e != nil {
			log.Fatal(e)
		} else {
			status, h, reason = provision(c, id, action, kind, fixture)
		}
		_, e = c.ExecContext(ctx, `UPDATE deployments SET status=$2,health=$3,reason=$4,updated_at=now() WHERE id=$1 AND status IN ('running','deploying')`, id, status, h, reason)
		if e != nil {
			log.Fatal(e)
		}
	}
}
